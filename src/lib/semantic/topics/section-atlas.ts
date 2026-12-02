/**
 * The section-based map (`method: "sections"`, ADR 0003, D4.1b). Server-only. The map page's
 * default since D4.1e, in configuration C; the conversation map (`method: "topics"`) is the
 * user's alternative and the fallback.
 *
 * 1. **Sections** of every indexed conversation (`../sections/turns.ts`, D2's segmentation and
 *    defaults), from the existing chunk vectors: nothing is re-embedded and nothing is stored.
 * 2. **Tree** of the centred section vectors, cut into themes and topics by the conversation
 *    map's own rules, with each section's margin. On the server the whole of this function runs
 *    in the atlas's worker thread (`atlas-host.ts`, D4.1c.1) with the tree computed inline.
 * 3. **Associations** (D2's rule, `associationsOf`): a conversation's primary theme is the one
 *    holding most of its chunks; others are kept as secondaries when a section fits them.
 * 4. **Atlas.** Each conversation is placed under its primary theme (and there under its
 *    heaviest topic in that theme, or as loose). Kept secondaries are listed per theme in
 *    `secondary`, and every section and association is in `sections`, which the map page uses
 *    to show several themes per conversation (D4.1c, `atlas-view.ts`). A theme is listed when
 *    a conversation is associated with it, as its primary or a kept secondary, so a theme that
 *    conversations only touch on is listed too (with no topics).
 *
 * **Configurations (D4.1d, `section-config.ts`).** One call can assemble several configurations
 * from one segmentation and one average linkage (`computeSectionTrees`); production asks for C
 * alone, which computes only the adaptive cut and the votes (D4.1e):
 * - A (`baseline`): D2's cut, as above;
 * - B (`adaptive`): the frozen adaptive cut of the same tree (`../sections/tree.ts`);
 * - C (`adaptive-votes`): B's themes, plus secondary associations proposed by chunk votes
 *   (`../sections/votes.ts`, frozen σ). A vote-based association is marked `via: "votes"`; its
 *   weight is the share of the conversation's chunks that voted for the theme, and its sections
 *   are those holding the votes, most votes first, so "Go to the part" opens the strongest one.
 *   Votes never change a primary, a topic placement or a theme's members, so B and C have the
 *   same themes, topics and names.
 *
 * **Improved labels (D4.1d.1, `labels`; the production names since D4.1e).** Each listed theme also gets the
 * improved rule's label (`theme-labels.ts`) from the chunks of its sections; one labeler is
 * shared by the configurations, so each section's own names are computed once. Labels never
 * change a group, an association or the original names.
 *
 * **Identity.** A section's key is its conversation id and the export id of its first message
 * (`sectionKey`). Keys are deterministic (the same index and settings give the same keys) but
 * not permanent: a change in segmentation can change them. They exist only inside one atlas and
 * are never stored or put in URLs. Theme and topic ids come from their most typical section's
 * key, so they are URL state with the same caveat.
 *
 * **Size safeguard (provisional).** Above `SECTION_LIMIT` sections the tree is not built; the
 * caller shows the conversation map instead and says so (`fallback`). The limit bounds memory
 * (the tree keeps one S × S float32 matrix: 256 MB at 8,000); it is not a measured performance
 * limit.
 */
import type { DbClient } from "../../db/client";
import { centre, chunkVector, correctChunk, type CorrectedVectors } from "../conversation-vectors.ts";
import type { VectorCache } from "../search/vector-cache.ts";
import { associationsOf, topicAssociationsOf, type Association } from "../sections/group.ts";
import { SECTION_DEFAULTS } from "../sections/segment.ts";
import type { SectionCut, SectionTree, SectionTrees } from "../sections/tree.ts";
import { sectionKey, sectionsOf } from "../sections/turns.ts";
import { centringMean, CHUNK_VOTE_SHARE, tallyVotes, themeCentroids, votesOf } from "../sections/votes.ts";
import type { AtlasTheme, AtlasTopic } from "./atlas.ts";
import { conceptVectors, nameThemes } from "./concept-names.ts";
import { computeSectionTrees } from "./hierarchy-host.ts";
import { stableIds } from "./ids.ts";
import type { Lang } from "./lang.ts";
import { createNamer, displayName, typicalTitles } from "./naming.ts";
import { SECTION_CONFIG_PARTS, type SectionConfig } from "./section-config.ts";
import { chunkSpace, createLabeler, distinguishLabels, labelVocabulary, type ContentName, type Labeler, type ThemeLabel } from "./theme-labels.ts";
import { byRecency, type TopicConversation } from "./topics.ts";

/** Bump with any change to segmentation, its settings or how sections are grouped. */
export const SEGMENTER_VERSION = 1;

/** Provisional size safeguard (see the file comment). */
export const SECTION_LIMIT = 8000;

export type AtlasSection = {
  /** `<conversationId>:<first message's sourceNodeId>`: deterministic, not permanent. */
  key: string;
  conversationId: string;
  firstSourceNodeId: string;
  lastSourceNodeId: string;
  chunks: number;
  /** Theme and topic ids, or null outside them (or in a theme not listed). */
  theme: string | null;
  topic: string | null;
};

export type SectionAssociation = {
  theme: string;
  /** Share of the conversation's chunks in this theme's sections (or, `via: "votes"`, voting for it). */
  weight: number;
  primary: boolean;
  /** Keys of the supporting sections. */
  sections: string[];
  /** Configuration C: a secondary association proposed by chunk votes, not by a section in the theme. */
  via?: "votes";
};

export type AtlasSections = {
  segmenterVersion: number;
  /** The configuration this map was assembled with (D4.1d; C in production). */
  config: SectionConfig;
  /** Sections in the tree. */
  total: number;
  limit: number;
  /** In conversation order (`source`, `sourceId`), then reading order. */
  sections: AtlasSection[];
  /** Kept associations of each conversation with any, primary first. */
  associations: { conversationId: string; themes: SectionAssociation[] }[];
};

export type SectionThemes = { cuts: { topic: number; theme: number } | null; themes: AtlasTheme[]; other: TopicConversation[]; sections: AtlasSections };

/**
 * The section map, or `tooLarge` with the section count when it is over the safeguard.
 * `grouped`: the first requested configuration; `variants`: every requested one.
 */
export type SectionsResult = { ok: true; grouped: SectionThemes; variants: Partial<Record<SectionConfig, SectionThemes>> } | { ok: false; reason: "too-many-sections"; sections: number; limit: number };

export type SectionsOptions = {
  limit?: number;
  /** The tree cut each requested way (default: in the tree's worker thread). */
  trees?: (centred: readonly Float64Array[], cuts: readonly SectionCut[]) => Promise<SectionTrees>;
  /** Configurations to assemble (default: the baseline only). */
  configs?: readonly SectionConfig[];
  /** Also label every listed theme by the improved rule (`AtlasTheme.improved`, D4.1d.1). */
  labels?: boolean;
};

export async function sectionsAtlas(db: DbClient, rows: readonly TopicConversation[], cache: VectorCache, cv: CorrectedVectors, langs: () => Lang[], opts: SectionsOptions = {}): Promise<SectionsResult> {
  const limit = opts.limit ?? SECTION_LIMIT;
  const configs: readonly SectionConfig[] = opts.configs && opts.configs.length > 0 ? opts.configs : ["baseline"];
  const run = await sectionsOf(db, cache, cv, SECTION_DEFAULTS);

  // Where each section's chunks start in its conversation's used chunks, and its key.
  const offset: number[] = [];
  const keyOf: string[] = [];
  {
    let last = -1;
    let at = 0;
    run.sections.forEach((s, i) => {
      const c = run.owner[i]!;
      if (c !== last) [last, at] = [c, 0];
      offset.push(at);
      at += s.chunks;
      keyOf.push(sectionKey(cv.ids[c]!, run.layouts[c]!.turnNodes[s.firstTurn]?.[0] ?? ""));
    });
  }
  // Usable sections only: a conversation whose chunks were all left out has an empty one.
  const keep = run.sections.flatMap((s, i) => (s.chunks > 0 && s.vector.length === cache.dims ? [i] : []));
  if (keep.length > limit) return { ok: false, reason: "too-many-sections", sections: keep.length, limit };
  const sections = keep.map((i) => run.sections[i]!);
  const owner = keep.map((i) => run.owner[i]!);
  const keys = keep.map((i) => keyOf[i]!);
  const chunks = sections.map((s) => s.chunks);
  const n = cv.ids.length;
  /** Vector-cache indices of section s's used chunks. */
  const usedOf = (s: number) => {
    const i = keep[s]!;
    return run.layouts[owner[s]!]!.used.slice(offset[i]!, offset[i]! + chunks[s]!);
  };

  // O(S²), once for every configuration: in the tree's worker thread, or inline inside the atlas's worker (D4.1c.1).
  const vectors = sections.map((s) => s.vector);
  const centred = centre(vectors);
  const cuts = [...new Set(configs.map((c) => SECTION_CONFIG_PARTS[c].cut))];
  const trees = await (opts.trees ?? computeSectionTrees)(centred, cuts);

  const byId = new Map(rows.map((r) => [r.id, r]));
  const conv = (c: number) => byId.get(cv.ids[c]!);
  const present = (cs: readonly number[]) => cs.map(conv).filter((x): x is TopicConversation => x !== undefined);
  let namer: ReturnType<typeof createNamer> | null = null;
  const words = (members: readonly number[]) => {
    if (!namer) {
      const ls = langs();
      namer = createNamer(cv.ids.map((id, i) => ({ title: byId.get(id)?.title ?? null, text: "", lang: ls[i] })));
    }
    return namer.name(members).words;
  };
  // Names from the vocabulary depend only on the themes, so B and C share them.
  const vocabularyOf = new Map<SectionCut, (string | null)[]>();
  const vocabulary = (cut: SectionCut, tree: SectionTree) => {
    let names = vocabularyOf.get(cut);
    if (!names) {
      // The vocabulary from the chunks of the theme's sections, then title words, then a title.
      names = nameThemes(
        tree.hierarchy.themes.map((t) => {
          const sum = new Float64Array(cache.dims);
          for (const s of t.members)
            for (const u of usedOf(s)) {
              const v = chunkVector(cache, u);
              for (let d = 0; d < cache.dims; d++) sum[d]! += v[d]!;
            }
          return sum;
        }),
        conceptVectors(),
      );
      vocabularyOf.set(cut, names);
    }
    return names;
  };
  // The improved labels' space (D4.1d.1): every kept section's used chunks, shared by the configurations.
  let sharedLabeler: Labeler | null = null;
  const labeler = () => (sharedLabeler ??= createLabeler(chunkSpace(cache.dims, sections.length, usedOf, (u) => chunkVector(cache, u)), labelVocabulary()));
  // Chunk votes' inputs (configuration C only): each conversation's kept sections, and the mean `centre` subtracted.
  const sectionsOfConversation: number[][] = Array.from({ length: n }, () => []);
  owner.forEach((c, s) => sectionsOfConversation[c]!.push(s));
  const mean = configs.some((c) => SECTION_CONFIG_PARTS[c].votes) ? centringMean(vectors) : null;

  /** Kept associations plus chunk-vote proposals (marked), per conversation. */
  type Kept = Association & { votes?: boolean };
  const withVotes = (tree: SectionTree, assoc: readonly Association[][]): Kept[][] => {
    const centroids = themeCentroids(centred, tree.theme, tree.hierarchy.themes.length);
    return assoc.map((a, c) => {
      const kept: Kept[] = a.filter((x) => x.kept);
      if (kept.length === 0 || centroids.length === 0) return kept;
      const list = sectionsOfConversation[c]!;
      const from: number[] = [];
      const chunkVectors = list.flatMap((s) =>
        usedOf(s).map((u) => {
          from.push(s);
          return correctChunk(chunkVector(cache, u), cv.means.get(cv.chunkLang[u]!)!);
        }),
      );
      const votes = votesOf(chunkVectors, centroids, mean!);
      for (const p of tallyVotes(votes, kept, CHUNK_VOTE_SHARE)) {
        const count = new Map<number, number>();
        votes.forEach((v, k) => v.theme === p.cluster && count.set(from[k]!, (count.get(from[k]!) ?? 0) + 1));
        const supporting = [...count].sort((x, y) => y[1] - x[1] || x[0] - y[0]).map(([s]) => s);
        const voted = [...count.values()].reduce((x, y) => x + y, 0);
        kept.push({ cluster: p.cluster, weight: voted / (votes.length || 1), primary: false, kept: true, sections: supporting, votes: true });
      }
      return kept;
    });
  };

  const assemble = (config: SectionConfig): SectionThemes => {
    const parts = SECTION_CONFIG_PARTS[config];
    const tree = trees[parts.cut]!;
    const themes = tree.hierarchy.themes;
    const d2 = associationsOf({ theme: tree.theme, themes: themes.length }, tree.margin, chunks, owner, n, SECTION_DEFAULTS.minSecondaryWeight);
    // Topics come from section-based associations only: votes add themes, never topic placements.
    const topicAssoc = topicAssociationsOf(d2, tree.topic, chunks, owner);
    const assoc: Kept[][] = parts.votes ? withVotes(tree, d2) : d2;

    // A conversation's best position in a typical-first list of sections.
    const firstRanks = (list: readonly number[]) => {
      const r = new Map<number, number>();
      list.forEach((s, i) => r.has(owner[s]!) || r.set(owner[s]!, i));
      return r;
    };
    const typicalOrder = (cs: readonly number[], list: readonly number[]) => {
      const r = firstRanks(list);
      return [...cs].sort((a, b) => (r.get(a) ?? Infinity) - (r.get(b) ?? Infinity) || a - b);
    };

    // Ids: from the most typical section's key. Topics: global number → (theme, position).
    const themeIds = stableIds("th-", themes.map((t) => keys[t.members[0]!]!));
    const topicPlace = new Map<number, { theme: number; k: number }>();
    const topicIds = themes.map((t, ti) => {
      t.topics.forEach((m, k) => topicPlace.set(tree.topic[m[0]!]!, { theme: ti, k }));
      return stableIds(`${themeIds[ti]}.tp-`, t.topics.map((m) => keys[m[0]!]!));
    });

    // Each conversation's place: its primary theme, and there its heaviest topic (or loose).
    const primaries: number[][] = themes.map(() => []);
    const inTopic: number[][][] = themes.map((t) => t.topics.map(() => []));
    const loose: number[][] = themes.map(() => []);
    const secondaries: { c: number; weight: number }[][] = themes.map(() => []);
    const other: number[] = [];
    assoc.forEach((a, c) => {
      const primary = a.find((x) => x.primary);
      if (!primary) return void other.push(c);
      primaries[primary.cluster]!.push(c);
      const topic = topicAssoc[c]!.map((x) => topicPlace.get(x.cluster)!).find((p) => p.theme === primary.cluster);
      if (topic) inTopic[primary.cluster]![topic.k]!.push(c);
      else loose[primary.cluster]!.push(c);
      for (const x of a) if (x.kept && !x.primary) secondaries[x.cluster]!.push({ c, weight: x.weight });
    });

    const vocab = vocabulary(parts.cut, tree);
    // Listed: themes with a conversation associated (as its primary or a kept secondary; D4.1c),
    // and topics with a conversation placed there.
    const listed = primaries.map((cs, ti) => present(cs).length > 0 || present(secondaries[ti]!.map((x) => x.c)).length > 0);
    const topicListed = inTopic.map((ts, ti) => ts.map((cs) => listed[ti]! && present(cs).length > 0));
    const typicals = themes.map((t, ti) => present(typicalOrder(primaries[ti]!, t.members)));
    const secondaryLists = themes.map((t, ti) => {
      const r = firstRanks(t.members);
      return present(secondaries[ti]!.sort((a, b) => b.weight - a.weight || (r.get(a.c) ?? Infinity) - (r.get(b.c) ?? Infinity) || a.c - b.c).map((x) => x.c));
    });
    // A theme named from its content: its main conversations' title words (or, with none, its sections' conversations'), then a title.
    const contentOf = (ti: number): ContentName => ({
      words: words(primaries[ti]!.length > 0 ? primaries[ti]! : [...new Set(themes[ti]!.members.map((s) => owner[s]!))]),
      title: typicalTitles((typicals[ti]!.length > 0 ? typicals[ti]! : secondaryLists[ti]!).map((c) => c.title), 1)[0] ?? null,
    });
    // D4.1d.1: the improved labels, from the chunks of each theme's sections (distinguished among the listed themes).
    const improved: (ThemeLabel | undefined)[] = [];
    if (opts.labels) {
      const shown = themes.flatMap((_, ti) => (listed[ti] ? [ti] : []));
      const own = labeler().label(
        shown.map((ti) => themes[ti]!.members),
        (k) => contentOf(shown[k]!),
      );
      distinguishLabels(own, (k) => contentOf(shown[k]!)).forEach((l, k) => (improved[shown[k]!] = l));
    }
    const atlasThemes: AtlasTheme[] = themes.map((t, ti) => {
      const typical = typicals[ti]!;
      const secondary = secondaryLists[ti]!;
      let name = vocab[ti] ?? null;
      let nameSource: AtlasTheme["nameSource"] = "vocabulary";
      if (name === null) {
        const { words: w, title } = contentOf(ti);
        name = displayName(w, title ? [title] : []);
        nameSource = w.length > 0 ? "words" : "title";
      }
      const topics: AtlasTopic[] = t.topics.map((m, k) => {
        const members = present(typicalOrder(inTopic[ti]![k]!, m));
        return { id: topicIds[ti]![k]!, titles: typicalTitles(members.map((c) => c.title), 2), conversations: [...members].sort(byRecency) };
      });
      return { id: themeIds[ti]!, name, nameSource, typical, topics: topics.filter((_, k) => topicListed[ti]![k]), loose: present(loose[ti]!).sort(byRecency), secondary, ...(improved[ti] ? { improved: improved[ti] } : {}) };
    });

    const themeIdOf = (k: number) => (k >= 0 && listed[k] ? themeIds[k]! : null);
    const topicIdOf = (k: number) => {
      const p = k >= 0 ? topicPlace.get(k) : undefined;
      return p && topicListed[p.theme]![p.k] ? topicIds[p.theme]![p.k]! : null;
    };
    const atlasSections: AtlasSection[] = sections.map((s, j) => {
      const nodes = run.layouts[owner[j]!]!.turnNodes;
      return { key: keys[j]!, conversationId: cv.ids[owner[j]!]!, firstSourceNodeId: nodes[s.firstTurn]![0], lastSourceNodeId: nodes[s.lastTurn]![1], chunks: s.chunks, theme: themeIdOf(tree.theme[j]!), topic: topicIdOf(tree.topic[j]!) };
    });
    const associations = assoc.flatMap((a, c) => {
      const themesOf = a
        .filter((x) => x.kept && listed[x.cluster])
        .map((x): SectionAssociation => ({ theme: themeIds[x.cluster]!, weight: x.weight, primary: x.primary, sections: x.sections.map((s) => keys[s]!), ...(x.votes ? { via: "votes" as const } : {}) }));
      return themesOf.length > 0 ? [{ conversationId: cv.ids[c]!, themes: themesOf }] : [];
    });

    const h = tree.hierarchy;
    return {
      cuts: h.topicCut !== null && h.themeCut !== null ? { topic: h.topicCut, theme: h.themeCut } : null,
      themes: atlasThemes.filter((_, ti) => listed[ti]),
      other: present(other).sort(byRecency),
      sections: { segmenterVersion: SEGMENTER_VERSION, config, total: sections.length, limit, sections: atlasSections, associations },
    };
  };

  const variants: Partial<Record<SectionConfig, SectionThemes>> = {};
  for (const config of configs) variants[config] ??= assemble(config);
  return { ok: true, grouped: variants[configs[0]!]!, variants };
}
