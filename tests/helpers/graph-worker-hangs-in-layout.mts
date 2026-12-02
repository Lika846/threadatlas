// Test worker for the global graph (G1e, `global-graph.ts`): in UMAP mode it reaches the layout
// stage and never finishes (the host's time limit stops it); asked again with PCA only, it is the
// real graph worker. No data, no files, no output.
import { parentPort, workerData } from "node:worker_threads";

if ((workerData as { mode: string }).mode === "pca") await import("../../src/lib/semantic/graph/graph-worker.ts");
else {
  parentPort!.postMessage({ type: "started" });
  parentPort!.postMessage({ type: "progress", stage: "neighbours" });
  parentPort!.postMessage({ type: "progress", stage: "layout" });
  setImmediate(() => {
    for (;;) {
      // a layout that never ends
    }
  });
}
