/**
 * D1b: conversation length and the single-vector representation (`docs/spikes/d1-grouping/`).
 * Read-only diagnostics, numbers only. Nothing here segments conversations for the app or gives
 * them more than one place: the windows below exist only inside this measurement.
 *
 * The map places each conversation by **one vector**, the mean of its chunks. A long
 * conversation that moves between subjects gets a mean that lies between them, so it can land in
 * a theme none of its parts belongs to, and it pulls unrelated themes together in the tree.
 * Three measurements test that:
 *
 * 1. **Strata by length** (chunks that make the vector, `LENGTH_BINS`): per stratum, where
 *    conversations sit in each variant (largest two themes, outside themes), their fit
 *    (negative margins, weak fits, similarity to their own theme), and how spread their chunks
 *    are:
 *    - *resultant*: the length of the mean of the conversation's corrected unit chunks. It is 1
 *      when all chunks point the same way and lower when they spread; it also falls with
 *      length by chance;
 *    - *distinctiveness*: how far the conversation vector sits from the archive's average
 *      before it is normalised. A low value means a generic mean near the centre.
 * 2. **Window probe:** the conversation's chunks in reading order, cut into equal contiguous
 *    windows of 5–9 chunks (2 to 64 windows; conversations under 10 chunks aren't probed). Each window is placed, by the same average
 *    similarity as the margin, against the current themes. Per conversation it gives:
 *    - *mostly elsewhere*: fewer than half of the windows prefer the assigned theme;
 *    - *orphaned*: no window prefers the theme the conversation is in, so the mean landed where
 *      none of its parts is;
 *    - *agreement*: the share of windows that prefer the assigned theme;
 *    - *cohesion*: the mean similarity between the conversation's own windows.
 *    - *low cohesion*: cohesion below `LOW_COHESION`. On synthetic composites it separated
 *      mixed from single-subject ones best (AUC 0.96). An earlier "multi-theme" flag (two
 *      themes with a quarter of the windows each) missed the most mixed conversations, whose
 *      windows spread over so many themes that none reached a quarter.
 * 3. **Without the low-cohesion conversations:** the tree rebuilt without them, against the
 *    same number removed at random within the same length strata (a control). If they glue
 *    themes together, removing them gives more, tighter themes than the control does.
 */
import { z } from "zod";
import { quantiles } from "./diagnose.ts";
import { compareGrouping, themeFit, VARIANTS, type Comparison, type Fit, type Placement, type VariantName } from "./grouping.ts";

export const LENGTH_BINS = [
  { key: "1-3", max: 3 },
  { key: "4-10", max: 10 },
  { key: "11-30", max: 30 },
  { key: "31-100", max: 100 },
  { key: "101-300", max: 300 },
  { key: "301+", max: Infinity },
] as const;
export type LengthBin = (typeof LENGTH_BINS)[number]["key"];

/**
 * Window probe sizes: windows of 5–9 chunks (so cohesion means the same at every length), at
 * most `max` windows (longer windows only above 320 chunks).
 */
export const WINDOWS = { minChunks: 5, max: 64 } as const;
/**
 * Window cohesion below this counts as "low": a conversation whose parts are about different
 * things. Exploratory: halfway between the synthetic medians of mixed (0.05) and focused (0.30)
 * composites (`docs/spikes/d1-grouping/results/length.md`), where cohesion separated them best.
 */
export const LOW_COHESION = 0.15;
const CONTROL_REPEATS = 3;

const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;
const dot = (a: Float64Array, b: Float64Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
};
function normalise(v: Float64Array): Float64Array {
  const l = Math.sqrt(dot(v, v));
  if (l > 0) for (let i = 0; i < v.length; i++) v[i]! /= l;
  return v;
}

export function binOf(chunks: number): LengthBin {
  return LENGTH_BINS.find((b) => chunks <= b.max)!.key;
}

/** How many windows a conversation of `chunks` used chunks gets (0 when too short). */
export function windowCount(chunks: number): number {
  const k = Math.min(WINDOWS.max, Math.floor(chunks / WINDOWS.minChunks));
  return k >= 2 ? k : 0;
}

export type Shape = {
  /** Used chunks (the ones that make the vector). */
  length: number;
  /** |mean of the corrected unit chunks|. */
  resultant: number;
  /** Centred, normalised window vectors in reading order (empty when too short). */
  windows: Float64Array[];
};

/**
 * A conversation's shape from its used, language-corrected unit chunk vectors in reading order
 * (`chunk(k)` gives the k-th; called once per chunk, so they needn't be kept). `mean` is the
 * archive's average conversation vector, subtracted as `centre` does.
 */
export function shapeOf(length: number, chunk: (k: number) => Float64Array, mean: Float64Array): Shape {
  const dims = mean.length;
  const total = new Float64Array(dims);
  const k = windowCount(length);
  const sums = Array.from({ length: k }, () => new Float64Array(dims));
  for (let c = 0; c < length; c++) {
    const v = chunk(c);
    for (let d = 0; d < dims; d++) total[d]! += v[d]!;
    if (k > 0) {
      const w = sums[Math.min(k - 1, Math.floor((c * k) / length))]!;
      for (let d = 0; d < dims; d++) w[d]! += v[d]!;
    }
  }
  const resultant = length > 0 ? Math.sqrt(dot(total, total)) / length : 0;
  const windows = sums.map((s) => {
    const u = normalise(s);
    return normalise(Float64Array.from(u, (x, d) => x - mean[d]!));
  });
  return { length, resultant, windows };
}

export type Probe = {
  /** Per conversation; null when not probed (too short, or outside themes). */
  agreement: (number | null)[];
  mostlyElsewhere: boolean[];
  orphaned: boolean[];
  cohesion: (number | null)[];
  /** Per conversation: the theme each window prefers, in reading order (null when not probed). */
  prefer: (number[] | null)[];
};

/** Places each window against the placement's themes (average similarity, without the conversation itself). */
export function windowProbe(p: Placement, centred: readonly Float64Array[], shapes: readonly Shape[]): Probe {
  const n = centred.length;
  const dims = centred[0]?.length ?? 0;
  const sums = Array.from({ length: p.themes }, () => new Float64Array(dims));
  const count = new Float64Array(p.themes);
  p.theme.forEach((t, i) => {
    if (t < 0) return;
    count[t]!++;
    for (let d = 0; d < dims; d++) sums[t]![d]! += centred[i]![d]!;
  });
  const out: Probe = { agreement: Array(n).fill(null), mostlyElsewhere: Array(n).fill(false), orphaned: Array(n).fill(false), cohesion: Array(n).fill(null), prefer: Array(n).fill(null) };
  for (let i = 0; i < n; i++) {
    const own = p.theme[i]!;
    const ws = shapes[i]!.windows;
    if (own < 0 || ws.length < 2) continue;
    const prefer = ws.map((w) => {
      let best = -1;
      let bestScore = -Infinity;
      for (let t = 0; t < p.themes; t++) {
        const s = t === own ? (dot(w, sums[t]!) - dot(w, centred[i]!)) / (count[t]! - 1) : dot(w, sums[t]!) / count[t]!;
        if (s > bestScore) [best, bestScore] = [t, s];
      }
      return best;
    });
    out.prefer[i] = prefer;
    const votes = new Map<number, number>();
    for (const t of prefer) votes.set(t, (votes.get(t) ?? 0) + 1);
    out.agreement[i] = (votes.get(own) ?? 0) / ws.length;
    out.mostlyElsewhere[i] = out.agreement[i]! < 0.5;
    out.orphaned[i] = !votes.has(own);
    let s = 0;
    let pairs = 0;
    for (let a = 0; a < ws.length; a++) for (let b = a + 1; b < ws.length; b++, pairs++) s += dot(ws[a]!, ws[b]!);
    out.cohesion[i] = s / pairs;
  }
  return out;
}

/** Nearest-rank median; 0 for nothing. */
function median(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return round(s[Math.ceil(0.5 * s.length) - 1]!);
}
/** One variant's placement measures for a set of conversations. */
export function placedIn(p: Placement, fit: Fit, of: readonly number[]) {
  const themed = of.filter((i) => p.theme[i]! >= 0);
  const m = of.length || 1;
  const t = themed.length || 1;
  return {
    inLargestTwo: round(of.filter((i) => p.theme[i] === 0 || p.theme[i] === 1).length / m),
    outside: round((of.length - themed.length) / m),
    negativeShare: round(themed.filter((i) => fit.margin[i]! < 0).length / t),
    ownSimilarityP50: median(themed.map((i) => fit.own[i]!).filter(Number.isFinite)),
  };
}

/** The tree without `removed`, summarised by its current and coherent variants. */
export function withoutSome(centred: readonly Float64Array[], removed: ReadonlySet<number>) {
  const keep = centred.filter((_, i) => !removed.has(i));
  const r = compareGrouping(keep).report.variants;
  const pick = (v: (typeof r)["current"]) => ({ themes: v.themes, themeCut: v.themeCut, largestTwoShare: v.largestTwoShare, withinSimilarity: v.withinSimilarity.weightedMean, negativeShare: v.margin.negativeShare, outside: round(v.coverage.alone + v.coverage.smallGroups + v.coverage.unsorted) });
  return { current: pick(r.current), coherent: pick(r.coherent) };
}

/** Deterministic pseudo-random numbers (mulberry32). */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `removed`'s size drawn at random from the other conversations, stratum by stratum. */
export function matchedControl(shapes: readonly Shape[], removed: ReadonlySet<number>, seed: number): Set<number> {
  const rnd = random(seed);
  const out = new Set<number>();
  for (const b of LENGTH_BINS) {
    const need = [...removed].filter((i) => binOf(shapes[i]!.length) === b.key).length;
    const pool = shapes.map((s, i) => i).filter((i) => !removed.has(i) && binOf(shapes[i]!.length) === b.key);
    for (let k = pool.length - 1; k > 0; k--) {
      const j = Math.floor(rnd() * (k + 1));
      [pool[k], pool[j]] = [pool[j]!, pool[k]!];
    }
    pool.slice(0, need).forEach((i) => out.add(i));
  }
  return out;
}

/** The control repeated and averaged (field by field). */
export function controlAverage(centred: readonly Float64Array[], shapes: readonly Shape[], removed: ReadonlySet<number>): ReturnType<typeof withoutSome> {
  const runs = Array.from({ length: CONTROL_REPEATS }, (_, k) => withoutSome(centred, matchedControl(shapes, removed, 7000 + k)));
  const avg = (f: (r: ReturnType<typeof withoutSome>) => Record<string, number>) => {
    const keys = Object.keys(f(runs[0]!));
    return Object.fromEntries(keys.map((key) => [key, round(runs.reduce((s, r) => s + f(r)[key]!, 0) / runs.length)]));
  };
  return { current: avg((r) => r.current) as ReturnType<typeof withoutSome>["current"], coherent: avg((r) => r.coherent) as ReturnType<typeof withoutSome>["coherent"] };
}

const Count = z.number().int().nonnegative();
const Quantiles = z.strictObject({ p10: z.number(), p50: z.number(), p90: z.number(), p99: z.number(), max: z.number() });
const Share = z.number().min(0).max(1);
const Placed = z.strictObject({ inLargestTwo: Share, outside: Share, negativeShare: Share, ownSimilarityP50: z.number() });
const Bin = z.strictObject({
  conversations: Count,
  share: Share,
  representation: z.strictObject({ resultantP50: z.number(), distinctivenessP50: z.number(), nearestNeighbourP50: z.number() }),
  variants: z.strictObject(Object.fromEntries(VARIANTS.map((v) => [v, Placed])) as Record<VariantName, typeof Placed>),
  windows: z.strictObject({ probed: Count, mostlyElsewhereShare: Share, orphanedShare: Share, lowCohesionShare: Share, agreementMean: Share, cohesion: Quantiles }),
});
const Summary = z.strictObject({ themes: Count, themeCut: z.number(), largestTwoShare: Share, withinSimilarity: z.number(), negativeShare: Share, outside: Share });
const Summaries = z.strictObject({ current: Summary, coherent: Summary });

/** The length and single-vector sections: numbers and fixed keys only. */
export const LengthReport = z.strictObject({
  lengths: z.strictObject(Object.fromEntries(LENGTH_BINS.map((b) => [b.key, Bin])) as Record<LengthBin, typeof Bin>),
  singleVector: z.strictObject({
    probed: Count,
    mostlyElsewhere: Count,
    orphaned: Count,
    lowCohesion: Count,
    /** Shares in the current variant's two largest themes. */
    inLargestTwo: z.strictObject({ lowCohesion: Share, mostlyElsewhere: Share, orphaned: Share, otherProbed: Share, all: Share }),
    negativeShare: z.strictObject({ lowCohesion: Share, mostlyElsewhere: Share, otherProbed: Share }),
    withoutLowCohesion: z.strictObject({ removed: Count, full: Summaries, reduced: Summaries, control: Summaries }).nullable(),
  }),
});
export type LengthReport = z.infer<typeof LengthReport>;

/**
 * The length strata and single-vector sections for a comparison. `vectors`: the conversation
 * vectors before centring; `mean`: what was subtracted from them; `shapes` from `shapeOf`.
 */
export function lengthReport(cmp: Comparison, vectors: readonly Float64Array[], centred: readonly Float64Array[], shapes: readonly Shape[], mean: Float64Array): LengthReport {
  const n = centred.length;
  const { S, placements } = cmp;
  const fits = placements.map((p) => themeFit(S, p.theme, p.themes));
  const nearest = Array.from({ length: n }, (_, i) => {
    let best = -Infinity;
    for (let j = 0; j < n; j++) if (j !== i) best = Math.max(best, S[i * n + j]!);
    return best;
  });
  const distinct = vectors.map((v) => Math.sqrt(v.reduce((s, x, d) => s + (x - mean[d]!) ** 2, 0)));
  const current = placements[0]!;
  const probe = windowProbe(current, centred, shapes);
  const probed = (i: number) => probe.agreement[i] !== null;
  const lengths = Object.fromEntries(
    LENGTH_BINS.map((b) => {
      const of = shapes.flatMap((s, i) => (binOf(s.length) === b.key ? [i] : []));
      const pr = of.filter(probed);
      return [
        b.key,
        {
          conversations: of.length,
          share: round(of.length / (n || 1)),
          representation: { resultantP50: median(of.map((i) => shapes[i]!.resultant)), distinctivenessP50: median(of.map((i) => distinct[i]!)), nearestNeighbourP50: median(of.map((i) => nearest[i]!)) },
          variants: Object.fromEntries(placements.map((p, k) => [p.name, placedIn(p, fits[k]!, of)])),
          windows: {
            probed: pr.length,
            mostlyElsewhereShare: round(pr.filter((i) => probe.mostlyElsewhere[i]).length / (pr.length || 1)),
            orphanedShare: round(pr.filter((i) => probe.orphaned[i]).length / (pr.length || 1)),
            lowCohesionShare: round(pr.filter((i) => probe.cohesion[i]! < LOW_COHESION).length / (pr.length || 1)),
            agreementMean: round(pr.reduce((s, i) => s + probe.agreement[i]!, 0) / (pr.length || 1)),
            cohesion: quantiles(pr.map((i) => probe.cohesion[i]!)),
          },
        },
      ];
    }),
  ) as LengthReport["lengths"];
  const all = Array.from({ length: n }, (_, i) => i);
  const pr = all.filter(probed);
  const elsewhere = pr.filter((i) => probe.mostlyElsewhere[i]);
  const orphaned = pr.filter((i) => probe.orphaned[i]);
  const low = pr.filter((i) => probe.cohesion[i]! < LOW_COHESION);
  const rest = pr.filter((i) => probe.cohesion[i]! >= LOW_COHESION && !probe.mostlyElsewhere[i]);
  const inTwo = (of: readonly number[]) => round(of.filter((i) => current.theme[i] === 0 || current.theme[i] === 1).length / (of.length || 1));
  const neg = (of: readonly number[]) => round(of.filter((i) => fits[0]!.margin[i]! < 0).length / (of.length || 1));
  const v = cmp.report.variants;
  const pick = (x: (typeof v)["current"]) => ({ themes: x.themes, themeCut: x.themeCut, largestTwoShare: x.largestTwoShare, withinSimilarity: x.withinSimilarity.weightedMean, negativeShare: x.margin.negativeShare, outside: round(x.coverage.alone + x.coverage.smallGroups + x.coverage.unsorted) });
  const removed = new Set(low);
  return {
    lengths,
    singleVector: {
      probed: pr.length,
      mostlyElsewhere: elsewhere.length,
      orphaned: orphaned.length,
      lowCohesion: low.length,
      inLargestTwo: { lowCohesion: inTwo(low), mostlyElsewhere: inTwo(elsewhere), orphaned: inTwo(orphaned), otherProbed: inTwo(rest), all: inTwo(all) },
      negativeShare: { lowCohesion: neg(low), mostlyElsewhere: neg(elsewhere), otherProbed: neg(rest) },
      withoutLowCohesion:
        low.length > 0 && n - low.length >= 3
          ? { removed: low.length, full: { current: pick(v.current), coherent: pick(v.coherent) }, reduced: withoutSome(centred, removed), control: controlAverage(centred, shapes, removed) }
          : null,
    },
  };
}
