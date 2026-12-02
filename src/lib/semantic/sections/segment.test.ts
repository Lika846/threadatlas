import { describe, expect, it } from "vitest";
import { gapScores, segment, SECTION_DEFAULTS, type Turn } from "./segment";
import { dot, normalise } from "./vec";

/** D2's gap scores before D4.1c.1, verbatim: the reference the faster version must equal bit for bit. */
function referenceGapScores(chunks: readonly Float64Array[], block: number): Float64Array {
  const m = chunks.length;
  if (m < 2) return new Float64Array(0);
  const dims = chunks[0]!.length;
  const prefix = Array.from({ length: m + 1 }, () => new Float64Array(dims));
  for (let i = 0; i < m; i++) for (let d = 0; d < dims; d++) prefix[i + 1]![d] = prefix[i]![d]! + chunks[i]![d]!;
  const sum = (a: number, b: number) => normalise(Float64Array.from(prefix[b]!, (x, d) => x - prefix[a]![d]!));
  return Float64Array.from({ length: m - 1 }, (_, k) => {
    const p = k + 1;
    return dot(sum(Math.max(0, p - block), p), sum(p, Math.min(m, p + block)));
  });
}

let x = 11;
const r = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) - 0.5;
const unit = (dims: number) => normalise(Float64Array.from({ length: dims }, r));
/** Chunks drifting between a few subjects, with exact repeats and a zero vector, like real turns. */
function chunks(m: number, dims: number): Float64Array[] {
  const subjects = [unit(dims), unit(dims), unit(dims)];
  return Array.from({ length: m }, (_, i) => {
    if (i % 17 === 5) return new Float64Array(dims);
    const s = subjects[Math.floor(i / 9) % 3]!;
    return i % 7 === 3 ? s : normalise(s.map((c) => c + 0.4 * r()));
  });
}
const bits = (a: Float64Array) => Array.from(new BigUint64Array(a.buffer, a.byteOffset, a.length), String);

describe("gapScores (D4.1c.1)", () => {
  it("equals D2's earlier code bit for bit, for every length, block and dimension tried", () => {
    for (const dims of [1, 7, 384])
      for (const m of [0, 1, 2, 3, 9, 16, 17, 40, 151])
        for (const block of [1, 2, 8, 20]) {
          const c = chunks(m, dims);
          expect(bits(gapScores(c, block))).toEqual(bits(referenceGapScores(c, block)));
        }
  });

  it("segments drifting turns into several sections, deterministically, from scores equal to the reference", () => {
    const c = chunks(120, 384);
    const turns: Turn[] = Array.from({ length: 40 }, (_, t) => ({ vectors: c.slice(3 * t, 3 * t + 3) }));
    const s = segment(turns, SECTION_DEFAULTS);
    expect(s.sections.length).toBeGreaterThan(1);
    expect(segment(turns, SECTION_DEFAULTS)).toEqual(s);
    expect(bits(gapScores(c, SECTION_DEFAULTS.block))).toEqual(bits(referenceGapScores(c, SECTION_DEFAULTS.block)));
  });
});
