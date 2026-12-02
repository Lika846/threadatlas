// Test worker for the global graph (G1e, `global-graph.ts`): dies while computing the neighbours,
// before any layout, whatever the mode (no PCA retry can help). No data, no files, no output.
import { parentPort } from "node:worker_threads";

parentPort!.postMessage({ type: "started" });
parentPort!.postMessage({ type: "progress", stage: "neighbours" });
setImmediate(() => {
  throw new Error("synthetic failure while computing neighbours");
});
