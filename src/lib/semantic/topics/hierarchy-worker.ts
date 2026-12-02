/**
 * Worker-thread entry for the atlas's tree (phase 2, `hierarchy-host.ts`): builds themes →
 * topics from centred vectors sent by the server, so the O(n²) average linkage (about 3 s at
 * 3,000 conversations) doesn't block the server's other requests.
 * - `kind: "conversations"`: the conversation map (`themes.ts`);
 * - `kind: "sections"`: the section map (`../sections/tree.ts`), with each section's margin.
 *
 * Messages to the host: `{ type: "started" }` once the code has loaded (so the host can tell a
 * worker that could not start from a computation that failed), then `{ type: "done", result }`.
 *
 * Node loads this file directly (type stripping), outside any bundler, as it does the
 * inference child: this file and everything it imports use erasable TypeScript syntax and
 * relative `.ts` imports. Pure computation: no database, no files, no network, no logging.
 */
import { parentPort, workerData } from "node:worker_threads";
import { buildSectionTree, buildSectionTrees, type SectionCut } from "../sections/tree.ts";
import { buildHierarchy } from "./themes.ts";

/** `cuts` (sections only, D4.1d): every requested cut of one tree; without it, D2's tree alone. */
type Input = { kind?: "conversations" | "sections"; n: number; dims: number; vectors: Float64Array; cuts?: SectionCut[] };

if (!parentPort) throw new Error("hierarchy-worker.ts must run in a worker thread");
parentPort.postMessage({ type: "started" });
const input = workerData as Input;
const centred = Array.from({ length: input.n }, (_, i) => input.vectors.subarray(i * input.dims, (i + 1) * input.dims));
const result = input.kind !== "sections" ? buildHierarchy(centred) : input.cuts ? buildSectionTrees(centred, input.cuts) : buildSectionTree(centred);
parentPort.postMessage({ type: "done", result });
