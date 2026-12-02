/**
 * The section tree for the map (ADR 0003): themes → topics of centred section vectors, and how
 * well each section fits its theme. Pure, erasable syntax and relative `.ts` imports only, so
 * the map's worker thread loads it (`hierarchy-worker.ts`); the O(S²) average linkage runs
 * there.
 *
 * The tree and both cuts are the conversation map's own (`buildHierarchy`), applied to sections:
 * the same as D2's `groupSections`, with the same theme numbers (largest first, then first
 * member). Topics are numbered the same way across the archive.
 *
 * **Adaptive themes (D4.1d, experimental).** `buildSectionTrees` can also cut the same tree with
 * the adaptive cut frozen in D3d (`frozenAdaptiveCut`, `cuts.ts`): the same average linkage
 * (computed once for both), D2's topic cut and topics, but a budgeted top-down choice of themes.
 * A D2 topic stays a topic of the adaptive theme that holds at least two of its sections; a
 * section whose topic is split across themes and left alone in one is loose there. The adaptive
 * cut has no single theme height, so its `themeCut` is null.
 */
import { frozenAdaptiveCut } from "./cuts.ts";
import { averageLinkage, chooseTopicCut, cutTree, type Merge } from "../topics/hierarchy.ts";
import { buildHierarchy, bySizeThenFirst, typicalFirst, type Hierarchy, type ThemeNode } from "../topics/themes.ts";
import { groupsOfTwo, themeMargins } from "./fit.ts";

export type SectionTree = {
  /** Themes → topics → loose, of section indices, as for conversations. */
  hierarchy: Hierarchy;
  /** Per section: theme number (the index in `hierarchy.themes`) or −1. */
  theme: Int32Array;
  /** Per section: topic number (largest first across the archive) or −1. */
  topic: Int32Array;
  topics: number;
  /** Per section: its margin in its theme (NaN outside themes). */
  margin: Float64Array;
};

/** How the tree is cut into themes: D2's global cut, or the experimental adaptive cut (D3d). */
export type SectionCut = "d2" | "adaptive";
export const SECTION_CUTS: readonly SectionCut[] = ["d2", "adaptive"];
export type SectionTrees = Partial<Record<SectionCut, SectionTree>>;

function treeOf(centred: readonly Float64Array[], hierarchy: Hierarchy): SectionTree {
  const n = centred.length;
  const theme = new Int32Array(n).fill(-1);
  hierarchy.themes.forEach((t, k) => t.members.forEach((s) => (theme[s] = k)));
  const all = hierarchy.themes.flatMap((t) => t.topics).sort(bySizeThenFirst);
  const topic = new Int32Array(n).fill(-1);
  all.forEach((m, k) => m.forEach((s) => (topic[s] = k)));
  const { margin } = themeMargins(centred, { theme, themes: hierarchy.themes.length });
  return { hierarchy, theme, topic, topics: all.length, margin };
}

/** The adaptive themes of the tree, with D2's topics inside them (see the file comment). */
function adaptiveHierarchy(centred: readonly Float64Array[], merges: readonly Merge[]): Hierarchy {
  const n = centred.length;
  if (n < 2) return { topicCut: null, themeCut: null, themes: [], other: centred.map((_, i) => i) };
  const topicCut = chooseTopicCut(n, merges);
  const cut = frozenAdaptiveCut(centred, merges, topicCut);
  const topicOf = groupsOfTwo(cutTree(n, merges, topicCut)).id;
  const members: number[][] = Array.from({ length: cut.themes }, () => []);
  const other: number[] = [];
  cut.theme.forEach((t, s) => (t >= 0 ? members[t]!.push(s) : other.push(s)));
  // `numbered` already orders themes largest first, then by first member, as `buildHierarchy` does.
  const themes: ThemeNode[] = members.map((m) => {
    const byTopic = new Map<number, number[]>();
    for (const s of m) if (topicOf[s]! >= 0) byTopic.set(topicOf[s]!, [...(byTopic.get(topicOf[s]!) ?? []), s]);
    const topics = [...byTopic.values()]
      .filter((t) => t.length >= 2)
      .map((t) => typicalFirst(t, centred))
      .sort(bySizeThenFirst);
    const inTopic = new Set(topics.flat());
    return { members: typicalFirst(m, centred), topics, loose: typicalFirst(m.filter((s) => !inTopic.has(s)), centred) };
  });
  return { topicCut: themes.length > 0 ? topicCut : null, themeCut: null, themes, other };
}

/** The tree cut each requested way; the average linkage is computed once for all of them. */
export function buildSectionTrees(centred: readonly Float64Array[], cuts: readonly SectionCut[] = ["d2"]): SectionTrees {
  const merges = centred.length < 2 ? [] : averageLinkage(centred);
  const out: SectionTrees = {};
  if (cuts.includes("d2")) out.d2 = treeOf(centred, buildHierarchy(centred, merges));
  if (cuts.includes("adaptive")) out.adaptive = treeOf(centred, adaptiveHierarchy(centred, merges));
  return out;
}

/** D2's section tree (the default map). */
export function buildSectionTree(centred: readonly Float64Array[]): SectionTree {
  return buildSectionTrees(centred, ["d2"]).d2!;
}
