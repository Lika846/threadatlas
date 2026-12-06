"use client";

import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
} from "react";
import { useTheme } from "@/components/theme-switch";
import { FOCUS } from "@/components/styles";
import type {
  DrawingNode,
  GraphDrawingData,
} from "@/lib/semantic/graph/drawing";
import { NODE_SIZE } from "@/lib/semantic/graph/layout";
import {
  FIT_MIN_ZOOM,
  usePrefersReducedMotion,
  viewportFor,
} from "../map/topic-map";

/**
 * The knowledge graph's drawing (G1): the focus conversation in the centre, similar
 * conversations around it, expanded conversations' neighbours behind them, and theme nodes on
 * the outside. Positions come from the server (`layout.ts`); nothing is fetched or computed here.
 *
 * - **Lines:** similar in meaning is dashed, with its score (thicker when the two conversations
 *   are mainly about different themes); theme membership is dotted (thicker for the theme a
 *   conversation is mainly about). Solid lines are reserved for stated relationships, which
 *   don't exist yet. A legend above the canvas says so.
 * - **Keyboard and screen readers** (as the map, `topic-map.tsx`): the links inside the nodes are
 *   the only focus stops, in the list's order; each opens its entry in the list, where the
 *   evidence and actions are. Edges and node wrappers aren't focusable, React Flow's keyboard
 *   handling is off and its announcements are replaced. A focused node out of view is brought
 *   into view; with reduced motion nothing animates.
 * - **Stability:** a placed conversation never moves when the graph grows (`layout.ts`). The view
 *   is fitted when the graph changes; a new index state mounts a new drawing.
 */

const SIMILAR = "#d97706";
const MEMBER = "#737373";
const EDGE_STYLE: Record<
  string,
  { stroke: string; strokeWidth: number; strokeDasharray: string }
> = {
  similar: { stroke: SIMILAR, strokeWidth: 1.5, strokeDasharray: "6 4" },
  across: { stroke: SIMILAR, strokeWidth: 3, strokeDasharray: "6 4" },
  primary: { stroke: MEMBER, strokeWidth: 2, strokeDasharray: "2 4" },
  secondary: { stroke: MEMBER, strokeWidth: 1, strokeDasharray: "1 5" },
};

const ARIA_LABELS = {
  "node.a11yDescription.default": "",
  "node.a11yDescription.keyboardDisabled": "",
  "node.a11yDescription.ariaLiveMessage": () => "",
  "edge.a11yDescription.default": "",
  "controls.ariaLabel": "Graph zoom controls",
  "controls.zoomIn.ariaLabel": "Zoom in",
  "controls.zoomOut.ariaLabel": "Zoom out",
  "controls.fitView.ariaLabel": "Fit the whole graph in view",
  "controls.interactive.ariaLabel": "Toggle interactivity",
  "minimap.ariaLabel": "Mini map",
  "handle.ariaLabel": "Connection point",
};

/** Lines join node centres: one hidden handle of each kind in the middle. */
const centre = {
  opacity: 0,
  pointerEvents: "none" as const,
  top: "50%",
  left: "50%",
  transform: "translate(-50%, -50%)",
};
function Centre() {
  return (
    <>
      <Handle
        type="source"
        position={Position.Top}
        style={centre}
        isConnectable={false}
      />
      <Handle
        type="target"
        position={Position.Top}
        style={centre}
        isConnectable={false}
      />
    </>
  );
}

type Data = { node: DrawingNode };

function ConversationNode({ data }: NodeProps<Node<Data>>) {
  const { node } = data;
  const focus = node.kind === "focus";
  const size = focus ? NODE_SIZE.focus : NODE_SIZE.conversation;
  return (
    <div>
      <Link
        href={node.href}
        scroll
        aria-label={node.ariaLabel}
        title={node.label}
        style={{ width: size.w, maxHeight: size.h }}
        className={`nodrag nopan pointer-events-auto line-clamp-2 overflow-hidden rounded-xl border-2 px-3 py-2 text-sm shadow-sm ${FOCUS} ${
          focus
            ? "border-blue-700 bg-blue-700 font-semibold text-white dark:border-blue-400 dark:bg-blue-400 dark:text-neutral-950"
            : "border-neutral-300 bg-white text-neutral-900 hover:border-blue-500 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
        }`}
      >
        {node.label}
      </Link>
      <Centre />
    </div>
  );
}

function ThemeNode({ data }: NodeProps<Node<Data>>) {
  const { node } = data;
  return (
    <div>
      <Link
        href={node.href}
        scroll
        aria-label={node.ariaLabel}
        title={node.label}
        style={{ maxWidth: NODE_SIZE.theme.w }}
        className={`nodrag nopan pointer-events-auto block truncate rounded-full border border-dotted border-neutral-500 bg-neutral-50 px-3 py-1.5 text-xs font-medium text-neutral-800 hover:border-blue-500 dark:bg-neutral-800 dark:text-neutral-100 ${FOCUS}`}
      >
        {node.label}
      </Link>
      <Centre />
    </div>
  );
}

const nodeTypes = {
  focus: ConversationNode,
  conversation: ConversationNode,
  theme: ThemeNode,
};
const SIZES: Record<string, [number, number]> = {
  focus: [NODE_SIZE.focus.w, NODE_SIZE.focus.h],
  conversation: [NODE_SIZE.conversation.w, NODE_SIZE.conversation.h],
  theme: [NODE_SIZE.theme.w, NODE_SIZE.theme.h],
};

function Flow({ data }: { data: GraphDrawingData }) {
  const { getNode, getViewport, setCenter, setViewport } = useReactFlow();
  const theme = useTheme();
  const reduced = usePrefersReducedMotion();
  const duration = reduced ? 0 : 300;
  const wrapper = useRef<HTMLDivElement>(null);
  const nodes: Node[] = useMemo(
    () =>
      data.nodes.map((n) => ({
        id: n.id,
        type: n.kind,
        position: { x: n.x, y: n.y },
        data: { node: n },
      })),
    [data],
  );
  const edges: Edge[] = useMemo(
    () =>
      data.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        type: "straight",
        focusable: false,
        style: EDGE_STYLE[e.across ? "across" : e.kind],
        ...(e.label
          ? {
              label: e.label,
              labelStyle: { fontSize: 11 },
              labelBgPadding: [3, 1] as [number, number],
            }
          : {}),
      })),
    [data],
  );
  const graphKey = data.nodes.map((n) => n.id).join("|");
  const [size, setSize] = useState("0x0");
  // Small screens hide the drawing until it is chosen. React Flow can't measure nodes mounted
  // while hidden (they stay invisible), so the canvas is mounted only while it has a size.
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = wrapper.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const r = entry!.contentRect;
      setVisible(r.width > 0 && r.height > 0);
      setSize(`${Math.round(r.width / 20)}x${Math.round(r.height / 20)}`);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Fit the whole graph when it changes (expansion, collapse, themes shown or hidden), the canvas resizes or appears.
  useEffect(() => {
    const box = wrapper.current?.getBoundingClientRect();
    if (!box || !visible) return;
    const v = viewportFor(nodes, box.width, box.height, {
      minZoom: 0.35,
      maxZoom: 1.1,
      padding: 0.05,
      sizes: SIZES,
    });
    if (v) void setViewport(v, { duration });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphKey, size, visible]);

  const onFocus = useCallback(
    (e: FocusEvent<HTMLDivElement>) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(
        ".react-flow__node",
      );
      const box = wrapper.current?.getBoundingClientRect();
      if (!el || !box) return;
      const r = el.getBoundingClientRect();
      if (
        r.left >= box.left &&
        r.right <= box.right &&
        r.top >= box.top &&
        r.bottom <= box.bottom
      )
        return;
      const node = getNode(el.dataset.id ?? "");
      if (!node) return;
      void setCenter(node.position.x, node.position.y, {
        zoom: Math.max(getViewport().zoom, FIT_MIN_ZOOM),
        duration,
      });
    },
    [getNode, getViewport, setCenter, duration],
  );

  return (
    <div ref={wrapper} className="h-full" onFocusCapture={onFocus}>
      {visible && (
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
          minZoom={0.2}
          maxZoom={2}
          colorMode={theme ?? "system"}
          ariaLabelConfig={ARIA_LABELS}
        >
          <Background gap={24} />
          <Controls showInteractive={false} />
        </ReactFlow>
      )}
    </div>
  );
}

function Swatch({
  style,
}: {
  style: { stroke: string; strokeWidth: number; strokeDasharray: string };
}) {
  return (
    <svg width="28" height="8" aria-hidden="true" className="shrink-0">
      <line x1="0" y1="4" x2="28" y2="4" style={style} />
    </svg>
  );
}

export function GraphDrawing({
  data,
  themes,
  className = "",
}: {
  data: GraphDrawingData;
  themes: boolean;
  className?: string;
}) {
  const across = data.edges.some((e) => e.across);
  const conversations = data.nodes.filter((n) => n.kind !== "theme").length;
  const themeCount = data.nodes.length - conversations;
  return (
    <section
      aria-label="Graph of connections"
      aria-describedby="graph-help"
      className={`flex flex-col overflow-hidden rounded-lg border border-neutral-300 dark:border-neutral-700 ${className}`}
      data-testid="graph-drawing"
    >
      <p id="graph-help" className="sr-only">
        {conversations} {conversations === 1 ? "conversation" : "conversations"}
        {themeCount > 0
          ? ` and ${themeCount} ${themeCount === 1 ? "theme" : "themes"}`
          : ""}
        . Each is a link to its entry in the list of connections, in the same
        order, where the reasons for each link and the actions are.
      </p>
      <ul
        className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-neutral-200 px-3 py-1 text-xs text-neutral-700 dark:border-neutral-800 dark:text-neutral-300"
        aria-label="Legend"
        data-testid="graph-legend"
      >
        <li className="flex items-center gap-2">
          <Swatch style={EDGE_STYLE.similar!} />
          Related conversations (similarity score)
        </li>
        {across && (
          <li className="flex items-center gap-2">
            <Swatch style={EDGE_STYLE.across!} />
            Similar, mainly about different themes
          </li>
        )}
        {themes && (
          <li className="flex items-center gap-2">
            <Swatch style={EDGE_STYLE.primary!} />
            Mainly about the theme
          </li>
        )}
        {themes && (
          <li className="flex items-center gap-2">
            <Swatch style={EDGE_STYLE.secondary!} />
            Touches on the theme
          </li>
        )}
      </ul>
      <div className="min-h-0 flex-1">
        <ReactFlowProvider>
          <Flow key={data.state} data={data} />
        </ReactFlowProvider>
      </div>
    </section>
  );
}
