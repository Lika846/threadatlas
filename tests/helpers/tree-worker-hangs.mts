// Test worker for `hierarchy-host.ts` (D4.1c): starts, then never answers, so the host's time
// limit stops it. No data, no files, no output.
import { parentPort } from "node:worker_threads";

parentPort!.postMessage({ type: "started" });
setInterval(() => undefined, 1000);
