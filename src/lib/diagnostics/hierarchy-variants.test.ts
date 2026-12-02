import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { averageLinkage } from "../semantic/topics/hierarchy";
import { adjustedRand } from "./hierarchy-run";
import { adaptiveCut, associate, budgetedSplit, buildTree, FROZEN_HIERARCHY, leavesOf, minSizeFor, topicFirst } from "./hierarchy-variants";
import { groupSections, type Section } from "./sections";

const unit = (xs: number[]) => {
  const l = Math.hypot(...xs);
  return Float64Array.from(xs, (x) => x / l);
};
// Two close clusters of six (A, B: distance about 0.4 apart) and a far pair (P: distance about 1).
const A = Array.from({ length: 6 }, (_, i) => unit([1, 0, 0, 0.02 * i]));
const B = Array.from({ length: 6 }, (_, i) => unit([0.6, 0.8, 0, 0.02 * i]));
const P = Array.from({ length: 2 }, (_, i) => unit([0, 0, 1, 0.02 * i]));
const points = [...A, ...B, ...P];
const merges = averageLinkage(points);
const ids = (from: number, k: number) => Array.from({ length: k }, (_, i) => from + i);
const groupsOf = (theme: Int32Array) => {
  const m = new Map<number, number[]>();
  theme.forEach((t, i) => t >= 0 && m.set(t, [...(m.get(t) ?? []), i]));
  return [...m.values()].map((g) => g.sort((a, b) => a - b)).sort((a, b) => a[0]! - b[0]!);
};

describe("tree", () => {
  it("leaves of the root are every item; children come before their parent", () => {
    const tree = buildTree(points.length, merges);
    expect(leavesOf(tree, tree.left.length - 1).sort((a, b) => a - b)).toEqual(ids(0, 14));
    for (let x = tree.n; x < tree.left.length; x++) expect(Math.max(tree.left[x]!, tree.right[x]!)).toBeLessThan(x);
  });
});

describe("budgetedSplit", () => {
  const tree = buildTree(points.length, merges);
  const w = new Float64Array(points.length).fill(1);
  const leaves = (r: ReturnType<typeof budgetedSplit>) => r.groups.map((g) => leavesOf(tree, g).sort((a, b) => a - b)).sort((a, b) => a[0]! - b[0]!);

  it("a small piece is shed and does not use up the budget", () => {
    const r = budgetedSplit(tree, w, { minSize: 3, maxGroups: 2, floor: 0.1, ceiling: 1.2 });
    expect(leaves(r)).toEqual([ids(0, 6), ids(6, 6)]);
    expect(r.shed.map((s) => leavesOf(tree, s.node).sort((a, b) => a - b))).toEqual([[12, 13]]);
  });

  it("with a smallest side of 2 the pair counts, and the budget stops the split (the theme-count control)", () => {
    expect(leaves(budgetedSplit(tree, w, { minSize: 2, maxGroups: 2, floor: 0.1, ceiling: 1.2 }))).toEqual([ids(0, 12), [12, 13]]);
  });

  it("never splits at or below the floor; always splits above the ceiling", () => {
    expect(leaves(budgetedSplit(tree, w, { minSize: 3, maxGroups: 15, floor: 0.5, ceiling: 1.2 }))).toEqual([ids(0, 12)]);
    expect(leaves(budgetedSplit(tree, w, { minSize: 2, maxGroups: 1, floor: 0.1, ceiling: 0.5 }))).toEqual([ids(0, 12)]);
    // Above a 0.3 ceiling both splits happen with a budget of one: the lighter side is shed each time.
    const r = budgetedSplit(tree, w, { minSize: 2, maxGroups: 1, floor: 0.1, ceiling: 0.3 });
    expect(r.groups).toHaveLength(1);
    expect(leavesOf(tree, r.groups[0]!)).toHaveLength(6);
    expect(r.shed).toHaveLength(2);
  });

  it("weights count, not leaves", () => {
    const heavy = Float64Array.from(points, (_, i) => (i >= 12 ? 5 : 1));
    expect(leaves(budgetedSplit(tree, heavy, { minSize: 6, maxGroups: 2, floor: 0.5, ceiling: 1.2 }))).toEqual([ids(0, 12), [12, 13]]);
  });
});

describe("adaptiveCut", () => {
  it("shed pieces: unassigned with noise, in a theme with keep", () => {
    const opts = { minSize: 3, maxGroups: 2, floor: 0.1, ceiling: 1.2 };
    const noise = adaptiveCut(points, merges, { ...opts, shed: "noise" });
    expect(noise.themes).toBe(2);
    expect(groupsOf(noise.theme)).toEqual([ids(0, 6), ids(6, 6)]);
    expect([noise.theme[12], noise.theme[13]]).toEqual([-1, -1]);
    const keep = adaptiveCut(points, merges, { ...opts, shed: "keep" });
    expect(keep.themes).toBe(2);
    expect(Array.from(keep.theme).every((t) => t >= 0)).toBe(true);
    expect(keep.theme[12]).toBe(keep.theme[13]);
  });

  it("the smallest counted side scales with the archive, at least 3", () => {
    expect(minSizeFor(100, 0.025)).toBe(3);
    expect(minSizeFor(400, 0.025)).toBe(10);
    expect(minSizeFor(4000, 0.01)).toBe(40);
  });
});

describe("topicFirst", () => {
  it("themes from topics; a left-out section joins only if it is as similar as the themes' own members", () => {
    const near = unit([1, 0.05, 0, 0.05]);
    const far = unit([0, 0, 0, 1]);
    const vs = [...points, near, far];
    const topic = Int32Array.from(vs, (_, i) => (i < 6 ? 0 : i < 12 ? 1 : i < 14 ? 2 : -1));
    const r = topicFirst(vs, topic, 3, { minSize: 3, maxGroups: 2, floor: 0.1, ceiling: Infinity, attachQuantile: 0 });
    expect(r.themes).toBe(2);
    expect(r.theme[14]).toBe(r.theme[0]);
    expect([r.theme[12], r.theme[13], r.theme[15]]).toEqual([-1, -1, -1]);
    expect(r.attached).toBe(1);
  });
});

it("associate gives D2's own associations for D2's cut", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) * 2 - 1;
  const sections: Section[] = Array.from({ length: 40 }, (_, i) => ({ firstTurn: 0, lastTurn: 0, chunks: 1 + (i % 5), turns: 1, vector: unit(Array.from({ length: 6 }, rnd)), typicalChunk: 0 }));
  const owner = sections.map((_, i) => Math.floor(i / 3));
  const g = groupSections(sections, owner, 14);
  const { associations } = associate({ theme: g.theme, themes: g.themes }, g.centred, sections.map((s) => s.chunks), owner, 14);
  expect(associations).toEqual(g.themeAssociations);
});

it("adjusted Rand index: 1 for the same partition under other names, unassigned items on their own", () => {
  const a = Int32Array.from([0, 0, 1, 1, -1]);
  expect(adjustedRand(a, Int32Array.from([5, 5, 2, 2, -1]))).toBeCloseTo(1);
  expect(adjustedRand(a, Int32Array.from([0, 1, 0, 1, -1]))).toBeLessThan(0.1);
  expect(adjustedRand(a, Int32Array.from([0, 0, 1, 1, 1]))).toBeLessThan(1);
});

it("the frozen parameters match the spike's frozen.json", () => {
  const file = JSON.parse(fs.readFileSync(path.join(process.cwd(), "docs/spikes/d3d-hierarchy/frozen.json"), "utf8"));
  expect({ adaptive: file.adaptive, topic: file.topic }).toEqual(FROZEN_HIERARCHY);
});
