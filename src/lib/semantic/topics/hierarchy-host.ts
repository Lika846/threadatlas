/**
 * Builds the atlas's tree off the server's main thread (phase 2). Server-only.
 *
 * The average linkage is O(n²): about 0.3 s at 1,000 items and 3 s at 3,000, measured on the
 * development Mac. Computed inline, it held every other request for that long. Here a
 * short-lived worker thread (`hierarchy-worker.ts`, Node's own `worker_threads`, as the
 * embedder already uses) computes it and exits. The vectors are copied into one buffer that is
 * transferred, not cloned, and the small result comes back.
 *
 * Two kinds of tree: conversations (`computeHierarchy`) and sections (`computeSectionTree`,
 * ADR 0003). The worker runs the same pure code as the inline path, so the result is the same.
 *
 * **When the worker fails (D4.1c).**
 * - It could not start (its error shows its code did not load, `LOAD_FAILURES`): the tree is
 *   computed inline, but only up to `INLINE_LIMIT` items, so the server is never held for more
 *   than about 3 s.
 * - Any other failure (an error while computing, out of memory, a crash, an unknown error), a
 *   "started" message before it, or a run past its time limit (`TIME_LIMIT_MS`; the worker is
 *   then stopped): no inline retry. The same input would fail the same way, and inline it would
 *   put the server process itself at risk.
 * In both refused cases `TreeUnavailableError` is thrown; the atlas remembers it for a while
 * instead of retrying on every request (`atlas.ts`).
 */
import path from "node:path";
import { Worker } from "node:worker_threads";
import { buildSectionTree, buildSectionTrees, type SectionCut, type SectionTree, type SectionTrees } from "../sections/tree.ts";
import { buildHierarchy, type Hierarchy } from "./themes.ts";

/** The worker entry, resolved from the project root (as the inference child is). */
export function hierarchyWorkerEntry(root: string = process.cwd()): string {
  return path.resolve(root, "src", "lib", "semantic", "topics", "hierarchy-worker.ts");
}

/**
 * Most items computed inline when the worker can't start: about 1.2 s of a blocked server for
 * sections (0.29 µs × S²), less for conversations (D4.1c.1: lowered from 3,000).
 */
export const INLINE_LIMIT = 2000;

/**
 * Time limits per kind. Sections are bounded by the size safeguard (8,000 sections take about
 * 19 s on the development Mac); conversations are not bounded, so their limit is generous.
 */
export const TIME_LIMIT_MS = { conversations: 600_000, sections: 120_000 } as const;

/** Why no tree was computed. */
export class TreeUnavailableError extends Error {
  // A plain field, not a parameter property: scripts load this file with Node's type stripping.
  readonly reason: "worker-failed" | "time-limit" | "worker-unavailable";
  constructor(reason: "worker-failed" | "time-limit" | "worker-unavailable") {
    super(`tree unavailable: ${reason}`);
    this.name = "TreeUnavailableError";
    this.reason = reason;
  }
}

/**
 * Errors that show the worker's code could not be loaded, so it never computed anything. Only
 * these allow an inline computation: the worker's "started" message and its `error` event are
 * not ordered (under load the error can arrive first), so any other failure counts as one
 * while computing. Fail-safe: an unknown error never runs the tree on the server thread.
 */
const LOAD_FAILURES = new Set(["MODULE_NOT_FOUND", "ERR_MODULE_NOT_FOUND", "ERR_WORKER_PATH", "ERR_WORKER_INIT_FAILED", "ERR_UNKNOWN_FILE_EXTENSION", "ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX", "ERR_INVALID_URL"]);
export const couldNotLoad = (e: unknown) => e instanceof SyntaxError || (typeof e === "object" && e !== null && LOAD_FAILURES.has(String((e as { code?: unknown }).code)));

/** How the last computation ran (tests and diagnostics; never shown to the user). */
export const lastRun: { mode: "worker" | "inline" | "failed" | null } = { mode: null };

type Kind = "conversations" | "sections";
export type TreeOptions = { /** Tests: another worker entry. */ entry?: string; /** Tests: other limits. */ inlineLimit?: number; timeLimitMs?: number };

/** A worker's outcome: its result, or that its code could not be loaded (it computed nothing). */
export type WorkerOutcome<T> = { ok: true; value: T } | { ok: false; couldNotLoad: true };

/**
 * Runs one short-lived worker thread and returns what it posts as `{ type: "done", result }`.
 * Any failure while it runs, and a run past `timeLimitMs` (the worker is then stopped), throws
 * `TreeUnavailableError`; only a worker whose code could not be loaded returns `{ ok: false }`,
 * so the caller may decide to compute inline (D4.1c, D4.1c.1). Used by the tree's worker and by
 * the atlas's (`atlas-host.ts`).
 */
export async function runWorker<T>(
  entry: string,
  workerData: unknown,
  opts: {
    timeLimitMs: number;
    transferList?: ArrayBuffer[];
    /** Any other message the worker posts (progress; the global graph, G1e). */
    onMessage?: (m: unknown) => void;
    /** Heap limits: past them the worker stops (out of memory) instead of the process (G1e). */
    resourceLimits?: { maxOldGenerationSizeMb?: number; maxYoungGenerationSizeMb?: number };
  },
): Promise<WorkerOutcome<T>> {
  let started = false;
  try {
    const value = await new Promise<T>((resolve, reject) => {
      // Reflect.construct, not `new Worker(…)`: the bundler treats `new Worker(path)` as a worker to
      // bundle and, with a computed path, would pull in the whole source tree. Node loads the
      // entry itself at run time, as it does the inference child.
      const worker: Worker = Reflect.construct(Worker, [entry, { workerData, transferList: opts.transferList ?? [], ...(opts.resourceLimits ? { resourceLimits: opts.resourceLimits } : {}) }]);
      const timer = setTimeout(() => {
        reject(new TreeUnavailableError("time-limit"));
        void worker.terminate();
      }, opts.timeLimitMs);
      timer.unref();
      worker.on("message", (m: { type: "started" } | { type: "done"; result: T } | { type: string }) => {
        if (m.type === "started") started = true;
        else if (m.type !== "done") opts.onMessage?.(m);
        else if ("result" in m) {
          clearTimeout(timer);
          resolve(m.result);
          void worker.terminate();
        }
      });
      worker.once("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      worker.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`worker exited with code ${code}`));
      });
    });
    return { ok: true, value };
  } catch (e) {
    if (started || e instanceof TreeUnavailableError || !couldNotLoad(e)) throw e instanceof TreeUnavailableError ? e : new TreeUnavailableError("worker-failed");
    return { ok: false, couldNotLoad: true };
  }
}

async function compute<T>(kind: Kind, centred: readonly Float64Array[], inline: (centred: readonly Float64Array[]) => T, opts: TreeOptions, extra: Record<string, unknown> = {}): Promise<T> {
  const n = centred.length;
  const dims = n > 0 ? centred[0]!.length : 0;
  if (n < 2) {
    lastRun.mode = "inline";
    return inline(centred);
  }
  const vectors = new Float64Array(n * dims);
  centred.forEach((v, i) => vectors.set(v, i * dims));
  let outcome: WorkerOutcome<T>;
  try {
    outcome = await runWorker<T>(opts.entry ?? hierarchyWorkerEntry(), { kind, n, dims, vectors, ...extra }, { timeLimitMs: opts.timeLimitMs ?? TIME_LIMIT_MS[kind], transferList: [vectors.buffer] });
  } catch (e) {
    lastRun.mode = "failed";
    throw e;
  }
  if (outcome.ok) {
    lastRun.mode = "worker";
    return outcome.value;
  }
  if (n > (opts.inlineLimit ?? INLINE_LIMIT)) {
    lastRun.mode = "failed";
    throw new TreeUnavailableError("worker-unavailable");
  }
  lastRun.mode = "inline";
  return inline(centred);
}

/** Themes → topics of centred conversation vectors, computed in a worker thread. */
export function computeHierarchy(centred: readonly Float64Array[], opts: TreeOptions = {}): Promise<Hierarchy> {
  return compute("conversations", centred, (c) => buildHierarchy(c), opts);
}

/** Themes → topics of centred section vectors, with each section's margin, computed in a worker thread. */
export function computeSectionTree(centred: readonly Float64Array[], opts: TreeOptions = {}): Promise<SectionTree> {
  return compute("sections", centred, buildSectionTree, opts);
}

/** The section tree cut each requested way (D4.1d), from one average linkage, in a worker thread. */
export function computeSectionTrees(centred: readonly Float64Array[], cuts: readonly SectionCut[], opts: TreeOptions = {}): Promise<SectionTrees> {
  return compute("sections", centred, (c) => buildSectionTrees(c, cuts), opts, { cuts: [...cuts] });
}
