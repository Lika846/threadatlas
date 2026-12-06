import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LockProbe } from "@/lib/db/write-lock";
import type { BatchRow } from "@/lib/import/summary";

// The panel reads the newest batch and probes the write lock; both are stubbed here
// (the probe itself is tested in write-lock.int.test.ts, the decision in running-state.test.ts).
const state: { rows: (BatchRow | null)[]; lock: LockProbe } = { rows: [], lock: "free" };
vi.mock("@/lib/db/client", () => ({
  getDb: () => ({ importBatch: { findFirst: async () => (state.rows.length > 1 ? state.rows.shift()! : (state.rows[0] ?? null)) } }),
  getWriterDb: () => ({ dbPath: "/nonexistent/synthetic.db" }),
}));
vi.mock("@/lib/db/write-lock", () => ({ probeWriteLock: () => state.lock }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));
const { LastImport, RUNNING_SENTENCE } = await import("./last-import");

const T = new Date("2026-01-02T03:04:00Z");
const row = (over: Partial<BatchRow> = {}): BatchRow => ({
  id: "b1",
  status: "running",
  errorCode: null,
  startedAt: T,
  finishedAt: null,
  conversationsSeen: 10,
  conversationsAdded: 4,
  conversationsUpdated: 0,
  conversationsUnchanged: 0,
  conversationsOlder: 0,
  conversationsFlagged: 0,
  conversationsSkipped: 0,
  warningsJson: null,
  ...over,
});
const render = async () => renderToStaticMarkup(await LastImport());
// Visible text of the markup, for the assertions only (never rendered). The tag removal repeats
// until nothing changes, so no tag can be left over from a nested one (CodeQL).
const text = (html: string) => {
  let out = html;
  let previous;
  do {
    previous = out;
    out = out.replace(/<[^>]+>/g, "");
  } while (out !== previous);
  return out;
};

beforeEach(() => {
  state.rows = [];
  state.lock = "free";
});

describe("LastImport (UX audit F1)", () => {
  it("a running batch whose import holds the lock: in progress, progress so far, no warning", async () => {
    state.rows = [row()];
    state.lock = "held";
    const html = await render();
    expect(html).toContain('data-running="in-progress"');
    expect(text(html)).toContain("Import in progress. Started 2026-01-02 03:04 UTC.");
    expect(text(html)).toContain("Recorded so far: 4 of 10 conversations.");
    expect(text(html)).not.toMatch(/stopped|not accounted|Import the same file again|not finished/);
  });

  it("a running batch with the lock free: stopped, with the durable accounting", async () => {
    state.rows = [row(), row()];
    const html = await render();
    expect(html).toContain('data-running="stopped"');
    expect(text(html)).toContain(RUNNING_SENTENCE.stopped);
    expect(text(html)).toContain("Accounted for 4 of 10; 6 not accounted for.");
    expect(text(html)).not.toContain("Import in progress");
  });

  it("a finished batch: its status and both times, never 'finished not finished'", async () => {
    state.rows = [row({ status: "succeeded", finishedAt: new Date("2026-01-02T03:05:00Z"), conversationsAdded: 10 })];
    const t = text(await render());
    expect(t).toContain("Import complete. Started 2026-01-02 03:04 UTC, finished 2026-01-02 03:05 UTC.");
    expect(t).toContain("10 conversations: 10 added");
    expect(t).not.toContain("not finished");
  });

  it("an unfinished batch never says 'finished not finished'", async () => {
    for (const lock of ["held", "free", "unknown"] as const) {
      state.rows = [row(), row()];
      state.lock = lock;
      expect(text(await render())).not.toContain("finished not finished");
    }
  });
});
