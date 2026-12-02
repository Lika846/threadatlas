/**
 * The global semantic graph's neighbours and edges (G1e). Pure, no dependencies; runs in the
 * graph worker (`graph-worker.ts`), so it imports only modules Node loads directly.
 *
 * - **Layout neighbours:** every conversation's `K_LAYOUT` most similar conversations, without a
 *   floor, so that every conversation is placed. They feed the layout and are never drawn.
 * - **Semantic edges:** the union of every conversation's related list, exactly as the related
 *   conversations compute it (`nearestConversations` in `similarity.ts`): its top
 *   `RELATED_LIMIT` at similarity ≥ `RELATED_FLOOR`. Undirected and deduplicated, each with the
 *   side(s) whose list found it; reciprocal when both did.
 *
 * **Exactly production's arithmetic.** Similarities are Float64 dot products of the centred
 * vectors summed with one accumulator in dimension order, as `dot` in `similarity.ts`; the same
 * products in the same order, so `dot(a, b)` and `dot(b, a)` are the same number and each pair
 * is computed once. Ties keep the lower index first, as the related list does. A different
 * summation order (for example an unrolled loop) changes the last bits and the order of
 * near-ties: in G1e.0 it changed 178 of 2,953 lists.
 */
import { RELATED_FLOOR, RELATED_LIMIT } from "../related/similarity.ts";
import { LAYOUT } from "./global-params.ts";

/** Layout neighbours per conversation (G1e.0: UMAP on the 15 nearest; never drawn). */
export const K_LAYOUT: number = LAYOUT.neighbours;

/** Each row's `k` nearest, most similar first (ties: lower index); −1 and −∞ where a row has fewer. */
export type Neighbours = { k: number; index: Int32Array; similarity: Float64Array };

/**
 * Every row's `k` most similar other rows of `vectors` (`n × dims`, row-major), exact. Blocked
 * over pairs for the cache; the order in which pairs are visited never changes a result.
 */
export function exactNeighbours(vectors: Float64Array, n: number, dims: number, k = K_LAYOUT, block = 256): Neighbours {
  const index = new Int32Array(n * k).fill(-1);
  const similarity = new Float64Array(n * k).fill(-Infinity);
  if (k === 0) return { k, index, similarity };
  // Candidates reach each row in increasing index order (see the loops), so an equal score
  // never displaces one already kept: ties keep the lower index first.
  const push = (row: number, candidate: number, s: number) => {
    const o = row * k;
    if (!(s > similarity[o + k - 1]!)) return;
    let p = k - 1;
    while (p > 0 && similarity[o + p - 1]! < s) {
      similarity[o + p] = similarity[o + p - 1]!;
      index[o + p] = index[o + p - 1]!;
      p--;
    }
    similarity[o + p] = s;
    index[o + p] = candidate;
  };
  for (let A = 0; A < n; A += block)
    for (let B = A; B < n; B += block) {
      const aEnd = Math.min(A + block, n);
      const bEnd = Math.min(B + block, n);
      for (let a = A; a < aEnd; a++) {
        const oa = a * dims;
        for (let b = B === A ? a + 1 : B; b < bEnd; b++) {
          const ob = b * dims;
          // One accumulator in dimension order, exactly as `dot` in similarity.ts.
          let s = 0;
          for (let d = 0; d < dims; d++) s += vectors[oa + d]! * vectors[ob + d]!;
          push(a, b, s);
          push(b, a, s);
        }
      }
    }
  return { k, index, similarity };
}

/** Which side's related list found an edge. */
export const FROM_A = 1;
export const FROM_B = 2;

/**
 * Semantic edges, `a < b`, ordered by `a` then `b`. `from`: `FROM_A` when `a`'s related list
 * has `b`, `FROM_B` when `b`'s has `a`; both bits set when the relationship is reciprocal.
 */
export type SemanticEdges = { count: number; a: Int32Array; b: Int32Array; similarity: Float64Array; from: Uint8Array };

/** The union of every row's related list (its first `limit` neighbours at ≥ `floor`), with provenance. */
export function semanticEdges(nn: Neighbours, n: number, limit = RELATED_LIMIT, floor = RELATED_FLOOR): SemanticEdges {
  if (limit > nn.k) throw new Error("semanticEdges: the related limit exceeds the neighbours computed");
  const found = new Map<number, { a: number; b: number; s: number; from: number }>();
  for (let i = 0; i < n; i++)
    for (let r = 0; r < limit; r++) {
      const j = nn.index[i * nn.k + r]!;
      const s = nn.similarity[i * nn.k + r]!;
      // Sorted most similar first: the related list is this prefix (nearestConversations).
      if (j < 0 || !(s >= floor)) break;
      const a = Math.min(i, j);
      const b = Math.max(i, j);
      const key = a * n + b;
      const e = found.get(key) ?? { a, b, s, from: 0 };
      e.from |= i === a ? FROM_A : FROM_B;
      found.set(key, e);
    }
  const list = [...found.values()].sort((x, y) => x.a - y.a || x.b - y.b);
  const out: SemanticEdges = { count: list.length, a: new Int32Array(list.length), b: new Int32Array(list.length), similarity: new Float64Array(list.length), from: new Uint8Array(list.length) };
  list.forEach((e, i) => {
    out.a[i] = e.a;
    out.b[i] = e.b;
    out.similarity[i] = e.s;
    out.from[i] = e.from;
  });
  return out;
}
