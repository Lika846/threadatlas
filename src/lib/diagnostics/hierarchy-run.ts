/**
 * The D3d run on a database (`npm run diagnose:hierarchy`): D2's sections, section tree and
 * topics, unchanged, cut into themes four ways (`hierarchy-variants.ts`, frozen parameters): D2,
 * the theme-count control, the adaptive cut and topic-first. Read-only (use `openReadOnly`); the
 * report is numbers only. No message text is read.
 *
 * Without labels this cannot say whether a theme is right. It reports the shape of each
 * hierarchy (theme sizes, sections and conversations left without a theme, fit), how it differs
 * from D2 (agreement, D2 themes split or merged, D2 topics split across themes) and what D3c's
 * frozen chunk votes would add on top of it.
 */
import { z } from "zod";
import type { DbClient } from "../db/client";
import { chunkVector, correctChunk, correctedVectors } from "../semantic/conversation-vectors.ts";
import { CODE_INDEX_CONFIG } from "../semantic/index/config.ts";
import { currentVectors } from "../semantic/search/vector-cache.ts";
import { averageLinkage } from "../semantic/topics/hierarchy.ts";
import { centringMean, FROZEN_PARAMS, propose, themeCentroids, type SectionInput } from "./associations.ts";
import { DiagnoseError, MAP_LIMIT, quantiles } from "./diagnose.ts";
import { round } from "./grouping.ts";
import { associate, BUDGET, cutFor, FROZEN_HIERARCHY, HIERARCHIES, minSizeFor, type HierarchyName, type ThemeCut } from "./hierarchy-variants.ts";
import { sectionsOf, type RunOptions } from "./sections-run.ts";
import { groupSections, SECTION_DEFAULTS, type SectionOptions } from "./sections.ts";

const Count = z.number().int().nonnegative();
const Share = z.number().min(0).max(1);
const Quantiles = z.strictObject({ p10: z.number(), p50: z.number(), p90: z.number(), p99: z.number(), max: z.number() });
const Hierarchy = z.strictObject({
  themes: Count,
  /** Theme sizes as shares of all sections: the largest, the two largest, the median theme; the smallest in sections. */
  largestShare: Share,
  topTwoShare: Share,
  medianShare: Share,
  smallestSections: Count,
  /** Sections in no theme; conversations with no theme. */
  unassignedSectionShare: Share,
  noThemeConversationShare: Share,
  /** Conversations with two or more kept themes; kept themes per conversation. */
  multiThemeShare: Share,
  associationsPerConversation: Quantiles,
  /** Mean similarity of a themed section to the rest of its theme (weighted by chunks), and themed sections with a negative margin. */
  cohesion: z.number(),
  negativeMarginShare: Share,
  /** Adjusted Rand index with D2's themes over all sections (unassigned sections each on their own). */
  agreementWithD2: z.number(),
  /** D2 themes whose sections are spread over two or more of these themes (each with at least 20% of them); these themes made from two or more D2 themes. */
  d2ThemesSplit: Count,
  themesMergingD2: Count,
  /** D2 topics (two or more sections) whose sections fall in two or more themes. */
  topicsSplitShare: Share,
  /** D3c's frozen chunk votes on these themes: conversations given an added secondary, added per conversation, share of additions to the two themes receiving most. */
  chunkVotes: z.strictObject({ gainedShare: Share, addedPerConversation: z.number(), topTwoThemesShare: Share }),
  ms: z.number(),
});

/** The whole output: numbers and fixed keys only. */
export const HierarchyReport = z.strictObject({
  version: z.literal(1),
  options: z.strictObject({ minChunks: Count, minTurns: Count, block: Count, minDepth: z.number(), minSecondaryWeight: Share }),
  params: z.strictObject({ maxThemes: Count, adaptiveMinShare: Share, adaptiveShed: z.enum(["noise", "keep"]), topicMinShare: Share, topicAttachQuantile: Share, chunkVotes: z.number() }),
  conversations: Count,
  sections: Count,
  topics: Count,
  topicCut: z.number(),
  themeCut: z.number(),
  /** The smallest counted side of a split, in sections, for the adaptive cut and topic-first. */
  minSize: z.strictObject({ adaptive: Count, topic: Count }),
  singleSectionShare: Share,
  hierarchies: z.strictObject({ d2: Hierarchy, count: Hierarchy, adaptive: Hierarchy, topic: Hierarchy }),
  cost: z.strictObject({ ms: z.number(), sectionMatrixMB: z.number(), peakRssMB: z.number() }),
});
export type HierarchyReport = z.infer<typeof HierarchyReport>;

/** Adjusted Rand index of two labellings (negative labels: each item on its own). */
export function adjustedRand(a: Int32Array, b: Int32Array): number {
  const n = a.length;
  if (n < 2) return 1;
  const key = (x: Int32Array, i: number) => (x[i]! >= 0 ? x[i]! : -1 - i);
  const pairs = (m: Map<string | number, number>) => [...m.values()].reduce((s, c) => s + (c * (c - 1)) / 2, 0);
  const ca = new Map<number, number>();
  const cb = new Map<number, number>();
  const cab = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const [x, y] = [key(a, i), key(b, i)];
    ca.set(x, (ca.get(x) ?? 0) + 1);
    cb.set(y, (cb.get(y) ?? 0) + 1);
    cab.set(`${x}|${y}`, (cab.get(`${x}|${y}`) ?? 0) + 1);
  }
  const index = pairs(cab);
  const [sa, sb] = [pairs(ca), pairs(cb)];
  const total = (n * (n - 1)) / 2;
  const expected = (sa * sb) / total;
  const max = (sa + sb) / 2;
  return max === expected ? 1 : (index - expected) / (max - expected);
}

/** D2 groups spread over two or more groups of the other cut (each holding at least `share` of it). */
function spread(from: Int32Array, k: number, to: Int32Array, share = 0.2): number {
  let count = 0;
  for (let t = 0; t < k; t++) {
    const per = new Map<number, number>();
    let total = 0;
    from.forEach((x, s) => {
      if (x !== t) return;
      total++;
      if (to[s]! >= 0) per.set(to[s]!, (per.get(to[s]!) ?? 0) + 1);
    });
    if ([...per.values()].filter((c) => c >= share * total).length >= 2) count++;
  }
  return count;
}

/** The D3d report for the database behind `db`. */
export async function runHierarchy(db: DbClient, opts: RunOptions = {}): Promise<HierarchyReport> {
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
  // D2's tree, the second tree and the similarity matrix (the first and last are each S × S × 4 bytes).
  const matrixMB = round((3 * 4 * S * S) / 1e6, 1);
  const note = `for the section tree's S × S matrices alone; the whole process needs considerably more`;
  if (S > (opts.limit ?? MAP_LIMIT) && !opts.full) {
    opts.warn?.(`Stopping: ${S} sections would need about ${matrixMB} MB ${note}. Rerun with --full to compute it anyway.`);
    throw new DiagnoseError("TOO_LARGE");
  }
  if (S > (opts.limit ?? MAP_LIMIT)) opts.warn?.(`Grouping ${S} sections: about ${matrixMB} MB ${note}.`);
  const g = groupSections(run.sections, run.owner, n, options);
  const merges = averageLinkage(g.centred);
  const chunks = run.sections.map((s) => s.chunks);

  // Chunk-vote inputs (vectors only).
  const mean = centringMean(run.sections.map((s) => s.vector));
  const chunk = (i: number) => correctChunk(chunkVector(cache, i), cv.means.get(cv.chunkLang[i]!)!);
  const inputs: SectionInput[][] = Array.from({ length: n }, () => []);
  const sectionCount = new Array<number>(n).fill(0);
  let s0 = 0;
  run.layouts.forEach((l, ci) => {
    let pos = 0;
    while (s0 < S && run.owner[s0] === ci) {
      const sec = run.sections[s0]!;
      const ids = l.used.slice(pos, pos + sec.chunks);
      inputs[ci]!.push({ centred: g.centred[s0]!, chunks: ids.map(chunk), user: l.usedUser.slice(pos, pos + sec.chunks), prose: ids.map(() => 1) });
      pos += sec.chunks;
      s0++;
    }
    sectionCount[ci] = inputs[ci]!.length;
  });

  const describe = (name: HierarchyName): z.infer<typeof Hierarchy> => {
    const t1 = performance.now();
    const cut: ThemeCut = cutFor(name, { ...g, merges });
    const { associations, margin, own } = associate(cut, g.centred, chunks, run.owner, n, options.minSecondaryWeight);
    const ms = performance.now() - t1;
    const sizes = new Array<number>(cut.themes).fill(0);
    cut.theme.forEach((t) => t >= 0 && sizes[t]!++);
    sizes.sort((a, b) => b - a);
    const themed = Array.from({ length: S }, (_, s) => s).filter((s) => cut.theme[s]! >= 0);
    const weight = themed.reduce((a, s) => a + chunks[s]!, 0) || 1;
    const kept = associations.map((a) => a.filter((x) => x.kept).length);
    // Chunk votes on these themes.
    const added: number[] = new Array<number>(n).fill(0);
    const perTheme = new Map<number, number>();
    if (cut.themes > 0) {
      const centroids = themeCentroids(g.centred, cut.theme, cut.themes);
      associations.forEach((a, ci) => {
        for (const p of propose("chunks", inputs[ci]!, a, centroids, mean, FROZEN_PARAMS.chunks)) {
          added[ci]!++;
          perTheme.set(p.cluster, (perTheme.get(p.cluster) ?? 0) + 1);
        }
      });
    }
    const totalAdded = added.reduce((a, b) => a + b, 0);
    // D2 topics split across themes.
    const topicThemes = Array.from({ length: g.topics }, () => new Set<number>());
    g.topic.forEach((t, s) => t >= 0 && topicThemes[t]!.add(cut.theme[s]!));
    return {
      themes: cut.themes,
      largestShare: round((sizes[0] ?? 0) / S),
      topTwoShare: round(((sizes[0] ?? 0) + (sizes[1] ?? 0)) / S),
      medianShare: round((sizes[Math.floor((sizes.length - 1) / 2)] ?? 0) / S),
      smallestSections: sizes.at(-1) ?? 0,
      unassignedSectionShare: round((S - themed.length) / S),
      noThemeConversationShare: round(associations.filter((a) => a.length === 0).length / n),
      multiThemeShare: round(kept.filter((k) => k >= 2).length / n),
      associationsPerConversation: quantiles(kept),
      cohesion: round(themed.reduce((a, s) => a + chunks[s]! * (Number.isFinite(own[s]!) ? own[s]! : 0), 0) / weight),
      negativeMarginShare: round(themed.filter((s) => margin[s]! < 0).length / (themed.length || 1)),
      agreementWithD2: round(adjustedRand(g.theme, cut.theme)),
      d2ThemesSplit: spread(g.theme, g.themes, cut.theme),
      themesMergingD2: spread(cut.theme, cut.themes, g.theme),
      topicsSplitShare: round(topicThemes.filter((x) => x.size >= 2).length / (g.topics || 1)),
      chunkVotes: { gainedShare: round(added.filter((x) => x > 0).length / n), addedPerConversation: round(totalAdded / n), topTwoThemesShare: round([...perTheme.values()].sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0) / (totalAdded || 1)) },
      ms: Math.round(ms),
    };
  };
  const hierarchies = Object.fromEntries(HIERARCHIES.map((h) => [h, describe(h)])) as HierarchyReport["hierarchies"];
  return {
    version: 1,
    options,
    params: { maxThemes: BUDGET.maxThemes, adaptiveMinShare: FROZEN_HIERARCHY.adaptive.minShare, adaptiveShed: FROZEN_HIERARCHY.adaptive.shed, topicMinShare: FROZEN_HIERARCHY.topic.minShare, topicAttachQuantile: FROZEN_HIERARCHY.topic.attachQuantile, chunkVotes: FROZEN_PARAMS.chunks },
    conversations: n,
    sections: S,
    topics: g.topics,
    topicCut: g.topicCut,
    themeCut: g.themeCut,
    minSize: { adaptive: minSizeFor(S, FROZEN_HIERARCHY.adaptive.minShare), topic: minSizeFor(S, FROZEN_HIERARCHY.topic.minShare) },
    singleSectionShare: round(sectionCount.filter((k) => k === 1).length / n),
    hierarchies,
    cost: { ms: Math.round(performance.now() - t0), sectionMatrixMB: matrixMB, peakRssMB: round((process.resourceUsage().maxRSS * 1024) / 1e6, 1) },
  };
}
