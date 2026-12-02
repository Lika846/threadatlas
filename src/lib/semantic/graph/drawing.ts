/**
 * What the knowledge graph's drawing shows (G1): positioned nodes and typed edges, built from the
 * graph and its layout on the server, so the browser receives plain data and computes nothing.
 * Pure.
 *
 * Every node links to its entry in the list next to the drawing, which holds the evidence and
 * the actions (open, expand, collapse, make the focus, show on the map). The list is the
 * drawing's accessible equivalent, so the drawing never holds anything the list doesn't.
 */
import { displayTitle } from "../../conversations/display.ts";
import type { Graph } from "./assemble.ts";
import { radialLayout } from "./layout.ts";

export type DrawingNode = { id: string; kind: "focus" | "conversation" | "theme"; label: string; ariaLabel: string; href: string; x: number; y: number };
export type DrawingEdge = {
  id: string;
  source: string;
  target: string;
  /** `similar`: similar in meaning (dashed, with its score); `primary` / `secondary`: theme membership (dotted). */
  kind: "similar" | "primary" | "secondary";
  label: string | null;
  /** A similarity link between conversations mainly about different themes. */
  across: boolean;
};
export type GraphDrawingData = { state: string; nodes: DrawingNode[]; edges: DrawingEdge[] };

export const conversationAnchor = (id: string) => `c-${id}`;
export const themeAnchor = (id: string) => `t-${id}`;

export function drawingData(graph: Graph, opts: { showThemes: boolean; listHref: string }): GraphDrawingData {
  const memberships = opts.showThemes ? graph.memberships : [];
  const themes = opts.showThemes ? graph.themes : [];
  const layout = radialLayout({
    conversations: graph.conversations.map((c) => ({ id: c.id, parent: c.parent })),
    themes: themes.map((t) => ({ id: t.id, members: memberships.filter((m) => m.theme === t.id).map((m) => m.conversation) })),
  });
  // Nodes in the list's order (each conversation followed by those it led to), so Tab moves
  // through the drawing as through the list; positions don't depend on this order.
  const children = new Map<string, typeof graph.conversations>();
  for (const c of graph.conversations) if (c.parent) children.set(c.parent, [...(children.get(c.parent) ?? []), c]);
  const listOrder: typeof graph.conversations = [];
  const visit = (c: (typeof graph.conversations)[number]) => {
    listOrder.push(c);
    for (const k of children.get(c.id) ?? []) visit(k);
  };
  if (graph.conversations[0]) visit(graph.conversations[0]);
  const nodes: DrawingNode[] = listOrder.map((c) => {
    const title = displayTitle(c.title);
    const focus = c.id === graph.focus;
    const p = layout.conversations.get(c.id)!;
    return {
      id: `c:${c.id}`,
      kind: focus ? "focus" : "conversation",
      label: title,
      ariaLabel: `${title}${focus ? ", the focus" : c.expanded ? ", expanded" : ""}: show in the list`,
      href: `${opts.listHref}#${conversationAnchor(c.id)}`,
      ...p,
    };
  });
  for (const t of themes) {
    const n = memberships.filter((m) => m.theme === t.id).length;
    nodes.push({
      id: `t:${t.id}`,
      kind: "theme",
      label: t.name,
      ariaLabel: `Theme: ${t.name}, ${n} ${n === 1 ? "conversation" : "conversations"} here: show in the list`,
      href: `${opts.listHref}#${themeAnchor(t.id)}`,
      ...layout.themes.get(t.id)!,
    });
  }
  const edges: DrawingEdge[] = graph.similar.map((e) => ({ id: `s:${e.id}`, source: `c:${e.a}`, target: `c:${e.b}`, kind: "similar", label: e.similarity.toFixed(2), across: e.acrossThemes === true }));
  for (const m of memberships) edges.push({ id: `m:${m.id}`, source: `c:${m.conversation}`, target: `t:${m.theme}`, kind: m.primary ? "primary" : "secondary", label: null, across: false });
  return { state: graph.state, nodes, edges };
}
