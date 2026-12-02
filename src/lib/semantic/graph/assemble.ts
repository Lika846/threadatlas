/**
 * The knowledge graph's read model (G1): a focus conversation, the conversations similar to it,
 * the neighbours of the conversations expanded so far, and the themes they belong to. Pure: the
 * server supplies each conversation's related conversations and theme memberships
 * (`neighbourhood.ts`), all from one state of the index.
 *
 * Nothing here is computed anew or stored: every edge comes from an existing computation and
 * says which (`provenance`).
 * - **Similar** (conversation ↔ conversation): the related conversations (`findRelated`'s top 5
 *   with similarity ≥ 0.35), with the passages that explain the link. Top-k is not symmetric, so
 *   each edge records which conversations' lists it came from (`foundBy`). Derived, never a stated
 *   relationship.
 * - **Theme membership** (conversation → theme): the production section map's associations,
 *   primary (mainly about) or secondary (touches on), from sections or chunk votes; on the
 *   whole-conversation fallback, the conversation's one theme.
 * - **Explicit relationships** don't exist yet; nothing here may look like one.
 *
 * **Expansion.** Nodes and edges are deduplicated: a neighbour that is already shown adds only an
 * edge. Expansions are applied in their URL order, so the graph (and its layout) grows the same
 * way every time. An expansion that would take the graph over `GRAPH_LIMITS.nodes` nodes is
 * refused whole, as are those beyond `GRAPH_LIMITS.open`; an id that is no longer in the graph
 * (it was collapsed, or the index changed) is dropped.
 *
 * **Themes.** Every conversation shows its primary theme; the focus and expanded conversations
 * also show the themes they touch on. Theme nodes count towards the node limit whether shown or
 * hidden, so hiding them never changes which expansions are possible.
 */
import type { MessageTarget } from "../topics/atlas-view.ts";
import { RELATED_LIMIT } from "../related/similarity.ts";

/** Internal, adjustable limits (owner decision, G1): readability, not tuned thresholds. */
export const GRAPH_LIMITS = { neighbours: RELATED_LIMIT, open: 6, nodes: 40 } as const;

export type Passage = { text: string; messageNumber: number; href: string };
/** A related conversation as `relatedIn` returns it. */
export type RelatedLike = { id: string; title: string | null; updatedAtSec: number | null; similarity: number; evidence: { focus: Passage; other: Passage } | null };
export type Membership = {
  theme: string;
  primary: boolean;
  /** Share of the conversation's chunks in the theme's sections (or voting for it); 1 for a whole conversation. */
  weight: number;
  via: "sections" | "votes" | "conversation";
  /** Where the conversation's parts on this theme start (section map only). */
  parts: MessageTarget[];
};
export type ThemeSource =
  | { status: "ready" | "fallback"; name: (theme: string) => string | null; membershipsOf: (conversation: string) => readonly Membership[] }
  | { status: "preparing" | "absent" | "unavailable" };

export type GraphConversation = {
  id: string;
  title: string | null;
  updatedAtSec: number | null;
  /** 0 for the focus, then one more than the conversation that first led to it. */
  depth: number;
  /** The conversation whose expansion (or the focus's list) first added it; null for the focus. */
  parent: string | null;
  expanded: boolean;
  /** Its primary theme, when themes are available. */
  primaryTheme: string | null;
};
export type GraphTheme = { id: string; name: string };
export type SimilarEdge = {
  kind: "similar";
  id: string;
  /** In the order the edge was first found: `a` found `b`. */
  a: string;
  b: string;
  similarity: number;
  /** The conversations whose related list contains the other one. */
  foundBy: string[];
  /** One passage from each side, or null when no passage is informative. */
  passages: { conversation: string; passage: Passage }[] | null;
  /** True when the two are mainly about different themes; null without themes. */
  acrossThemes: boolean | null;
  provenance: "related";
};
export type MembershipEdge = Membership & { kind: "theme"; id: string; conversation: string; provenance: "section-map" | "conversation-map" };
export type Graph = {
  /** The index state every edge was read from. */
  state: string;
  focus: string;
  /** Focus first, then in the order they were added. */
  conversations: GraphConversation[];
  /** In the order they were first needed. */
  themes: GraphTheme[];
  similar: SimilarEdge[];
  memberships: MembershipEdge[];
  /** The expansions applied, in order. */
  open: string[];
  refused: { id: string; reason: "nodes" | "open" }[];
  /** Expansions dropped because their conversation is no longer in the graph. */
  dropped: number;
  themeStatus: ThemeSource["status"];
};

const edgeId = (x: string, y: string) => (x < y ? `${x}~${y}` : `${y}~${x}`);

export async function assembleGraph(input: {
  state: string;
  focus: { id: string; title: string | null; updatedAtSec: number | null };
  open: readonly string[];
  related: (id: string) => Promise<readonly RelatedLike[]>;
  themes: ThemeSource;
  limits?: { neighbours: number; open: number; nodes: number };
}): Promise<Graph> {
  const limits = input.limits ?? GRAPH_LIMITS;
  const themes = input.themes.status === "ready" || input.themes.status === "fallback" ? input.themes : null;
  const conversations = new Map<string, GraphConversation>();
  const similar = new Map<string, SimilarEdge>();
  const themeIds = new Set<string>();
  const memberships = (id: string) => themes?.membershipsOf(id) ?? [];
  const named = (m: Membership) => themes?.name(m.theme) != null;
  /** The themes a conversation shows: its primary one, and all of them once it is the focus or expanded. */
  const shownThemes = (id: string, all: boolean) => memberships(id).filter((m) => named(m) && (all || m.primary)).map((m) => m.theme);

  const addConversation = (c: Omit<GraphConversation, "expanded" | "primaryTheme">, all: boolean) => {
    conversations.set(c.id, { ...c, expanded: false, primaryTheme: memberships(c.id).find((m) => m.primary && named(m))?.theme ?? null });
    for (const t of shownThemes(c.id, all)) themeIds.add(t);
  };
  const addEdges = (from: string, list: readonly RelatedLike[]) => {
    for (const r of list) {
      const id = edgeId(from, r.id);
      const passages = r.evidence ? [{ conversation: from, passage: r.evidence.focus }, { conversation: r.id, passage: r.evidence.other }] : null;
      const known = similar.get(id);
      if (known) {
        if (!known.foundBy.includes(from)) known.foundBy.push(from);
        known.passages ??= passages;
      } else similar.set(id, { kind: "similar", id, a: from, b: r.id, similarity: r.similarity, foundBy: [from], passages, acrossThemes: null, provenance: "related" });
    }
  };

  addConversation({ ...input.focus, depth: 0, parent: null }, true);
  const focusList = (await input.related(input.focus.id)).filter((r) => r.id !== input.focus.id).slice(0, limits.neighbours);
  for (const r of focusList) if (!conversations.has(r.id)) addConversation({ id: r.id, title: r.title, updatedAtSec: r.updatedAtSec, depth: 1, parent: input.focus.id }, false);
  addEdges(input.focus.id, focusList);
  conversations.get(input.focus.id)!.expanded = true;

  const open: string[] = [];
  const refused: Graph["refused"] = [];
  let dropped = 0;
  for (const id of input.open) {
    if (id === input.focus.id || open.includes(id)) continue;
    const node = conversations.get(id);
    if (!node) {
      dropped++;
      continue;
    }
    if (open.length >= limits.open) {
      refused.push({ id, reason: "open" });
      continue;
    }
    const list = (await input.related(id)).filter((r) => r.id !== id).slice(0, limits.neighbours);
    const fresh = list.filter((r) => !conversations.has(r.id));
    const newThemes = new Set([...shownThemes(id, true), ...fresh.flatMap((r) => shownThemes(r.id, false))].filter((t) => !themeIds.has(t)));
    if (conversations.size + themeIds.size + fresh.length + newThemes.size > limits.nodes) {
      refused.push({ id, reason: "nodes" });
      continue;
    }
    node.expanded = true;
    for (const t of shownThemes(id, true)) themeIds.add(t);
    for (const r of fresh) addConversation({ id: r.id, title: r.title, updatedAtSec: r.updatedAtSec, depth: node.depth + 1, parent: id }, false);
    addEdges(id, list);
    open.push(id);
  }

  for (const e of similar.values()) {
    const pa = conversations.get(e.a)?.primaryTheme ?? null;
    const pb = conversations.get(e.b)?.primaryTheme ?? null;
    e.acrossThemes = themes && pa !== null && pb !== null ? pa !== pb : null;
  }
  const membershipEdges: MembershipEdge[] = [];
  for (const c of conversations.values())
    for (const m of memberships(c.id))
      if (named(m) && (m.primary || c.expanded))
        membershipEdges.push({ ...m, kind: "theme", id: `${c.id}>${m.theme}`, conversation: c.id, provenance: input.themes.status === "fallback" ? "conversation-map" : "section-map" });
  return {
    state: input.state,
    focus: input.focus.id,
    conversations: [...conversations.values()],
    themes: [...themeIds].map((id) => ({ id, name: themes!.name(id)! })),
    similar: [...similar.values()],
    memberships: membershipEdges,
    open,
    refused,
    dropped,
    themeStatus: input.themes.status,
  };
}

/** The expansions left after collapsing `id`: it and every expanded conversation it led to. */
export function collapseOpen(graph: Pick<Graph, "conversations" | "open">, id: string): string[] {
  const parent = new Map(graph.conversations.map((c) => [c.id, c.parent]));
  const under = (x: string): boolean => {
    for (let p: string | null | undefined = x; p; p = parent.get(p)) if (p === id) return true;
    return false;
  };
  return graph.open.filter((x) => !under(x));
}
