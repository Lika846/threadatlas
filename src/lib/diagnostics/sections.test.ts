import { describe, expect, it } from "vitest";
import { depthAt, groupSections, segment, SECTION_DEFAULTS, type Turn } from "./sections";

const axis = (k: number, dims = 8) => Float64Array.from({ length: dims }, (_, d) => (d === k ? 1 : 0));
/** `turns` turns of `per` chunks each on subject k. */
const turnsOn = (k: number, turns: number, per = 3): Turn[] => Array.from({ length: turns }, () => ({ vectors: Array.from({ length: per }, () => axis(k)) }));

describe("segment", () => {
  it("splits two subjects at the turn where the subject changes", () => {
    const seg = segment([...turnsOn(0, 5), ...turnsOn(1, 5)]);
    expect(seg.sections.map((s) => [s.firstTurn, s.lastTurn, s.chunks, s.turns])).toEqual([
      [0, 4, 15, 5],
      [5, 9, 15, 5],
    ]);
    expect(seg.sections[0]!.vector[0]).toBeCloseTo(1, 6);
    expect(seg.acceptedDepths[0]).toBeGreaterThan(1);
  });

  it("keeps a focused conversation whole, and a digression under the minimum inside its section", () => {
    expect(segment(turnsOn(0, 10)).sections).toHaveLength(1);
    const withAside = segment([...turnsOn(0, 4), ...turnsOn(1, 1), ...turnsOn(0, 4)]);
    expect(withAside.sections.every((s) => s.chunks >= SECTION_DEFAULTS.minChunks)).toBe(true);
  });

  it("counts turns too: one very long message can't be a section by itself", () => {
    const longMessage: Turn = { vectors: Array.from({ length: 30 }, () => axis(1)) };
    const seg = segment([...turnsOn(0, 5), longMessage]);
    expect(seg.sections.every((s) => s.turns >= 2)).toBe(true);
    expect(seg.sections.at(-1)!.firstTurn).toBeLessThan(5);
    expect(segment([...turnsOn(0, 5), longMessage], { ...SECTION_DEFAULTS, minTurns: 1 }).sections.at(-1)).toMatchObject({ firstTurn: 5, turns: 1, chunks: 30 });
  });

  it("depth: the climb to the peak on each side, minus the dip", () => {
    expect(depthAt(Float64Array.from([0.9, 0.5, 0.2, 0.6, 0.8]), 2)).toBeCloseTo(0.7 + 0.6, 6);
    expect(depthAt(Float64Array.from([0.9, 0.5, 0.2, 0.6, 0.8]), 0)).toBeCloseTo(0, 6);
  });
});

describe("groupSections", () => {
  // Three subjects, four conversations each; conversation 12 has a section on subject 0 (24 chunks) and one on subject 2 (6 chunks).
  const sections = [0, 1, 2].flatMap((k) => Array.from({ length: 4 }, (_, i) => ({ firstTurn: 0, lastTurn: 0, chunks: 10, turns: 2, vector: Float64Array.from(axis(k), (x, d) => x + 0.05 * Math.sin(i + d)), typicalChunk: 0 })));
  const owner = sections.map((_, i) => i);
  sections.push({ firstTurn: 0, lastTurn: 4, chunks: 24, turns: 5, vector: axis(0), typicalChunk: 0 }, { firstTurn: 5, lastTurn: 7, chunks: 6, turns: 3, vector: axis(2), typicalChunk: 0 });
  owner.push(12, 12);

  it("a conversation is associated with the themes of its sections, weighted by chunks", () => {
    const g = groupSections(sections, owner, 13);
    const a = g.themeAssociations[12]!;
    expect(a).toHaveLength(2);
    expect(a[0]).toMatchObject({ primary: true, kept: true, weight: 0.8 });
    expect(a[1]).toMatchObject({ primary: false, kept: true, weight: 0.2 });
    expect(g.themeAssociations[0]).toHaveLength(1);
  });

  it("a secondary association below the weight floor is rejected, not removed", () => {
    const a = groupSections(sections, owner, 13, { minSecondaryWeight: 0.3 }).themeAssociations[12]!;
    expect(a.map((x) => x.kept)).toEqual([true, false]);
  });
});
