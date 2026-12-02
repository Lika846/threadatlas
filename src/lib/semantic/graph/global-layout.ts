/**
 * The global graph's 2-d layout (G1e). Pure apart from `umap-adapter.ts`; runs in the graph worker.
 *
 * The approved layout (G1e.0, owner's final decision after the visual review): **UMAP on the
 * precomputed 15 nearest neighbours, PCA start, `minDist` 0.5, fixed seed** (`LAYOUT`). The same
 * input gives the same coordinates, byte for byte. Fallbacks, in order:
 * 1. the start can't be written (`writeStart` refuses: umap-js no longer works as the workaround
 *    relies on): UMAP with its own seeded random start, the supported path (`init: "random"`);
 * 2. UMAP can't or shouldn't run (too few conversations for 15 neighbours each, more than the
 *    resource safeguard `maxUmapRows`, it throws, or it runs past its time budget): the PCA
 *    layout itself. The graph host adds one more case: a graph worker that died while laying
 *    out (for example out of memory) is run again with PCA only.
 *
 * Positions are proximity, not relationships: only the semantic edges are claims.
 * Output: centred on the mean and scaled to a root-mean-square radius of 1 (`normalise`), so the
 * renderer can fit any archive's layout without knowing its method.
 */
import type { Neighbours } from "./global-knn.ts";
import { LAYOUT } from "./global-params.ts";
import { runUmap, seededRandom, UmapTimeoutError } from "./umap-adapter.ts";

const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

/**
 * The first two principal components' scores (`n × 2`), by deterministic power iteration (the
 * G1e.0 spike's `pca2`, unchanged): a seeded start, a fixed number of iterations, and a sign
 * convention (each component's largest loading positive). `explained`: each component's share
 * of the variance.
 */
export function pca2(vectors: Float64Array, n: number, dims: number, iterations: number = LAYOUT.pcaIterations): { scores: Float64Array; explained: [number, number] } {
  const scores = new Float64Array(n * 2);
  if (n === 0 || dims === 0) return { scores, explained: [0, 0] };
  const mean = new Float64Array(dims);
  for (let i = 0; i < n; i++) for (let d = 0; d < dims; d++) mean[d]! += vectors[i * dims + d]! / n;
  const r = seededRandom(LAYOUT.pcaSeed);
  const comps: Float64Array[] = [];
  for (let c = 0; c < 2; c++) {
    let v = Float64Array.from({ length: dims }, () => gauss(r));
    for (let it = 0; it < iterations; it++) {
      const w = new Float64Array(dims);
      for (let i = 0; i < n; i++) {
        let p = 0;
        for (let d = 0; d < dims; d++) p += (vectors[i * dims + d]! - mean[d]!) * v[d]!;
        for (let d = 0; d < dims; d++) w[d]! += p * (vectors[i * dims + d]! - mean[d]!);
      }
      for (const u of comps) {
        let p = 0;
        for (let d = 0; d < dims; d++) p += w[d]! * u[d]!;
        for (let d = 0; d < dims; d++) w[d]! -= p * u[d]!;
      }
      let s = 0;
      for (let d = 0; d < dims; d++) s += w[d]! * w[d]!;
      s = Math.sqrt(s);
      // No variance left in this direction (one or two distinct points): a zero component.
      if (!(s > 0)) {
        v = new Float64Array(dims);
        break;
      }
      for (let d = 0; d < dims; d++) w[d]! /= s;
      v = w;
    }
    let m = 0;
    for (let d = 0; d < dims; d++) if (Math.abs(v[d]!) > Math.abs(v[m]!)) m = d;
    if (v[m]! < 0) for (let d = 0; d < dims; d++) v[d] = -v[d]!;
    comps.push(v);
  }
  let total = 0;
  const explained = new Float64Array(2);
  for (let i = 0; i < n; i++) for (let d = 0; d < dims; d++) total += (vectors[i * dims + d]! - mean[d]!) ** 2;
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 2; c++) {
      let p = 0;
      for (let d = 0; d < dims; d++) p += (vectors[i * dims + d]! - mean[d]!) * comps[c]![d]!;
      scores[i * 2 + c] = p;
      explained[c]! += p * p;
    }
  return { scores, explained: total > 0 ? [explained[0]! / total, explained[1]! / total] : [0, 0] };
}

/** Scaled into [−10, 10], umap-js's own range for its random start (G1e.0's `scaleTo10`). */
export function scaleToStartRange(y: Float64Array): Float64Array {
  let m = 0;
  for (const x of y) m = Math.max(m, Math.abs(x));
  return Float64Array.from(y, (x) => (m > 0 ? (x / m) * 10 : 0));
}

/** Centred on the mean, scaled to a root-mean-square radius of 1 (all zeros stay zeros). */
export function normalise(y: Float64Array): Float64Array {
  const n = y.length / 2;
  if (n === 0) return new Float64Array(0);
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += y[i * 2]! / n;
    my += y[i * 2 + 1]! / n;
  }
  let ss = 0;
  for (let i = 0; i < n; i++) ss += (y[i * 2]! - mx) ** 2 + (y[i * 2 + 1]! - my) ** 2;
  const radius = Math.sqrt(ss / n);
  const out = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    out[i * 2] = radius > 0 ? (y[i * 2]! - mx) / radius : 0;
    out[i * 2 + 1] = radius > 0 ? (y[i * 2 + 1]! - my) / radius : 0;
  }
  return out;
}

/** Why the layout isn't the approved one, or null when it is (UMAP from the PCA start). */
export type LayoutFallback =
  /** UMAP with its own seeded random start: the start couldn't be written. */
  | "start-unsupported"
  /** PCA: fewer conversations than UMAP's 15 neighbours each need. */
  | "too-few"
  /** PCA: more conversations than UMAP's resource safeguard. */
  | "too-many"
  /** PCA: UMAP threw. */
  | "umap-failed"
  /** PCA: UMAP ran past its time budget. */
  | "umap-time"
  /** PCA: the graph worker died while running UMAP (decided by the host). */
  | "umap-worker-failed";

export type LayoutResult = {
  /** `n × 2`, normalised. */
  positions: Float64Array;
  method: "umap" | "pca";
  /** UMAP's start: the PCA layout, or its own seeded random one; null for PCA. */
  init: "pca" | "random" | null;
  fallback: LayoutFallback | null;
  epochs: number | null;
  explained: [number, number];
  pcaMs: number;
  umapMs: number | null;
};

export type LayoutOptions = {
  /** "pca": the PCA layout only, for `reason` (the host's retry after a failed worker). */
  mode: "umap" | "pca";
  reason?: LayoutFallback;
  /** Resource safeguard: above this many conversations, PCA. */
  maxUmapRows: number;
  /** `performance.now()` past which UMAP stops and PCA is used. */
  deadline?: number;
  /** Tests: fewer epochs. */
  nEpochs?: number;
  /** Tests: another UMAP (failures). */
  umap?: typeof runUmap;
  onEpoch?: () => void;
};

/** The layout of `n` centred vectors, from their layout neighbours (`nn`, `LAYOUT.neighbours` each). */
export function computeLayout(vectors: Float64Array, n: number, dims: number, nn: Neighbours, opts: LayoutOptions): LayoutResult {
  let t = performance.now();
  const pca = pca2(vectors, n, dims);
  const pcaMs = performance.now() - t;
  const asPca = (fallback: LayoutFallback | null, umapMs: number | null = null): LayoutResult => ({ positions: normalise(pca.scores), method: "pca", init: null, fallback, epochs: null, explained: pca.explained, pcaMs, umapMs });
  if (opts.mode === "pca") return asPca(opts.reason ?? null);
  if (n < nn.k + 1 || nn.k !== LAYOUT.neighbours) return asPca("too-few");
  if (n > opts.maxUmapRows) return asPca("too-many");
  t = performance.now();
  try {
    const run = (opts.umap ?? runUmap)({
      n,
      k: nn.k,
      index: nn.index,
      similarity: nn.similarity,
      start: scaleToStartRange(pca.scores),
      seed: LAYOUT.seed,
      minDist: LAYOUT.minDist,
      ...(opts.nEpochs ? { nEpochs: opts.nEpochs } : {}),
      ...(opts.deadline !== undefined ? { deadline: opts.deadline } : {}),
      ...(opts.onEpoch ? { onEpoch: opts.onEpoch } : {}),
    });
    for (const x of run.embedding) if (!Number.isFinite(x)) return asPca("umap-failed", performance.now() - t);
    return {
      positions: normalise(run.embedding),
      method: "umap",
      init: run.init === "start" ? "pca" : "random",
      fallback: run.init === "start" ? null : "start-unsupported",
      epochs: run.epochs,
      explained: pca.explained,
      pcaMs,
      umapMs: performance.now() - t,
    };
  } catch (e) {
    return asPca(e instanceof UmapTimeoutError ? "umap-time" : "umap-failed", performance.now() - t);
  }
}
