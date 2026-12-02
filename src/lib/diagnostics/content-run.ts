/**
 * The D3b run on a database (`npm run diagnose:content`): how much of the archive is code,
 * commands, terminal output and logs (`content.ts`), and D2's sections (`sections-run.ts`)
 * grouped four ways: D2's plain mean and three content weightings, by the same tree and cut
 * rules. Read-only (use `openReadOnly`); the report is numbers only.
 *
 * Message text is read in batches only to classify it, in memory; per chunk only its prose share
 * and type are kept. Nothing from the text reaches the report.
 */
import { z } from "zod";
import type { DbClient } from "../db/client";
import { chunkVector, correctChunk, correctedVectors } from "../semantic/conversation-vectors.ts";
import { CODE_INDEX_CONFIG } from "../semantic/index/config.ts";
import { currentVectors } from "../semantic/search/vector-cache.ts";
import { classifyText, composition, CONTENT_TYPES, CONTENT_VARIANTS, contentVector, dominant, GUARD_COSINE, isMixed, proseAgreement, type ContentChoice, type ContentVariant } from "./content.ts";
import { DiagnoseError, MAP_LIMIT, quantiles } from "./diagnose.ts";
import { round } from "./grouping.ts";
import { adjustedRand } from "./intent.ts";
import { binOf, LENGTH_BINS, type LengthBin } from "./representation.ts";
import { sectionsOf, type RunOptions } from "./sections-run.ts";
import { groupSections, SECTION_DEFAULTS, type SectionOptions } from "./sections.ts";

const Count = z.number().int().nonnegative();
const Share = z.number().min(0).max(1);
const Quantiles = z.strictObject({ p10: z.number(), p50: z.number(), p90: z.number(), p99: z.number(), max: z.number() });
const TypeShares = z.strictObject(Object.fromEntries(CONTENT_TYPES.map((t) => [t, Share])) as Record<(typeof CONTENT_TYPES)[number], typeof Share>);
const Variant = z.strictObject({
  themes: Count,
  /** Shares of chunks. */
  largestTwoShare: Share,
  outsideShare: Share,
  multiThemeShare: Share,
  themesPerConversation: Quantiles,
  cohesion: z.number(),
  negativeMarginShare: Share,
  agreementWithD2: z.number(),
  multiThemeShareByLength: z.strictObject(Object.fromEntries(LENGTH_BINS.map((b) => [b.key, Share])) as Record<LengthBin, typeof Share>),
  /** Themes whose chunks are at least 30% non-prose, and the share of all non-prose they hold. */
  technicalThemes: Count,
  nonProseInTechnicalThemes: Share,
  /** Which rule decided each section (`contentVector`). */
  sectionsWeighted: Share,
  sectionsFallback: Share,
  sectionsGuarded: Share,
  ms: z.number(),
});

/** The whole output: numbers and fixed keys only. */
export const ContentReport = z.strictObject({
  version: z.literal(1),
  options: z.strictObject({ minChunks: Count, minTurns: Count, block: Count, minDepth: z.number(), minSecondaryWeight: Share, guardCosine: z.number() }),
  conversations: Count,
  sections: Count,
  content: z.strictObject({
    /** Chunks on the visible path, by their largest type. */
    chunks: Count,
    chunkTypes: TypeShares,
    userChunkTypes: TypeShares,
    otherChunkTypes: TypeShares,
    /** Share of all chunk characters that are not prose. */
    nonProseCharacterShare: Share,
    /** Two or more types each at least 20% of a chunk; prose and non-prose each at least 20%. */
    mixedChunkShare: Share,
    proseMixedChunkShare: Share,
    /** Chunks whose largest type differs when classified from their own text alone. */
    chunkOnlyDisagreement: Share,
    /** Messages stored as code or execution output; messages with an unclosed fence. */
    codeMessageShare: Share,
    executionOutputMessageShare: Share,
    unclosedFenceMessageShare: Share,
    /** Conversations with any non-prose chunk; with at least half of their used chunks' text non-prose. */
    conversationsWithNonProse: Share,
    conversationsMostlyNonProse: Share,
  }),
  sectionContent: z.strictObject({
    nonProseShare: Quantiles,
    sectionsWithNonProse: Share,
    /** Cosine of a section's prose and non-prose parts, where it has both. */
    proseAgreement: Quantiles,
  }),
  variants: z.strictObject(Object.fromEntries(CONTENT_VARIANTS.map((v) => [v, Variant])) as Record<ContentVariant, typeof Variant>),
  cost: z.strictObject({ ms: z.number(), classifyMs: z.number(), sectionMatrixMB: z.number(), peakRssMB: z.number() }),
});
export type ContentReport = z.infer<typeof ContentReport>;

const BATCH = 200;
const SEP = "\u0000";
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/gm;

/** The D3b report for the database behind `db`. */
export async function runContent(db: DbClient, opts: RunOptions = {}): Promise<ContentReport> {
  const t0 = performance.now();
  const options: SectionOptions = { ...SECTION_DEFAULTS, ...opts.sections };
  if ((await db.conversation.count()) === 0) throw new DiagnoseError("NO_CONVERSATIONS");
  const v = await currentVectors(db, { embeddingVersion: CODE_INDEX_CONFIG.embeddingVersion, chunkerVersion: CODE_INDEX_CONFIG.chunkerVersion });
  if (!v.ok) throw new DiagnoseError(v.code);
  const cache = v.cache;
  const cv = await correctedVectors(db, cache);
  const n = cv.ids.length;
  if (n < 3) throw new DiagnoseError("TOO_FEW");
  const run = await sectionsOf(db, cache, cv, options);
  const S = run.sections.length;
  const matrixMB = round((2 * 4 * S * S) / 1e6, 1);
  const note = `for the section tree's two S × S matrices alone; the whole process needs considerably more`;
  if (S > (opts.limit ?? MAP_LIMIT) && !opts.full) {
    opts.warn?.(`Stopping: ${S} sections would need about ${matrixMB} MB ${note}. Rerun with --full to compute it anyway.`);
    throw new DiagnoseError("TOO_LARGE");
  }
  if (S > (opts.limit ?? MAP_LIMIT)) opts.warn?.(`Grouping ${S} sections four ways: about ${matrixMB} MB each time ${note}.`);

  // ---- Classification: per chunk, its prose share and largest type; the text is dropped per batch.
  const tc = performance.now();
  const byMessage = new Map<string, number[]>();
  for (let i = 0; i < cache.chunks; i++) {
    const key = cache.conversationIds[cache.conversation[i]!]! + SEP + cache.sourceNodeIds[i]!;
    const list = byMessage.get(key);
    if (list) list.push(i);
    else byMessage.set(key, [i]);
  }
  const prose = new Float32Array(cache.chunks).fill(1);
  const type = new Int8Array(cache.chunks).fill(-1); // -1: not on the visible path
  const typeAlone = new Int8Array(cache.chunks);
  const user = new Uint8Array(cache.chunks);
  const mixed = new Uint8Array(cache.chunks);
  const proseMixed = new Uint8Array(cache.chunks);
  let chars = 0;
  let nonProseChars = 0;
  let messages = 0;
  let codeMessages = 0;
  let outputMessages = 0;
  let unclosed = 0;
  for (let b = 0; b < n; b += BATCH) {
    const rows = await db.message.findMany({ where: { conversationId: { in: cv.ids.slice(b, b + BATCH) as string[] }, pathIndex: { not: null } }, select: { conversationId: true, sourceNodeId: true, role: true, contentType: true, contentText: true } });
    for (const r of rows) {
      const chunks = byMessage.get(r.conversationId + SEP + r.sourceNodeId);
      if (!chunks) continue;
      messages++;
      if (r.contentType === "code") codeMessages++;
      if (r.contentType === "execution_output") outputMessages++;
      if ((r.contentText.match(FENCE_OPEN)?.length ?? 0) % 2 === 1) unclosed++;
      const spans = classifyText(r.contentText, r.contentType);
      for (const i of chunks) {
        const c = composition(spans, cache.starts[i]!, cache.ends[i]!);
        const len = cache.ends[i]! - cache.starts[i]!;
        prose[i] = c.prose;
        type[i] = CONTENT_TYPES.indexOf(dominant(c));
        typeAlone[i] = CONTENT_TYPES.indexOf(dominant(composition(classifyText(r.contentText.slice(cache.starts[i]!, cache.ends[i]!)), 0, len)));
        user[i] = r.role === "user" ? 1 : 0;
        mixed[i] = isMixed(c) ? 1 : 0;
        proseMixed[i] = c.prose >= 0.2 && c.prose <= 0.8 ? 1 : 0;
        chars += len;
        nonProseChars += len * (1 - c.prose);
      }
    }
  }
  const classifyMs = Math.round(performance.now() - tc);
  const onPath = Array.from(type.keys()).filter((i) => type[i]! >= 0);
  const typeShares = (is: number[]) => Object.fromEntries(CONTENT_TYPES.map((t, k) => [t, round(is.filter((i) => type[i] === k).length / (is.length || 1))])) as Record<(typeof CONTENT_TYPES)[number], number>;
  const perConv = run.layouts.map((l) => l.used.map((i) => prose[i]!));

  // ---- Per section: its corrected chunks and their prose shares.
  const chunk = (i: number) => correctChunk(chunkVector(cache, i), cv.means.get(cv.chunkLang[i]!)!);
  const parts: { prose: number[]; nonProse: number; agreement: number | null }[] = [];
  const vectors: Record<string, Float64Array[]> = {};
  const choices: Record<string, ContentChoice[]> = {};
  let s0 = 0;
  run.layouts.forEach((l, ci) => {
    let pos = 0;
    while (s0 < S && run.owner[s0] === ci) {
      const sec = run.sections[s0]!;
      const ids = l.used.slice(pos, pos + sec.chunks);
      const vs = ids.map(chunk);
      const ps = ids.map((i) => prose[i]!);
      for (const name of CONTENT_VARIANTS) {
        if (name === "d2") continue;
        const r = contentVector(vs, ps, name);
        (vectors[name] ??= []).push(r.vector);
        (choices[name] ??= []).push(r.choice);
      }
      parts.push({ prose: ps, nonProse: ps.length ? 1 - ps.reduce((a, x) => a + x, 0) / ps.length : 0, agreement: proseAgreement(vs, ps) });
      pos += sec.chunks;
      s0++;
    }
  });

  const totalChunks = run.sections.reduce((a, s) => a + s.chunks, 0) || 1;
  const used = run.layouts.map((l) => l.used.length);
  const variants = {} as ContentReport["variants"];
  let d2Theme: Int32Array | null = null;
  for (const name of CONTENT_VARIANTS) {
    const t1 = performance.now();
    const sections = name === "d2" ? run.sections : run.sections.map((s, k) => ({ ...s, vector: vectors[name]![k]! }));
    const g = groupSections(sections, run.owner, n, options);
    if (name === "d2") d2Theme = g.theme;
    const kept = g.themeAssociations.map((a) => a.filter((x) => x.kept));
    const sizes = new Map<number, number>();
    const nonProseIn = new Map<number, number>();
    g.theme.forEach((t, s) => {
      if (t < 0) return;
      sizes.set(t, (sizes.get(t) ?? 0) + run.sections[s]!.chunks);
      nonProseIn.set(t, (nonProseIn.get(t) ?? 0) + run.sections[s]!.chunks * parts[s]!.nonProse);
    });
    const technical = [...sizes.keys()].filter((t) => nonProseIn.get(t)! / sizes.get(t)! >= 0.3);
    const allNonProse = parts.reduce((a, p, s) => a + run.sections[s]!.chunks * p.nonProse, 0);
    const themed = Array.from(g.theme).flatMap((t, s) => (t >= 0 ? [s] : []));
    const themedChunks = themed.reduce((a, s) => a + run.sections[s]!.chunks, 0) || 1;
    const decided = choices[name] ?? [];
    const shareOf = (c: ContentChoice) => round(decided.filter((x) => x === c).length / (decided.length || 1));
    variants[name] = {
      themes: g.themes,
      largestTwoShare: round([...sizes.values()].sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0) / totalChunks),
      outsideShare: round(1 - themedChunks / totalChunks),
      multiThemeShare: round(kept.filter((a) => a.length >= 2).length / n),
      themesPerConversation: quantiles(kept.map((a) => a.length)),
      cohesion: round(themed.reduce((a, s) => a + run.sections[s]!.chunks * (Number.isFinite(g.own[s]!) ? g.own[s]! : 0), 0) / themedChunks),
      negativeMarginShare: round(themed.filter((s) => g.margin[s]! < 0).length / (themed.length || 1)),
      agreementWithD2: round(adjustedRand(g.theme, d2Theme!)),
      multiThemeShareByLength: Object.fromEntries(
        LENGTH_BINS.map((b) => {
          const of = used.flatMap((u, i) => (binOf(u) === b.key ? [i] : []));
          return [b.key, round(of.filter((i) => kept[i]!.length >= 2).length / (of.length || 1))];
        }),
      ) as Record<LengthBin, number>,
      technicalThemes: technical.length,
      nonProseInTechnicalThemes: round(technical.reduce((a, t) => a + nonProseIn.get(t)!, 0) / (allNonProse || 1)),
      sectionsWeighted: shareOf("weighted"),
      sectionsFallback: shareOf("fallback"),
      sectionsGuarded: shareOf("guard"),
      ms: Math.round(performance.now() - t1),
    };
  }
  const agreements = parts.flatMap((p) => (p.agreement === null ? [] : [p.agreement]));
  return {
    version: 1,
    options: { ...options, guardCosine: GUARD_COSINE },
    conversations: n,
    sections: S,
    content: {
      chunks: onPath.length,
      chunkTypes: typeShares(onPath),
      userChunkTypes: typeShares(onPath.filter((i) => user[i] === 1)),
      otherChunkTypes: typeShares(onPath.filter((i) => user[i] === 0)),
      nonProseCharacterShare: round(nonProseChars / (chars || 1)),
      mixedChunkShare: round(onPath.filter((i) => mixed[i] === 1).length / (onPath.length || 1)),
      proseMixedChunkShare: round(onPath.filter((i) => proseMixed[i] === 1).length / (onPath.length || 1)),
      chunkOnlyDisagreement: round(onPath.filter((i) => typeAlone[i] !== type[i]).length / (onPath.length || 1)),
      codeMessageShare: round(codeMessages / (messages || 1)),
      executionOutputMessageShare: round(outputMessages / (messages || 1)),
      unclosedFenceMessageShare: round(unclosed / (messages || 1)),
      conversationsWithNonProse: round(perConv.filter((ps) => ps.some((x) => x < 0.5)).length / n),
      conversationsMostlyNonProse: round(perConv.filter((ps) => ps.length > 0 && ps.reduce((a, x) => a + x, 0) / ps.length <= 0.5).length / n),
    },
    sectionContent: {
      nonProseShare: quantiles(parts.map((p) => p.nonProse)),
      sectionsWithNonProse: round(parts.filter((p) => p.nonProse > 0.05).length / (S || 1)),
      proseAgreement: quantiles(agreements),
    },
    variants,
    cost: { ms: Math.round(performance.now() - t0), classifyMs, sectionMatrixMB: matrixMB, peakRssMB: round((process.resourceUsage().maxRSS * 1024) / 1e6, 1) },
  };
}
