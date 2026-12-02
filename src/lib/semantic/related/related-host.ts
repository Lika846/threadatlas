/**
 * Related conversations off the server's main thread (G1c.1). Server-only.
 *
 * The shared service behind the conversation page's related conversations and the knowledge
 * graph: both ask `relatedBatch` for conversations' related lists, and the computation
 * (`related-compute.ts`, unchanged) runs in one long-lived worker thread (`related-worker.ts`).
 *
 * - **One worker per server process** (kept on `globalThis`), started by the first request and
 *   closed after `RELATED_IDLE_MS` without one. It reads the database through its own read-only
 *   connection and keeps the current index state's archive-wide results (vector cache,
 *   corrected vectors, remembered boilerplate checks), so nothing large crosses between
 *   threads and expansions never start more workers. Requests run there one at a time.
 * - **One index state per answer.** Every reply names the state it was computed from; a caller
 *   that has started from one state (the graph) passes it as `expectState` and gets
 *   `state-changed` rather than results from another.
 * - **No duplicate work:** a conversation already being computed for the current state is
 *   awaited, not asked for again; finished results are kept per state (at most
 *   `RELATED_CACHE_LIMIT`, dropped whenever the index changes).
 * - **Failures** (the worker failed, ran past `RELATED_TIME_LIMIT_MS` and was stopped, or too
 *   many requests wait) reject with `RelatedUnavailableError`, which pages show as "couldn't be
 *   loaded"; the next request starts a new worker. Only when the worker's code can't be loaded
 *   at all, and the index is small (`RELATED_INLINE_CHUNK_LIMIT`), is the computation run on the
 *   server thread instead, as the map does (`atlas.ts`).
 */
import path from "node:path";
import { Worker } from "node:worker_threads";
import type { DbClient } from "../../db/client";
import { readIndexRow } from "../index/store.ts";
import { couldNotLoad } from "../topics/hierarchy-host.ts";
import { computePairEvidence, computeRelated, currentSnapshot, packCentred, type ComputedPair, type ComputedResult } from "./related-compute.ts";
import type { RelatedReply, RelatedRequest } from "./related-worker.ts";

/** The worker closes after this long without a request, freeing its memory (the next request loads the index again). */
export const RELATED_IDLE_MS = 10 * 60_000;
/** One request's limit, cold load of a large index included (about 8 s for 3,000 long conversations). */
export const RELATED_TIME_LIMIT_MS = 120_000;
/** More waiting requests than this are refused (graceful failure, never an unbounded queue). */
export const RELATED_MAX_PENDING = 32;
/** Finished results kept for the current index state. */
export const RELATED_CACHE_LIMIT = 500;
/** Computed on the server thread only when the worker can't load and the index is at most this many chunks (as the map). */
export const RELATED_INLINE_CHUNK_LIMIT = 5000;

export class RelatedUnavailableError extends Error {
  constructor(readonly reason: "worker-failed" | "time-limit" | "busy" | "too-large" | "index-changed") {
    super(`related conversations unavailable: ${reason}`);
    this.name = "RelatedUnavailableError";
  }
}

export type RelatedBatch = { status: "ok"; state: string; results: ReadonlyMap<string, ComputedResult> } | { status: "no-index" } | { status: "state-changed" };
type Outcome = { kind: "ok"; result: ComputedResult } | { kind: "stale" } | { kind: "no-index" };
type ResultReply = Extract<RelatedReply, { type: "result" }>;
type VectorsReply = Extract<RelatedReply, { type: "vectors" }>;
type PairReply = Extract<RelatedReply, { type: "pair" }>;
type Answer = Exclude<RelatedReply, { type: "error" }>;
/** A request as the host sends it (the worker's `rid` is added on sending). */
type Ask = RelatedRequest extends infer R ? (R extends { rid: number } ? Omit<R, "rid"> : never) : never;
type Pending = { resolve: (r: Answer) => void; reject: (e: unknown) => void; timer: NodeJS.Timeout };
type Host = {
  worker: Worker | null;
  dbPath: string | null;
  starting: Promise<Worker | null> | null;
  unloadable: boolean;
  pending: Map<number, Pending>;
  rid: number;
  idle: NodeJS.Timeout | null;
  /** Per database and index state: related lists, and the global graph's pair evidence (G1e). */
  cache: { state: string | null; results: Map<string, ComputedResult>; pairs: Map<string, ComputedPair> };
  inflight: Map<string, Promise<Outcome>>;
  pairInflight: Map<string, Promise<PairReply>>;
  /** Tests and measurements. */
  stats: { workerRequests: number; workersStarted: number; inline: number };
};

const holder = globalThis as unknown as { __threadatlasRelatedHost?: Host };
const host = (): Host =>
  (holder.__threadatlasRelatedHost ??= {
    worker: null,
    dbPath: null,
    starting: null,
    unloadable: false,
    pending: new Map(),
    rid: 0,
    idle: null,
    cache: { state: null, results: new Map(), pairs: new Map() },
    inflight: new Map(),
    pairInflight: new Map(),
    stats: { workerRequests: 0, workersStarted: 0, inline: 0 },
  });

/** The worker entry, resolved from the project root (as the atlas's worker is). */
export function relatedWorkerEntry(root: string = process.cwd()): string {
  return path.resolve(root, "src", "lib", "semantic", "related", "related-worker.ts");
}

/** The database file a client reads, from SQLite itself (so the worker opens the same one), or null in memory. */
async function databaseFile(db: DbClient): Promise<string | null> {
  const rows = await db.$queryRawUnsafe<{ name: string; file: string }[]>("PRAGMA database_list");
  const file = rows.find((r) => r.name === "main")?.file ?? "";
  return file === "" ? null : file;
}

function failAll(h: Host, error: unknown) {
  for (const p of h.pending.values()) {
    clearTimeout(p.timer);
    p.reject(error);
  }
  h.pending.clear();
}

function drop(h: Host, w: Worker, error: unknown) {
  if (h.worker === w) h.worker = null;
  failAll(h, error);
  void w.terminate();
}

function scheduleIdle(h: Host) {
  if (h.idle) clearTimeout(h.idle);
  h.idle = null;
  if (h.pending.size > 0) return;
  h.worker?.unref();
  h.idle = setTimeout(() => void closeRelatedHost(), RELATED_IDLE_MS);
  h.idle.unref();
}

/** The running worker for this database, started if needed; null when its code can't be loaded. */
async function ensureWorker(h: Host, dbPath: string, entry: string): Promise<Worker | null> {
  if (h.worker && h.dbPath === dbPath) return h.worker;
  if (h.starting && h.dbPath === dbPath) return h.starting;
  if (h.worker) drop(h, h.worker, new RelatedUnavailableError("worker-failed")); // another database (tests)
  if (h.unloadable) return null;
  h.dbPath = dbPath;
  const starting = new Promise<Worker | null>((resolve, reject) => {
    // Reflect.construct, not `new Worker(…)`, so the bundler doesn't try to bundle the entry (as `runWorker`).
    const w: Worker = Reflect.construct(Worker, [entry, { workerData: { dbPath } }]);
    let started = false;
    w.on("message", (m: { type: "started" } | RelatedReply) => {
      if (m.type === "started") {
        started = true;
        h.worker = w;
        h.stats.workersStarted++;
        resolve(w);
        return;
      }
      const p = h.pending.get(m.rid);
      if (!p) return;
      h.pending.delete(m.rid);
      clearTimeout(p.timer);
      if (m.type === "error") p.reject(new RelatedUnavailableError("worker-failed"));
      else p.resolve(m);
      if (h.worker === w) scheduleIdle(h);
    });
    w.once("error", (e) => {
      if (!started) {
        if (couldNotLoad(e)) {
          h.unloadable = true;
          resolve(null);
        } else reject(new RelatedUnavailableError("worker-failed"));
      }
      drop(h, w, new RelatedUnavailableError("worker-failed"));
    });
    w.once("exit", () => {
      if (!started) reject(new RelatedUnavailableError("worker-failed"));
      drop(h, w, new RelatedUnavailableError("worker-failed"));
    });
  }).finally(() => {
    if (h.starting === starting) h.starting = null;
  });
  h.starting = starting;
  return starting;
}

/** One request to the worker; its answer must be of the request's own kind. */
async function send<T extends Answer>(h: Host, w: Worker, request: Ask, timeLimitMs: number): Promise<T> {
  if (h.worker !== w) throw new RelatedUnavailableError("worker-failed"); // it stopped since it started
  if (h.pending.size >= RELATED_MAX_PENDING) throw new RelatedUnavailableError("busy");
  if (h.idle) clearTimeout(h.idle);
  h.idle = null;
  w.ref();
  const rid = ++h.rid;
  h.stats.workerRequests++;
  const expected = request.type === "related" ? "result" : request.type;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => drop(h, w, new RelatedUnavailableError("time-limit")), timeLimitMs);
    timer.unref();
    h.pending.set(rid, { resolve: (r) => (r.type === expected ? resolve(r as T) : reject(new RelatedUnavailableError("worker-failed"))), reject, timer });
    w.postMessage({ ...request, rid } as RelatedRequest);
  });
}

function askWorker(h: Host, w: Worker, ids: string[], state: string, timeLimitMs: number): Promise<ResultReply> {
  return send<ResultReply>(h, w, { type: "related", ids, expectState: state }, timeLimitMs);
}

/** The small-archive fallback on the server thread, when the worker can't be loaded. */
async function inline(db: DbClient, ids: string[], state: string): Promise<ResultReply> {
  const rows = await db.$queryRawUnsafe<{ n: number | bigint }[]>(`SELECT COUNT(*) AS n FROM "EmbeddingChunk"`);
  if (Number(rows[0]?.n ?? 0) > RELATED_INLINE_CHUNK_LIMIT) throw new RelatedUnavailableError("too-large");
  host().stats.inline++;
  const snapshot = await currentSnapshot(db);
  if (!snapshot) return { type: "result", rid: 0, state: null, results: {} };
  if (snapshot.cache.key !== state) return { type: "result", rid: 0, state: snapshot.cache.key, stale: true, results: {} };
  const results: Record<string, ComputedResult> = {};
  for (const id of ids) results[id] = await computeRelated(db, snapshot, id);
  return { type: "result", rid: 0, state, results };
}

/**
 * The related conversations of each id, all from the current index state (`state`). With
 * `expectState`, `state-changed` if the index is no longer in that state.
 */
export async function relatedBatch(db: DbClient, ids: readonly string[], opts: { expectState?: string; /** Tests. */ entry?: string; timeLimitMs?: number } = {}): Promise<RelatedBatch> {
  const { row } = await readIndexRow(db);
  if (!row) return { status: "no-index" };
  const state = `${row.epoch}:${row.changeCounter}:${row.dimensions}`;
  if (opts.expectState !== undefined && opts.expectState !== state) return { status: "state-changed" };
  const h = host();
  // Results belong to one database and one state of its index (two databases can share a state's numbers).
  const dbPath = await databaseFile(db);
  const scope = `${dbPath ?? ":memory:"}|${state}`;
  if (h.cache.state !== scope) h.cache = { state: scope, results: new Map(), pairs: new Map() };
  const wanted = [...new Set(ids)];
  const out = new Map<string, ComputedResult>();
  const waits: [string, Promise<Outcome>][] = [];
  const ask: string[] = [];
  for (const id of wanted) {
    const hit = h.cache.results.get(id);
    if (hit) out.set(id, hit);
    else {
      const running = h.inflight.get(`${scope}|${id}`);
      if (running) waits.push([id, running]);
      else ask.push(id);
    }
  }
  if (ask.length > 0) {
    const request = (async (): Promise<ResultReply> => {
      const w = dbPath ? await ensureWorker(h, dbPath, opts.entry ?? relatedWorkerEntry()) : null;
      return w ? askWorker(h, w, ask, state, opts.timeLimitMs ?? RELATED_TIME_LIMIT_MS) : inline(db, ask, state);
    })();
    for (const id of ask) {
      const key = `${scope}|${id}`;
      const one = request.then((r): Outcome => (r.state === null ? { kind: "no-index" } : r.stale ? { kind: "stale" } : { kind: "ok", result: r.results[id]! }));
      h.inflight.set(key, one);
      void one.then(
        () => h.inflight.delete(key),
        () => h.inflight.delete(key),
      );
      waits.push([id, one]);
    }
  }
  let changed = false;
  let none = false;
  for (const [id, wait] of waits) {
    const o = await wait;
    if (o.kind === "stale") changed = true;
    else if (o.kind === "no-index") none = true;
    else {
      out.set(id, o.result);
      if (h.cache.state === scope) {
        h.cache.results.set(id, o.result);
        if (h.cache.results.size > RELATED_CACHE_LIMIT) h.cache.results.delete(h.cache.results.keys().next().value!);
      }
    }
  }
  if (changed) return { status: "state-changed" };
  if (none) return { status: "no-index" };
  return { status: "ok", state, results: out };
}

/** The centred vectors of one index state, packed: the global graph's input (G1e). */
export type ExportedVectors = { status: "ok"; state: string; ids: string[]; n: number; dims: number; vectors: Float64Array } | { status: "no-index" } | { status: "state-changed" };

/**
 * A packed copy of the current state's centred conversation vectors and their ids, from the
 * worker that already holds them (no second index load; transferred, not cloned). It waits in
 * the worker's queue like any request and takes milliseconds once the state is loaded; a cold
 * worker loads the index first, as for a related list. With `expectState`, `state-changed` if
 * the index is no longer in that state. Rejects with `RelatedUnavailableError` as `relatedBatch`.
 */
export async function exportCentredVectors(db: DbClient, opts: { expectState?: string; /** Tests. */ entry?: string; timeLimitMs?: number } = {}): Promise<ExportedVectors> {
  const { row } = await readIndexRow(db);
  if (!row) return { status: "no-index" };
  const state = `${row.epoch}:${row.changeCounter}:${row.dimensions}`;
  if (opts.expectState !== undefined && opts.expectState !== state) return { status: "state-changed" };
  const h = host();
  const dbPath = await databaseFile(db);
  const w = dbPath ? await ensureWorker(h, dbPath, opts.entry ?? relatedWorkerEntry()) : null;
  let reply: VectorsReply;
  if (w) reply = await send<VectorsReply>(h, w, { type: "vectors", expectState: state }, opts.timeLimitMs ?? RELATED_TIME_LIMIT_MS);
  else {
    await inlineAllowed(db);
    const snapshot = await currentSnapshot(db);
    if (!snapshot) return { status: "no-index" };
    if (snapshot.cache.key !== state) return { status: "state-changed" };
    reply = { type: "vectors", rid: 0, state, ...packCentred(snapshot) };
  }
  if (reply.state === null) return { status: "no-index" };
  if (reply.stale || !reply.vectors) return { status: "state-changed" };
  return { status: "ok", state: reply.state, ids: reply.ids, n: reply.n, dims: reply.dims, vectors: reply.vectors };
}

/** The small-archive rule for computing on the server thread when the worker can't load. */
async function inlineAllowed(db: DbClient): Promise<void> {
  const rows = await db.$queryRawUnsafe<{ n: number | bigint }[]>(`SELECT COUNT(*) AS n FROM "EmbeddingChunk"`);
  if (Number(rows[0]?.n ?? 0) > RELATED_INLINE_CHUNK_LIMIT) throw new RelatedUnavailableError("too-large");
  host().stats.inline++;
}

export type PairBatch = { status: "ok"; state: string; result: ComputedPair } | { status: "no-index" } | { status: "state-changed" };

const swapped = (r: ComputedPair): ComputedPair => (r.status === "ok" && r.evidence ? { status: "ok", evidence: { focus: r.evidence.other, other: r.evidence.focus } } : r);

/** What a cached related list already says about the pair (`a`'s list naming `b`, or `b`'s naming `a`, swapped). */
function fromRelatedLists(h: Host, a: string, b: string): ComputedPair | null {
  const own = h.cache.results.get(a);
  const hit = own?.status === "ok" ? own.related.find((r) => r.id === b) : undefined;
  if (hit) return { status: "ok", evidence: hit.evidence };
  const theirs = h.cache.results.get(b);
  const back = theirs?.status === "ok" ? theirs.related.find((r) => r.id === a) : undefined;
  if (back) return swapped({ status: "ok", evidence: back.evidence });
  return null;
}

/**
 * One relationship's evidence, from `a`'s side (the global graph, G1e): computed only when it is
 * inspected, with the related list's own rules (`computePairEvidence`). Reused when a cached
 * related list of either side already holds the pair, and kept per state like the lists (at
 * most `RELATED_CACHE_LIMIT`). The caller decides that the two are related (a graph edge).
 */
export async function pairEvidence(db: DbClient, a: string, b: string, opts: { expectState?: string; /** Tests. */ entry?: string; timeLimitMs?: number } = {}): Promise<PairBatch> {
  const { row } = await readIndexRow(db);
  if (!row) return { status: "no-index" };
  const state = `${row.epoch}:${row.changeCounter}:${row.dimensions}`;
  if (opts.expectState !== undefined && opts.expectState !== state) return { status: "state-changed" };
  const h = host();
  const dbPath = await databaseFile(db);
  const scope = `${dbPath ?? ":memory:"}|${state}`;
  if (h.cache.state !== scope) h.cache = { state: scope, results: new Map(), pairs: new Map() };
  const known = fromRelatedLists(h, a, b) ?? h.cache.pairs.get(`${a}\u0000${b}`) ?? (h.cache.pairs.has(`${b}\u0000${a}`) ? swapped(h.cache.pairs.get(`${b}\u0000${a}`)!) : null);
  if (known) return { status: "ok", state, result: known };
  const key = `${scope}|${a}\u0000${b}`;
  let running = h.pairInflight.get(key);
  if (!running) {
    running = (async (): Promise<PairReply> => {
      const w = dbPath ? await ensureWorker(h, dbPath, opts.entry ?? relatedWorkerEntry()) : null;
      if (w) return send<PairReply>(h, w, { type: "pair", a, b, expectState: state }, opts.timeLimitMs ?? RELATED_TIME_LIMIT_MS);
      await inlineAllowed(db);
      const snapshot = await currentSnapshot(db);
      if (!snapshot) return { type: "pair", rid: 0, state: null, result: null };
      if (snapshot.cache.key !== state) return { type: "pair", rid: 0, state: snapshot.cache.key, stale: true, result: null };
      return { type: "pair", rid: 0, state, result: await computePairEvidence(db, snapshot, a, b) };
    })();
    h.pairInflight.set(key, running);
    const done = running;
    void done.then(
      () => h.pairInflight.get(key) === done && h.pairInflight.delete(key),
      () => h.pairInflight.get(key) === done && h.pairInflight.delete(key),
    );
  }
  const reply = await running;
  if (reply.state === null) return { status: "no-index" };
  if (reply.stale || !reply.result) return { status: "state-changed" };
  if (h.cache.state === scope) {
    h.cache.pairs.set(`${a}\u0000${b}`, reply.result);
    if (h.cache.pairs.size > RELATED_CACHE_LIMIT) h.cache.pairs.delete(h.cache.pairs.keys().next().value!);
  }
  return { status: "ok", state, result: reply.result };
}

/** Stops the worker and forgets its results (idle timeout; tests). */
export async function closeRelatedHost(): Promise<void> {
  const h = host();
  if (h.idle) clearTimeout(h.idle);
  h.idle = null;
  const w = h.worker;
  h.worker = null;
  h.starting = null;
  failAll(h, new RelatedUnavailableError("worker-failed"));
  if (w) await w.terminate();
}

/** Tests: also forgets cached results, the database and whether the worker could load. */
export async function dropRelatedHost(): Promise<void> {
  await closeRelatedHost();
  const h = host();
  h.cache = { state: null, results: new Map(), pairs: new Map() };
  h.inflight.clear();
  h.pairInflight.clear();
  h.dbPath = null;
  h.unloadable = false;
  h.stats = { workerRequests: 0, workersStarted: 0, inline: 0 };
}

/** Tests and measurements: what the host has done since it was last dropped. */
export function relatedHostStats(): Readonly<Host["stats"]> & { running: boolean } {
  const h = host();
  return { ...h.stats, running: h.worker !== null };
}
