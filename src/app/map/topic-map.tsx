"use client";

import { Background, Controls, Handle, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import Link from "next/link";
import { useTheme } from "@/components/theme-switch";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FocusEvent } from "react";
import { FOCUS } from "@/components/styles";

/**
 * The map (phase 2): your conversations in the centre, the themes on both sides, and the
 * selected theme's topics beside it. Every node is a link; selecting changes the URL (`?theme=`,
 * `?topic=`), and the page shows the selection's conversations in the side panel, so Back and
 * reload restore it. Conversations are not drawn on the map: a large topic never shrinks the
 * view to unreadable labels.
 *
 * Section map (D4.1c): a selected theme is joined by dashed lines to the few themes that share
 * the most conversations with it (`related`), with a legend; other shared conversations are not
 * drawn, so the map never fills with lines. The panel lists the same related themes as links,
 * and each related node's accessible name says so.
 *
 * Keyboard and screen readers: the links inside the nodes are the only focus stops, in reading
 * order (centre, then each theme followed by its topics when selected). Edges and node wrappers
 * are not focusable, React Flow's own keyboard handling (selecting and moving nodes) is off, and
 * its announcements are replaced by ones that describe this map. A focused node that is out of
 * view is brought into view. With reduced motion, the view changes without animation; fitting a
 * selection never zooms out below `FIT_MIN_ZOOM`.
 *
 * Everything runs in the browser from the page's data; nothing is fetched.
 */

export type MapTopicNode = { id: string; label: string; fullName: string; count: number; href: string; selected: boolean };
export type MapTheme = {
  id: string;
  name: string;
  count: number;
  href: string;
  selected: boolean;
  topics: MapTopicNode[];
  moreTopics: number;
  moreHref: string | null;
  /** Section map: shares conversations with the selected theme (at most a few themes are). */
  related?: boolean;
};

/** Lines to related themes: dashed, and a colour apart from the tree's (3:1 on both backgrounds). */
const RELATED_EDGE = { stroke: "#d97706", strokeWidth: 1.5, strokeDasharray: "6 4" };
export type AtlasMapData = { total: number; homeHref: string; themes: MapTheme[] };

const THEME_X = 300;
const TOPIC_X = 330;
const ROW = 54;
const THEME_H = 60;
const GAP = 24;
/** Fitting a selection never zooms below this (labels stay at least ~11 px). */
export const FIT_MIN_ZOOM = 0.8;
/** Fitting the whole map never zooms below this. */
const FIT_ALL_MIN_ZOOM = 0.6;

const ARIA_LABELS = {
  "node.a11yDescription.default": "",
  "node.a11yDescription.keyboardDisabled": "",
  "node.a11yDescription.ariaLiveMessage": () => "",
  "edge.a11yDescription.default": "",
  "controls.ariaLabel": "Map zoom controls",
  "controls.zoomIn.ariaLabel": "Zoom in",
  "controls.zoomOut.ariaLabel": "Zoom out",
  "controls.fitView.ariaLabel": "Fit the whole map in view",
  "controls.interactive.ariaLabel": "Toggle interactivity",
  "minimap.ariaLabel": "Mini map",
  "handle.ariaLabel": "Connection point",
};

type Side = 1 | -1;
type RootData = { total: number; href: string };
type ThemeData = { theme: MapTheme; side: Side };
type TopicData = { topic: MapTopicNode; side: Side };
type MoreData = { count: number; href: string; side: Side };

const hidden = { opacity: 0, pointerEvents: "none" as const };

function RootNode({ data }: NodeProps<Node<RootData>>) {
  return (
    <div>
      <Link
        href={data.href}
        scroll={false}
        aria-label={`All themes, ${data.total.toLocaleString("en-US")} conversations`}
        className={`nodrag nopan pointer-events-auto block rounded-full bg-neutral-900 px-5 py-3 text-center text-sm font-semibold text-white shadow dark:bg-neutral-100 dark:text-neutral-900 ${FOCUS}`}
      >
        Your conversations
        <span className="ml-2 rounded-full bg-white/20 px-2 py-0.5 text-xs tabular-nums dark:bg-black/10">{data.total.toLocaleString("en-US")}</span>
      </Link>
      <Handle type="source" id="r" position={Position.Right} style={hidden} isConnectable={false} />
      <Handle type="source" id="l" position={Position.Left} style={hidden} isConnectable={false} />
    </div>
  );
}

function ThemeNode({ data }: NodeProps<Node<ThemeData>>) {
  const { theme, side } = data;
  return (
    <div>
      <Link
        href={theme.href}
        scroll={false}
        aria-current={theme.selected ? "true" : undefined}
        aria-label={`${theme.name}, ${theme.count.toLocaleString("en-US")} conversation${theme.count === 1 ? "" : "s"}${theme.selected ? ", selected" : ""}${theme.related ? ", shares conversations with the selected theme" : ""}`}
        className={`nodrag nopan pointer-events-auto flex max-w-[18rem] items-center gap-2 rounded-xl border-2 px-3 py-2 text-sm font-medium shadow-sm ${FOCUS} ${
          theme.selected
            ? "border-blue-700 bg-blue-700 text-white dark:border-blue-400 dark:bg-blue-400 dark:text-neutral-950"
            : theme.related
              ? "border-dashed border-amber-600 bg-blue-50 text-blue-950 hover:border-blue-500 dark:border-amber-500 dark:bg-blue-950 dark:text-blue-50"
              : "border-blue-300 bg-blue-50 text-blue-950 hover:border-blue-500 dark:border-blue-700 dark:bg-blue-950 dark:text-blue-50"
        }`}
      >
        <span className="truncate">{theme.name}</span>
        <span className="shrink-0 rounded-full bg-black/10 px-2 py-0.5 text-xs tabular-nums dark:bg-white/15">{theme.count.toLocaleString("en-US")}</span>
      </Link>
      <Handle type="target" position={side === 1 ? Position.Left : Position.Right} style={hidden} isConnectable={false} />
      <Handle type="source" position={side === 1 ? Position.Right : Position.Left} style={hidden} isConnectable={false} />
      {/* Related themes: lines between the sides that face the centre. */}
      <Handle type="source" id="rel-s" position={side === 1 ? Position.Left : Position.Right} style={hidden} isConnectable={false} />
      <Handle type="target" id="rel-t" position={side === 1 ? Position.Left : Position.Right} style={hidden} isConnectable={false} />
    </div>
  );
}

function TopicNode({ data }: NodeProps<Node<TopicData>>) {
  const { topic, side } = data;
  return (
    <div>
      <Link
        href={topic.href}
        scroll={false}
        title={topic.fullName}
        aria-current={topic.selected ? "true" : undefined}
        aria-label={`Topic: ${topic.fullName}, ${topic.count.toLocaleString("en-US")} conversation${topic.count === 1 ? "" : "s"}${topic.selected ? ", selected" : ""}`}
        className={`nodrag nopan pointer-events-auto flex w-72 items-center gap-2 rounded-lg border px-3 py-1.5 text-sm shadow-sm ${FOCUS} ${
          topic.selected
            ? "border-blue-700 bg-blue-50 font-semibold text-neutral-900 dark:border-blue-400 dark:bg-blue-950 dark:text-neutral-100"
            : "border-neutral-300 bg-white text-neutral-900 hover:border-blue-500 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
        }`}
      >
        <span className="min-w-0 flex-1 truncate">{topic.label}</span>
        <span className="shrink-0 text-xs text-neutral-600 tabular-nums dark:text-neutral-400">{topic.count.toLocaleString("en-US")}</span>
      </Link>
      <Handle type="target" position={side === 1 ? Position.Left : Position.Right} style={hidden} isConnectable={false} />
    </div>
  );
}

function MoreNode({ data }: NodeProps<Node<MoreData>>) {
  return (
    <div>
      <Link
        href={data.href}
        scroll={false}
        className={`nodrag nopan pointer-events-auto block w-72 rounded-lg border border-dashed border-neutral-400 px-3 py-1.5 text-sm text-blue-700 hover:bg-neutral-50 dark:text-blue-400 dark:hover:bg-neutral-800 ${FOCUS}`}
      >
        {data.count.toLocaleString("en-US")} more topic{data.count === 1 ? "" : "s"} in the list
      </Link>
      <Handle type="target" position={data.side === 1 ? Position.Left : Position.Right} style={hidden} isConnectable={false} />
    </div>
  );
}

const nodeTypes = { root: RootNode, theme: ThemeNode, topic: TopicNode, more: MoreNode };

/**
 * Themes alternate right and left of the centre, each side a vertical stack; a selected theme's
 * topics are centred on it in the outer column, which holds no other node. Opening, closing or
 * switching a theme therefore moves no theme (UX audit F9: the mental map stays). Nodes are
 * listed in reading order (their DOM and Tab order).
 */
export function layout(data: AtlasMapData): { nodes: Node[]; edges: Edge[] } {
  const nodes: Node[] = [{ id: "root", type: "root", position: { x: 0, y: 0 }, data: { total: data.total, href: data.homeHref } }];
  const edges: Edge[] = [];
  const sideOf = (i: number): Side => (i % 2 === 0 ? 1 : -1);
  const rows = (t: MapTheme) => t.topics.length + (t.moreTopics > 0 ? 1 : 0);
  const ys = new Map<string, number>();
  for (const side of [1, -1] as const) {
    const column = data.themes.filter((_, i) => sideOf(i) === side);
    let y = -(column.length * THEME_H + GAP * Math.max(0, column.length - 1)) / 2;
    for (const t of column) {
      ys.set(t.id, y + THEME_H / 2);
      y += THEME_H + GAP;
    }
  }
  data.themes.forEach((t, i) => {
    const side = sideOf(i);
    const y = ys.get(t.id)!;
    const id = `theme:${t.id}`;
    nodes.push({ id, type: "theme", position: { x: side * THEME_X, y }, data: { theme: t, side } });
    edges.push({ id: `e:root:${t.id}`, source: "root", sourceHandle: side === 1 ? "r" : "l", target: id, focusable: false });
    const top = y - (rows(t) * ROW) / 2;
    t.topics.forEach((p, j) => {
      const pid = `topic:${p.id}`;
      nodes.push({ id: pid, type: "topic", position: { x: side * (THEME_X + TOPIC_X), y: top + ROW * (j + 0.5) }, data: { topic: p, side } });
      edges.push({ id: `e:${t.id}:${p.id}`, source: id, target: pid, focusable: false });
    });
    if (t.moreTopics > 0 && t.moreHref) {
      const mid = `more:${t.id}`;
      nodes.push({ id: mid, type: "more", position: { x: side * (THEME_X + TOPIC_X), y: top + ROW * (t.topics.length + 0.5) }, data: { count: t.moreTopics, href: t.moreHref, side } });
      edges.push({ id: `e:${t.id}:more`, source: id, target: mid, focusable: false });
    }
  });
  // Section map: the selected theme's related themes only, never every shared conversation.
  const selected = data.themes.find((t) => t.selected);
  if (selected)
    for (const t of data.themes)
      if (t.related && t.id !== selected.id) edges.push({ id: `e:rel:${selected.id}:${t.id}`, source: `theme:${selected.id}`, sourceHandle: "rel-s", target: `theme:${t.id}`, targetHandle: "rel-t", focusable: false, style: RELATED_EDGE });
  return { nodes, edges };
}

/** Approximate rendered sizes (width, height) by node type, for fitting before React Flow has measured them. */
const SIZE: Record<string, [number, number]> = { root: [220, 44], theme: [288, 44], topic: [288, 36], more: [288, 36] };

export type Viewport = { x: number; y: number; zoom: number };

/**
 * The viewport that shows the given nodes in a canvas of `width` × `height`: as large as fits
 * (at most `maxZoom`), never below `minZoom`. When they don't fit at `minZoom`, their top is
 * aligned with the top of the canvas, so a selected theme stays in view above its topics.
 * Positions are node centres (`nodeOrigin` [0.5, 0.5]).
 */
export function viewportFor(nodes: readonly Node[], width: number, height: number, opts: { minZoom: number; maxZoom: number; padding: number; sizes?: Record<string, [number, number]> }): Viewport | null {
  if (nodes.length === 0 || width <= 0 || height <= 0) return null;
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const n of nodes) {
    const [w, h] = (opts.sizes ?? SIZE)[n.type ?? ""] ?? [200, 40];
    left = Math.min(left, n.position.x - w / 2);
    right = Math.max(right, n.position.x + w / 2);
    top = Math.min(top, n.position.y - h / 2);
    bottom = Math.max(bottom, n.position.y + h / 2);
  }
  const pad = opts.padding;
  const fit = Math.min((width * (1 - 2 * pad)) / (right - left), (height * (1 - 2 * pad)) / (bottom - top));
  const zoom = Math.min(opts.maxZoom, Math.max(opts.minZoom, fit));
  const cx = (left + right) / 2;
  const x = width / 2 - cx * zoom;
  const fitsVertically = (bottom - top) * zoom <= height * (1 - 2 * pad);
  const y = fitsVertically ? height / 2 - ((top + bottom) / 2) * zoom : height * pad - top * zoom;
  return { x, y, zoom };
}

type Box = { left: number; right: number; top: number; bottom: number };

function boxOf(nodes: readonly Node[], sizes: Record<string, [number, number]> = SIZE): Box | null {
  if (nodes.length === 0) return null;
  const b: Box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (const n of nodes) {
    const [w, h] = sizes[n.type ?? ""] ?? [200, 40];
    b.left = Math.min(b.left, n.position.x - w / 2);
    b.right = Math.max(b.right, n.position.x + w / 2);
    b.top = Math.min(b.top, n.position.y - h / 2);
    b.bottom = Math.max(b.bottom, n.position.y + h / 2);
  }
  return b;
}

/** Whether `nodes` fit in a `width` × `height` canvas at `zoom`, with the padding (a fraction of each side). */
export function fitsAt(nodes: readonly Node[], zoom: number, width: number, height: number, padding: number, sizes?: Record<string, [number, number]>): boolean {
  const b = boxOf(nodes, sizes);
  return b !== null && (b.right - b.left) * zoom <= width * (1 - 2 * padding) && (b.bottom - b.top) * zoom <= height * (1 - 2 * padding);
}

/**
 * The smallest camera move that shows `nodes` (UX audit F9), or null when they are already in
 * view at a readable zoom: the view doesn't move for a selection the user can already read.
 * - Zoom: kept when the nodes fit at the current zoom; otherwise reduced only as far as needed,
 *   never below `minZoom`. Raised only from a zoom below `minZoom` (an overview of a large map
 *   in a small window), and then only to `minZoom`, so the selection's labels are readable.
 * - Pan: just enough to bring the nodes inside the padded canvas, after zooming about its centre.
 * - Too large to fit even at `minZoom` (a theme with many topics): the edge on the `anchor`'s
 *   side is aligned with the canvas (the top, vertically), and the anchor itself stays in view;
 *   the rest is reached by panning, never by an unreadable zoom.
 */
export function revealViewport(
  current: Viewport,
  nodes: readonly Node[],
  width: number,
  height: number,
  opts: { minZoom: number; padding: number; anchor?: Node; sizes?: Record<string, [number, number]> },
): Viewport | null {
  const b = boxOf(nodes, opts.sizes);
  if (b === null || width <= 0 || height <= 0) return null;
  const [px, py] = [width * opts.padding, height * opts.padding];
  const inside = (v: Viewport) => b.left * v.zoom + v.x >= px - 0.5 && b.right * v.zoom + v.x <= width - px + 0.5 && b.top * v.zoom + v.y >= py - 0.5 && b.bottom * v.zoom + v.y <= height - py + 0.5;
  const readable = current.zoom >= opts.minZoom - 1e-6;
  if (readable && inside(current)) return null;
  const fit = Math.min((width - 2 * px) / (b.right - b.left), (height - 2 * py) / (b.bottom - b.top));
  const zoom = !readable ? opts.minZoom : fit >= current.zoom ? current.zoom : Math.max(fit, opts.minZoom);
  // Zoom about the canvas centre, then pan as little as possible.
  let x = width / 2 - ((width / 2 - current.x) / current.zoom) * zoom;
  let y = height / 2 - ((height / 2 - current.y) / current.zoom) * zoom;
  const a = opts.anchor ? boxOf([opts.anchor], opts.sizes)! : b;
  if ((b.right - b.left) * zoom <= width - 2 * px) {
    if (b.left * zoom + x < px) x = px - b.left * zoom;
    else if (b.right * zoom + x > width - px) x = width - px - b.right * zoom;
  } else {
    x = (a.left + a.right) / 2 <= (b.left + b.right) / 2 ? px - b.left * zoom : width - px - b.right * zoom;
  }
  if ((b.bottom - b.top) * zoom <= height - 2 * py) {
    if (b.top * zoom + y < py) y = py - b.top * zoom;
    else if (b.bottom * zoom + y > height - py) y = height - py - b.bottom * zoom;
  } else {
    y = py - b.top * zoom;
    if (a.bottom * zoom + y > height - py) y = height / 2 - ((a.top + a.bottom) / 2) * zoom;
  }
  return { x, y, zoom };
}

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
function subscribeMotion(onChange: () => void) {
  const m = window.matchMedia(reducedMotionQuery);
  m.addEventListener("change", onChange);
  return () => m.removeEventListener("change", onChange);
}
/** True when the user asks for reduced motion (and during server rendering, to be safe). */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeMotion, () => window.matchMedia(reducedMotionQuery).matches, () => true);
}

function Flow({ data }: { data: AtlasMapData }) {
  const { getViewport, setViewport } = useReactFlow();
  const theme = useTheme();
  const reduced = usePrefersReducedMotion();
  const duration = reduced ? 0 : 300;
  const { nodes, edges } = useMemo(() => layout(data), [data]);
  const wrapper = useRef<HTMLDivElement>(null);
  const selected = data.themes.find((t) => t.selected) ?? null;
  const selectionKey = selected ? `${selected.id}:${selected.topics.length}:${selected.moreTopics}` : "";
  // The canvas size: hidden on small screens until the map view is chosen, so refit when it changes.
  // React Flow is mounted only while the canvas has a size (audit backlog B1): nodes measured in a
  // hidden canvas get no size, React Flow keeps them hidden, and it doesn't measure them again
  // when the canvas is shown, so the drawing stayed empty after switching to the map view.
  const [size, setSize] = useState("0x0");
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = wrapper.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const r = entry!.contentRect;
      setSize(`${Math.round(r.width / 20)}x${Math.round(r.height / 20)}`);
      setShown(r.width > 0 && r.height > 0);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The camera (UX audit F9). Computed from the layout itself, so it doesn't wait for React Flow
  // to measure new nodes; never below a readable zoom.
  // - First view (and when a hidden canvas is shown): fit the selected branch, with the centre
  //   when both fit at a readable zoom, or everything without a selection.
  // - A selection changes: the smallest move that shows the branch (none if it is already in
  //   view, the user's zoom kept where it fits), also showing the centre and the related themes
  //   when that needs no further zoom. Closing a theme doesn't move the view.
  // - The canvas is resized (also when the related-themes legend above it appears or goes): the
  //   branch is kept in view the same way; without one, the view stays (the fit button refits).
  const fitted = useRef(false);
  useEffect(() => {
    const box = wrapper.current?.getBoundingClientRect();
    if (!shown || !box || box.width === 0 || box.height === 0) {
      fitted.current = false; // hidden (small screens), or React Flow not mounted yet: fit afresh when shown
      return;
    }
    const wanted = selected ? new Set([`theme:${selected.id}`, `more:${selected.id}`, ...selected.topics.map((p) => `topic:${p.id}`)]) : null;
    const branch = wanted ? nodes.filter((n) => wanted.has(n.id)) : null;
    const PAD = 0.06;
    let v: Viewport | null = null;
    if (!fitted.current) {
      const withRoot = branch ? [...branch, ...nodes.filter((n) => n.id === "root")] : null;
      const target = branch ? (fitsAt(withRoot!, FIT_MIN_ZOOM, box.width, box.height, PAD) ? withRoot! : branch) : nodes;
      v = viewportFor(target, box.width, box.height, branch ? { minZoom: FIT_MIN_ZOOM, maxZoom: 1.1, padding: PAD } : { minZoom: FIT_ALL_MIN_ZOOM, maxZoom: 1.1, padding: 0.04 });
      // A branch wider than a narrow canvas (a phone) is centred, which can cut off the selected
      // theme: the smallest further move brings the theme itself into view.
      const anchor = selected && nodes.find((n) => n.id === `theme:${selected.id}`);
      if (v && anchor) v = revealViewport(v, [anchor], box.width, box.height, { minZoom: FIT_MIN_ZOOM, padding: PAD }) ?? v;
      fitted.current = v !== null;
    } else if (branch) {
      const current = getViewport();
      const opts = { minZoom: FIT_MIN_ZOOM, padding: PAD, anchor: nodes.find((n) => n.id === `theme:${selected!.id}`) };
      v = revealViewport(current, branch, box.width, box.height, opts);
      if (v) {
        const context = nodes.filter((n) => n.id === "root" || (n.type === "theme" && (n.data as ThemeData).theme.related));
        const wider = revealViewport(current, [...branch, ...context], box.width, box.height, opts);
        if (wider && Math.abs(wider.zoom - v.zoom) < 1e-6 && fitsAt([...branch, ...context], v.zoom, box.width, box.height, PAD)) v = wider;
      }
    }
    if (v) void setViewport(v, { duration });
    // Only when the selection or the canvas size changes: not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionKey, size, shown]);

  // A link focused by keyboard that is outside the visible area is brought into view, with the
  // smallest move at a readable zoom. Decided from the layout and the viewport, not from the
  // node's position on screen: the browser scrolls the canvas to the focused link before this
  // runs (React Flow then undoes that scroll), so on screen it always looks visible. A click
  // focuses its link too, but the user can see what they clicked: no move then.
  const pointerDown = useRef(false);
  const onPointerDown = useCallback(() => {
    pointerDown.current = true;
    setTimeout(() => (pointerDown.current = false), 0); // the click's focus comes in the same task
  }, []);
  const onFocus = useCallback(
    (e: FocusEvent<HTMLDivElement>) => {
      if (pointerDown.current) return;
      const el = (e.target as HTMLElement).closest<HTMLElement>(".react-flow__node");
      const box = wrapper.current?.getBoundingClientRect();
      const node = el ? nodes.find((n) => n.id === el.dataset.id) : undefined;
      if (!node || !box) return;
      const v = revealViewport(getViewport(), [node], box.width, box.height, { minZoom: FIT_MIN_ZOOM, padding: 0.04 });
      if (v) void setViewport(v, { duration });
    },
    [nodes, getViewport, setViewport, duration],
  );

  return (
    <div ref={wrapper} className="h-full" onFocusCapture={onFocus} onPointerDownCapture={onPointerDown}>
      {shown && (
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          nodeOrigin={[0.5, 0.5]}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          disableKeyboardA11y
          minZoom={0.3}
          maxZoom={2}
          colorMode={theme ?? "system"}
          ariaLabelConfig={ARIA_LABELS}
          defaultEdgeOptions={{ style: { strokeWidth: 1.5 } }}
        >
          <Background gap={24} />
          <Controls showInteractive={false} />
        </ReactFlow>
      )}
    </div>
  );
}

export function TopicMapView({ data, className = "" }: { data: AtlasMapData; className?: string }) {
  const related = data.themes.some((t) => t.related && !t.selected);
  return (
    <section
      aria-label="Map of themes"
      aria-describedby="map-help"
      className={`flex flex-col overflow-hidden rounded-lg border border-neutral-300 dark:border-neutral-700 ${className}`}
      data-testid="topic-map"
    >
      <p id="map-help" className="sr-only">
        Each theme and topic is a link. Tab moves between them; Enter selects one and lists its conversations next to the mind map.
      </p>
      {/* A strip above the canvas, not over it, so it never hides a node. */}
      {related && (
        <p className="flex shrink-0 items-center gap-2 border-b border-neutral-200 px-3 py-1 text-xs text-neutral-700 dark:border-neutral-800 dark:text-neutral-300" data-testid="map-legend">
          <svg width="28" height="6" aria-hidden="true">
            <line x1="0" y1="3" x2="28" y2="3" style={RELATED_EDGE} />
          </svg>
          Shares conversations with the selected theme
        </p>
      )}
      <div className="min-h-0 flex-1">
        <ReactFlowProvider>
          <Flow data={data} />
        </ReactFlowProvider>
      </div>
    </section>
  );
}
