/**
 * Section grouping and associations (ADR 0003, D2). Pure, no dependencies. Margins and group
 * numbering live in `fit.ts`, which the worker thread can load.
 *
 * - **Section tree.** Section vectors (the normalised mean of their chunks) are centred across
 *   all sections, as conversation vectors are, and cut by the production rules
 *   (`chooseTopicCut`, `chooseThemeCut`) into topics and themes (groups of two or more).
 * - **Associations** (`associate`, the one rule for every cut): a conversation is associated with
 *   the themes its sections fall in, weighted by the sections' share of its chunks:
 *   - the heaviest is primary (ties: the lower theme number);
 *   - any other is secondary, and is kept only if a supporting section fits that theme (a
 *     non-negative margin, `themeMargins`) and its sections hold at least `minSecondaryWeight`
 *     of the conversation's chunks.
 *
 *   Topic associations are the topics of the sections behind kept theme associations.
 * - **Margins** (`themeMargins`): a section's average similarity to the rest of its theme minus
 *   its highest average similarity to another theme. Computed from each theme's sum vector
 *   (the sum of dot products is the dot product with the sum), so no S × S matrix is needed.
 */
import { centre } from "../conversation-vectors.ts";
import { averageLinkage, chooseTopicCut, cutTree } from "../topics/hierarchy.ts";
import { chooseThemeCut } from "../topics/themes.ts";
import type { Section } from "./segment.ts";
import { groupsOfTwo, themeMargins, type ThemeCut } from "./fit.ts";

export { groupsOfTwo, themeMargins, type ThemeCut } from "./fit.ts";

export type Association = { cluster: number; weight: number; primary: boolean; kept: boolean; sections: number[] };

export type SectionGrouping = {
  centred: Float64Array[];
  topicCut: number;
  themeCut: number;
  /** Per section: theme (groups of two or more at the theme cut) or −1. */
  theme: Int32Array;
  themes: number;
  /** Per section: topic (groups of two or more at the topic cut) or −1. */
  topic: Int32Array;
  topics: number;
  margin: Float64Array;
  /** Per section: average similarity to the rest of its theme (NaN outside themes). */
  own: Float64Array;
  /** Per conversation: theme associations, heaviest first; then the topics behind kept ones. */
  themeAssociations: Association[][];
  topicAssociations: Association[][];
};

/**
 * Each conversation's theme associations under a cut, by D2's rule (see the file comment).
 * `chunks[s]`: section s's chunk count; `owner[s]`: its conversation.
 */
export function associate(cut: ThemeCut, centred: readonly Float64Array[], chunks: readonly number[], owner: readonly number[], conversations: number, minSecondaryWeight = 0): { associations: Association[][]; margin: Float64Array; own: Float64Array } {
  const { own, margin } = themeMargins(centred, cut);
  return { associations: associationsOf(cut, margin, chunks, owner, conversations, minSecondaryWeight), margin, own };
}

/** The association rule with known margins. */
export function associationsOf(cut: ThemeCut, margin: Float64Array, chunks: readonly number[], owner: readonly number[], conversations: number, minSecondaryWeight = 0): Association[][] {
  const bySection: number[][] = Array.from({ length: conversations }, () => []);
  owner.forEach((c, s) => bySection[c]!.push(s));
  return bySection.map((list) => {
    const total = list.reduce((a, s) => a + chunks[s]!, 0) || 1;
    const per = new Map<number, number[]>();
    for (const s of list) if (cut.theme[s]! >= 0) per.set(cut.theme[s]!, [...(per.get(cut.theme[s]!) ?? []), s]);
    const assoc: Association[] = [...per].map(([cluster, ss]) => ({ cluster, weight: ss.reduce((a, s) => a + chunks[s]!, 0) / total, primary: false, kept: false, sections: ss }));
    assoc.sort((a, b) => b.weight - a.weight || a.cluster - b.cluster);
    assoc.forEach((a, k) => {
      a.primary = k === 0;
      a.kept = a.primary || (a.weight >= minSecondaryWeight && a.sections.some((s) => margin[s]! >= 0));
    });
    return assoc;
  });
}

/** Topic associations: the topics of the sections behind kept theme associations, heaviest first. */
export function topicAssociationsOf(themeAssociations: readonly Association[][], topic: Int32Array, chunks: readonly number[], owner: readonly number[]): Association[][] {
  // Weights are shares of all the conversation's chunks, sections outside themes included.
  const total = new Float64Array(themeAssociations.length);
  owner.forEach((c, s) => (total[c]! += chunks[s]!));
  return themeAssociations.map((assoc, c) => {
    const topics = new Map<number, number[]>();
    for (const a of assoc) if (a.kept) for (const s of a.sections) if (topic[s]! >= 0) topics.set(topic[s]!, [...(topics.get(topic[s]!) ?? []), s]);
    const ta = [...topics].map(([cluster, ss]) => ({ cluster, weight: ss.reduce((a, s) => a + chunks[s]!, 0) / (total[c]! || 1), primary: false, kept: true, sections: ss }));
    ta.sort((a, b) => b.weight - a.weight || a.cluster - b.cluster);
    if (ta[0]) ta[0].primary = true;
    return ta;
  });
}

/** The section tree and each conversation's associations. `owner[s]`: the conversation of section s. */
export function groupSections(sections: readonly Section[], owner: readonly number[], conversations: number, opts: { minSecondaryWeight: number } = { minSecondaryWeight: 0 }): SectionGrouping {
  const centred = centre(sections.map((s) => s.vector));
  const n = centred.length;
  const merges = averageLinkage(centred);
  const topicCut = chooseTopicCut(n, merges);
  const themeCut = chooseThemeCut(n, merges, topicCut);
  const th = groupsOfTwo(cutTree(n, merges, themeCut));
  const tp = groupsOfTwo(cutTree(n, merges, topicCut));
  const chunks = sections.map((s) => s.chunks);
  const { associations, margin, own } = associate({ theme: th.id, themes: th.k }, centred, chunks, owner, conversations, opts.minSecondaryWeight);
  const topicAssociations = topicAssociationsOf(associations, tp.id, chunks, owner);
  return { centred, topicCut, themeCut, theme: th.id, themes: th.k, topic: tp.id, topics: tp.k, margin, own, themeAssociations: associations, topicAssociations };
}
