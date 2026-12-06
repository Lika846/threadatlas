import { describe, expect, it } from "vitest";
import type { LockProbe } from "../db/write-lock";
import { newestBatchState } from "./running-state";

type B = { id: string; status: string };
/** Returns the given batches in turn, one per read, and counts the probes. */
function fakes(reads: (B | null)[], lock: LockProbe) {
  let r = 0;
  let probes = 0;
  return {
    read: async () => reads[Math.min(r++, reads.length - 1)] ?? null,
    probe: () => {
      probes++;
      return lock;
    },
    get reads() {
      return r;
    },
    get probes() {
      return probes;
    },
  };
}

describe("newestBatchState (UX audit F1)", () => {
  it("no batch, or a finished one: no running state and no probe", async () => {
    for (const batch of [null, { id: "a", status: "succeeded" }, { id: "a", status: "interrupted" }]) {
      const f = fakes([batch], "held");
      expect(await newestBatchState(f.read, f.probe)).toEqual({ batch, running: null });
      expect(f.probes).toBe(0);
    }
  });

  it("running with the write lock held: in progress", async () => {
    const f = fakes([{ id: "a", status: "running" }], "held");
    expect(await newestBatchState(f.read, f.probe)).toEqual({ batch: { id: "a", status: "running" }, running: "in-progress" });
    expect(f.reads).toBe(1);
  });

  it("running with the lock free and still running on a second read: stopped", async () => {
    const f = fakes([{ id: "a", status: "running" }, { id: "a", status: "running" }], "free");
    expect(await newestBatchState(f.read, f.probe)).toEqual({ batch: { id: "a", status: "running" }, running: "stopped" });
    expect(f.reads).toBe(2);
  });

  it("the import finished between the read and the probe: shown as finished, not stopped", async () => {
    const f = fakes([{ id: "a", status: "running" }, { id: "a", status: "succeeded" }], "free");
    expect(await newestBatchState(f.read, f.probe)).toEqual({ batch: { id: "a", status: "succeeded" }, running: null });
  });

  it("a newer import started between the probe and the second read: in progress", async () => {
    const f = fakes([{ id: "a", status: "running" }, { id: "b", status: "running" }], "free");
    expect(await newestBatchState(f.read, f.probe)).toEqual({ batch: { id: "b", status: "running" }, running: "in-progress" });
  });

  it("the lock cannot be checked: unknown, never a guess", async () => {
    const f = fakes([{ id: "a", status: "running" }], "unknown");
    expect(await newestBatchState(f.read, f.probe)).toEqual({ batch: { id: "a", status: "running" }, running: "unknown" });
  });
});
