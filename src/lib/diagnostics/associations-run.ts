/**
 * The D3c run on a database (`npm run diagnose:associations`): D2's sections and section tree,
 * unchanged, and the secondary associations each method (`associations.ts`, frozen parameters)
 * would add. Read-only (use `openReadOnly`); the report is numbers only.
 *
 * Without labels this cannot say whether an added association is right. It reports how many each
 * method adds, to whom (single-section and long conversations), how concentrated they are on a
 * few themes (a theme that attracts many additions is a warning sign), and how much the methods
 * agree with each other.
 *
 * Message text is read in batches only to classify it (`content.ts`) for the content method, in
 * memory; per chunk only its prose share is kept. Nothing from the text reaches the report.
 */
import { z } from "zod";
import type { DbClient } from "../db/client";
import { chunkVector, correctChunk, correctedVectors } from "../semantic/conversation-vectors.ts";
import { CODE_INDEX_CONFIG } from "../semantic/index/config.ts";
import { currentVectors } from "../semantic/search/vector-cache.ts";
import { ASSOCIATION_METHODS, centringMean, FROZEN_PARAMS, propose, themeCentroids, type SectionInput } from "./associations.ts";
import { classifyText, composition } from "./content.ts";
import { DiagnoseError, MAP_LIMIT, quantiles } from "./diagnose.ts";
import { round } from "./grouping.ts";
import { binOf, LENGTH_BINS, type LengthBin } from "./representation.ts";
import { sectionsOf, type RunOptions } from "./sections-run.ts";
import { groupSections, SECTION_DEFAULTS, type SectionOptions } from "./sections.ts";

const Count = z.number().int().nonnegative();
const Share = z.number().min(0).max(1);
const Quantiles = z.strictObject({ p10: z.number(), p50: z.number(), p90: z.number(), p99: z.number(), max: z.number() });
const ByLength = z.strictObject(Object.fromEntries(LENGTH_BINS.map((b) => [b.key, Share])) as Record<LengthBin, typeof Share>);
const Added = z.strictObject({
  /** Conversations given at least one added secondary; of single-section conversations; by length. */
  gainedShare: Share,
  gainedSingleSectionShare: Share,
  gainedShareByLength: ByLength,
  /** Added secondaries per conversation, and all kept associations (D2's plus added) per conversation. */
  addedPerConversation: z.number(),
  associationsPerConversation: Quantiles,
  multiThemeShare: Share,
  /** Share of all added secondaries that go to the two themes receiving most of them. */
  topTwoThemesShare: Share,
  /** Themes that receive at least one added secondary. */
  receivingThemes: Count,
  /** Similarity of the proposing representation to the added theme. */
  score: Quantiles,
  ms: z.number(),
});
const PAIRS = ["section-chunks", "section-roles", "section-content", "chunks-roles", "chunks-content", "roles-content"] as const;

/** The whole output: numbers and fixed keys only. */
export const AssociationsReport = z.strictObject({
  version: z.literal(1),
  options: z.strictObject({ minChunks: Count, minTurns: Count, block: Count, minDepth: z.number(), minSecondaryWeight: Share }),
  params: z.strictObject({ section: z.number(), chunks: z.number(), roles: z.number(), content: z.number() }),
  conversations: Count,
  sections: Count,
  themes: Count,
  singleSectionShare: Share,
  d2: z.strictObject({ associationsPerConversation: Quantiles, multiThemeShare: Share, unassociatedShare: Share, multiThemeShareByLength: ByLength }),
  methods: z.strictObject({ section: Added, chunks: Added, roles: Added, content: Added }),
  /** Jaccard similarity of two methods' added (conversation, theme) pairs. */
  overlap: z.strictObject(Object.fromEntries(PAIRS.map((p) => [p, Share])) as Record<(typeof PAIRS)[number], typeof Share>),
  cost: z.strictObject({ ms: z.number(), classifyMs: z.number(), sectionMatrixMB: z.number(), peakRssMB: z.number() }),
});
export type AssociationsReport = z.infer<typeof AssociationsReport>;

const BATCH = 200;
const SEP = "\u0000";
type Method = Exclude<(typeof ASSOCIATION_METHODS)[number], "d2">;
const METHODS = ASSOCIATION_METHODS.filter((m): m is Method => m !== "d2");

/** The D3c report for the database behind `db`. */
export async function runAssociations(db: DbClient, opts: RunOptions = {}): Promise<AssociationsReport> {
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
  if (S > (opts.limit ?? MAP_LIMIT)) opts.warn?.(`Grouping ${S} sections: about ${matrixMB} MB ${note}.`);
  const g = groupSections(run.sections, run.owner, n, options);

  // ---- Prose share per chunk (content method); the text is dropped per batch.
  const tc = performance.now();
  const byMessage = new Map<string, number[]>();
  for (let i = 0; i < cache.chunks; i++) {
    const key = cache.conversationIds[cache.conversation[i]!]! + SEP + cache.sourceNodeIds[i]!;
    const list = byMessage.get(key);
    if (list) list.push(i);
    else byMessage.set(key, [i]);
  }
  const prose = new Float32Array(cache.chunks).fill(1);
  for (let b = 0; b < n; b += BATCH) {
    const rows = await db.message.findMany({ where: { conversationId: { in: cv.ids.slice(b, b + BATCH) as string[] }, pathIndex: { not: null } }, select: { conversationId: true, sourceNodeId: true, contentType: true, contentText: true } });
    for (const r of rows) {
      const chunks = byMessage.get(r.conversationId + SEP + r.sourceNodeId);
      if (!chunks) continue;
      const spans = classifyText(r.contentText, r.contentType);
      for (const i of chunks) prose[i] = composition(spans, cache.starts[i]!, cache.ends[i]!).prose;
    }
  }
  const classifyMs = Math.round(performance.now() - tc);

  // ---- Per conversation: its sections' inputs, then every method's proposals.
  const mean = centringMean(run.sections.map((s) => s.vector));
  const centroids = themeCentroids(g.centred, g.theme, g.themes);
  const chunk = (i: number) => correctChunk(chunkVector(cache, i), cv.means.get(cv.chunkLang[i]!)!);
  const added = Object.fromEntries(METHODS.map((m) => [m, [] as { ci: number; cluster: number; score: number }[]])) as Record<Method, { ci: number; cluster: number; score: number }[]>;
  const ms = Object.fromEntries(METHODS.map((m) => [m, 0])) as Record<Method, number>;
  const sectionCount = new Array<number>(n).fill(0);
  let s0 = 0;
  run.layouts.forEach((l, ci) => {
    const inputs: SectionInput[] = [];
    let pos = 0;
    while (s0 < S && run.owner[s0] === ci) {
      const sec = run.sections[s0]!;
      const ids = l.used.slice(pos, pos + sec.chunks);
      inputs.push({ centred: g.centred[s0]!, chunks: ids.map(chunk), user: l.usedUser.slice(pos, pos + sec.chunks), prose: ids.map((i) => prose[i]!) });
      pos += sec.chunks;
      s0++;
    }
    sectionCount[ci] = inputs.length;
    const d2 = g.themeAssociations[ci]!;
    for (const m of METHODS) {
      const t1 = performance.now();
      for (const p of propose(m, inputs, d2, centroids, mean, FROZEN_PARAMS[m])) added[m].push({ ci, ...p });
      ms[m] += performance.now() - t1;
    }
  });

  const kept = g.themeAssociations.map((a) => a.filter((x) => x.kept).length);
  const used = run.layouts.map((l) => l.used.length);
  const byLength = (pred: (ci: number) => boolean) =>
    Object.fromEntries(
      LENGTH_BINS.map((b) => {
        const of = used.flatMap((u, ci) => (binOf(u) === b.key ? [ci] : []));
        return [b.key, round(of.filter(pred).length / (of.length || 1))];
      }),
    ) as Record<LengthBin, number>;
  const single = sectionCount.flatMap((k, ci) => (k === 1 ? [ci] : []));
  const methods = {} as AssociationsReport["methods"];
  const pairs = {} as Record<Method, Set<string>>;
  for (const m of METHODS) {
    const per = new Array<number>(n).fill(0);
    const perTheme = new Map<number, number>();
    for (const a of added[m]) {
      per[a.ci]!++;
      perTheme.set(a.cluster, (perTheme.get(a.cluster) ?? 0) + 1);
    }
    pairs[m] = new Set(added[m].map((a) => `${a.ci}:${a.cluster}`));
    const total = added[m].length;
    methods[m] = {
      gainedShare: round(per.filter((x) => x > 0).length / n),
      gainedSingleSectionShare: round(single.filter((ci) => per[ci]! > 0).length / (single.length || 1)),
      gainedShareByLength: byLength((ci) => per[ci]! > 0),
      addedPerConversation: round(total / n),
      associationsPerConversation: quantiles(kept.map((k, ci) => k + per[ci]!)),
      multiThemeShare: round(kept.filter((k, ci) => k + per[ci]! >= 2).length / n),
      topTwoThemesShare: round([...perTheme.values()].sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0) / (total || 1)),
      receivingThemes: perTheme.size,
      score: quantiles(added[m].map((a) => a.score)),
      ms: Math.round(ms[m]),
    };
  }
  const jaccard = (a: Set<string>, b: Set<string>) => {
    const inter = [...a].filter((x) => b.has(x)).length;
    const union = a.size + b.size - inter;
    return union === 0 ? 1 : round(inter / union);
  };
  const overlap = Object.fromEntries(PAIRS.map((p) => { const [a, b] = p.split("-") as [Method, Method]; return [p, jaccard(pairs[a], pairs[b])]; })) as AssociationsReport["overlap"];
  return {
    version: 1,
    options,
    params: { ...FROZEN_PARAMS },
    conversations: n,
    sections: S,
    themes: g.themes,
    singleSectionShare: round(single.length / n),
    d2: { associationsPerConversation: quantiles(kept), multiThemeShare: round(kept.filter((k) => k >= 2).length / n), unassociatedShare: round(kept.filter((k) => k === 0).length / n), multiThemeShareByLength: byLength((ci) => kept[ci]! >= 2) },
    methods,
    overlap,
    cost: { ms: Math.round(performance.now() - t0), classifyMs, sectionMatrixMB: matrixMB, peakRssMB: round((process.resourceUsage().maxRSS * 1024) / 1e6, 1) },
  };
}
