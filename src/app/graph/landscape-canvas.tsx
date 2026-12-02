"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type Graph from "graphology";
import type Sigma from "sigma";
import type { NodeDisplayData, PartialButFor } from "sigma/types";
import { FOCUS } from "@/components/styles";
import { edgesOf, filterMatch, NEUTRAL, themeColour, type Landscape, type Mode, type RegionLabel } from "@/lib/semantic/graph/landscape";

/**
 * The global landscape's drawing (G1f): Sigma.js (WebGL) over a graphology graph holding every
 * conversation at its prepared position. Nothing here moves a node: no layout runs in the browser,
 * and selection, hover, search, filtering and theme colours change only colours, sizes, labels and
 * the camera.
 *
 * - **Edges on demand.** The graph holds only the edges of the selected and the hovered
 *   conversation (at most a few dozen), never all of them; they are the related lists' links,
 *   drawn darker and thicker when both conversations list each other.
 * - **Progressive labels.** Sigma's label grid shows titles as nodes grow on screen when zooming
 *   in; the selected and hovered conversations and their linked ones always show theirs. Labels
 *   are drawn on the canvas, so imported titles are never HTML.
 * - **Theme region labels** (an HTML overlay, `aria-hidden`: the panel and list carry the names)
 *   sit where a theme's conversations are densest, fade out as you zoom in and never draw an
 *   area or a boundary.
 * - **Keyboard:** arrow keys pan, + and − zoom, 0 fits, Escape clears the selection. Selecting by
 *   keyboard goes through the search, the panel and the list.
 *
 * WebGL missing, or Sigma failing to start, calls `onUnavailable` (the page then offers the list).
 */

export type CameraRequest = { index: number; seq: number } | { fit: true; seq: number };

type Props = {
  model: Landscape;
  mode: Mode;
  colourByTheme: boolean;
  filter: ReadonlySet<number>;
  selected: number | null;
  onSelect: (i: number | null) => void;
  camera: CameraRequest | null;
  reducedMotion: boolean;
  regions: readonly RegionLabel[];
  themeName: (theme: number) => string;
  onUnavailable: (why: "webgl" | "failed") => void;
  className?: string;
};

type View = { model: Landscape; mode: Mode; colourByTheme: boolean; filter: ReadonlySet<number>; selected: number | null; hovered: number | null; active: Set<number> | null };

/** Node size on screen at the overview, by archive size: smaller dots for larger archives. */
export function baseSize(n: number): number {
  return n <= 1_500 ? 4 : n <= 4_000 ? 3 : 2.2;
}
/**
 * Dots grow gently as you zoom in (Sigma's default, the square root, makes them huge far in):
 * drawn size = size ÷ ratio^0.3, so 2× at a ratio of about 0.1.
 */
const GROWTH = (ratio: number) => Math.pow(ratio, 0.3);
/** Titles appear once a dot is drawn this many times its overview size (from a ratio of about 0.15). */
const LABEL_GROWTH = 1.75;
const LABEL_MAX = 60;
const shortLabel = (s: string) => (s.length > LABEL_MAX ? `${s.slice(0, LABEL_MAX - 1)}…` : s);
const SURFACE = { light: "#ffffff", dark: "#0a0a0a" } as const;
const TEXT = { light: "#171717", dark: "#f5f5f5" } as const;
const BORDER = { light: "#a3a3a3", dark: "#525252" } as const;
const FONT = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif";

export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

export function LandscapeCanvas(props: Props) {
  const { model, mode, colourByTheme, filter, selected, onSelect, camera, reducedMotion, regions, themeName, onUnavailable, className = "" } = props;
  const container = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const sigmaRef = useRef<Sigma | null>(null);
  const graphRef = useRef<Graph | null>(null);
  const view = useRef<View>({ model, mode, colourByTheme, filter, selected, hovered: null, active: null });
  const callbacks = useRef({ onSelect, onUnavailable });
  const motion = useRef(reducedMotion);
  useEffect(() => {
    callbacks.current = { onSelect, onUnavailable };
    motion.current = reducedMotion;
  }, [onSelect, onUnavailable, reducedMotion]);
  const [ready, setReady] = useState(false);
  const stateKey = model.overview.state;

  // Sigma lifecycle: one instance per landscape (index state); everything else updates in place.
  useEffect(() => {
    const el = container.current;
    if (!el) return;
    let killed = false;
    let instance: Sigma | null = null;
    let observer: ResizeObserver | null = null;
    if (!webglAvailable()) {
      callbacks.current.onUnavailable("webgl");
      return;
    }
    void (async () => {
      performance.mark("landscape:sigma-start");
      const [{ default: GraphCtor }, { default: SigmaCtor }] = await Promise.all([import("graphology"), import("sigma")]);
      if (killed) return;
      const m = view.current.model;
      const c = m.overview.conversations;
      const graph = new GraphCtor({ type: "undirected", multi: false, allowSelfLoops: false });
      // Label boxes drawn in the current frame (screen pixels).
      const placed: Box[] = [];
      const size = baseSize(m.count);
      for (let i = 0; i < m.count; i++) graph.addNode(String(i), { x: c.x[i]!, y: c.y[i]!, size, label: shortLabel(m.titles[i]!), color: NEUTRAL.light.none });
      try {
        instance = new SigmaCtor(graph, el, {
          renderEdgeLabels: false,
          allowInvalidContainer: true,
          enableEdgeEvents: false,
          hideEdgesOnMove: false,
          zIndex: true,
          labelFont: FONT,
          labelSize: 12,
          labelWeight: "500",
          labelColor: { color: TEXT[view.current.mode] },
          labelDensity: 0.6,
          labelGridCellSize: 110,
          labelRenderedSizeThreshold: size * LABEL_GROWTH,
          zoomToSizeRatioFunction: GROWTH,
          minCameraRatio: 0.015,
          maxCameraRatio: 3,
          stagePadding: 24,
          defaultEdgeType: "line",
          nodeReducer: (node, data) => nodeLook(view.current, Number(node), data),
          defaultDrawNodeHover: (ctx, data, settings) => drawHover(ctx, data, settings.labelSize, settings.labelFont, view.current.mode),
          defaultDrawNodeLabel: (ctx, data, settings) => drawLabel(ctx, data, settings, placed),
        });
      } catch {
        callbacks.current.onUnavailable("failed");
        return;
      }
      if (killed) {
        instance.kill();
        return;
      }
      sigmaRef.current = instance;
      graphRef.current = graph;
      instance.on("enterNode", ({ node }) => {
        view.current.hovered = Number(node);
        update(instance!, graph, view.current);
        el.style.cursor = "pointer";
      });
      instance.on("leaveNode", () => {
        view.current.hovered = null;
        update(instance!, graph, view.current);
        el.style.cursor = "";
      });
      instance.on("clickNode", ({ node }) => callbacks.current.onSelect(Number(node)));
      instance.on("clickStage", () => callbacks.current.onSelect(null));
      instance.on("beforeRender", () => {
        placed.length = 0;
      });
      instance.on("afterRender", () => placeRegions(instance!, overlay.current, view.current));
      // A container that is momentarily empty (leaving the page, a layout change) is skipped, not an
      // error: Sigma would throw "Container has no width".
      observer = new ResizeObserver(() => {
        if (el.offsetWidth > 0 && el.offsetHeight > 0) instance?.resize();
      });
      observer.observe(el);
      update(instance, graph, view.current);
      performance.mark("landscape:sigma-ready");
      performance.measure("landscape:sigma-init", "landscape:sigma-start", "landscape:sigma-ready");
      setReady(true);
    })();
    return () => {
      killed = true;
      observer?.disconnect();
      instance?.kill();
      sigmaRef.current = null;
      graphRef.current = null;
      setReady(false);
    };
  }, [stateKey]);

  // Colours, filter, selection, theme (light/dark): restyle in place.
  useEffect(() => {
    const v = view.current;
    v.model = model;
    v.mode = mode;
    v.colourByTheme = colourByTheme;
    v.filter = filter;
    v.selected = selected;
    const s = sigmaRef.current;
    const g = graphRef.current;
    if (!s || !g) return;
    s.setSetting("labelColor", { color: TEXT[mode] });
    update(s, g, v);
  }, [model, mode, colourByTheme, filter, selected, ready]);

  // Camera requests: frame a conversation with the conversations linked to it, or fit everything.
  useEffect(() => {
    const s = sigmaRef.current;
    if (!s || !camera) return;
    const cam = s.getCamera();
    const duration = motion.current ? 0 : 450;
    if ("fit" in camera) {
      void cam.animatedReset({ duration });
      return;
    }
    const target = frameOf(s, view.current.model, camera.index);
    if (target) void cam.animate(target, { duration });
  }, [camera, ready]);

  const zoom = (how: "in" | "out" | "fit") => {
    const s = sigmaRef.current;
    if (!s) return;
    const cam = s.getCamera();
    const duration = motion.current ? 0 : 250;
    if (how === "in") void cam.animatedZoom({ duration, factor: 1.6 });
    else if (how === "out") void cam.animatedUnzoom({ duration, factor: 1.6 });
    else void cam.animatedReset({ duration });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const s = sigmaRef.current;
    if (!s) return;
    const cam = s.getCamera();
    const st = cam.getState();
    const step = 0.08 * st.ratio;
    const pan: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (pan[e.key]) {
      cam.setState({ x: st.x + pan[e.key]![0], y: st.y + pan[e.key]![1] });
    } else if (e.key === "+" || e.key === "=") zoom("in");
    else if (e.key === "-" || e.key === "_") zoom("out");
    else if (e.key === "0") zoom("fit");
    else if (e.key === "Escape" && view.current.selected !== null) onSelect(null);
    else return;
    e.preventDefault();
  };

  const button = `flex h-9 w-9 items-center justify-center rounded-md border border-neutral-300 bg-white/90 text-base font-semibold text-neutral-800 shadow-sm hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900/90 dark:text-neutral-100 dark:hover:bg-neutral-800 ${FOCUS}`;
  return (
    <div className={`relative overflow-hidden ${className}`}>
      <div
        ref={container}
        tabIndex={0}
        role="application"
        aria-roledescription="landscape"
        aria-label={`Landscape of ${model.count.toLocaleString("en-US")} conversations. Arrow keys pan, plus and minus zoom, 0 fits everything, Escape clears the selection. The list view has the same conversations as text.`}
        aria-describedby="landscape-keys"
        onKeyDown={onKeyDown}
        className={`absolute inset-0 touch-none ${FOCUS} focus-visible:-outline-offset-2`}
        data-testid="landscape-canvas"
        data-ready={ready ? "true" : "false"}
      />
      <div ref={overlay} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="landscape-regions">
        {regions.map((r) => (
          <span
            key={r.theme}
            data-theme-index={r.theme}
            data-x={r.x}
            data-y={r.y}
            className="absolute top-0 left-0 max-w-[14rem] truncate rounded px-1.5 py-0.5 text-xs font-semibold tracking-wide text-neutral-700 opacity-0 transition-opacity duration-200 [text-shadow:0_0_3px_#fff,0_0_3px_#fff] motion-reduce:transition-none dark:text-neutral-300 dark:[text-shadow:0_0_3px_#000,0_0_3px_#000]"
          >
            {themeName(r.theme)}
          </span>
        ))}
      </div>
      <p id="landscape-keys" className="sr-only">
        Select a conversation with the search, the panel or the list view.
      </p>
      <div className="absolute bottom-3 left-3 flex flex-col gap-1.5" role="group" aria-label="Camera">
        <button type="button" className={button} onClick={() => zoom("in")} aria-label="Zoom in" title="Zoom in">
          +
        </button>
        <button type="button" className={button} onClick={() => zoom("out")} aria-label="Zoom out" title="Zoom out">
          −
        </button>
        <button type="button" className={button} onClick={() => zoom("fit")} aria-label="Fit the whole landscape" title="Fit the whole landscape" data-testid="landscape-fit">
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
          </svg>
        </button>
      </div>
    </div>
  );
}

/**
 * The camera that shows conversation `i` with every conversation linked to it: centred on them,
 * zoomed so they fill most of the view (never further in than `MAX_ZOOM_IN`, never out past the
 * whole landscape). Camera coordinates are Sigma's framed graph space, where a ratio of 1 shows
 * everything.
 */
const MAX_ZOOM_IN = 0.04;
function frameOf(s: Sigma, model: Landscape, i: number): { x: number; y: number; ratio: number } | null {
  const d = s.getNodeDisplayData(String(i));
  if (!d) return null;
  let minX = d.x;
  let maxX = d.x;
  let minY = d.y;
  let maxY = d.y;
  for (const e of edgesOf(model, i)) {
    const o = s.getNodeDisplayData(String(e.other));
    if (!o) continue;
    minX = Math.min(minX, o.x);
    maxX = Math.max(maxX, o.x);
    minY = Math.min(minY, o.y);
    maxY = Math.max(maxY, o.y);
  }
  const span = Math.max(maxX - minX, maxY - minY);
  const ratio = span === 0 ? Math.min(s.getCamera().getState().ratio, 0.15) : Math.min(1, Math.max(MAX_ZOOM_IN, span * 1.4));
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, ratio };
}

/** Which conversations are emphasised: the selected and hovered ones and the conversations linked to them. */
function activeSet(model: Landscape, v: View): Set<number> | null {
  if (v.selected === null && v.hovered === null) return null;
  const s = new Set<number>();
  for (const i of [v.selected, v.hovered]) {
    if (i === null) continue;
    s.add(i);
    for (const e of edgesOf(model, i)) s.add(e.other);
  }
  return s;
}

/** Puts the selected and hovered conversations' edges (only those) in the graph, then redraws. */
function update(s: Sigma, g: Graph, v: View): void {
  const started = performance.now();
  const model = v.model;
  v.active = activeSet(model, v);
  g.clearEdges();
  const n = NEUTRAL[v.mode];
  for (const i of [v.selected, v.hovered]) {
    if (i === null) continue;
    for (const e of edgesOf(model, i)) {
      const a = String(Math.min(i, e.other));
      const b = String(Math.max(i, e.other));
      if (g.hasEdge(a, b)) continue;
      // Thickness by similarity; both lists → darker and thicker than one list.
      const w = Math.max(0, Math.min(1, (e.similarity - 0.35) / 0.4));
      g.addEdge(a, b, { size: (e.reciprocal ? 1.6 : 0.9) + w * 2, color: e.reciprocal ? n.edge : n.edgeFaint, zIndex: 1 });
    }
  }
  s.refresh();
  // Measured by the browser benchmark (no data; names only).
  performance.measure("landscape:update", { start: started, end: performance.now() });
}

function nodeLook(v: View, i: number, data: Record<string, unknown>): Partial<NodeDisplayData> {
  const n = NEUTRAL[v.mode];
  const model = v.model;
  const c = model.overview.conversations;
  const base = data.size as number;
  let color = v.colourByTheme ? themeColour(c.theme[i]!, v.mode) : n.plain;
  let size = base;
  let label: string | null = data.label as string;
  let zIndex = 1;
  let forceLabel = false;
  let highlighted = false;
  if (v.filter.size > 0) {
    const match = filterMatch(model, i, v.filter);
    if (match === "none") {
      color = n.dim;
      label = null;
      zIndex = 0;
    } else if (match === "also") {
      // In a filtered theme as a secondary theme: that theme's colour, a little smaller.
      const t = c.also[i]!.find((x) => v.filter.has(x))!;
      if (v.colourByTheme) color = themeColour(t, v.mode);
      size = base * 0.8;
    }
  }
  if (v.active) {
    if (!v.active.has(i)) {
      color = n.dim;
      label = null;
      zIndex = 0;
    } else {
      forceLabel = true;
      zIndex = 2;
      size = Math.max(size, base * 1.35);
    }
  }
  if (i === v.hovered) {
    highlighted = true;
    zIndex = 3;
  }
  if (i === v.selected) {
    size = base * 2;
    highlighted = true;
    forceLabel = true;
    zIndex = 4;
  }
  // Sigma needs the whole display data back (position included), not only what changes.
  return { ...(data as Partial<NodeDisplayData>), color, size, label, zIndex, forceLabel, highlighted };
}

type Box = [number, number, number, number];

/**
 * A title beside its dot, skipped when it would overlap one already drawn in this frame. Sigma's
 * label grid lets more titles through the further you zoom in, assuming dots spread apart; dots
 * that stay close (very similar conversations) would otherwise print titles over each other.
 * With a selection or hover only the emphasised conversations have titles at all (`nodeLook`),
 * so the first drawn wins among those; the selected one's title is also in its hover box.
 */
function drawLabel(ctx: CanvasRenderingContext2D, data: PartialButFor<NodeDisplayData, "x" | "y" | "size" | "label" | "color">, settings: { labelSize: number; labelFont: string; labelWeight: string; labelColor: { color?: string } }, placed: Box[]): void {
  if (typeof data.label !== "string" || data.label === "") return;
  const size = settings.labelSize;
  ctx.font = `${settings.labelWeight} ${size}px ${settings.labelFont}`;
  const x = data.x + data.size + 3;
  const y = data.y + size / 3;
  const box: Box = [x - 2, y - size, x + ctx.measureText(data.label).width + 2, y + 4];
  if (placed.some((q) => box[0] < q[2] && box[2] > q[0] && box[1] < q[3] && box[3] > q[1])) return;
  placed.push(box);
  ctx.fillStyle = settings.labelColor.color ?? "#000";
  ctx.fillText(data.label, x, y);
}

/** The hover box, drawn on the canvas (text, never HTML), in the page's light or dark surface. */
function drawHover(ctx: CanvasRenderingContext2D, data: PartialButFor<NodeDisplayData, "x" | "y" | "size" | "label" | "color">, size: number, font: string, mode: Mode): void {
  ctx.font = `600 ${size}px ${font}`;
  const label = typeof data.label === "string" ? data.label : "";
  const pad = 4;
  const w = label ? ctx.measureText(label).width + pad * 2 : 0;
  const h = size + pad * 2;
  const r = data.size + 3;
  ctx.fillStyle = SURFACE[mode];
  ctx.strokeStyle = BORDER[mode];
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(data.x, data.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (label) {
    const x = data.x + r + 2;
    const y = data.y - h / 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = TEXT[mode];
    ctx.textBaseline = "middle";
    ctx.fillText(label, x + pad, data.y + 0.5);
  }
  ctx.fillStyle = data.color;
  ctx.beginPath();
  ctx.arc(data.x, data.y, data.size, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Places the theme names over their densest areas after each frame: visible at the overview,
 * fading out between camera ratios 0.6 and 0.25, fainter with a selection, and never overlapping
 * (larger themes first). Only the filtered themes' names while filtering.
 */
function placeRegions(s: Sigma, layer: HTMLDivElement | null, v: View): void {
  if (!layer) return;
  const ratio = s.getCamera().getState().ratio;
  const fade = Math.max(0, Math.min(1, (ratio - 0.25) / 0.35));
  const alpha = fade * (v.active ? 0.45 : 0.9);
  const { width, height } = s.getDimensions();
  const placed: [number, number, number, number][] = [];
  const graph = s.getGraph();
  for (const el of Array.from(layer.children) as HTMLElement[]) {
    const theme = Number(el.dataset.themeIndex);
    const x = Number(el.dataset.x ?? NaN);
    const y = Number(el.dataset.y ?? NaN);
    let visible = alpha > 0.02 && (v.filter.size === 0 || v.filter.has(theme));
    if (visible && Number.isFinite(x) && Number.isFinite(y) && graph.order > 0) {
      const p = s.graphToViewport({ x, y });
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const left = p.x - w / 2;
      // Just above the theme's densest area, so its dots stay visible.
      const top = p.y - h - 10;
      const box: [number, number, number, number] = [left, top, left + w, top + h];
      visible = box[2] > 0 && box[0] < width && box[3] > 0 && box[1] < height && !placed.some((q) => box[0] < q[2] && box[2] > q[0] && box[1] < q[3] && box[3] > q[1]);
      if (visible) {
        placed.push([box[0] - 6, box[1] - 2, box[2] + 6, box[3] + 2]);
        el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
      }
    } else visible = false;
    el.style.opacity = visible ? String(alpha) : "0";
  }
}
