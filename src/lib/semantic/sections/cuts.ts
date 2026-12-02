/**
 * Alternative cuts of the section tree into themes (ADR 0003 decision 4, D3d in
 * `docs/spikes/d3d-hierarchy/`). Pure, no dependencies. The tree, its topics and D2's height
 * range and budget are unchanged; only the choice of themes differs.
 *
 * - **Budgeted split (`budgetedSplit`):** top-down, the highest merge first, never below `floor`;
 *   a split counts against the budget of `maxGroups` only when both sides weigh at least
 *   `minSize`. A lighter side is *shed*. So branches end at different heights, and small pieces
 *   don't use up the budget. Merges above `ceiling` are split whatever the budget (as D2's cut
 *   never goes above 1.2). With `minSize` 2 and shed singletons this is D2's cut taken exactly to
 *   the budget.
 * - **Adaptive (`adaptiveCut`, experimental):** the budgeted split of the section tree, D2's
 *   height range and budget, `minSize` sections. Shed pieces:
 *   - `"noise"`: belong to no theme;
 *   - `"keep"`: join the theme their sibling branch ends in (the most similar one, by centroid,
 *     when that branch was split further).
 */
import type { Merge } from "../topics/hierarchy.ts";
import type { ThemeCut } from "./fit.ts";
import { centroidOf, dot } from "./vec.ts";

/** A binary tree over n leaves: nodes 0…n−1 are leaves, n…2n−2 the merges in order; the root is last. */
export type Tree = { n: number; left: Int32Array; right: Int32Array; height: Float64Array };

export function buildTree(n: number, merges: readonly Merge[]): Tree {
  const total = Math.max(1, 2 * n - 1);
  const left = new Int32Array(total).fill(-1);
  const right = new Int32Array(total).fill(-1);
  const height = new Float64Array(total);
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const node = Int32Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!;
      x = parent[x]!;
    }
    return x;
  };
  merges.forEach((m, k) => {
    const id = n + k;
    const a = find(m.a);
    const b = find(m.b);
    left[id] = node[a]!;
    right[id] = node[b]!;
    height[id] = m.height;
    parent[b] = a;
    node[a] = id;
  });
  return { n, left, right, height };
}

/** The leaves under a node. */
export function leavesOf(tree: Tree, node: number): number[] {
  const out: number[] = [];
  const stack = [node];
  while (stack.length) {
    const x = stack.pop()!;
    if (x < tree.n) out.push(x);
    else stack.push(tree.right[x]!, tree.left[x]!);
  }
  return out;
}

/** Per node: the summed weight of its leaves (children always come before their parent). */
function nodeWeights(tree: Tree, weight: ArrayLike<number>): Float64Array {
  const w = new Float64Array(tree.left.length);
  for (let i = 0; i < tree.n; i++) w[i] = weight[i]!;
  for (let x = tree.n; x < w.length; x++) w[x] = w[tree.left[x]!]! + w[tree.right[x]!]!;
  return w;
}

export type BudgetOptions = {
  /** Smallest weight of a side of a split that counts (sections). */
  minSize: number;
  /** Most groups weighing at least `minSize`. */
  maxGroups: number;
  /** Merges at or below this height are never split. */
  floor: number;
  /** Merges above this height are always split; the lighter side is shed when the budget is used up. */
  ceiling: number;
};

/** D2's theme budget and height range; topic-first's floor on the topic-centroid tree (D3d). */
export const BUDGET = { maxThemes: 15, from: 0.8, ceiling: 1.2, topicFloor: 0.5 } as const;

/** The adaptive cut's parameters, frozen in D3d (`docs/spikes/d3d-hierarchy/frozen.json`). */
export const ADAPTIVE = { minShare: 0.025, shed: "keep" } as const;

/** The smallest counted side for a share of n sections (at least 3). */
export const minSizeFor = (n: number, share: number) => Math.max(3, Math.ceil(share * n));

/**
 * Top-down, highest merge first (see the file comment). Returns the final nodes (weighing at
 * least `minSize`) and the shed pieces, each with the node its sibling branch continued as.
 */
export function budgetedSplit(tree: Tree, weight: ArrayLike<number>, opts: BudgetOptions): { groups: number[]; shed: { node: number; sibling: number }[] } {
  const w = nodeWeights(tree, weight);
  const root = tree.left.length - 1;
  const big = (x: number) => w[x]! >= opts.minSize;
  let active = [root];
  let counted = big(root) ? 1 : 0;
  const done = new Set<number>();
  const shed: { node: number; sibling: number }[] = [];
  const replace = (x: number, by: number[]) => {
    active = active.flatMap((y) => (y === x ? by : [y]));
  };
  for (;;) {
    let x = -1;
    for (const y of active) if (y >= tree.n && !done.has(y) && tree.height[y]! > opts.floor && (x < 0 || tree.height[y]! > tree.height[x]!)) x = y;
    if (x < 0) break;
    const [l, r] = [tree.left[x]!, tree.right[x]!];
    const [heavy, light] = w[l]! >= w[r]! ? [l, r] : [r, l];
    if (big(l) && big(r)) {
      if (counted + 1 <= opts.maxGroups) {
        replace(x, [l, r]);
        counted++;
        continue;
      }
      if (tree.height[x]! <= opts.ceiling) break;
      shed.push({ node: light, sibling: heavy });
      replace(x, [heavy]);
    } else if (big(heavy)) {
      shed.push({ node: light, sibling: heavy });
      replace(x, [heavy]);
    } else done.add(x);
  }
  return { groups: active.filter(big), shed };
}

/** Group ids ≥ 0 numbered largest first (ties by first member), −1 for none. */
export function numbered(n: number, groups: readonly number[][]): ThemeCut {
  const sorted = groups.filter((g) => g.length > 0).sort((a, b) => b.length - a.length || Math.min(...a) - Math.min(...b));
  const id = new Int32Array(n).fill(-1);
  sorted.forEach((g, k) => g.forEach((i) => (id[i] = k)));
  return { theme: id, themes: sorted.length };
}

/** Adaptive cut of the section tree (see the file comment). */
export function adaptiveCut(centred: readonly Float64Array[], merges: readonly Merge[], opts: BudgetOptions & { shed: "noise" | "keep" }): ThemeCut {
  const n = centred.length;
  if (n < 2) return { theme: new Int32Array(n).fill(-1), themes: 0 };
  const tree = buildTree(n, merges);
  const { groups, shed } = budgetedSplit(tree, new Float64Array(n).fill(1), opts);
  const members = groups.map((g) => leavesOf(tree, g));
  if (opts.shed === "keep") {
    const groupOfLeaf = new Int32Array(n).fill(-1);
    members.forEach((m, k) => m.forEach((i) => (groupOfLeaf[i] = k)));
    const centroids = members.map((m) => centroidOf(centred, m));
    // Shed pieces, latest first, so a piece shed inside a shed piece follows it.
    for (const { node, sibling } of [...shed].reverse()) {
      const candidates = [...new Set(leavesOf(tree, sibling).map((i) => groupOfLeaf[i]!).filter((k) => k >= 0))];
      if (candidates.length === 0) continue;
      const leaves = leavesOf(tree, node).filter((i) => groupOfLeaf[i] === -1);
      const c = centroidOf(centred, leaves);
      const best = candidates.reduce((a, b) => (dot(c, centroids[b]!) > dot(c, centroids[a]!) ? b : a));
      for (const i of leaves) {
        members[best]!.push(i);
        groupOfLeaf[i] = best;
      }
    }
  }
  return numbered(n, members);
}

/** The adaptive cut with D2's height range and budget and the frozen parameters. */
export function frozenAdaptiveCut(centred: readonly Float64Array[], merges: readonly Merge[], topicCut: number): ThemeCut {
  return adaptiveCut(centred, merges, { minSize: minSizeFor(centred.length, ADAPTIVE.minShare), maxGroups: BUDGET.maxThemes, floor: Math.max(topicCut, BUDGET.from), ceiling: BUDGET.ceiling, shed: ADAPTIVE.shed });
}
