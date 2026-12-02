/**
 * The global graph's layout (G1e): the approved UMAP with a PCA start, determinism, and every
 * fallback (supported random start; PCA when UMAP can't or shouldn't run).
 */
import { describe, expect, it } from "vitest";
import { exactNeighbours } from "./global-knn";
import { computeLayout, normalise, pca2, scaleToStartRange } from "./global-layout";
import { runUmap, seededRandom, UmapTimeoutError } from "./umap-adapter";

function clustered(n: number, dims: number, seed: number) {
  const r = seededRandom(seed);
  const m = new Float64Array(n * dims);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let d = 0; d < dims; d++) {
      m[i * dims + d] = (d === i % 5 ? 2 : 0) + (r() * 2 - 1) * 0.6;
      s += m[i * dims + d]! ** 2;
    }
    for (let d = 0; d < dims; d++) m[i * dims + d]! /= Math.sqrt(s);
  }
  return m;
}
const bytes = (a: Float64Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

const n = 150;
const dims = 12;
const vectors = clustered(n, dims, 4);
const nn = exactNeighbours(vectors, n, dims);
const base = { mode: "umap" as const, maxUmapRows: 10_000, nEpochs: 40 };

describe("pca2", () => {
  it("is deterministic, with the sign convention, and explains the variance it should", () => {
    const a = pca2(vectors, n, dims);
    expect(bytes(a.scores).equals(bytes(pca2(vectors, n, dims).scores))).toBe(true);
    expect(a.explained[0]).toBeGreaterThan(a.explained[1]);
    expect(a.explained[0] + a.explained[1]).toBeLessThanOrEqual(1 + 1e-9);
  });

  it("handles degenerate archives without NaN", () => {
    expect(pca2(new Float64Array(0), 0, dims).scores).toHaveLength(0);
    const one = pca2(vectors.slice(0, dims), 1, dims);
    expect([...one.scores]).toEqual([0, 0]);
    const same = new Float64Array(3 * dims);
    for (let i = 0; i < 3; i++) same.set(vectors.subarray(0, dims), i * dims);
    // Identical points: only the mean's rounding is left (about 1e-17), never NaN.
    expect([...pca2(same, 3, dims).scores].every((x) => Number.isFinite(x) && Math.abs(x) < 1e-12)).toBe(true);
    const two = pca2(vectors.slice(0, 2 * dims), 2, dims);
    expect([...two.scores].every(Number.isFinite)).toBe(true);
  });
});

describe("normalise and the start range", () => {
  it("centres on the mean with a root-mean-square radius of 1", () => {
    const y = normalise(Float64Array.from([0, 0, 4, 0, 4, 4, 0, 4]));
    expect(y[0]! + y[2]! + y[4]! + y[6]!).toBeCloseTo(0, 12);
    expect(Math.sqrt((y[0]! ** 2 + y[1]! ** 2 + y[2]! ** 2 + y[3]! ** 2 + y[4]! ** 2 + y[5]! ** 2 + y[6]! ** 2 + y[7]! ** 2) / 4)).toBeCloseTo(1, 12);
    expect([...normalise(new Float64Array(4))]).toEqual([0, 0, 0, 0]);
    expect(Math.max(...scaleToStartRange(Float64Array.from([1, -3, 2, 0])).map(Math.abs))).toBe(10);
  });
});

describe("computeLayout", () => {
  it("is UMAP from the PCA start, deterministic", () => {
    const a = computeLayout(vectors, n, dims, nn, base);
    expect(a).toMatchObject({ method: "umap", init: "pca", fallback: null, epochs: 40 });
    expect(bytes(a.positions).equals(bytes(computeLayout(vectors, n, dims, nn, base).positions))).toBe(true);
    expect(a.positions).toHaveLength(n * 2);
  });

  it("falls back to UMAP's own seeded start when the start can't be written", () => {
    const umap: typeof runUmap = (input) => ({ ...runUmap({ ...input, start: null }), init: "random", reason: "unsupported" });
    const a = computeLayout(vectors, n, dims, nn, { ...base, umap });
    expect(a).toMatchObject({ method: "umap", init: "random", fallback: "start-unsupported" });
    expect(bytes(a.positions).equals(bytes(computeLayout(vectors, n, dims, nn, { ...base, umap }).positions))).toBe(true);
  });

  it("falls back to PCA when UMAP can't or shouldn't run", () => {
    const pca = normalise(pca2(vectors, n, dims).scores);
    const expectPca = (r: ReturnType<typeof computeLayout>, fallback: string) => {
      expect(r).toMatchObject({ method: "pca", init: null, fallback });
      expect(bytes(r.positions).equals(bytes(pca))).toBe(true);
    };
    expectPca(computeLayout(vectors, n, dims, nn, { ...base, maxUmapRows: n - 1 }), "too-many");
    expectPca(
      computeLayout(vectors, n, dims, nn, {
        ...base,
        umap: () => {
          throw new Error("synthetic UMAP failure");
        },
      }),
      "umap-failed",
    );
    expectPca(
      computeLayout(vectors, n, dims, nn, {
        ...base,
        umap: () => {
          throw new UmapTimeoutError();
        },
      }),
      "umap-time",
    );
    expectPca(computeLayout(vectors, n, dims, nn, { ...base, deadline: performance.now() - 1 }), "umap-time");
    expectPca(computeLayout(vectors, n, dims, nn, { ...base, umap: (input) => ({ ...runUmap(input), embedding: new Float64Array(n * 2).fill(Number.NaN) }) }), "umap-failed");
    expectPca(computeLayout(vectors, n, dims, nn, { ...base, mode: "pca", reason: "umap-worker-failed" }), "umap-worker-failed");
  });

  it("uses PCA when there are too few conversations for 15 neighbours each", () => {
    const small = vectors.slice(0, 10 * dims);
    const r = computeLayout(small, 10, dims, exactNeighbours(small, 10, dims), base);
    expect(r).toMatchObject({ method: "pca", fallback: "too-few" });
    expect(computeLayout(new Float64Array(0), 0, dims, exactNeighbours(new Float64Array(0), 0, dims), base).positions).toHaveLength(0);
  });
});
