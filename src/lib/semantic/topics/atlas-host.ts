/**
 * Prepares the atlas in a worker thread (D4.1c.1). Server-only.
 *
 * The whole preparation runs in `atlas-worker.ts`: reading the index and the conversations,
 * the language-corrected vectors, segmentation, the tree, associations and naming
 * (`prepareAtlas` in `atlas.ts`, the same code the server ran before). The worker opens its own
 * read-only connection to the same database file, so neither the synchronous SQLite reads nor
 * the computation hold the server's main thread, and no embedding array crosses between
 * threads: only the finished atlas (plain data) comes back.
 *
 * Failures follow the tree's rules (`runWorker` in `hierarchy-host.ts`): a worker that started
 * and failed, or ran past its time limit, throws `TreeUnavailableError`; only a worker whose code
 * could not be loaded reports `couldNotLoad`, and the caller decides whether a small archive
 * may be prepared inline (`atlas.ts`).
 */
import path from "node:path";
import type { AtlasMethod, Prepared } from "./atlas.ts";
import { runWorker, type WorkerOutcome } from "./hierarchy-host.ts";
import type { SectionConfig } from "./section-config.ts";

/** The worker entry, resolved from the project root (as the tree's worker is). */
export function atlasWorkerEntry(root: string = process.cwd()): string {
  return path.resolve(root, "src", "lib", "semantic", "topics", "atlas-worker.ts");
}

/**
 * Time limits for a whole preparation. The section map is bounded by the size safeguard (about
 * 35 s at 7,000 sections on the development Mac, D4.1c); the conversation maps are not bounded.
 */
export const PREPARE_TIME_LIMIT_MS: Record<AtlasMethod, number> = { topics: 600_000, kmeans: 600_000, sections: 300_000 };

/**
 * What the worker needs: the database file (read-only) and what to prepare. `configs`: the section
 * map's configurations to assemble from one tree, the requested one first (D4.1d). `labels`: also
 * the improved theme labels (D4.1d.1; production names since D4.1e).
 */
export type PrepareRequest = { dbPath: string; method: AtlasMethod; sectionLimit?: number; configs?: SectionConfig[]; labels?: boolean };

export function prepareInWorker(request: PrepareRequest, opts: { /** Tests. */ entry?: string; timeLimitMs?: number } = {}): Promise<WorkerOutcome<Prepared>> {
  return runWorker<Prepared>(opts.entry ?? atlasWorkerEntry(), request, { timeLimitMs: opts.timeLimitMs ?? PREPARE_TIME_LIMIT_MS[request.method] });
}

/** How the last preparation ran (tests and diagnostics; never shown to the user). */
export const lastPreparation: { mode: "worker" | "inline" | "failed" | null } = { mode: null };
