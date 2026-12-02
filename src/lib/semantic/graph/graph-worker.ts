/**
 * Worker-thread entry for the global graph (G1e, `global-graph.ts`). Short-lived: one
 * preparation, then it exits.
 *
 * It receives the centred conversation vectors of one index state (a transferred
 * `Float64Array`, exported by the related conversations' worker) and nothing else: no database,
 * no ids, no text. It computes the exact layout neighbours and the semantic edges
 * (`global-knn.ts`), then the layout (`global-layout.ts`), and sends back plain typed arrays.
 *
 * Messages to the host: `{ type: "started" }` once the code has loaded; `{ type: "progress",
 * stage }` before each stage (so the host knows a failure happened while laying out);
 * `{ type: "done", result }`. Nothing is logged. Node loads this file directly (type stripping):
 * everything it imports uses erasable syntax and relative `.ts` imports, apart from `umap-js`.
 */
import v8 from "node:v8";
import { parentPort, workerData } from "node:worker_threads";
import { exactNeighbours, K_LAYOUT, semanticEdges, type SemanticEdges } from "./global-knn.ts";
import { computeLayout, type LayoutFallback, type LayoutResult } from "./global-layout.ts";

if (!parentPort) throw new Error("graph-worker.ts must run in a worker thread");
const port = parentPort;

export type GraphWorkerData = {
  n: number;
  dims: number;
  vectors: Float64Array;
  mode: "umap" | "pca";
  reason?: LayoutFallback;
  maxUmapRows: number;
  /** UMAP's time budget from the start of the layout stage. */
  umapBudgetMs: number;
  /** Tests: fewer UMAP epochs. */
  nEpochs?: number;
};
export type GraphStage = "neighbours" | "layout";
export type GraphWorkerResult = {
  edges: SemanticEdges;
  layout: LayoutResult;
  neighboursMs: number;
  /** This worker's own peak V8 heap (sampled), and the typed arrays it held at the end, in MB. */
  heapPeakMB: number;
};
export type GraphWorkerMessage = { type: "started" } | { type: "progress"; stage: GraphStage } | { type: "done"; result: GraphWorkerResult };

const data = workerData as GraphWorkerData;
let heapPeak = 0;
const sample = () => {
  heapPeak = Math.max(heapPeak, v8.getHeapStatistics().used_heap_size);
};

port.postMessage({ type: "started" } satisfies GraphWorkerMessage);
port.postMessage({ type: "progress", stage: "neighbours" } satisfies GraphWorkerMessage);
let t = performance.now();
// Rows of a small archive have fewer than K_LAYOUT neighbours (−1); the layout then uses PCA.
const nn = exactNeighbours(data.vectors, data.n, data.dims, K_LAYOUT);
const edges = semanticEdges(nn, data.n);
const neighboursMs = performance.now() - t;
sample();
port.postMessage({ type: "progress", stage: "layout" } satisfies GraphWorkerMessage);
t = performance.now();
const layout = computeLayout(data.vectors, data.n, data.dims, nn, {
  mode: data.mode,
  ...(data.reason ? { reason: data.reason } : {}),
  maxUmapRows: data.maxUmapRows,
  deadline: t + data.umapBudgetMs,
  ...(data.nEpochs ? { nEpochs: data.nEpochs } : {}),
  onEpoch: sample,
});
sample();
const result: GraphWorkerResult = { edges, layout, neighboursMs, heapPeakMB: Math.round(heapPeak / (1024 * 1024)) };
port.postMessage({ type: "done", result } satisfies GraphWorkerMessage, [edges.a.buffer, edges.b.buffer, edges.similarity.buffer, edges.from.buffer, layout.positions.buffer] as ArrayBuffer[]);
