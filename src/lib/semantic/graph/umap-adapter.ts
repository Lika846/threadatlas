/**
 * UMAP for the global graph's layout (G1e), behind one small adapter. The only module that
 * imports `umap-js` (pinned to exactly 1.4.0 in package.json). Runs in the graph worker.
 *
 * - **Input:** the precomputed layout neighbours (`global-knn.ts`): per conversation itself plus
 *   its `K_LAYOUT` nearest, at the Euclidean distance of unit vectors, √(2 − 2·similarity).
 *   With a precomputed kNN, umap-js reads only the number of rows from its input, so no vectors
 *   are passed (verified in its source, G1e.0).
 * - **Deterministic:** umap-js draws every random number from the `random` it is given; a seeded
 *   generator makes the result the same for the same input (byte-identical in G1e.0).
 * - **The start layout (the documented workaround).** umap-js 1.4.0 has no option for an initial
 *   embedding: `initializeFit` fills one with random values. `getEmbedding()` returns the same
 *   array the optimiser holds (`optimizationState.headEmbedding` and `tailEmbedding`), so writing
 *   the start into its rows after `initializeFit` makes the optimiser start from it. That is
 *   undocumented, internal behaviour (accepted by the owner with safeguards, G1e.0):
 *   - it is checked before every use (`writeStart`): the arrays must be the same object and of
 *     the expected shape, and the written values must read back;
 *   - when the check fails, nothing is written and UMAP keeps its own seeded random start, the
 *     supported path (`init: "random"`, with the reason);
 *   - a behavioural regression test (`umap-adapter.test.ts`) checks that supplied coordinates
 *     are actually used, so a umap-js upgrade that breaks this fails the tests.
 * - **Time budget:** epochs run one at a time; past `deadline` the run stops with
 *   `UmapTimeoutError` (the caller falls back to PCA).
 */
import { UMAP } from "umap-js";

export class UmapTimeoutError extends Error {
  constructor() {
    super("UMAP ran past its time budget");
    this.name = "UmapTimeoutError";
  }
}

/** mulberry32: a small seeded generator in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type UmapInput = {
  n: number;
  /** Per row, `k` neighbours (no −1 entries) and their similarities, most similar first. */
  k: number;
  index: Int32Array;
  similarity: Float64Array;
  /** Start coordinates (`n × 2`), or null for umap-js's own seeded random start. */
  start: Float64Array | null;
  seed: number;
  minDist: number;
  /** Default: umap-js's own by size (500 epochs up to 2,500 rows, 400 to 5,000, 300 to 7,500, then 200). */
  nEpochs?: number;
  /** `performance.now()` past which the run stops with `UmapTimeoutError`. */
  deadline?: number;
  /** Called every few epochs (memory sampling in the worker). */
  onEpoch?: () => void;
};

export type StartOutcome = { init: "start" } | { init: "random"; reason: "not-requested" | "unsupported" };
export type UmapOutput = { embedding: Float64Array; epochs: number } & StartOutcome;

/** What the workaround needs of a umap-js instance, after `initializeFit`. */
type Internals = { getEmbedding(): unknown; optimizationState?: { headEmbedding?: unknown; tailEmbedding?: unknown } };

/**
 * Writes `start` into the embedding the optimiser will move, if this umap-js still works the
 * way the workaround relies on; otherwise writes nothing and returns false.
 */
export function writeStart(umap: Internals, start: Float64Array, n: number): boolean {
  let embedding: unknown;
  try {
    embedding = umap.getEmbedding();
  } catch {
    return false;
  }
  const state = umap.optimizationState;
  if (!Array.isArray(embedding) || embedding.length !== n || !state || state.headEmbedding !== embedding || state.tailEmbedding !== embedding) return false;
  const rows = embedding as unknown[];
  if (!rows.every((r) => Array.isArray(r) && r.length === 2)) return false;
  for (let i = 0; i < n; i++) {
    const r = rows[i] as number[];
    r[0] = start[i * 2]!;
    r[1] = start[i * 2 + 1]!;
  }
  const back = umap.getEmbedding() as number[][];
  return n === 0 || (back[0]![0] === start[0] && back[n - 1]![1] === start[n * 2 - 1]);
}

/** Runs UMAP on precomputed neighbours. Throws `UmapTimeoutError` past the deadline, or what umap-js throws. */
export function runUmap(input: UmapInput): UmapOutput {
  const { n, k, index, similarity } = input;
  const knnIndices: number[][] = [];
  const knnDistances: number[][] = [];
  for (let i = 0; i < n; i++) {
    const ix = [i];
    const dist = [0];
    for (let r = 0; r < k; r++) {
      ix.push(index[i * k + r]!);
      dist.push(Math.sqrt(Math.max(0, 2 - 2 * similarity[i * k + r]!)));
    }
    knnIndices.push(ix);
    knnDistances.push(dist);
  }
  const umap = new UMAP({ nComponents: 2, nNeighbors: k + 1, minDist: input.minDist, random: seededRandom(input.seed), ...(input.nEpochs ? { nEpochs: input.nEpochs } : {}) });
  umap.setPrecomputedKNN(knnIndices, knnDistances);
  const epochs = umap.initializeFit(Array.from({ length: n }, () => [0]));
  let outcome: StartOutcome = { init: "random", reason: "not-requested" };
  if (input.start) outcome = writeStart(umap as unknown as Internals, input.start, n) ? { init: "start" } : { init: "random", reason: "unsupported" };
  for (let e = 0; e < epochs; e++) {
    umap.step();
    if (e % 10 === 9) {
      input.onEpoch?.();
      if (input.deadline !== undefined && performance.now() > input.deadline) throw new UmapTimeoutError();
    }
  }
  const out = umap.getEmbedding();
  const embedding = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    embedding[i * 2] = out[i]![0]!;
    embedding[i * 2 + 1] = out[i]![1]!;
  }
  return { embedding, epochs, ...outcome };
}
