import { AccountingNotice, formatTime, statusSentence } from "@/components/import-summary";
import { getDb, getWriterDb } from "@/lib/db/client";
import { probeWriteLock } from "@/lib/db/write-lock";
import { newestBatchState, type RunningState } from "@/lib/import/running-state";
import { BATCH_SUMMARY_SELECT, batchSummary, type BatchSummary } from "@/lib/import/summary";
import { RefreshWhileRunning } from "./refresh-while-running";

/** What the panel says about a batch that is still marked `running` (UX audit F1). */
export const RUNNING_SENTENCE: Record<RunningState, string> = {
  "in-progress": "Import in progress.",
  stopped:
    "This import stopped before it finished, probably because the app was closed or restarted while it ran. It will be marked as interrupted at the next import.",
  unknown: "This import has not finished, and whether it is still running could not be checked.",
};

/**
 * Read-only "Last import" panel (M1.5, U9): the newest ImportBatch row, so an
 * import whose tab was closed (it still finishes, measured in M1.5 step 0)
 * or that was interrupted is visible. Reads only status, counters, times and
 * the bounded report; never content or file names. A `running` batch is shown
 * as in progress while the import holds the write lock, and the page refreshes
 * until it finishes; otherwise as stopped (UX audit F1, `newestBatchState`).
 */
export async function LastImport() {
  let summary: BatchSummary | null;
  let running: RunningState | null;
  try {
    const read = () => getDb().importBatch.findFirst({ orderBy: { startedAt: "desc" }, select: BATCH_SUMMARY_SELECT });
    const state = await newestBatchState(read, () => probeWriteLock(getWriterDb().dbPath));
    summary = state.batch ? batchSummary(state.batch) : null;
    running = state.running;
  } catch {
    return (
      <section aria-labelledby="last-import-title" className="mt-10">
        <h2 id="last-import-title" className="text-xl font-semibold">
          Last import
        </h2>
        <p className="mt-2">Import history is not available: the database could not be read.</p>
      </section>
    );
  }
  return (
    <section aria-labelledby="last-import-title" className="mt-10" data-testid="last-import" data-running={running ?? undefined}>
      <h2 id="last-import-title" className="text-xl font-semibold">
        Last import
      </h2>
      {summary === null ? (
        <p className="mt-2 text-neutral-600 dark:text-neutral-400">No imports yet.</p>
      ) : (
        <div className="mt-2">
          <p>
            {running ? RUNNING_SENTENCE[running] : statusSentence(summary)}{" "}
            <span className="text-neutral-600 dark:text-neutral-400">
              Started <time dateTime={summary.startedAt}>{formatTime(summary.startedAt)}</time>
              {summary.finishedAt ? (
                <>
                  , finished <time dateTime={summary.finishedAt}>{formatTime(summary.finishedAt)}</time>
                </>
              ) : null}
              .
            </span>
          </p>
          {running === "in-progress" ? (
            <>
              <p className="mt-1 tabular-nums">
                Recorded so far: {summary.accounted} of {summary.seen} conversations.
              </p>
              <RefreshWhileRunning />
            </>
          ) : summary.complete ? (
            <p className="mt-1">
              {summary.seen} conversations: {summary.counts.added} added, {summary.counts.updated} updated, {summary.counts.unchanged} unchanged,{" "}
              {summary.counts.older + summary.counts.flagged + summary.counts.skipped} not imported (older, flagged or skipped).
            </p>
          ) : (
            <AccountingNotice summary={summary} />
          )}
        </div>
      )}
    </section>
  );
}
