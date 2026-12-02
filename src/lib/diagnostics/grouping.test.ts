import { describe, expect, it } from "vitest";
import { centre } from "../semantic/conversation-vectors";
import { averageLinkage, chooseTopicCut, cutTree } from "../semantic/topics/hierarchy";
import { chooseThemeCut } from "../semantic/topics/themes";
import { coherentMinSize, compareGrouping, GroupingReport, OUTSIDE, similarityMatrix, themeCutWith, themeFit, VARIANTS } from "./grouping";

/** Deterministic clustered unit vectors: `groups` sizes around random centres, with noise. */
function clustered(groups: readonly number[], seed: number, noise = 0.6, dims = 24): Float64Array[] {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5;
  };
  const unit = (v: Float64Array) => {
    const l = Math.hypot(...v);
    return v.map((x) => x / l);
  };
  const out: Float64Array[] = [];
  for (const size of groups) {
    const c = unit(Float64Array.from({ length: dims }, rnd));
    for (let i = 0; i < size; i++) out.push(unit(Float64Array.from(c, (x) => x + noise * rnd())));
  }
  return centre(out);
}

describe("themeCutWith", () => {
  it("with at most 15 groups of two or more, it is the production theme cut", () => {
    for (const seed of [1, 2, 3, 4]) {
      const v = clustered([12, 9, 9, 7, 6, 5, 5, 4, 4, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1], seed, 0.9);
      const merges = averageLinkage(v);
      const topicCut = chooseTopicCut(v.length, merges);
      expect(themeCutWith(v.length, merges, topicCut, 15)).toBe(chooseThemeCut(v.length, merges, topicCut));
    }
  });

  it("allows a finer cut with a higher cap, or when small groups don't count", () => {
    const v = clustered([12, 9, 9, 7, 6, 5, 5, 4, 4, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1], 5, 0.9);
    const merges = averageLinkage(v);
    const topicCut = chooseTopicCut(v.length, merges);
    const current = themeCutWith(v.length, merges, topicCut, 15);
    expect(themeCutWith(v.length, merges, topicCut, 30)).toBeLessThanOrEqual(themeCutWith(v.length, merges, topicCut, 20));
    expect(themeCutWith(v.length, merges, topicCut, 20)).toBeLessThanOrEqual(current);
    expect(themeCutWith(v.length, merges, topicCut, 15, 4)).toBeLessThanOrEqual(current);
  });
});

it("coherentMinSize: 3, or 1.5% of the archive", () => {
  expect([10, 200, 201, 694, 3000].map(coherentMinSize)).toEqual([3, 3, 4, 11, 45]);
});

describe("themeFit", () => {
  it("own similarity and the margin to the best other theme; a member closer elsewhere is negative", () => {
    // Theme 0: two close vectors and one that sits with theme 1; theme 1: two close vectors.
    const v = [
      [1, 0, 0],
      [0.99, 0.141, 0],
      [0, 1, 0],
      [0.1, 0.995, 0],
      [0, 0.99, 0.141],
    ].map((x) => Float64Array.from(x));
    const S = similarityMatrix(v);
    const theme = Int32Array.from([0, 0, 0, 1, 1]);
    const { own, margin } = themeFit(S, theme, 2);
    expect(own[0]).toBeCloseTo((0.99 + 0) / 2, 3);
    expect(margin[2]).toBeLessThan(0);
    expect(margin[0]).toBeGreaterThan(0);
    expect(margin[3]).toBeGreaterThan(0);
    // Outside themes: no fit. One theme only: nothing to compare with.
    expect(Number.isNaN(themeFit(S, Int32Array.from([0, 0, -1, -1, -1]), 1).own[2]!)).toBe(true);
    expect(themeFit(S, Int32Array.from([0, 0, 0, 0, 0]), 1).margin[0]).toBe(Infinity);
  });
});

describe("compareGrouping", () => {
  const v = clustered([30, 25, 20, 15, 12, 10, 8, 6, 5, 4, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1], 11, 1.0);
  const { report, placements, topicOf } = compareGrouping(v);

  it("every variant's themes are pieces of the current themes, and topics lie inside themes", () => {
    const current = placements[0]!;
    for (const p of placements) {
      const parent = new Map<number, number>();
      p.theme.forEach((t, i) => {
        if (t < 0) return;
        expect(parent.get(t) ?? current.theme[i]).toBe(current.theme[i]);
        parent.set(t, current.theme[i]!);
      });
    }
    const merges = averageLinkage(v);
    expect(topicOf).toEqual(cutTree(v.length, merges, report.topicCut));
  });

  it("coverage adds up in every variant; the coherent variant counts its unsorted", () => {
    const c = placements[3]!;
    expect(c.name).toBe("coherent");
    expect(c.minThemeSize).toBe(coherentMinSize(v.length));
    const unsorted = Array.from(c.theme).filter((t) => t === OUTSIDE.unsorted).length;
    expect(report.variants.coherent.coverage.unsorted).toBeCloseTo(unsorted / v.length, 4);
    const sum = (x: GroupingReport["variants"]["current"]["coverage"]) => x.inTopics + x.loose + x.smallGroups + x.alone + x.unsorted;
    for (const name of VARIANTS) expect(sum(report.variants[name].coverage)).toBeCloseTo(1, 3);
    expect(report.variants.current.coverage.unsorted).toBe(0);
  });

  it("the two largest current themes: pieces add up with what went outside", () => {
    expect(report.largestThemes).toHaveLength(2);
    for (const t of report.largestThemes)
      for (const name of VARIANTS) {
        const s = t.variants[name];
        expect(s.pieceShares.reduce((a, b) => a + b, 0) + s.outsideShare).toBeCloseTo(1, 3);
        if (s.forced.count > 0) expect(s.forced.outside + s.forced.fits + s.forced.stillNegative).toBeCloseTo(1, 3);
      }
    expect(report.largestThemes[0]!.variants.current.pieces).toBe(1);
  });

  it("refuses fewer than three conversations", () => {
    expect(() => compareGrouping(v.slice(0, 2))).toThrow(expect.objectContaining({ code: "TOO_FEW" }));
  });
});

describe("GroupingReport (the output schema)", () => {
  const v = clustered([10, 8, 6, 4, 2, 1], 21);
  const valid = { ...compareGrouping(v).report, cost: { ms: 1, similarityMatrixMB: 0, peakRssMB: 100 } };

  it("accepts numbers and fixed keys", () => {
    expect(GroupingReport.parse(valid)).toEqual(valid);
  });

  it("refuses any text or an unknown key", () => {
    expect(() => GroupingReport.parse({ ...valid, note: "x" })).toThrow();
    expect(() => GroupingReport.parse({ ...valid, variants: { ...valid.variants, "My secret theme": valid.variants.current } })).toThrow();
    expect(() => GroupingReport.parse({ ...valid, variants: { ...valid.variants, current: { ...valid.variants.current, themes: "Gardening" } } })).toThrow();
    expect(() => GroupingReport.parse({ ...valid, largestThemes: [...valid.largestThemes, ...valid.largestThemes] })).toThrow();
  });
});
