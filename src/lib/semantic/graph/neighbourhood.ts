/**
 * The knowledge graph of one focus conversation (G1). Server-only. A derived read model: it
 * reads existing computations and stores nothing.
 *
 * - **One index state.** The related conversations of the focus and of every expanded
 *   conversation come from the shared related-conversations service (`related-host.ts`, in its
 *   worker thread), all from the state the focus's answer came from (`expectState`); if the index
 *   changes meanwhile, the graph is built again once from the new state. Theme memberships are
 *   used only when the cached section map was prepared from that same state; otherwise the graph
 *   is shown without themes and says so. So links from before and after a reindex are never
 *   combined, and expansions that are no longer connected are dropped.
 * - **No map preparation.** Themes come from the production section map only if it is already
 *   cached (`cachedProductionAtlas`): a graph request never starts that preparation (about 36 s
 *   on the large synthetic archive). While it runs, or before the map has been prepared since the
 *   last change, the similar conversations are shown at once, without themes.
 * - **Cost.** One related list per conversation in the focus or expanded (at most
 *   1 + `GRAPH_LIMITS.open`), computed in the worker (the first time a conversation is used in an
 *   index state, its passages' boilerplate check scans the index; remembered afterwards), plus
 *   one query for the links to the parts on the server thread. No pairwise computation over the
 *   archive, and no computation on the server thread beyond assembling the result.
 *
 * Titles and passages are imported text, returned as plain text and never logged.
 */
import type { DbClient } from "../../db/client";
import { RelatedUnavailableError, withLinks } from "../related/related.ts";
import { relatedBatch } from "../related/related-host.ts";
import { cachedProductionAtlas, type Atlas } from "../topics/atlas.ts";
import { withNaming } from "../topics/atlas-view.ts";
import { messageHrefs, targetKey } from "../topics/message-links.ts";
import { PRODUCTION_NAMING } from "../topics/naming-config.ts";
import { assembleGraph, type Graph, type Membership, type RelatedLike, type ThemeSource } from "./assemble.ts";

export type GraphResult =
  | { status: "ok"; graph: Graph; /** Link to the start of each part, by `targetKey`. */ partHref: ReadonlyMap<string, string> }
  | { status: "not-found" }
  | { status: "no-index"; title: string | null }
  | { status: "not-indexed"; title: string | null };

type ThemeLookup = { name: (theme: string) => string | null; membershipsOf: (conversation: string) => readonly Membership[] };
/** Built once per cached atlas object, and dropped with it. */
const lookups = new WeakMap<Atlas, ThemeLookup>();

/** Theme names (as the map shows them) and each conversation's memberships, from a section map or its fallback. */
export function themeLookup(atlas: Atlas): ThemeLookup {
  const known = lookups.get(atlas);
  if (known) return known;
  const shown = withNaming(atlas, PRODUCTION_NAMING);
  const names = new Map(shown.themes.map((t) => [t.id, t.name]));
  const byConversation = new Map<string, Membership[]>();
  if (atlas.sections) {
    const sections = new Map(atlas.sections.sections.map((s) => [s.key, s]));
    const first = new Set<string>();
    const seen = new Set<string>();
    for (const s of atlas.sections.sections)
      if (!seen.has(s.conversationId)) {
        seen.add(s.conversationId);
        first.add(s.key);
      }
    for (const a of atlas.sections.associations)
      byConversation.set(
        a.conversationId,
        a.themes.map((t) => ({
          theme: t.theme,
          primary: t.primary,
          weight: t.weight,
          via: t.via === "votes" ? "votes" : "sections",
          // A part that starts where the conversation does needs no link of its own.
          parts: t.sections.flatMap((k) => {
            const s = sections.get(k);
            return s && !first.has(k) ? [{ conversationId: s.conversationId, sourceNodeId: s.firstSourceNodeId }] : [];
          }),
        })),
      );
  } else
    for (const t of atlas.themes)
      for (const c of t.typical) byConversation.set(c.id, [{ theme: t.id, primary: true, weight: 1, via: "conversation", parts: [] }]);
  const lookup: ThemeLookup = { name: (id) => names.get(id) ?? null, membershipsOf: (id) => byConversation.get(id) ?? [] };
  lookups.set(atlas, lookup);
  return lookup;
}

/** Theme names and memberships from the cached section map, only if it was prepared from `state` (never prepares it). */
export async function themeSource(db: DbClient, state: string): Promise<ThemeSource> {
  const cached = await cachedProductionAtlas(db);
  if (cached.status !== "ready") return { status: cached.status };
  // Prepared from another state of the index (it changed in between): never combined.
  if (cached.state !== state) return { status: "unavailable" };
  const atlas = cached.atlas;
  if (!atlas.indexed || atlas.themes.length === 0) return { status: "unavailable" };
  return { status: atlas.method === "sections" ? "ready" : "fallback", ...themeLookup(atlas) };
}

export async function exploreGraph(db: DbClient, params: { focus: string; open: readonly string[] }): Promise<GraphResult> {
  const focus = await db.conversation.findUnique({ where: { id: params.focus }, select: { id: true, title: true, updatedAtSec: true } });
  if (!focus) return { status: "not-found" };
  // Once more if the index changed while the graph was being built: never two states in one graph.
  for (let attempt = 0; attempt < 2; attempt++) {
    const first = await relatedBatch(db, [focus.id]);
    if (first.status === "no-index") return { status: "no-index", title: focus.title };
    if (first.status === "state-changed") continue;
    const { state } = first;
    const own = withLinks(first.results.get(focus.id)!);
    if (own.status === "not-indexed") return { status: "not-indexed", title: focus.title };
    const themes = await themeSource(db, state);
    const related = async (id: string): Promise<readonly RelatedLike[]> => {
      if (id === focus.id) return own.related;
      const b = await relatedBatch(db, [id], { expectState: state });
      if (b.status !== "ok") throw new StateChanged();
      const r = withLinks(b.results.get(id)!);
      return r.status === "ok" ? r.related : [];
    };
    let graph: Graph;
    try {
      graph = await assembleGraph({ state, focus, open: params.open, related, themes });
    } catch (e) {
      if (e instanceof StateChanged) continue;
      throw e;
    }
    const targets = graph.memberships.flatMap((m) => m.parts);
    const partHref = targets.length > 0 ? await messageHrefs(db, targets).catch(() => new Map<string, string>()) : new Map<string, string>();
    return { status: "ok", graph, partHref };
  }
  throw new RelatedUnavailableError("index-changed");
}

class StateChanged extends Error {}

export { targetKey };
