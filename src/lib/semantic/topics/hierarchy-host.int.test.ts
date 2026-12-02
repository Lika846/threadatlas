/**
 * What happens when the atlas's worker thread fails (D4.1c, `hierarchy-host.ts`): computing
 * inline only when the worker could not start and the input is small; never after it started
 * and failed, or ran past its time limit. Synthetic vectors only.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildSectionTree } from "../sections/tree";
import { computeHierarchy, computeSectionTree, lastRun, TreeUnavailableError } from "./hierarchy-host";

const helper = (name: string) => path.resolve(process.cwd(), "tests", "helpers", name);
const vectors = (n: number, dims = 16) => {
  let x = 7;
  const r = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) - 0.5;
  return Array.from({ length: n }, () => {
    const v = Float64Array.from({ length: dims }, r);
    const norm = Math.hypot(...v);
    return v.map((c) => c / norm);
  });
};
const reason = async (p: Promise<unknown>) => {
  try {
    await p;
    return "resolved";
  } catch (e) {
    return e instanceof TreeUnavailableError ? e.reason : `other: ${String(e)}`;
  }
};

describe("the tree's worker thread when it fails", { timeout: 30_000 }, () => {
  it("could not start: computed inline when small", async () => {
    const v = vectors(20);
    expect(await computeSectionTree(v, { entry: helper("no-such-worker.mts") })).toEqual(buildSectionTree(v));
    expect(lastRun.mode).toBe("inline");
  });

  it("could not start: refused above the inline limit, so the server is never held for long", async () => {
    expect(await reason(computeSectionTree(vectors(30), { entry: helper("no-such-worker.mts"), inlineLimit: 29 }))).toBe("worker-unavailable");
    expect(lastRun.mode).toBe("failed");
    expect(await reason(computeHierarchy(vectors(30), { entry: helper("no-such-worker.mts"), inlineLimit: 29 }))).toBe("worker-unavailable");
  });

  it("started and failed (as out of memory would): no inline retry, whatever the size", async () => {
    for (let round = 0; round < 3; round++) {
      expect(await reason(computeSectionTree(vectors(20), { entry: helper("tree-worker-fails.mts") }))).toBe("worker-failed");
      expect(lastRun.mode).toBe("failed");
    }
    expect(await reason(computeHierarchy(vectors(20), { entry: helper("tree-worker-fails.mts") }))).toBe("worker-failed");
  });

  it("failed without a started message (the message and the error are not ordered): still no inline retry", async () => {
    for (let round = 0; round < 3; round++) {
      expect(await reason(computeSectionTree(vectors(20), { entry: helper("tree-worker-fails-early.mts") }))).toBe("worker-failed");
      expect(lastRun.mode).toBe("failed");
    }
  });

  it("ran past its time limit: stopped, no inline retry", async () => {
    const t0 = performance.now();
    expect(await reason(computeSectionTree(vectors(20), { entry: helper("tree-worker-hangs.mts"), timeLimitMs: 300 }))).toBe("time-limit");
    expect(performance.now() - t0).toBeLessThan(5_000);
    expect(lastRun.mode).toBe("failed");
  });

  it("the real worker still computes the same tree", async () => {
    const v = vectors(40);
    expect(await computeSectionTree(v)).toEqual(buildSectionTree(v));
    expect(lastRun.mode).toBe("worker");
  });
});
