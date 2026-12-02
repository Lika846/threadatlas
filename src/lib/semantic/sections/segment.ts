/**
 * Sections: a conversation cut into topical stretches at turn boundaries (ADR 0003, D2 in
 * `docs/spikes/d2-sections/`). Pure, no dependencies.
 *
 * 1. **Turns** (`turns.ts`): the visible path in reading order, a new turn at each user message.
 *    A turn's chunks are the ones that make the map's vector (language-corrected unit vectors).
 * 2. **Sections** (a similarity dip, TextTiling-style, on the existing chunk vectors):
 *    - at every chunk position, the similarity of the mean of the `block` chunks before and the
 *      `block` chunks after;
 *    - a candidate boundary is a turn start; its *depth* is how far that similarity sits below
 *      the highest points reached climbing left and right;
 *    - candidates are accepted deepest first, if their depth is at least `minDepth` and every
 *      section keeps at least `minChunks` chunks and `minTurns` turns. Counting turns too keeps
 *      one very long message from making a section on its own.
 *
 * Short conversations stay one section. The same turns and options always give the same
 * sections (ties are broken by turn order).
 */
import { dot, normalise } from "./vec.ts";

export type SectionOptions = {
  /** Smallest section, in used chunks. */
  minChunks: number;
  /** Smallest section, in turns. */
  minTurns: number;
  /** Chunks on each side of a position when comparing before and after. */
  block: number;
  /** Smallest accepted depth of a similarity dip. */
  minDepth: number;
  /** Smallest share of a conversation's chunks behind a secondary association. */
  minSecondaryWeight: number;
};
export const SECTION_DEFAULTS: SectionOptions = { minChunks: 10, minTurns: 2, block: 8, minDepth: 0.1, minSecondaryWeight: 0 };

/** One turn: its used, corrected unit chunk vectors in reading order. */
export type Turn = { vectors: readonly Float64Array[] };

export type Section = {
  firstTurn: number;
  /** Inclusive. */
  lastTurn: number;
  chunks: number;
  turns: number;
  /** Normalised mean of its chunks (not centred). */
  vector: Float64Array;
  /** Position (in the conversation's used chunks) of the chunk closest to the section's mean. */
  typicalChunk: number;
};

/** Similarity of the `block` chunks before position p and the `block` from p, for p = 1…m−1 (index p−1). */
//
// D4.1c.1: the same arithmetic, in the same order, as D2's version (prefix sums, window sums as
// differences of prefix sums, `normalise`, `dot`), so the scores are bit-identical
// (`segment.test.ts` compares them with the earlier code). It keeps the prefix sums in one flat
// array and reuses two window buffers instead of allocating three arrays per position through
// per-element callbacks, which took most of segmentation's time.
export function gapScores(chunks: readonly Float64Array[], block: number): Float64Array {
  const m = chunks.length;
  if (m < 2) return new Float64Array(0);
  const dims = chunks[0]!.length;
  const prefix = new Float64Array((m + 1) * dims);
  for (let i = 0; i < m; i++) {
    const c = chunks[i]!;
    for (let d = 0, from = i * dims, to = from + dims; d < dims; d++) prefix[to + d] = prefix[from + d]! + c[d]!;
  }
  const before = new Float64Array(dims);
  const after = new Float64Array(dims);
  const windowSum = (a: number, b: number, into: Float64Array) => {
    for (let d = 0, oa = a * dims, ob = b * dims; d < dims; d++) into[d] = prefix[ob + d]! - prefix[oa + d]!;
    return normalise(into);
  };
  const scores = new Float64Array(m - 1);
  for (let k = 0; k < m - 1; k++) {
    const p = k + 1;
    scores[k] = dot(windowSum(Math.max(0, p - block), p, before), windowSum(p, Math.min(m, p + block), after));
  }
  return scores;
}

/** Depth of the dip at score index k: the climb's peak on each side minus the score, summed. */
export function depthAt(scores: Float64Array, k: number): number {
  let l = k;
  while (l > 0 && scores[l - 1]! >= scores[l]!) l--;
  let r = k;
  while (r < scores.length - 1 && scores[r + 1]! >= scores[r]!) r++;
  return scores[l]! - scores[k]! + (scores[r]! - scores[k]!);
}

export type Segmentation = { sections: Section[]; candidateDepths: number[]; acceptedDepths: number[] };

/** Contiguous sections of one conversation, aligned to turns. */
export function segment(turns: readonly Turn[], opts: SectionOptions = SECTION_DEFAULTS): Segmentation {
  const chunks = turns.flatMap((t) => t.vectors);
  const start: number[] = [];
  let pos = 0;
  for (const t of turns) {
    start.push(pos);
    pos += t.vectors.length;
  }
  const m = chunks.length;
  const scores = gapScores(chunks, opts.block);
  // Candidates: turn starts strictly inside the chunk sequence, one per position (the earliest turn).
  const candidates: { turn: number; depth: number }[] = [];
  for (let j = 1; j < turns.length; j++) {
    const p = start[j]!;
    if (p <= 0 || p >= m || start[j - 1] === p) continue;
    candidates.push({ turn: j, depth: depthAt(scores, p - 1) });
  }
  const chunksBetween = (a: number, b: number) => (b < turns.length ? start[b]! : m) - start[a]!;
  const accepted: number[] = [];
  const acceptedDepths: number[] = [];
  for (const c of [...candidates].sort((a, b) => b.depth - a.depth || a.turn - b.turn)) {
    if (c.depth < opts.minDepth) break;
    const before = Math.max(0, ...accepted.filter((t) => t < c.turn));
    const after = Math.min(turns.length, ...accepted.filter((t) => t > c.turn));
    if (c.turn - before < opts.minTurns || after - c.turn < opts.minTurns) continue;
    if (chunksBetween(before, c.turn) < opts.minChunks || chunksBetween(c.turn, after) < opts.minChunks) continue;
    accepted.push(c.turn);
    acceptedDepths.push(c.depth);
  }
  const bounds = [0, ...accepted.sort((a, b) => a - b), turns.length];
  const sections: Section[] = [];
  for (let s = 0; s + 1 < bounds.length; s++) {
    const [a, b] = [bounds[s]!, bounds[s + 1]!];
    const from = start[a]!;
    const to = b < turns.length ? start[b]! : m;
    const dims = chunks[0]?.length ?? 0;
    const vector = new Float64Array(dims);
    for (let i = from; i < to; i++) for (let d = 0; d < dims; d++) vector[d]! += chunks[i]![d]!;
    normalise(vector);
    let typicalChunk = from;
    for (let i = from, best = -Infinity; i < to; i++) {
      const s2 = dot(chunks[i]!, vector);
      if (s2 > best) [best, typicalChunk] = [s2, i];
    }
    sections.push({ firstTurn: a, lastTurn: b - 1, chunks: to - from, turns: b - a, vector, typicalChunk });
  }
  return { sections, candidateDepths: candidates.map((c) => c.depth), acceptedDepths };
}
