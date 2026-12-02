/**
 * The global semantic landscape's browser-side model (G1f). Pure and client-safe: it turns the
 * overview (`GET /api/graph`, `global-graph.ts`) into what the page draws and lists, and never
 * changes a position, an edge or a score. Positions come prepared from the server; this module
 * only indexes them.
 *
 * - **Edges** are the related lists exactly, with their provenance: `from` bit 1 means the
 *   lower-index conversation's related list has the other, bit 2 the reverse, both = reciprocal.
 *   They are drawn only for the hovered or selected conversation (`adjacency`).
 * - **Colours** follow the theme, never its rank on screen: the eight validated categorical hues
 *   for the eight largest themes of this index state (largest first), every other theme one
 *   neutral "other themes" grey, no theme a lighter grey. Names are never colour alone: region
 *   labels, the panel and the filter carry them.
 * - **Region labels** sit where a theme's conversations are densest, not at a boundary: no hull,
 *   no area (`regionLabels`).
 * - **Search** matches titles only, to locate a conversation (`searchTitles`).
 */
import { displayTitle } from "../../conversations/display";
import type { Overview } from "./global-graph";

/** Provenance bits, as `global-knn.ts` sets them. */
export const FROM_LOWER = 1;
export const FROM_HIGHER = 2;

export type Landscape = {
  overview: Overview;
  count: number;
  /** Display titles (untitled → "Untitled conversation"). */
  titles: string[];
  /** Normalised titles for search. */
  keys: string[];
  /** Conversation id → index. */
  index: Map<string, number>;
  /** CSR adjacency: `edgesOf(i)` = edge indices `adjacency.edges[start[i] .. start[i + 1])`, strongest first. */
  adjacency: { start: Int32Array; edges: Int32Array };
};

export function buildLandscape(overview: Overview): Landscape {
  const c = overview.conversations;
  const n = c.count;
  const titles = c.title.map((t) => displayTitle(t));
  const keys = titles.map(normalise);
  const index = new Map(c.id.map((id, i) => [id, i]));
  const degree = new Int32Array(n + 1);
  const e = overview.edges;
  for (let k = 0; k < e.count; k++) {
    degree[e.a[k]! + 1]!++;
    degree[e.b[k]! + 1]!++;
  }
  const start = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) start[i + 1] = start[i]! + degree[i + 1]!;
  const fill = start.slice(0, n);
  const edges = new Int32Array(start[n]!);
  for (let k = 0; k < e.count; k++) {
    edges[fill[e.a[k]!]!++] = k;
    edges[fill[e.b[k]!]!++] = k;
  }
  // Strongest first, then by the other conversation's index (deterministic).
  for (let i = 0; i < n; i++) {
    const part = Array.from(edges.subarray(start[i]!, start[i + 1]!));
    part.sort((x, y) => e.similarity[y]! - e.similarity[x]! || other(overview, x, i) - other(overview, y, i));
    edges.set(part, start[i]!);
  }
  return { overview, count: n, titles, keys, index, adjacency: { start, edges } };
}

const other = (o: Overview, edge: number, i: number) => (o.edges.a[edge] === i ? o.edges.b[edge]! : o.edges.a[edge]!);

export type EdgeView = {
  edge: number;
  other: number;
  similarity: number;
  /** `i`'s own related list has the other conversation. */
  inOwnList: boolean;
  /** The other conversation's related list has `i`. */
  inOtherList: boolean;
  reciprocal: boolean;
};

/** The semantic edges of conversation `i`, strongest first, seen from `i`'s side. */
export function edgesOf(l: Landscape, i: number): EdgeView[] {
  const { start, edges } = l.adjacency;
  const e = l.overview.edges;
  const out: EdgeView[] = [];
  for (let p = start[i]!; p < start[i + 1]!; p++) {
    const k = edges[p]!;
    const lower = e.a[k] === i;
    const from = e.from[k]!;
    const inOwnList = (from & (lower ? FROM_LOWER : FROM_HIGHER)) !== 0;
    const inOtherList = (from & (lower ? FROM_HIGHER : FROM_LOWER)) !== 0;
    out.push({ edge: k, other: lower ? e.b[k]! : e.a[k]!, similarity: e.similarity[k]!, inOwnList, inOtherList, reciprocal: inOwnList && inOtherList });
  }
  return out;
}

export function degreeOf(l: Landscape, i: number): number {
  return l.adjacency.start[i + 1]! - l.adjacency.start[i]!;
}

// ------------------------------------------------------------------------------- colours

/**
 * The categorical palette (eight hues in a fixed order, validated for colour-vision deficiency on
 * adjacent pairs; light and dark steps chosen separately). A scatter puts all pairs side by side,
 * where no eight hues stay distinguishable, so colour is never the only carrier of a theme's
 * identity here.
 */
export const THEME_PALETTE = {
  light: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"],
  dark: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"],
} as const;
export const COLOURED_THEMES = THEME_PALETTE.light.length;
export const NEUTRAL = {
  light: { other: "#8a8a8a", none: "#bdbdbd", plain: "#5f6b7a", dim: "#e3e3e3", edge: "#3f3f46", edgeFaint: "#a1a1aa" },
  dark: { other: "#8c8c8c", none: "#575757", plain: "#9aa7b8", dim: "#2a2a2a", edge: "#d4d4d8", edgeFaint: "#71717a" },
} as const;
export type Mode = "light" | "dark";

/** A theme's colour: one of the eight hues for the eight largest, else the "other themes" grey. */
export function themeColour(theme: number, mode: Mode): string {
  if (theme < 0) return NEUTRAL[mode].none;
  return theme < COLOURED_THEMES ? THEME_PALETTE[mode][theme]! : NEUTRAL[mode].other;
}

// ------------------------------------------------------------------------------- filter

/** How conversation `i` relates to a theme filter: in it as its main theme, as a secondary theme, or not. */
export function filterMatch(l: Landscape, i: number, filter: ReadonlySet<number>): "primary" | "also" | "none" {
  const c = l.overview.conversations;
  if (filter.has(c.theme[i]!)) return "primary";
  return c.also[i]!.some((t) => filter.has(t)) ? "also" : "none";
}

// ------------------------------------------------------------------------------- search

/** Lower case, accents and other marks removed, spacing collapsed. */
export function normalise(s: string): string {
  return s.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Conversations whose title contains every word of the query, titles starting with it first,
 * then a word starting with it, then anywhere; ties keep the overview's order. At most `limit`.
 */
export function searchTitles(l: Landscape, query: string, limit = 8, among?: (i: number) => boolean): number[] {
  const q = normalise(query);
  if (q === "") return [];
  const words = q.split(" ");
  const ranked: [number, number][] = [];
  for (let i = 0; i < l.count; i++) {
    if (among && !among(i)) continue;
    const k = l.keys[i]!;
    if (!words.every((w) => k.includes(w))) continue;
    const rank = k.startsWith(q) ? 0 : k.includes(` ${words[0]}`) || k.startsWith(words[0]!) ? 1 : 2;
    ranked.push([rank, i]);
  }
  ranked.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  return ranked.slice(0, limit).map(([, i]) => i);
}

// ------------------------------------------------------------------------------- region labels

export type RegionLabel = { theme: number; x: number; y: number; members: number; share: number };

/**
 * One label per theme with at least `minMembers` primary members, placed where they are densest:
 * the grid cell (with its eight neighbours) holding most of them, at their mean position there.
 * `share`: the part of the theme's members in that neighbourhood (a theme spread over the
 * landscape has a small share). Largest themes first.
 */
export function regionLabels(l: Landscape, opts: { grid?: number; minMembers?: number } = {}): RegionLabel[] {
  const c = l.overview.conversations;
  const n = l.count;
  if (n === 0) return [];
  const g = opts.grid ?? 20;
  const minMembers = opts.minMembers ?? Math.max(3, Math.ceil(n * 0.004));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, c.x[i]!);
    maxX = Math.max(maxX, c.x[i]!);
    minY = Math.min(minY, c.y[i]!);
    maxY = Math.max(maxY, c.y[i]!);
  }
  const cell = (v: number, lo: number, hi: number) => (hi > lo ? Math.min(g - 1, Math.floor(((v - lo) / (hi - lo)) * g)) : 0);
  const byTheme = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const t = c.theme[i]!;
    if (t < 0) continue;
    let list = byTheme.get(t);
    if (!list) byTheme.set(t, (list = []));
    list.push(i);
  }
  const out: RegionLabel[] = [];
  for (const [theme, members] of byTheme) {
    if (members.length < minMembers) continue;
    const counts = new Int32Array(g * g);
    const cx = members.map((i) => cell(c.x[i]!, minX, maxX));
    const cy = members.map((i) => cell(c.y[i]!, minY, maxY));
    members.forEach((_, m) => counts[cy[m]! * g + cx[m]!]!++);
    let best = -1;
    let bestAt = 0;
    for (let y = 0; y < g; y++)
      for (let x = 0; x < g; x++) {
        let s = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const yy = y + dy;
            const xx = x + dx;
            if (yy >= 0 && yy < g && xx >= 0 && xx < g) s += counts[yy * g + xx]!;
          }
        if (s > best) {
          best = s;
          bestAt = y * g + x;
        }
      }
    const bx = bestAt % g;
    const by = Math.floor(bestAt / g);
    let sx = 0;
    let sy = 0;
    let k = 0;
    members.forEach((i, m) => {
      if (Math.abs(cx[m]! - bx) <= 1 && Math.abs(cy[m]! - by) <= 1) {
        sx += c.x[i]!;
        sy += c.y[i]!;
        k++;
      }
    });
    out.push({ theme, x: sx / k, y: sy / k, members: members.length, share: k / members.length });
  }
  return out.sort((x, y) => y.members - x.members || x.theme - y.theme);
}

// ------------------------------------------------------------------------------- URL

/** `/graph?conversation=<id>`: the landscape with a conversation selected (only ids reach the URL). */
export function landscapeHref(p: { conversation?: string | null; view?: "list" | null } = {}): string {
  const q = new URLSearchParams();
  if (p.conversation) q.set("conversation", p.conversation);
  if (p.view === "list") q.set("view", "list");
  const s = q.toString();
  return s ? `/graph?${s}` : "/graph";
}
