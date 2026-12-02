/**
 * D3d: other ways to cut D2's section tree into themes, an experiment
 * (`docs/spikes/d3d-hierarchy/`, `npm run diagnose:hierarchy`). Pure, no dependencies, nothing
 * stored. D2's sections, section vectors, average-linkage tree and topics are the input and are
 * not changed; only the choice of themes differs.
 *
 * - **D2 (control):** one global cut, the finest height in [max(topic cut, 0.8), 1.2] that leaves
 *   at most 15 groups of two or more (`chooseThemeCut`). Small groups (often two unrelated
 *   one-off conversations) use up the 15 like any other.
 * - **Budgeted split (`budgetedSplit`):** top-down, the highest merge first, never below `floor`;
 *   a split counts against the budget of `maxGroups` only when both sides weigh at least
 *   `minSize`. A lighter side is *shed*. So branches end at different heights, and small pieces
 *   don't use up the budget. Merges above `ceiling` are split whatever the budget (as D2's cut
 *   never goes above 1.2). With `minSize` 2 and shed singletons this is D2's cut taken exactly to
 *   the budget: the control for the number of themes.
 * - **Adaptive (`adaptiveCut`):** the budgeted split of the section tree, D2's height range and
 *   budget, `minSize` sections. Shed pieces:
 *   - `"noise"`: belong to no theme;
 *   - `"keep"`: join the theme their sibling branch ends in (the most similar one, by centroid,
 *     when that branch was split further).
 * - **Topic-first (`topicFirst`):** D2's topics (groups of two or more at the topic cut) come
 *   first. Their centroids get their own average-linkage tree, each topic counting once whatever
 *   its size, cut by the budgeted split with sizes in sections. A section left out (outside every
 *   topic, or in a topic too small to stand as a theme) joins its most similar theme if it is at
 *   least as similar to it as the `attachQuantile` quantile of the themes' own members are to
 *   theirs; otherwise it stays unassigned.
 *
 * `associate` gives each conversation its theme associations under any of these cuts, by D2's
 * rule (`groupSections`), so the variants are compared on the same footing.
 *
 * Since D4.1a the budgeted split, the adaptive cut and `associate` are the production code
 * (`src/lib/semantic/sections/cuts.ts`, `group.ts`), re-exported here. Topic-first stays a
 * research-only variant.
 */
import { adaptiveCut, BUDGET, budgetedSplit, buildTree, leavesOf, minSizeFor, numbered, type BudgetOptions } from "../semantic/sections/cuts.ts";
import type { ThemeCut } from "../semantic/sections/group.ts";
import { centroidOf, dot } from "../semantic/sections/vec.ts";
import { averageLinkage, type Merge } from "../semantic/topics/hierarchy.ts";

export { adaptiveCut, BUDGET, budgetedSplit, buildTree, leavesOf, minSizeFor, type BudgetOptions, type Tree } from "../semantic/sections/cuts.ts";
export { associate, type ThemeCut } from "../semantic/sections/group.ts";
export { centroidOf } from "../semantic/sections/vec.ts";

/** Quantile (linear interpolation). */
export function quantile(xs: readonly number[], q: number): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const p = (s.length - 1) * q;
  const lo = Math.floor(p);
  return s[lo]! + (s[Math.min(lo + 1, s.length - 1)]! - s[lo]!) * (p - lo);
}

/** Topic-first themes (see the file comment). `topic[s]`: the section's topic (≥ 0) or −1. */
export function topicFirst(centred: readonly Float64Array[], topic: Int32Array, topics: number, opts: BudgetOptions & { attachQuantile: number }): ThemeCut & { attached: number } {
  const n = centred.length;
  const members: number[][] = Array.from({ length: topics }, () => []);
  topic.forEach((t, s) => t >= 0 && members[t]!.push(s));
  if (topics === 0) return { theme: new Int32Array(n).fill(-1), themes: 0, attached: 0 };
  const centroids = members.map((m) => centroidOf(centred, m));
  const groupsOfTopics: number[][] = [];
  if (topics === 1) {
    if (members[0]!.length >= opts.minSize) groupsOfTopics.push([0]);
  } else {
    const tree = buildTree(topics, averageLinkage(centroids));
    for (const g of budgetedSplit(tree, members.map((m) => m.length), opts).groups) groupsOfTopics.push(leavesOf(tree, g));
  }
  const themeMembers = groupsOfTopics.map((ts) => ts.flatMap((t) => members[t]!));
  if (themeMembers.length === 0) return { theme: new Int32Array(n).fill(-1), themes: 0, attached: 0 };
  const themeCentroids = themeMembers.map((m) => centroidOf(centred, m));
  const own = themeMembers.flatMap((m, k) => m.map((s) => dot(centred[s]!, themeCentroids[k]!)));
  const tau = quantile(own, opts.attachQuantile);
  const inTheme = new Uint8Array(n);
  for (const m of themeMembers) for (const s of m) inTheme[s] = 1;
  let attached = 0;
  for (let s = 0; s < n; s++) {
    if (inTheme[s]) continue;
    let best = -1;
    let sim = -Infinity;
    themeCentroids.forEach((c, k) => {
      const x = dot(centred[s]!, c);
      if (x > sim) [sim, best] = [x, k];
    });
    if (best >= 0 && sim >= tau) {
      themeMembers[best]!.push(s);
      attached++;
    }
  }
  return { ...numbered(n, themeMembers), attached };
}

export const HIERARCHIES = ["d2", "count", "adaptive", "topic"] as const;
export type HierarchyName = (typeof HIERARCHIES)[number];
export type HierarchyParams = { adaptive: { minShare: number; shed: "noise" | "keep" }; topic: { minShare: number; attachQuantile: number } };
/** Chosen on the development set by the declared rule and frozen (`docs/spikes/d3d-hierarchy/frozen.json`). */
export const FROZEN_HIERARCHY: HierarchyParams = { adaptive: { minShare: 0.025, shed: "keep" }, topic: { minShare: 0.01, attachQuantile: 0 } };

/** What every hierarchy is built from: D2's centred section vectors, tree, topics and themes. */
export type TreeInput = { centred: readonly Float64Array[]; merges: readonly Merge[]; topicCut: number; theme: Int32Array; themes: number; topic: Int32Array; topics: number };

/** The themes of one hierarchy. */
export function cutFor(name: HierarchyName, g: TreeInput, params: HierarchyParams = FROZEN_HIERARCHY): ThemeCut {
  const n = g.centred.length;
  const floor = Math.max(g.topicCut, BUDGET.from);
  if (name === "d2") return { theme: g.theme, themes: g.themes };
  if (name === "count") return adaptiveCut(g.centred, g.merges, { minSize: 2, maxGroups: BUDGET.maxThemes, floor, ceiling: BUDGET.ceiling, shed: "noise" });
  if (name === "adaptive") return adaptiveCut(g.centred, g.merges, { minSize: minSizeFor(n, params.adaptive.minShare), maxGroups: BUDGET.maxThemes, floor, ceiling: BUDGET.ceiling, shed: params.adaptive.shed });
  return topicFirst(g.centred, g.topic, g.topics, { minSize: minSizeFor(n, params.topic.minShare), maxGroups: BUDGET.maxThemes, floor: BUDGET.topicFloor, ceiling: Infinity, attachQuantile: params.topic.attachQuantile });
}
