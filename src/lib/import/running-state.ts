import type { LockProbe } from "../db/write-lock";

/**
 * Whether the newest import batch, if it is `running`, is really still running (UX audit F1).
 *
 * A batch stays `running` while its import works, and also after the app stopped during an
 * import (the next import marks it `interrupted`). The import holds the write lock for its
 * whole run, and the operating system releases the lock when a process dies, so:
 * - lock held → `in-progress` (or, for a moment, one of the indexer's short writes or a
 *   delete-all; the page refreshes while it shows this, so a wrong guess corrects itself);
 * - lock free → `stopped`, after reading the batch again: if it finished in between, it is
 *   shown as finished; if a newer import started in between, that one is `in-progress`;
 * - lock not checkable → `unknown`.
 */
export type RunningState = "in-progress" | "stopped" | "unknown";

export async function newestBatchState<B extends { id: string; status: string }>(
  read: () => Promise<B | null>,
  probe: () => LockProbe,
): Promise<{ batch: B | null; running: RunningState | null }> {
  const first = await read();
  if (first === null || first.status !== "running") return { batch: first, running: null };
  const lock = probe();
  if (lock === "held") return { batch: first, running: "in-progress" };
  if (lock === "unknown") return { batch: first, running: "unknown" };
  const again = await read();
  if (again === null || again.status !== "running") return { batch: again, running: null };
  return { batch: again, running: again.id === first.id ? "stopped" : "in-progress" };
}
