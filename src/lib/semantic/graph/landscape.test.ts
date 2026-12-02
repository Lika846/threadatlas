import { describe, expect, it } from "vitest";
import type { Overview } from "./global-graph";
import { parseLandscapeParams } from "./graph-params";
import { buildLandscape, degreeOf, edgesOf, filterMatch, landscapeHref, NEUTRAL, normalise, regionLabels, searchTitles, THEME_PALETTE, themeColour } from "./landscape";

/**
 * Five conversations: 0–1 reciprocal, 0–2 found only by 0's list, 2–3 found only by 3's list
 * (the higher index), 4 alone. Themes: 0, 1 in theme 0; 2 in theme 1 and also theme 0; 3 in theme 9
 * (beyond the coloured eight); 4 none.
 */
function overview(): Overview {
  return {
    status: "ready",
    state: "1:2:384",
    version: 1,
    layout: { method: "umap", init: "pca", fallback: null },
    conversations: {
      count: 5,
      id: ["c0", "c1", "c2", "c3", "c4"],
      title: ["Sourdough starter", "Crème brûlée tips", "Rye <b>bread</b>", null, "Trip to Lisbon"],
      x: [0, 0.1, 0.2, 3, -3],
      y: [0, 0.1, -0.1, 3, -3],
      theme: [0, 0, 1, 9, -1],
      also: [[], [], [0], [], []],
    },
    themes: { status: "ready", list: Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, name: `Theme ${i}`, conversations: 1, also: 0 })) },
    edges: { count: 3, a: [0, 0, 2], b: [1, 2, 3], similarity: [0.6, 0.45, 0.5], from: [3, 1, 2] },
  };
}

describe("buildLandscape and edgesOf", () => {
  it("indexes every edge from both sides, strongest first, with its provenance seen from each side", () => {
    const l = buildLandscape(overview());
    expect(l.count).toBe(5);
    expect(l.titles[3]).toBe("Untitled conversation");
    expect(l.index.get("c2")).toBe(2);
    expect(edgesOf(l, 0)).toEqual([
      { edge: 0, other: 1, similarity: 0.6, inOwnList: true, inOtherList: true, reciprocal: true },
      { edge: 1, other: 2, similarity: 0.45, inOwnList: true, inOtherList: false, reciprocal: false },
    ]);
    // 2's view of the 0–2 edge: in 0's list only, so 2 is "in its related list".
    expect(edgesOf(l, 2)).toEqual([
      { edge: 2, other: 3, similarity: 0.5, inOwnList: false, inOtherList: true, reciprocal: false },
      { edge: 1, other: 0, similarity: 0.45, inOwnList: false, inOtherList: true, reciprocal: false },
    ]);
    // 3 (the higher index) found 2: bit 2.
    expect(edgesOf(l, 3)).toEqual([{ edge: 2, other: 2, similarity: 0.5, inOwnList: true, inOtherList: false, reciprocal: false }]);
    expect(edgesOf(l, 4)).toEqual([]);
    expect([0, 1, 2, 3, 4].map((i) => degreeOf(l, i))).toEqual([2, 1, 2, 1, 0]);
  });

  it("never changes a position, a score or an edge", () => {
    const o = overview();
    const copy = structuredClone(o);
    const l = buildLandscape(o);
    expect(l.overview).toEqual(copy);
  });
});

describe("colours", () => {
  it("the eight palette hues for the eight largest themes, one grey for the others, another for none", () => {
    expect(themeColour(0, "light")).toBe(THEME_PALETTE.light[0]);
    expect(themeColour(7, "dark")).toBe(THEME_PALETTE.dark[7]);
    expect(themeColour(8, "light")).toBe(NEUTRAL.light.other);
    expect(themeColour(42, "dark")).toBe(NEUTRAL.dark.other);
    expect(themeColour(-1, "light")).toBe(NEUTRAL.light.none);
    expect(new Set(THEME_PALETTE.light).size).toBe(8);
  });
});

describe("filterMatch", () => {
  it("primary, secondary or not in the filtered themes", () => {
    const l = buildLandscape(overview());
    const f = new Set([0]);
    expect([0, 1, 2, 3, 4].map((i) => filterMatch(l, i, f))).toEqual(["primary", "primary", "also", "none", "none"]);
    expect(filterMatch(l, 3, new Set([9]))).toBe("primary");
  });
});

describe("searchTitles", () => {
  it("matches every word, ignoring case and accents; title starts first, then word starts, then anywhere", () => {
    const l = buildLandscape(overview());
    expect(searchTitles(l, "creme")).toEqual([1]);
    expect(searchTitles(l, "BRÛLÉE crème")).toEqual([1]);
    expect(searchTitles(l, "r")).toEqual([2, 0, 1, 3, 4]);
    expect(searchTitles(l, "rye")).toEqual([2]);
    expect(searchTitles(l, "  ")).toEqual([]);
    expect(searchTitles(l, "nothing like this")).toEqual([]);
    // Ranking: "Trip" starts with it (rank 0), "tips" is a word start (rank 1), "starter" and
    // "untitled" contain it (rank 2, in overview order).
    expect(searchTitles(l, "t")).toEqual([4, 1, 0, 3]);
    expect(searchTitles(l, "t", 1)).toEqual([4]);
    expect(searchTitles(l, "t", 8, (i) => i !== 4)[0]).toBe(1);
    // Markup in a title is just text.
    expect(searchTitles(l, "<b>")).toEqual([2]);
  });

  it("normalise", () => {
    expect(normalise("  Crème\tBrûlée  ")).toBe("creme brulee");
  });
});

describe("regionLabels", () => {
  it("one label per theme with enough members, at its densest area, largest first", () => {
    const o = overview();
    // Theme 0: three close together and one far away; theme 1: two members.
    o.conversations = { ...o.conversations, count: 7, id: [...o.conversations.id, "c5", "c6"], title: [...o.conversations.title, "a", "b"], x: [0, 0.1, 0.2, 3, -3, 0.05, 2.9], y: [0, 0.1, -0.1, 3, -3, 0.05, 2.9], theme: [0, 0, 1, 9, -1, 0, 1], also: [[], [], [], [], [], [], []] };
    o.conversations.theme[3] = 0; // far-away member of theme 0
    const labels = regionLabels(buildLandscape(o), { minMembers: 2 });
    expect(labels.map((r) => r.theme)).toEqual([0, 1]);
    const t0 = labels[0]!;
    expect(t0.members).toBe(4);
    expect(t0.share).toBe(0.75);
    expect(t0.x).toBeCloseTo((0 + 0.1 + 0.05) / 3, 6);
    expect(regionLabels(buildLandscape(o), { minMembers: 3 }).map((r) => r.theme)).toEqual([0]);
  });
});

describe("URLs", () => {
  it("landscapeHref and parseLandscapeParams round-trip ids only", () => {
    expect(landscapeHref()).toBe("/graph");
    expect(landscapeHref({ conversation: "abc_1" })).toBe("/graph?conversation=abc_1");
    expect(landscapeHref({ conversation: "abc", view: "list" })).toBe("/graph?conversation=abc&view=list");
    expect(parseLandscapeParams({ conversation: "abc_1", view: "list" })).toEqual({ conversation: "abc_1", view: "list" });
    expect(parseLandscapeParams({ conversation: "<script>", view: "x" })).toEqual({ conversation: null, view: "landscape" });
    expect(parseLandscapeParams({ conversation: ["a", "b"] })).toEqual({ conversation: null, view: "landscape" });
  });
});
