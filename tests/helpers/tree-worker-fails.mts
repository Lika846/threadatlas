// Test worker for `hierarchy-host.ts` (D4.1c): starts, then fails while computing, as an
// out-of-memory error or a crash would. No data, no files, no output.
import { parentPort } from "node:worker_threads";

parentPort!.postMessage({ type: "started" });
throw new Error("synthetic failure while computing");
