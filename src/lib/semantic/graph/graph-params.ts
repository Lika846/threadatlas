/**
 * The knowledge graph's URL state (G1). Pure, so the page, the drawing and tests share it.
 *
 * `/graph?focus=<conversation id>&open=<id>,<id>&themes=hide&view=graph`
 * - `focus`: the conversation the graph starts from (a stable conversation id: kept across
 *   re-imports of the same export).
 * - `open`: the expanded conversations, in the order they were expanded; that order is what keeps
 *   the layout stable (`layout.ts`). Ids that are no longer in the graph are dropped by the server.
 * - `themes=hide`: theme nodes hidden (they are still used to mark links across themes).
 * - `view=graph`: small screens show the drawing instead of the list.
 *
 * Only conversation ids reach the URL: never titles, theme, topic or section ids, which belong to
 * one state of the index.
 */

export type GraphParams = { focus: string | null; open: string[]; themes: boolean; view: "list" | "graph" };

/** Internal ids (cuid) and test ids: letters, digits, `_` and `-`. Anything else is ignored, never echoed. */
const ID = /^[A-Za-z0-9_-]{1,64}$/;
/** More `open` ids than this are ignored before any work (twice the expansion limit). */
export const OPEN_PARSE_LIMIT = 12;

type Raw = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined): string | null => (typeof v === "string" && v.length <= 2000 ? v : null);

export function parseGraphParams(raw: Raw): GraphParams {
  const f = one(raw.focus);
  const focus = f !== null && ID.test(f) ? f : null;
  const open: string[] = [];
  for (const id of (one(raw.open) ?? "").split(",")) if (ID.test(id) && id !== focus && !open.includes(id) && open.length < OPEN_PARSE_LIMIT) open.push(id);
  return { focus, open: focus === null ? [] : open, themes: one(raw.themes) !== "hide", view: one(raw.view) === "graph" ? "graph" : "list" };
}

/**
 * The global landscape's URL state (G1f), used when there is no `focus`:
 * `/graph?conversation=<id>&view=list`. `conversation`: the selected conversation; `view=list`:
 * the accessible list instead of the drawing. Ids only, as above.
 */
export type LandscapeParams = { conversation: string | null; view: "landscape" | "list" };

export function parseLandscapeParams(raw: Raw): LandscapeParams {
  const c = one(raw.conversation);
  return { conversation: c !== null && ID.test(c) ? c : null, view: one(raw.view) === "list" ? "list" : "landscape" };
}

export function graphHref(p: { focus: string; open?: readonly string[]; themes?: boolean; view?: "list" | "graph" }): string {
  const q = new URLSearchParams();
  q.set("focus", p.focus);
  if (p.open && p.open.length > 0) q.set("open", p.open.join(","));
  if (p.themes === false) q.set("themes", "hide");
  if (p.view === "graph") q.set("view", "graph");
  return `/graph?${q.toString()}`;
}
