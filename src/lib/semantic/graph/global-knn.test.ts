/**
 * The global graph's neighbours and edges (G1e) against the related list's own rule
 * (`nearestConversations`): same members, same order, same similarities bit for bit, including
 * exact ties (duplicate conversations) and near-ties, whatever the blocking.
 */
import { describe, expect, it } from "vitest";
import { nearestConversations, RELATED_FLOOR, RELATED_LIMIT } from "../related/similarity";
import { exactNeighbours, FROM_A, FROM_B, K_LAYOUT, semanticEdges } from "./global-knn";
import { seededRandom } from "./umap-adapter";

/** Unit vectors in `groups` clusters, with exact duplicates and near-duplicates mixed in. */
function archive(n: number, dims: number, groups: number, seed: number): Float64Array[] {
  const r = seededRandom(seed);
  const centres = Array.from({ length: groups }, () => Float64Array.from({ length: dims }, () => r() * 2 - 1));
  const out: Float64Array[] = [];
  for (let i = 0; i < n; i++) {
    let v: Float64Array;
    if (i > 10 && i % 17 === 0) v = Float64Array.from(out[i - 7]!); // an exact duplicate: exact ties
    else if (i > 10 && i % 23 === 0) v = Float64Array.from(out[i - 3]!, (x, d) => (d === 0 ? x + 1e-13 : x)); // a near-tie
    else {
      const c = centres[i % groups]!;
      v = Float64Array.from(c, (x) => x + (r() * 2 - 1) * 0.9);
    }
    let s = 0;
    for (const x of v) s += x * x;
    out.push(v.map((x) => x / Math.sqrt(s)));
  }
  return out;
}
const pack = (vs: readonly Float64Array[]) => {
  const dims = vs[0]!.length;
  const m = new Float64Array(vs.length * dims);
  vs.forEach((v, i) => m.set(v, i * dims));
  return m;
};

describe("exact neighbours", () => {
  const vs = archive(400, 24, 9, 3);
  const n = vs.length;
  const dims = vs[0]!.length;
  const nn = exactNeighbours(pack(vs), n, dims);

  it("each related list is the prefix of the neighbours at or above the floor, exactly", () => {
    let ties = 0;
    for (let i = 0; i < n; i++) {
      const want = nearestConversations(vs, i);
      const got: { index: number; similarity: number }[] = [];
      for (let r = 0; r < RELATED_LIMIT; r++) {
        const s = nn.similarity[i * K_LAYOUT + r]!;
        if (s < RELATED_FLOOR) break;
        got.push({ index: nn.index[i * K_LAYOUT + r]!, similarity: s });
      }
      expect(got).toEqual(want); // toEqual on numbers is exact (Object.is for these)
      for (let r = 1; r < K_LAYOUT; r++) if (nn.similarity[i * K_LAYOUT + r] === nn.similarity[i * K_LAYOUT + r - 1]) ties++;
    }
    expect(ties).toBeGreaterThan(0); // the archive does exercise exact ties
  });

  it("the full 15 are the 15 most similar, ties to the lower index", () => {
    for (const i of [0, 17, 34, 46, 399]) {
      const want = nearestConversations(vs, i, K_LAYOUT, -Infinity);
      expect([...nn.index.subarray(i * K_LAYOUT, (i + 1) * K_LAYOUT)]).toEqual(want.map((x) => x.index));
      expect([...nn.similarity.subarray(i * K_LAYOUT, (i + 1) * K_LAYOUT)]).toEqual(want.map((x) => x.similarity));
    }
  });

  it("doesn't depend on the blocking", () => {
    for (const block of [1, 7, 64, 1000]) {
      const other = exactNeighbours(pack(vs), n, dims, K_LAYOUT, block);
      expect(Buffer.from(other.index.buffer).equals(Buffer.from(nn.index.buffer))).toBe(true);
      expect(Buffer.from(other.similarity.buffer).equals(Buffer.from(nn.similarity.buffer))).toBe(true);
    }
  });

  it("marks missing neighbours in a small archive", () => {
    const small = archive(4, 8, 2, 5);
    const s = exactNeighbours(pack(small), 4, 8);
    expect([...s.index.subarray(0, K_LAYOUT)].filter((j) => j >= 0)).toHaveLength(3);
    expect(s.index[3]).toBe(-1);
    expect(exactNeighbours(new Float64Array(0), 0, 8).index).toHaveLength(0);
  });
});

describe("semantic edges", () => {
  const vs = archive(300, 24, 7, 11);
  const n = vs.length;
  const nn = exactNeighbours(pack(vs), n, vs[0]!.length);
  const edges = semanticEdges(nn, n);

  it("are the union of every related list, with which side found each, sorted, once per pair", () => {
    const directed = new Map<string, number>();
    for (let i = 0; i < n; i++) for (const x of nearestConversations(vs, i)) directed.set(`${i}>${x.index}`, x.similarity);
    let reciprocal = 0;
    const seen = new Set<string>();
    for (let e = 0; e < edges.count; e++) {
      const a = edges.a[e]!;
      const b = edges.b[e]!;
      expect(a).toBeLessThan(b);
      if (e > 0) expect(edges.a[e - 1]! < a || (edges.a[e - 1] === a && edges.b[e - 1]! < b)).toBe(true);
      seen.add(`${a}-${b}`);
      const ab = directed.get(`${a}>${b}`);
      const ba = directed.get(`${b}>${a}`);
      expect((edges.from[e]! & FROM_A) !== 0).toBe(ab !== undefined);
      expect((edges.from[e]! & FROM_B) !== 0).toBe(ba !== undefined);
      expect(edges.similarity[e]).toBe(ab ?? ba);
      if (ab !== undefined && ba !== undefined) {
        expect(ab).toBe(ba); // the same products in the same order
        reciprocal++;
      }
    }
    const pairs = new Set([...directed.keys()].map((k) => k.split(">").map(Number)).map(([i, j]) => `${Math.min(i!, j!)}-${Math.max(i!, j!)}`));
    expect(seen).toEqual(pairs);
    expect(reciprocal).toBeGreaterThan(0);
    expect(reciprocal).toBeLessThan(edges.count); // top-k isn't symmetric
  });

  it("refuses a related limit beyond the neighbours computed", () => {
    expect(() => semanticEdges(exactNeighbours(pack(vs), n, vs[0]!.length, 3), n)).toThrow();
  });
});
