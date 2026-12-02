// Test worker for the global graph (G1e, `global-graph.ts`): in UMAP mode it reaches the layout
// stage and dies, as a crash or an out-of-memory stop would; asked again with PCA only (the
// host's retry), it is the real graph worker. No data, no files, no output.
import { parentPort, workerData } from "node:worker_threads";

if ((workerData as { mode: string }).mode === "pca") await import("../../src/lib/semantic/graph/graph-worker.ts");
else {
  parentPort!.postMessage({ type: "started" });
  parentPort!.postMessage({ type: "progress", stage: "neighbours" });
  parentPort!.postMessage({ type: "progress", stage: "layout" });
  setImmediate(() => {
    throw new Error("synthetic failure while laying out");
  });
}
