import { describe, expect, it } from "vitest";
import { cutFor } from "../../diagnostics/hierarchy-variants";
import { averageLinkage, chooseTopicCut, cutTree } from "../topics/hierarchy";
import { groupsOfTwo } from "./fit";
import { buildSectionTree, buildSectionTrees } from "./tree";

/**
 * Clustered unit vectors: two large groups and many pairs, so D2's budget of 15 themes is used up
 * by pairs while the adaptive cut (smallest counted side: 3 sections) sheds them.
 */
function clustered(seed: number): Float64Array[] {
  let x = seed;
  const r = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) - 0.5;
  const sizes = [30, 24, 8, 6, ...Array.from({ length: 18 }, () => 2)];
  const out: Float64Array[] = [];
  for (const size of sizes) {
    const centre = Float64Array.from({ length: 32 }, r);
    for (let i = 0; i < size; i++) {
      const v = centre.map((c) => c + 0.25 * r());
      const n = Math.hypot(...v);
      out.push(v.map((c) => c / n));
    }
  }
  const mean = new Float64Array(32);
  for (const v of out) for (let d = 0; d < 32; d++) mean[d]! += v[d]! / out.length;
  return out.map((v) => {
    const c = v.map((y, d) => y - mean[d]!);
    const n = Math.hypot(...c);
    return c.map((y) => y / n);
  });
}

describe("buildSectionTrees", () => {
  it("D2's cut is the section tree as before", () => {
    const v = clustered(7);
    expect(buildSectionTrees(v, ["d2"]).d2).toEqual(buildSectionTree(v));
    expect(buildSectionTrees(v, ["d2", "adaptive"]).d2).toEqual(buildSectionTree(v));
  });

  it.each([7, 11, 23])("the adaptive cut's themes are exactly D3d's frozen adaptive cut (seed %i)", (seed) => {
    const v = clustered(seed);
    const n = v.length;
    const merges = averageLinkage(v);
    const topicCut = chooseTopicCut(n, merges);
    const d2 = buildSectionTree(v);
    const tp = groupsOfTwo(cutTree(n, merges, topicCut));
    const expected = cutFor("adaptive", { centred: v, merges, topicCut, theme: d2.theme, themes: d2.hierarchy.themes.length, topic: tp.id, topics: tp.k });
    const { adaptive } = buildSectionTrees(v, ["adaptive"]);
    expect(Array.from(adaptive!.theme)).toEqual(Array.from(expected.theme));
    expect(adaptive!.hierarchy.themes).toHaveLength(expected.themes);
    // On this input the two cuts differ (pairs are shed into larger themes).
    expect(Array.from(adaptive!.theme)).not.toEqual(Array.from(d2.theme));
  });

  it("nests D2's topics inside the adaptive themes; no single theme height", () => {
    const v = clustered(11);
    const { adaptive } = buildSectionTrees(v, ["adaptive"]);
    const h = adaptive!.hierarchy;
    expect(h.themeCut).toBeNull();
    expect(h.topicCut).not.toBeNull();
    h.themes.forEach((t, k) => {
      const members = new Set(t.members);
      for (const topic of t.topics) {
        expect(topic.length).toBeGreaterThanOrEqual(2);
        for (const s of topic) expect(adaptive!.theme[s]).toBe(k);
      }
      // Every member is in exactly one of its topics or loose.
      expect([...t.topics.flat(), ...t.loose].sort((a, b) => a - b)).toEqual([...members].sort((a, b) => a - b));
    });
    expect(h.other.every((s) => adaptive!.theme[s] === -1)).toBe(true);
    expect(adaptive!.margin.every((m, s) => (adaptive!.theme[s]! >= 0 ? Number.isFinite(m) : Number.isNaN(m)))).toBe(true);
  });

  it("handles fewer than two sections", () => {
    const one = [Float64Array.from([1, 0])];
    expect(buildSectionTrees(one, ["d2", "adaptive"]).adaptive!.hierarchy).toEqual({ topicCut: null, themeCut: null, themes: [], other: [0] });
    expect(buildSectionTrees([], ["adaptive"]).adaptive!.hierarchy.themes).toEqual([]);
  });
});
