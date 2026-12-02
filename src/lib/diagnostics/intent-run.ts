/**
 * The D3a run on a database (`npm run diagnose:intent`): D2's sections (`sections-run.ts`), each
 * described six ways (D2's plain mean and five user/assistant weights, `intent.ts`), grouped by
 * the same tree and cut rules. Read-only (use `openReadOnly`); the report is numbers only.
 *
 * One pass over the chunks computes each section's user, assistant and short-user ("context")
 * averages; every weight then mixes those, so memory stays at a few vectors per section.
 */
import { z } from "zod";
import type { DbClient } from "../db/client";
import { chunkVector, correctChunk, correctedVectors } from "../semantic/conversation-vectors.ts";
import { CODE_INDEX_CONFIG } from "../semantic/index/config.ts";
import { currentVectors } from "../semantic/search/vector-cache.ts";
import { DiagnoseError, MAP_LIMIT, quantiles } from "./diagnose.ts";
import { round } from "./grouping.ts";
import { adjustedRand, INTENT_VARIANTS, mixRoles, userWeightOf, type IntentVariant, type RoleSums } from "./intent.ts";
import { binOf, LENGTH_BINS, type LengthBin } from "./representation.ts";
import { sectionsOf, type RunOptions } from "./sections-run.ts";
import { groupSections, SECTION_DEFAULTS, type SectionOptions } from "./sections.ts";

const Count = z.number().int().nonnegative();
const Share = z.number().min(0).max(1);
const Quantiles = z.strictObject({ p10: z.number(), p50: z.number(), p90: z.number(), p99: z.number(), max: z.number() });
const Variant = z.strictObject({
  themes: Count,
  /** Shares of chunks. */
  largestTwoShare: Share,
  outsideShare: Share,
  multiThemeShare: Share,
  themesPerConversation: Quantiles,
  secondaryWeight: Quantiles,
  cohesion: z.number(),
  negativeMarginShare: Share,
  agreementWithD2: z.number(),
  multiThemeShareByLength: z.strictObject(Object.fromEntries(LENGTH_BINS.map((b) => [b.key, Share])) as Record<LengthBin, typeof Share>),
  ms: z.number(),
});

/** The whole output: numbers and fixed keys only. */
export const IntentReport = z.strictObject({
  version: z.literal(1),
  options: z.strictObject({ minChunks: Count, minTurns: Count, block: Count, minDepth: z.number(), minSecondaryWeight: Share }),
  conversations: Count,
  sections: Count,
  roles: z.strictObject({
    /** Sections by where their user part comes from. */
    sectionsWithUserChunks: Share,
    sectionsWithContextOnly: Share,
    sectionsWithoutUser: Share,
    sectionsWithoutAssistant: Share,
    /** Per conversation: the assistant's share of the chunks that make its vector. */
    assistantChunkShare: Quantiles,
  }),
  variants: z.strictObject(Object.fromEntries(INTENT_VARIANTS.map((v) => [v, Variant])) as Record<IntentVariant, typeof Variant>),
  cost: z.strictObject({ ms: z.number(), sectionMatrixMB: z.number(), peakRssMB: z.number() }),
});
export type IntentReport = z.infer<typeof IntentReport>;

function sumNormalised(vs: Float64Array[]): Float64Array | null {
  if (vs.length === 0) return null;
  const s = new Float64Array(vs[0]!.length);
  for (const v of vs) for (let d = 0; d < s.length; d++) s[d]! += v[d]!;
  const l = Math.sqrt(s.reduce((a, x) => a + x * x, 0));
  return l > 0 ? s.map((x) => x / l) : null;
}

/** The D3a report for the database behind `db`. */
export async function runIntent(db: DbClient, opts: RunOptions = {}): Promise<IntentReport> {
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
  if (S > (opts.limit ?? MAP_LIMIT)) opts.warn?.(`Grouping ${S} sections six ways: about ${matrixMB} MB each time ${note}.`);

  // Per section: user, assistant and context averages, from the map's corrected chunks.
  const chunk = (i: number) => correctChunk(chunkVector(cache, i), cv.means.get(cv.chunkLang[i]!)!);
  const sums: RoleSums[] = [];
  const assistantShare: number[] = [];
  let s0 = 0;
  run.layouts.forEach((l, ci) => {
    let pos = 0;
    while (s0 < S && run.owner[s0] === ci) {
      const sec = run.sections[s0]!;
      const range = l.used.slice(pos, pos + sec.chunks);
      const user = range.filter((_, k) => l.usedUser[pos + k]).map(chunk);
      const assistant = range.filter((_, k) => !l.usedUser[pos + k]).map(chunk);
      const context = l.context.filter(([t]) => t >= sec.firstTurn && t <= sec.lastTurn).map(([, i]) => chunk(i));
      sums.push({ user: sumNormalised(user), assistant: sumNormalised(assistant), context: sumNormalised(context) });
      pos += sec.chunks;
      s0++;
    }
    assistantShare.push(l.used.length ? l.usedUser.filter((u) => !u).length / l.used.length : 0);
  });

  const totalChunks = run.sections.reduce((a, s) => a + s.chunks, 0) || 1;
  const used = run.layouts.map((l) => l.used.length);
  const variants = {} as IntentReport["variants"];
  let d2Theme: Int32Array | null = null;
  for (const name of INTENT_VARIANTS) {
    const t1 = performance.now();
    const w = userWeightOf(name);
    const sections = w === null ? run.sections : run.sections.map((s, k) => ({ ...s, vector: mixRoles(sums[k]!, w).vector }));
    const g = groupSections(sections, run.owner, n, options);
    if (name === "d2") d2Theme = g.theme;
    const kept = g.themeAssociations.map((a) => a.filter((x) => x.kept));
    const sizes = new Map<number, number>();
    g.theme.forEach((t, s) => t >= 0 && sizes.set(t, (sizes.get(t) ?? 0) + run.sections[s]!.chunks));
    const themed = Array.from(g.theme).flatMap((t, s) => (t >= 0 ? [s] : []));
    const themedChunks = themed.reduce((a, s) => a + run.sections[s]!.chunks, 0) || 1;
    variants[name] = {
      themes: g.themes,
      largestTwoShare: round([...sizes.values()].sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0) / totalChunks),
      outsideShare: round(1 - themed.reduce((a, s) => a + run.sections[s]!.chunks, 0) / totalChunks),
      multiThemeShare: round(kept.filter((a) => a.length >= 2).length / n),
      themesPerConversation: quantiles(kept.map((a) => a.length)),
      secondaryWeight: quantiles(kept.flatMap((a) => a.filter((x) => !x.primary).map((x) => x.weight))),
      cohesion: round(themed.reduce((a, s) => a + run.sections[s]!.chunks * (Number.isFinite(g.own[s]!) ? g.own[s]! : 0), 0) / themedChunks),
      negativeMarginShare: round(themed.filter((s) => g.margin[s]! < 0).length / (themed.length || 1)),
      agreementWithD2: round(adjustedRand(g.theme, d2Theme!)),
      multiThemeShareByLength: Object.fromEntries(
        LENGTH_BINS.map((b) => {
          const of = used.flatMap((u, i) => (binOf(u) === b.key ? [i] : []));
          return [b.key, round(of.filter((i) => kept[i]!.length >= 2).length / (of.length || 1))];
        }),
      ) as Record<LengthBin, number>,
      ms: Math.round(performance.now() - t1),
    };
  }
  const source = sums.map((x) => (x.user ? "used" : x.context ? "context" : "none"));
  return {
    version: 1,
    options,
    conversations: n,
    sections: S,
    roles: {
      sectionsWithUserChunks: round(source.filter((x) => x === "used").length / (S || 1)),
      sectionsWithContextOnly: round(source.filter((x) => x === "context").length / (S || 1)),
      sectionsWithoutUser: round(source.filter((x) => x === "none").length / (S || 1)),
      sectionsWithoutAssistant: round(sums.filter((x) => !x.assistant).length / (S || 1)),
      assistantChunkShare: quantiles(assistantShare),
    },
    variants,
    cost: { ms: Math.round(performance.now() - t0), sectionMatrixMB: matrixMB, peakRssMB: round((process.resourceUsage().maxRSS * 1024) / 1e6, 1) },
  };
}
