/**
 * The map page's state in its URL (phase 2): which grouping, which theme or topic is selected,
 * and which view small screens show. Pure; shared by the page, the outline, the panel and the
 * map, so they always agree. Back and reload restore everything, because the page renders
 * from these parameters alone.
 *
 * - No `method`: the section-based map (ADR 0003), the default since D4.1e. `method=sections`
 *   (earlier links) names it too.
 * - `method=conversations`: the map of whole conversations, themes → topics (`method=topics`, the
 *   internal name, is read as the same). Kept in every map link, so the chosen grouping stays
 *   while a theme, topic or view is chosen, and Back and reload restore it.
 * - `method=kmeans`: the k-means baseline of whole conversations.
 * - `config=baseline` / `config=adaptive`: the section map's evaluation configuration A or B
 *   (D4.1d, `section-config.ts`); C, the production configuration, is the default. Kept in every
 *   map link, also while the conversation map is shown, so switching back restores it. The page
 *   honours it only when the server enables map experiments.
 * - `naming=original`: the original theme names (D4.1d.1, `naming-config.ts`) on either map,
 *   independent of `config`; the improved names are the default. Kept in every map link like
 *   it, and honoured only with map experiments. Names only: the groups and their ids are the
 *   same under both namings.
 * - `theme=<id>`: a theme, or `other` / `ungrouped` for those lists.
 * - `topic=<id>`: a topic of the selected theme (`loose` for its conversations in no topic).
 * - `view=map`: small screens show the map instead of the list (large screens show both).
 * - `all=1`: the panel lists every conversation of the selection, not the first `PANEL_LIMIT`.
 * - `conversation=<id>`: a selected conversation (G1), set by links from the conversation page
 *   and the knowledge graph. Without `theme`, its main theme is selected. The panel then shows it
 *   with a link to its connections in the knowledge graph. Not kept when another theme or topic
 *   is chosen (map links are built from `baseOf`).
 * - Earlier links (`view=list&open=<id>`) still open the theme or topic they named.
 */
import type { Atlas, AtlasMethod, AtlasTheme, AtlasTopic } from "./atlas.ts";
import { parseThemeNaming, PRODUCTION_NAMING, type ThemeNaming } from "./naming-config.ts";
import { parseSectionConfig, PRODUCTION_SECTION_CONFIG, type SectionConfig } from "./section-config.ts";
import type { TopicConversation } from "./topics.ts";

/** Conversations the panel lists before "Show all". */
export const PANEL_LIMIT = 50;

export type AtlasParams = { method: AtlasMethod; config: SectionConfig; naming: ThemeNaming; theme: string | null; topic: string | null; view: "list" | "map"; all: boolean; conversation: string | null };

type Raw = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined): string | null => (typeof v === "string" && v.length <= 200 ? v : null);

/** Reads the parameters (unknown values are ignored, never echoed). */
export function parseAtlasParams(raw: Raw): AtlasParams {
  const m = one(raw.method);
  const method: AtlasMethod = m === "kmeans" ? m : m === "conversations" || m === "topics" ? "topics" : "sections";
  let theme = one(raw.theme);
  let topic = one(raw.topic);
  const open = one(raw.open);
  if (theme === null && open !== null) {
    // An earlier list link: a topic id starts with its theme's id ("th-….tp-…").
    const dot = open.indexOf(".tp-");
    theme = dot > 0 ? open.slice(0, dot) : open;
    topic = dot > 0 ? open : null;
  }
  const conversation = one(raw.conversation);
  return {
    method,
    config: parseSectionConfig(one(raw.config)),
    naming: parseThemeNaming(one(raw.naming)),
    theme,
    topic: theme === null ? null : topic,
    view: one(raw.view) === "map" ? "map" : "list",
    all: one(raw.all) === "1",
    conversation: conversation !== null && /^[A-Za-z0-9_-]{1,64}$/.test(conversation) ? conversation : null,
  };
}

/**
 * The parameters the page honours (D4.1e): with map experiments, as given; without them (normal
 * production), the evaluation settings are ignored: configuration C and the improved names.
 */
export function honouredParams(p: AtlasParams, experiments: boolean): AtlasParams {
  return experiments ? p : { ...p, config: PRODUCTION_SECTION_CONFIG, naming: PRODUCTION_NAMING };
}

type Base = Pick<AtlasParams, "method" | "config" | "naming" | "view">;
/** The links' common part: the grouping, its configuration, the naming and the small-screen view. */
export const baseOf = (p: Base): Base => ({ method: p.method, config: p.config, naming: p.naming, view: p.view });

/** The URL of a state; parameters at their defaults (the section map, C, improved names) are left out. */
export function atlasHref(p: Partial<AtlasParams>): string {
  const q = new URLSearchParams();
  if (p.method === "kmeans") q.set("method", "kmeans");
  else if (p.method === "topics") q.set("method", "conversations");
  if (p.config && p.config !== PRODUCTION_SECTION_CONFIG) q.set("config", p.config);
  if (p.naming && p.naming !== PRODUCTION_NAMING) q.set("naming", p.naming);
  if (p.theme) q.set("theme", p.theme);
  if (p.theme && p.topic) q.set("topic", p.topic);
  if (p.view === "map") q.set("view", "map");
  if (p.all) q.set("all", "1");
  if (p.conversation) q.set("conversation", p.conversation);
  const s = q.toString();
  return s ? `/map?${s}` : "/map";
}

/**
 * The atlas as shown under a naming (D4.1d.1): with `improved`, each theme's name is its improved
 * label where the atlas has one (prepared with map experiments); nothing else changes, so the
 * groups, ids, topics and associations are the same objects under both namings.
 */
export function withNaming(atlas: Atlas, naming: ThemeNaming): Atlas {
  if (naming !== "improved" || !atlas.themes.some((t) => t.improved)) return atlas;
  return { ...atlas, themes: atlas.themes.map((t) => (t.improved ? { ...t, name: t.improved.name } : t)) };
}

export type Selection =
  | { kind: "none" }
  | { kind: "theme"; theme: AtlasTheme }
  | { kind: "topic"; theme: AtlasTheme; topic: AtlasTopic }
  | { kind: "loose"; theme: AtlasTheme }
  | { kind: "other" }
  | { kind: "ungrouped" };

/** What the parameters select in this atlas; an id that no longer exists selects nothing. */
export function selectionOf(atlas: Pick<Atlas, "themes" | "other" | "ungrouped">, p: AtlasParams): Selection {
  if (p.theme === "other" && atlas.other.length > 0) return { kind: "other" };
  if (p.theme === "ungrouped" && atlas.ungrouped.length > 0) return { kind: "ungrouped" };
  const theme = atlas.themes.find((t) => t.id === p.theme);
  if (!theme) return { kind: "none" };
  if (p.topic === "loose" && theme.loose.length > 0 && theme.topics.length > 0) return { kind: "loose", theme };
  const topic = theme.topics.find((t) => t.id === p.topic);
  return topic ? { kind: "topic", theme, topic } : { kind: "theme", theme };
}

/** A conversation of the atlas by id (in any theme or list), or null. */
export function atlasConversation(atlas: Pick<Atlas, "themes" | "other" | "ungrouped">, id: string): TopicConversation | null {
  for (const t of atlas.themes) {
    const c = t.typical.find((x) => x.id === id) ?? t.secondary?.find((x) => x.id === id);
    if (c) return c;
  }
  return atlas.other.find((x) => x.id === id) ?? atlas.ungrouped.find((x) => x.id === id) ?? null;
}

/** The theme a conversation is mainly about: its primary association, or the theme listing it (whole conversations). */
export function mainThemeOf(atlas: Pick<Atlas, "themes" | "sections">, id: string): string | null {
  const listed = new Set(atlas.themes.map((t) => t.id));
  if (atlas.sections) {
    const main = atlas.sections.associations.find((a) => a.conversationId === id)?.themes.find((x) => x.primary);
    return main && listed.has(main.theme) ? main.theme : null;
  }
  return atlas.themes.find((t) => t.typical.some((x) => x.id === id))?.id ?? null;
}

/** The themes a conversation is associated with (section map): its main theme first. */
export function themesOf(atlas: Pick<Atlas, "themes" | "sections">, id: string): { main: ThemeRef | null; also: ThemeRef[] } {
  const ref = new Map(atlas.themes.map((t) => [t.id, { id: t.id, name: t.name }]));
  const main = mainThemeOf(atlas, id);
  const also = (atlas.sections?.associations.find((a) => a.conversationId === id)?.themes ?? []).filter((x) => !x.primary && ref.has(x.theme)).map((x) => ref.get(x.theme)!);
  return { main: main ? ref.get(main)! : null, also };
}

/** The conversations the panel lists for a selection, in its order. */
export function selectionConversations(atlas: Pick<Atlas, "other" | "ungrouped">, s: Selection): readonly TopicConversation[] {
  switch (s.kind) {
    case "theme":
      return s.theme.typical;
    case "topic":
      return s.topic.conversations;
    case "loose":
      return s.theme.loose;
    case "other":
      return atlas.other;
    case "ungrouped":
      return atlas.ungrouped;
    default:
      return [];
  }
}

/** A topic's display name: its two most typical titles. */
export function topicName(t: Pick<AtlasTopic, "titles">): string {
  return t.titles.length > 0 ? t.titles.join(" / ") : "Untitled conversations";
}

/**
 * A theme's conversation count in the outline and on the map. On the section map: the
 * conversations mainly about it and those that also touch on it (each counted once).
 */
export function themeCount(t: Pick<AtlasTheme, "typical" | "secondary">): number {
  return t.typical.length + (t.secondary?.length ?? 0);
}

/** Themes listed as related to the selected one (section map). */
export const RELATED_THEMES = 3;

export type ThemeRef = { id: string; name: string };
/** A message to link to: a conversation and the export id of its message. */
export type MessageTarget = { conversationId: string; sourceNodeId: string };

/**
 * What the section map adds to the panel for a selected theme, topic or loose list (D4.1c).
 * Built from `atlas.sections`; section keys stay inside it and never reach a URL: a part of a
 * conversation is linked by its first message (`MessageTarget`), as search results are.
 */
export type SectionDetails = {
  /** Conversations that touch on the selected theme but are mainly about another, strongest first. */
  secondary: readonly TopicConversation[];
  /** Per conversation listed: its main theme, when it is not the selected one. */
  mainTheme: ReadonlyMap<string, ThemeRef>;
  /** Per conversation listed: its other themes (neither the selected one nor its main theme). */
  alsoIn: ReadonlyMap<string, readonly ThemeRef[]>;
  /** Per conversation listed: where its part on the selected theme starts, unless at its beginning. */
  partStart: ReadonlyMap<string, MessageTarget>;
  /** Themes sharing the most conversations with the selected one (at most `RELATED_THEMES`). */
  related: readonly { theme: ThemeRef; shared: number }[];
};

/** The section map's details for a selection, or null (other methods, or no theme selected). */
export function sectionDetails(atlas: Pick<Atlas, "themes" | "sections">, s: Selection, p: Pick<AtlasParams, "all">): SectionDetails | null {
  if (!atlas.sections || (s.kind !== "theme" && s.kind !== "topic" && s.kind !== "loose")) return null;
  const selected = s.theme.id;
  const ref = new Map(atlas.themes.map((t) => [t.id, { id: t.id, name: t.name }]));
  const assoc = new Map(atlas.sections.associations.map((a) => [a.conversationId, a.themes]));
  const firstSection = new Map<string, string>();
  const sectionByKey = new Map(atlas.sections.sections.map((x) => [x.key, x]));
  for (const x of atlas.sections.sections) if (!firstSection.has(x.conversationId)) firstSection.set(x.conversationId, x.key);

  const secondary = s.kind === "theme" ? (s.theme.secondary ?? []) : [];
  const cut = <T,>(xs: readonly T[]) => (p.all ? xs : xs.slice(0, PANEL_LIMIT));
  const listed = [...cut(selectionConversations({ other: [], ungrouped: [] }, s)), ...cut(secondary)];

  const mainTheme = new Map<string, ThemeRef>();
  const alsoIn = new Map<string, ThemeRef[]>();
  const partStart = new Map<string, MessageTarget>();
  for (const c of listed) {
    const themes = assoc.get(c.id) ?? [];
    const main = themes.find((x) => x.primary);
    if (main && main.theme !== selected && ref.has(main.theme)) mainTheme.set(c.id, ref.get(main.theme)!);
    const others = themes.filter((x) => x.theme !== selected && !x.primary && ref.has(x.theme)).map((x) => ref.get(x.theme)!);
    if (others.length > 0) alsoIn.set(c.id, others);
    const here = themes.find((x) => x.theme === selected);
    const first = here ? sectionByKey.get(here.sections[0] ?? "") : undefined;
    if (first && first.key !== firstSection.get(c.id)) partStart.set(c.id, { conversationId: c.id, sourceNodeId: first.firstSourceNodeId });
  }

  // Related themes: by the number of conversations associated with both.
  const shared = new Map<string, number>();
  for (const a of atlas.sections.associations)
    if (a.themes.some((x) => x.theme === selected)) for (const x of a.themes) if (x.theme !== selected && ref.has(x.theme)) shared.set(x.theme, (shared.get(x.theme) ?? 0) + 1);
  const order = new Map(atlas.themes.map((t, i) => [t.id, i]));
  const related = [...shared]
    .sort((a, b) => b[1] - a[1] || order.get(a[0])! - order.get(b[0])!)
    .slice(0, RELATED_THEMES)
    .map(([id, n]) => ({ theme: ref.get(id)!, shared: n }));
  return { secondary, mainTheme, alsoIn, partStart, related };
}
