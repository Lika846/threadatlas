/**
 * Worker-thread entry for related conversations (G1c.1, `related-host.ts`).
 *
 * One long-lived worker per server process: it opens its own **read-only** connection to the
 * database file it is given (as the atlas's worker does), and keeps the archive-wide results of
 * the current index state in its own memory: the vector cache, the corrected vectors and the
 * remembered boilerplate checks (`related-compute.ts`). So neither the synchronous SQLite reads
 * nor the computation hold the server's main thread, and no embedding array crosses between
 * threads: requests carry conversation ids, replies plain results.
 *
 * Requests are handled one at a time, in order, so two requests never load the same index state
 * twice. Each reply says which index state it was computed from; a request that expects another
 * state (the index changed in between) gets `stale` instead of results from a different state.
 *
 * Messages to the host: `{ type: "started" }` once the code has loaded, then per request
 * `{ type: "result", rid, state, stale?, results }` or `{ type: "error", rid }`. Nothing is logged.
 *
 * Two requests serve the global graph (G1e), in the same queue: `vectors` returns a packed copy
 * of the state's centred vectors with their ids (transferred, not cloned; about 31 MB at 10,000
 * conversations), so the graph worker never loads the index a second time; `pair` returns one
 * relationship's evidence (`computePairEvidence`), only when it is inspected.
 * Node loads this file directly (type stripping): everything it imports uses erasable syntax
 * and relative `.ts` imports.
 */
import { parentPort, workerData } from "node:worker_threads";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../../../generated/prisma/client.ts";
import type { DbClient } from "../../db/client";
import { toDatabaseUrl } from "../../db/path.ts";
import { computePairEvidence, computeRelated, currentSnapshot, packCentred, type ComputedPair, type ComputedResult } from "./related-compute.ts";

if (!parentPort) throw new Error("related-worker.ts must run in a worker thread");
const port = parentPort;

export type RelatedWorkerData = { dbPath: string };
export type RelatedRequest =
  | { type: "related"; rid: number; ids: string[]; expectState: string | null }
  /** The global graph (G1e): a packed copy of the centred vectors, transferred. */
  | { type: "vectors"; rid: number; expectState: string | null }
  /** The global graph (G1e): one relationship's evidence, from `a`'s side. */
  | { type: "pair"; rid: number; a: string; b: string; expectState: string | null };
export type RelatedReply =
  | { type: "result"; rid: number; state: string | null; stale?: boolean; results: Record<string, ComputedResult> }
  | { type: "vectors"; rid: number; state: string | null; stale?: boolean; ids: string[]; n: number; dims: number; vectors: Float64Array | null }
  | { type: "pair"; rid: number; state: string | null; stale?: boolean; result: ComputedPair | null }
  | { type: "error"; rid: number };

const { dbPath } = workerData as RelatedWorkerData;
// The same client options as the app's readers (`db/client.ts`), on a read-only connection.
const adapter = new PrismaBetterSqlite3({ url: toDatabaseUrl(dbPath), readonly: true, fileMustExist: true, timeout: 5_000 });
const db = new PrismaClient({ adapter, omit: { message: { rawContentJson: true } }, errorFormat: "minimal", log: [] }) as unknown as DbClient;

/** The reply, and what it transfers (the packed vectors). */
async function handle(m: RelatedRequest): Promise<[RelatedReply, ArrayBuffer[]]> {
  const snapshot = await currentSnapshot(db);
  const state = snapshot ? snapshot.cache.key : null;
  const stale = state !== null && m.expectState !== null && m.expectState !== state;
  if (m.type === "vectors") {
    if (!snapshot || stale) return [{ type: "vectors", rid: m.rid, state, ...(stale ? { stale } : {}), ids: [], n: 0, dims: 0, vectors: null }, []];
    const packed = packCentred(snapshot);
    return [{ type: "vectors", rid: m.rid, state, ...packed }, [packed.vectors.buffer as ArrayBuffer]];
  }
  if (m.type === "pair") {
    if (!snapshot || stale) return [{ type: "pair", rid: m.rid, state, ...(stale ? { stale } : {}), result: null }, []];
    return [{ type: "pair", rid: m.rid, state, result: await computePairEvidence(db, snapshot, m.a, m.b) }, []];
  }
  if (!snapshot) return [{ type: "result", rid: m.rid, state: null, results: {} }, []];
  if (stale) return [{ type: "result", rid: m.rid, state, stale: true, results: {} }, []];
  const results: Record<string, ComputedResult> = {};
  for (const id of m.ids) results[id] = await computeRelated(db, snapshot, id);
  return [{ type: "result", rid: m.rid, state, results }, []];
}

let queue: Promise<void> = Promise.resolve();
port.on("message", (m: RelatedRequest) => {
  queue = queue.then(async () => {
    let reply: RelatedReply;
    let transfer: ArrayBuffer[] = [];
    try {
      [reply, transfer] = await handle(m);
    } catch {
      reply = { type: "error", rid: m.rid }; // no details: they could name stored data
    }
    port.postMessage(reply, transfer);
  });
});
port.postMessage({ type: "started" });
