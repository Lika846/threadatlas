/**
 * D1 grouping comparison (`npm run diagnose:grouping`, `docs/spikes/d1-grouping/`): read-only,
 * numbers only. Cuts the map's own tree (the production vectors, average linkage and topic cut)
 * into themes four ways and measures each, without changing the production grouping:
 *
 * - **current:** the production rule (`chooseThemeCut`): the finest cut leaving at most 15 groups
 *   of two or more.
 * - **max20 / max30:** the same rule with at most 20 or 30 groups.
 * - **coherent:** two changes together, as one alternative:
 *   1. only groups of at least `coherentMinSize(n)` (3, or 1.5% of the archive if larger) count
 *      towards the 15, so pairs and small groups don't use up the cap; groups below that size
 *      are left outside the themes ("small");
 *   2. a member whose average similarity to another theme is higher than to its own (negative
 *      margin) leaves its theme ("unsorted"). One pass; the tree is unchanged.
 *
 * Every variant is a cut of the same tree at or below the current cut, so its themes are pieces
 * of the current themes; the report follows how the two largest current themes split.
 *
 * **Measures** (similarity = dot product of the centred unit vectors the tree is built from):
 * - coverage: in topics, loose, in small groups, alone, unsorted;
 * - theme sizes: shares of the archive, largest first;
 * - within-theme similarity: the mean over a theme's pairs, per theme and size-weighted, next to
 *   the mean over all pairs (what a random group of any size would score);
 * - margin: average similarity to the own theme (without itself) minus the highest average
 *   similarity to another theme; the share of negative margins;
 * - weak fit: a member whose average similarity to its own theme is below the 90th percentile of
 *   random pairs (the same sample as D0's `similarity.randomPairs`).
 *
 * The thresholds are exploratory, not acceptance gates. The output is validated against a strict
 * schema of numbers and fixed keys, as D0's is. The database run is `grouping-run.ts`.
 */
import { z } from "zod";
import { averageLinkage, chooseTopicCut, cutTree, type Merge } from "../semantic/topics/hierarchy.ts";
import { chooseThemeCut, THEME_CUT } from "../semantic/topics/themes.ts";
import { DiagnoseError, quantiles } from "./diagnose.ts";

export const VARIANTS = ["current", "max20", "max30", "coherent"] as const;
export type VariantName = (typeof VARIANTS)[number];

/** Where a conversation sits in a variant: a theme, or outside for one of these reasons. */
export const OUTSIDE = { alone: -1, small: -2, unsorted: -3 } as const;

const PAIR_SAMPLE = 20_000;
const PAIR_SEED = 20261123;

export const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

/** Smallest group that counts as a theme in the coherent variant: 3, or 1.5% of the archive. */
export function coherentMinSize(n: number): number {
  return Math.max(3, Math.ceil(0.015 * n));
}

function sizes(assignment: ArrayLike<number>): Map<number, number> {
  const count = new Map<number, number>();
  for (let i = 0; i < assignment.length; i++) count.set(assignment[i]!, (count.get(assignment[i]!) ?? 0) + 1);
  return count;
}

/**
 * The finest t in [max(topicCut, 0.8), 1.2] leaving at most `maxThemes` groups of `minSize` or
 * more. With 15 and 2 it is the production rule (`chooseThemeCut`).
 */
export function themeCutWith(n: number, merges: readonly Merge[], topicCut: number, maxThemes: number, minSize = 2): number {
  const from = Math.max(Math.round(topicCut * 100), Math.round(THEME_CUT.from * 100));
  const to = Math.round(THEME_CUT.to * 100);
  for (let i = from; i <= to; i++) {
    const t = i / 100;
    let groups = 0;
    for (const c of sizes(cutTree(n, merges, t)).values()) if (c >= minSize) groups++;
    if (groups <= maxThemes) return t;
  }
  return THEME_CUT.to;
}

/** Pairwise similarities (dot products) of unit vectors, n × n. */
export function similarityMatrix(vectors: readonly Float64Array[]): Float32Array {
  const n = vectors.length;
  const S = new Float32Array(n * n);
  for (let i = 0; i < n; i++) {
    S[i * n + i] = 1;
    const a = vectors[i]!;
    for (let j = i + 1; j < n; j++) {
      const b = vectors[j]!;
      let s = 0;
      for (let d = 0; d < a.length; d++) s += a[d]! * b[d]!;
      S[i * n + j] = s;
      S[j * n + i] = s;
    }
  }
  return S;
}

/** Theme numbers 0… by size (largest first, then first member), others kept as they are (negative). */
function renumber(theme: Int32Array): { theme: Int32Array; k: number } {
  const members = new Map<number, number[]>();
  theme.forEach((t, i) => {
    if (t < 0) return;
    let m = members.get(t);
    if (!m) members.set(t, (m = []));
    m.push(i);
  });
  const order = [...members.values()].sort((a, b) => b.length - a.length || a[0]! - b[0]!);
  const out = Int32Array.from(theme, (t) => (t < 0 ? t : -999));
  order.forEach((m, k) => m.forEach((i) => (out[i] = k)));
  return { theme: out, k: order.length };
}

/** Themes from a cut: groups of `minSize` or more; smaller groups are "small", single ones "alone". */
function themesAt(n: number, merges: readonly Merge[], t: number, minSize: number): { theme: Int32Array; k: number } {
  const cut = cutTree(n, merges, t);
  const count = sizes(cut);
  return renumber(Int32Array.from(cut, (g) => (count.get(g)! >= minSize ? g : count.get(g)! >= 2 ? OUTSIDE.small : OUTSIDE.alone)));
}

export type Fit = {
  /** Average similarity to the rest of the own theme (NaN outside themes). */
  own: Float64Array;
  /** Own minus the highest average similarity to another theme (+Infinity with one theme; NaN outside). */
  margin: Float64Array;
};

/** Each themed member's fit to its own theme against the best other theme. O(n²). */
export function themeFit(S: Float32Array, theme: Int32Array, k: number): Fit {
  const n = theme.length;
  const count = new Float64Array(k);
  for (const t of theme) if (t >= 0) count[t]!++;
  const own = new Float64Array(n).fill(NaN);
  const margin = new Float64Array(n).fill(NaN);
  const sums = new Float64Array(k);
  for (let i = 0; i < n; i++) {
    const ti = theme[i]!;
    if (ti < 0) continue;
    sums.fill(0);
    for (let j = 0, row = i * n; j < n; j++) if (j !== i && theme[j]! >= 0) sums[theme[j]!]! += S[row + j]!;
    const a = count[ti]! > 1 ? sums[ti]! / (count[ti]! - 1) : NaN;
    let b = -Infinity;
    for (let t = 0; t < k; t++) if (t !== ti && count[t]! > 0) b = Math.max(b, sums[t]! / count[t]!);
    own[i] = a;
    margin[i] = a - b;
  }
  return { own, margin };
}

export type Placement = {
  name: VariantName;
  themeCut: number;
  minThemeSize: number;
  /** Theme number per conversation (0 = largest), or an `OUTSIDE` code. */
  theme: Int32Array;
  themes: number;
};

/** The four variants' placements on one tree. */
export function placements(n: number, merges: readonly Merge[], topicCut: number, S: Float32Array): Placement[] {
  const capped = (name: VariantName, maxThemes: number): Placement => {
    const themeCut = themeCutWith(n, merges, topicCut, maxThemes);
    const { theme, k } = themesAt(n, merges, themeCut, 2);
    return { name, themeCut, minThemeSize: 2, theme, themes: k };
  };
  const minSize = coherentMinSize(n);
  const themeCut = themeCutWith(n, merges, topicCut, THEME_CUT.maxThemes, minSize);
  const first = themesAt(n, merges, themeCut, minSize);
  const { margin } = themeFit(S, first.theme, first.k);
  const kept = Int32Array.from(first.theme, (t, i) => (t >= 0 && margin[i]! < 0 ? OUTSIDE.unsorted : t));
  // A theme left with a single member: that member is unsorted too.
  const left = sizes(kept);
  kept.forEach((t, i) => t >= 0 && left.get(t)! < 2 && (kept[i] = OUTSIDE.unsorted));
  const coherent = renumber(kept);
  return [capped("current", THEME_CUT.maxThemes), capped("max20", 20), capped("max30", 30), { name: "coherent", themeCut, minThemeSize: minSize, theme: coherent.theme, themes: coherent.k }];
}

const Count = z.number().int().nonnegative();
const Share = z.number().min(0).max(1);
const Quantiles = z.strictObject({ p10: z.number(), p50: z.number(), p90: z.number(), p99: z.number(), max: z.number() });
const Variant = z.strictObject({
  themeCut: z.number(),
  minThemeSize: Count,
  themes: Count,
  topics: Count,
  themeSizeShares: z.array(Share),
  largestTwoShare: Share,
  coverage: z.strictObject({ inTopics: Share, loose: Share, smallGroups: Share, alone: Share, unsorted: Share }),
  withinSimilarity: z.strictObject({ weightedMean: z.number(), perTheme: z.array(z.number()) }),
  margin: z.strictObject({ negative: Count, negativeShare: Share, negativeSharePerTheme: z.array(Share), quantiles: Quantiles }),
  weakFitShare: Share,
});
const Split = z.strictObject({
  pieces: Count,
  pieceShares: z.array(Share),
  outsideShare: Share,
  withinSimilarity: z.number(),
  negativeShare: Share,
  forced: z.strictObject({ count: Count, outside: Share, fits: Share, stillNegative: Share }),
});
const variantRecord = <T extends z.ZodType>(t: T) => z.strictObject(Object.fromEntries(VARIANTS.map((v) => [v, t])) as Record<VariantName, T>);

/** The whole output: numbers and fixed keys only. */
export const GroupingReport = z.strictObject({
  version: z.literal(1),
  conversations: Count,
  topicCut: z.number(),
  similarity: z.strictObject({ allPairsMean: z.number(), randomPairP90: z.number() }),
  variants: variantRecord(Variant),
  /** The current variant's two largest themes, and what each variant makes of them. */
  largestThemes: z.array(z.strictObject({ share: Share, variants: variantRecord(Split) })).max(2),
  cost: z.strictObject({ ms: z.number(), similarityMatrixMB: z.number(), peakRssMB: z.number() }),
});
export type GroupingReport = z.infer<typeof GroupingReport>;

/** Deterministic pseudo-random numbers (mulberry32): D0's random-pair sample. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The 90th percentile of D0's random-pair sample, and the exact mean over all pairs. */
export function pairBaseline(S: Float32Array, n: number): { allPairsMean: number; randomPairP90: number } {
  const rnd = random(PAIR_SEED);
  const pairs: number[] = [];
  for (let k = 0; n > 1 && k < PAIR_SAMPLE; k++) {
    const i = Math.floor(rnd() * n);
    const j = (i + 1 + Math.floor(rnd() * (n - 1))) % n;
    pairs.push(S[i * n + j]!);
  }
  let sum = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) sum += S[i * n + j]!;
  return { allPairsMean: n > 1 ? sum / ((n * (n - 1)) / 2) : 0, randomPairP90: quantiles(pairs).p90 };
}

/** Measures of one placement. `topicOf`: the topic cut's group per conversation. */
export function measure(p: Placement, S: Float32Array, topicOf: readonly number[], randomPairP90: number): z.infer<typeof Variant> {
  const n = p.theme.length;
  const { own, margin } = themeFit(S, p.theme, p.themes);
  const themed: number[] = [];
  p.theme.forEach((t, i) => t >= 0 && themed.push(i));
  const members = Array.from({ length: p.themes }, () => [] as number[]);
  for (const i of themed) members[p.theme[i]!]!.push(i);
  // Topics: groups of the topic cut with two or more members still in a theme.
  const topicCount = sizes(themed.map((i) => topicOf[i]!));
  const inTopic = themed.filter((i) => topicCount.get(topicOf[i]!)! >= 2).length;
  const share = (x: number) => round(x / (n || 1));
  const outside = (code: number) => share(p.theme.filter((t) => t === code).length);
  const meanOf = (is: readonly number[], f: (i: number) => number) => (is.length ? is.reduce((s, i) => s + f(i), 0) / is.length : 0);
  const negative = themed.filter((i) => margin[i]! < 0);
  const shares = members.map((m) => share(m.length));
  return {
    themeCut: p.themeCut,
    minThemeSize: p.minThemeSize,
    themes: p.themes,
    topics: [...topicCount.values()].filter((c) => c >= 2).length,
    themeSizeShares: shares,
    largestTwoShare: round((shares[0] ?? 0) + (shares[1] ?? 0)),
    coverage: { inTopics: share(inTopic), loose: share(themed.length - inTopic), smallGroups: outside(OUTSIDE.small), alone: outside(OUTSIDE.alone), unsorted: outside(OUTSIDE.unsorted) },
    // The mean of each member's average to the rest is the mean over the theme's pairs.
    withinSimilarity: { weightedMean: round(meanOf(themed, (i) => own[i]!)), perTheme: members.map((m) => round(meanOf(m, (i) => own[i]!))) },
    margin: {
      negative: negative.length,
      negativeShare: round(negative.length / (themed.length || 1)),
      negativeSharePerTheme: members.map((m) => round(m.filter((i) => margin[i]! < 0).length / (m.length || 1))),
      quantiles: quantiles(themed.map((i) => margin[i]!).filter(Number.isFinite)),
    },
    weakFitShare: round(themed.filter((i) => own[i]! < randomPairP90).length / (themed.length || 1)),
  };
}

/** What a variant makes of one current theme (its members `of`; `baseMargin` from the current variant). */
export function split(of: readonly number[], p: Placement, fit: Fit, baseMargin: Float64Array): z.infer<typeof Split> {
  const pieces = new Map<number, number[]>();
  for (const i of of) {
    const t = p.theme[i]!;
    if (t < 0) continue;
    let m = pieces.get(t);
    if (!m) pieces.set(t, (m = []));
    m.push(i);
  }
  const inside = [...pieces.values()].flat();
  const m = of.length || 1;
  const forced = of.filter((i) => baseMargin[i]! < 0);
  const f = forced.length || 1;
  return {
    pieces: pieces.size,
    pieceShares: [...pieces.values()].map((x) => round(x.length / m)).sort((a, b) => b - a),
    outsideShare: round((of.length - inside.length) / m),
    withinSimilarity: round(inside.length ? inside.reduce((s, i) => s + fit.own[i]!, 0) / inside.length : 0),
    negativeShare: round(inside.filter((i) => fit.margin[i]! < 0).length / (inside.length || 1)),
    forced: {
      count: forced.length,
      outside: round(forced.filter((i) => p.theme[i]! < 0).length / f),
      fits: round(forced.filter((i) => p.theme[i]! >= 0 && fit.margin[i]! >= 0).length / f),
      stillNegative: round(forced.filter((i) => p.theme[i]! >= 0 && fit.margin[i]! < 0).length / f),
    },
  };
}

export type Comparison = { report: Omit<GroupingReport, "cost">; placements: Placement[]; topicOf: number[]; S: Float32Array };

/** The comparison for centred unit vectors in a stable order (the map's own order). */
export function compareGrouping(centred: readonly Float64Array[], merges: readonly Merge[] = averageLinkage(centred)): Comparison {
  const n = centred.length;
  if (n < 3) throw new DiagnoseError("TOO_FEW");
  const topicCut = chooseTopicCut(n, merges);
  const topicOf = cutTree(n, merges, topicCut);
  const S = similarityMatrix(centred);
  const baseline = pairBaseline(S, n);
  const ps = placements(n, merges, topicCut, S);
  const current = ps[0]!;
  if (current.themeCut !== chooseThemeCut(n, merges, topicCut)) throw new Error("the current variant differs from the production theme cut");
  const fits = ps.map((p) => themeFit(S, p.theme, p.themes));
  const variants = Object.fromEntries(ps.map((p) => [p.name, measure(p, S, topicOf, baseline.randomPairP90)])) as GroupingReport["variants"];
  const largestThemes = [0, 1]
    .filter((t) => t < current.themes)
    .map((t) => {
      const of: number[] = [];
      current.theme.forEach((x, i) => x === t && of.push(i));
      return { share: round(of.length / n), variants: Object.fromEntries(ps.map((p, k) => [p.name, split(of, p, fits[k]!, fits[0]!.margin)])) as GroupingReport["largestThemes"][number]["variants"] };
    });
  return {
    report: { version: 1, conversations: n, topicCut, similarity: { allPairsMean: round(baseline.allPairsMean), randomPairP90: baseline.randomPairP90 }, variants, largestThemes },
    placements: ps,
    topicOf,
    S,
  };
}
