/**
 * The UMAP adapter (G1e). The behavioural regression test for the documented workaround: start
 * coordinates written after `initializeFit` must actually be where the optimiser starts. If a
 * umap-js upgrade stops honouring them, these tests fail (and at run time `writeStart` falls back
 * to UMAP's own seeded random start).
 */
import { describe, expect, it } from "vitest";
import { exactNeighbours, K_LAYOUT } from "./global-knn";
import { runUmap, seededRandom, UmapTimeoutError, writeStart } from "./umap-adapter";

function clustered(n: number, dims: number, seed: number) {
  const r = seededRandom(seed);
  const centres = Array.from({ length: 4 }, () => Float64Array.from({ length: dims }, () => r() * 2 - 1));
  const m = new Float64Array(n * dims);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let d = 0; d < dims; d++) {
      m[i * dims + d] = centres[i % 4]![d]! + (r() * 2 - 1) * 0.5;
      s += m[i * dims + d]! ** 2;
    }
    for (let d = 0; d < dims; d++) m[i * dims + d]! /= Math.sqrt(s);
  }
  return m;
}

const n = 120;
const vectors = clustered(n, 16, 2);
const nn = exactNeighbours(vectors, n, 16);
/** A start nothing like UMAP's own: every point on a circle of radius 8, in index order. */
const start = Float64Array.from({ length: n * 2 }, (_, k) => (k % 2 === 0 ? 8 * Math.cos((2 * Math.PI * (k >> 1)) / n) : 8 * Math.sin((2 * Math.PI * (k >> 1)) / n)));
const input = { n, k: K_LAYOUT, index: nn.index, similarity: nn.similarity, seed: 1, minDist: 0.5 };
const medianDistance = (y: Float64Array, z: Float64Array) => {
  const d = Array.from({ length: n }, (_, i) => Math.hypot(y[i * 2]! - z[i * 2]!, y[i * 2 + 1]! - z[i * 2 + 1]!)).sort((a, b) => a - b);
  return d[n >> 1]!;
};

describe("the start-layout workaround (umap-js 1.4.0 internals)", () => {
  it("supplied start coordinates are used: after one epoch the layout is still at the start", () => {
    const withStart = runUmap({ ...input, start, nEpochs: 1 });
    const own = runUmap({ ...input, start: null, nEpochs: 1 });
    expect(withStart.init).toBe("start");
    expect(own).toMatchObject({ init: "random", reason: "not-requested" });
    expect(medianDistance(withStart.embedding, start)).toBeLessThan(0.5);
    expect(medianDistance(own.embedding, start)).toBeGreaterThan(3);
  });

  it("and they shape the result of a longer run", () => {
    const a = runUmap({ ...input, start, nEpochs: 30 });
    const b = runUmap({ ...input, start: Float64Array.from(start, (x) => -x), nEpochs: 30 });
    expect(a.init).toBe("start");
    // Mirrored starts give (roughly) mirrored layouts: the start, not the seed, decided where things went.
    expect(medianDistance(a.embedding, Float64Array.from(b.embedding, (x) => -x))).toBeLessThan(medianDistance(a.embedding, b.embedding));
  });

  it("is deterministic: the same input gives the same bytes", () => {
    const a = runUmap({ ...input, start, nEpochs: 50 });
    const b = runUmap({ ...input, start, nEpochs: 50 });
    expect(Buffer.from(a.embedding.buffer).equals(Buffer.from(b.embedding.buffer))).toBe(true);
    const c = runUmap({ ...input, start: null, nEpochs: 50 });
    const d = runUmap({ ...input, start: null, nEpochs: 50 });
    expect(Buffer.from(c.embedding.buffer).equals(Buffer.from(d.embedding.buffer))).toBe(true);
  });

  it("writes nothing when the internals it relies on aren't there", () => {
    const rows = [
      [1, 2],
      [3, 4],
    ];
    const two = Float64Array.from([9, 9, 9, 9]);
    expect(writeStart({ getEmbedding: () => rows }, two, 2)).toBe(false); // no optimisation state
    expect(writeStart({ getEmbedding: () => rows, optimizationState: { headEmbedding: rows.map((r) => [...r]), tailEmbedding: rows } }, two, 2)).toBe(false); // a copy, not the same array
    expect(writeStart({ getEmbedding: () => rows.slice(0, 1), optimizationState: { headEmbedding: rows, tailEmbedding: rows } }, two, 2)).toBe(false); // wrong shape
    expect(
      writeStart(
        {
          getEmbedding: () => {
            throw new Error("gone");
          },
        },
        two,
        2,
      ),
    ).toBe(false);
    expect(rows).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(writeStart({ getEmbedding: () => rows, optimizationState: { headEmbedding: rows, tailEmbedding: rows } }, two, 2)).toBe(true);
    expect(rows).toEqual([
      [9, 9],
      [9, 9],
    ]);
  });

  it("stops past its deadline", () => {
    expect(() => runUmap({ ...input, start, deadline: performance.now() - 1 })).toThrow(UmapTimeoutError);
  });
});
