/**
 * Chunk votes: optional extra secondary associations (ADR 0003 decision 5, D3c in
 * `docs/spikes/d3c-associations/`). Experimental, off by default. Pure, no dependencies.
 *
 * D2's sections, tree and associations stay as they are; votes only **add** secondary
 * associations to themes that already exist. Each used chunk, placed in the section space
 * (centred with the sections' mean, normalised), votes for its most similar theme centroid. A
 * theme with at least `share` of the conversation's chunks (and `MIN_VOTES` chunks) that the
 * conversation isn't already associated with is proposed.
 */
import type { Association } from "./group.ts";
import { dot, normalise } from "./vec.ts";

/** The share of a conversation's chunks behind a vote, frozen in D3c (`frozen.json`, `chunks`). */
export const CHUNK_VOTE_SHARE = 0.2;
/** Smallest number of chunks behind a chunk-level proposal. */
export const MIN_VOTES = 2;

/** A cheap exact key of a vector (for distinct vectors, as `centre` counts them). */
function keyOf(v: Float64Array): string {
  const b = new Uint32Array(v.buffer, v.byteOffset, v.length * 2);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < b.length; i++) {
    h1 = Math.imul(h1 ^ b[i]!, 0x01000193);
    h2 = Math.imul(h2 ^ b[i]!, 0x5bd1e995);
  }
  return `${h1 >>> 0}:${h2 >>> 0}`;
}

/** The mean `centre` subtracts: the average of the distinct (uncentred) section vectors. */
export function centringMean(vectors: readonly Float64Array[]): Float64Array {
  const distinct = new Map<string, Float64Array>();
  for (const v of vectors) distinct.set(keyOf(v), v);
  const mean = new Float64Array(vectors[0]?.length ?? 0);
  for (const v of distinct.values()) for (let d = 0; d < mean.length; d++) mean[d]! += v[d]! / distinct.size;
  return mean;
}

/** A weighted mean of unit chunk vectors, placed in the section space (centred, normalised). Null without weight. */
export function partVector(chunks: readonly Float64Array[], weights: readonly number[], mean: Float64Array): Float64Array | null {
  const total = weights.reduce((a, w) => a + w, 0);
  if (chunks.length === 0 || total <= 0) return null;
  const v = new Float64Array(chunks[0]!.length);
  chunks.forEach((c, i) => {
    const w = weights[i]!;
    if (w > 0) for (let d = 0; d < v.length; d++) v[d]! += w * c[d]!;
  });
  normalise(v);
  for (let d = 0; d < v.length; d++) v[d]! -= mean[d]!;
  return normalise(v);
}

/** Per theme: the normalised sum of its sections' centred vectors. */
export function themeCentroids(centred: readonly Float64Array[], theme: Int32Array, themes: number): Float64Array[] {
  const dims = centred[0]?.length ?? 0;
  const c = Array.from({ length: themes }, () => new Float64Array(dims));
  theme.forEach((t, s) => {
    if (t < 0) return;
    for (let d = 0; d < dims; d++) c[t]![d]! += centred[s]![d]!;
  });
  return c.map(normalise);
}

/** Similarity to every theme centroid. */
export function similarities(v: Float64Array, centroids: readonly Float64Array[]): Float64Array {
  return Float64Array.from(centroids, (c) => dot(v, c));
}

export function argmax(xs: Float64Array): number {
  let best = -1;
  for (let i = 0; i < xs.length; i++) if (best < 0 || xs[i]! > xs[best]!) best = i;
  return best;
}

/** Proposed themes with a score (the mean similarity of the votes), best first. */
export type Proposal = { cluster: number; score: number };

/**
 * Themes the chunk votes propose for one conversation, besides those it already keeps.
 * `chunks`: its used, corrected unit chunk vectors. Nothing without a kept association or themes.
 */
export function chunkVotes(chunks: readonly Float64Array[], kept: readonly Association[], centroids: readonly Float64Array[], mean: Float64Array, share: number = CHUNK_VOTE_SHARE): Proposal[] {
  if (kept.length === 0 || centroids.length === 0) return [];
  return tallyVotes(votesOf(chunks, centroids, mean), kept, share);
}

/** Each chunk's vote: its most similar theme and that similarity, in input order. */
export type ChunkVote = { theme: number; sim: number };

/** The vote of every chunk (`chunkVotes`' first step; the map also uses it to find the chunks behind a proposal). */
export function votesOf(chunks: readonly Float64Array[], centroids: readonly Float64Array[], mean: Float64Array): ChunkVote[] {
  return chunks.map((c) => {
    const sim = similarities(partVector([c], [1], mean)!, centroids);
    const t = argmax(sim);
    return { theme: t, sim: sim[t]! };
  });
}

/** Proposals from the chunks' votes (`chunkVotes`' second step). */
export function tallyVotes(votes: readonly ChunkVote[], kept: readonly Association[], share: number = CHUNK_VOTE_SHARE): Proposal[] {
  if (kept.length === 0) return [];
  const have = new Set(kept.map((a) => a.cluster));
  const tally = new Map<number, { n: number; score: number }>();
  for (const { theme: t, sim } of votes) {
    const v = tally.get(t) ?? { n: 0, score: 0 };
    tally.set(t, { n: v.n + 1, score: v.score + sim });
  }
  const out: Proposal[] = [];
  for (const [t, v] of tally) if (!have.has(t) && v.n >= MIN_VOTES && v.n / (votes.length || 1) >= share) out.push({ cluster: t, score: v.score / v.n });
  return out.sort((a, b) => b.score - a.score || a.cluster - b.cluster);
}
