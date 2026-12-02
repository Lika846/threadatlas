/**
 * G1 / G1c.1 measurement (opt-in): the knowledge graph's and the conversation page's related
 * conversations on the large synthetic archive kept by the section-map benchmark
 * (`../topics/section-atlas.bench.model.test.ts`, `THREADATLAS_BENCH_KEEP=1`:
 * `threadatlas-bench-keep/longLarge.db` in the system temp directory, 2,953 conversations indexed
 * with the real model). Synthetic data only; skipped without that file.
 *
 *   THREADATLAS_BENCH=1 THREADATLAS_BENCH_REPORT=<file> npm run test:model -- graph.bench
 *
 * Since G1c.1 the related lists are computed in their worker thread (`related-host.ts`); the
 * same conditions as G1's measurement (`docs/spikes/g1-graph/bench-large.json`): 20 focus
 * conversations spread over the archive per run, a 30 ms pause between requests (as between
 * HTTP requests), the section map prepared separately in its own worker.
 * - **Cold:** the first graph after a restart (the worker loads the index and builds the
 *   corrected vectors); the first conversation-page request likewise.
 * - **First visits:** focus alone, then a URL with six expansions; without themes, then with the
 *   cached section map's themes on 20 other focuses. **Repeat visits:** the second 20 again.
 * - **One expansion at a time:** the latency of each Expand (the URL grows by one).
 * - **Conversation page:** `findRelated` for 20 other conversations, first and repeat visits.
 * - **Server thread** during each run: the longest gap between 10 ms timer ticks, and an
 *   unrelated query every 50 ms (latency from when it was due). **Memory:** the process's peak
 *   resident set (worker included) and its rise over the level before the run.
 * - **Equivalence:** for a sample, the worker's answers against the computation on the server
 *   thread as before G1c.1 (`relatedIn`), with that computation's own timing and blocking.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { testEnv } from "../../../../tests/helpers/test-db";
import { createPrismaClient, type DbClient } from "../../db/client";
import { dropCorrectedVectors } from "../conversation-vectors";
import { currentSnapshot, findRelated, relatedIn } from "../related/related";
import { dropRelatedHost, relatedHostStats } from "../related/related-host";
import { dropVectorCache } from "../search/vector-cache";
import { buildAtlas, cachedProductionAtlas, dropAtlasCache } from "../topics/atlas";
import { GRAPH_LIMITS } from "./assemble";
import { exploreGraph } from "./neighbourhood";

const root = process.cwd();
const KEPT = path.join(os.tmpdir(), "threadatlas-bench-keep", "longLarge.db");
const RUN = process.env.THREADATLAS_BENCH === "1" && fs.existsSync(KEPT);
const report: Record<string, unknown> = { node: process.version, platform: `${process.platform} ${process.arch}`, implementation: "G1c.1: related lists in their worker thread" };
const round = (x: number) => Math.round(x * 10) / 10;
const stats = (xs: number[]) => {
  if (xs.length === 0) return { n: 0 };
  const s = [...xs].sort((a, b) => a - b);
  return { n: s.length, p50: round(s[Math.floor(s.length / 2)]!), p95: round(s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]!), max: round(s[s.length - 1]!) };
};
const MB = 1024 * 1024;
const pause = () => new Promise((resolve) => setTimeout(resolve, 30));

/** The server thread while work runs: timer gaps, an unrelated query every 50 ms, and memory. */
function monitor(db: DbClient) {
  const baseline = process.memoryUsage().rss;
  let peak = baseline;
  let last = performance.now();
  let block = 0;
  const tick = setInterval(() => {
    const now = performance.now();
    block = Math.max(block, now - last - 10);
    last = now;
    peak = Math.max(peak, process.memoryUsage().rss);
  }, 10);
  const probes: number[] = [];
  let stopped = false;
  let due = performance.now() + 50;
  const probe = () => {
    if (stopped) return;
    setTimeout(async () => {
      const at = due;
      await db.conversation.findFirst({ select: { id: true }, orderBy: { updatedAtSec: "desc" } });
      probes.push(performance.now() - at);
      due = Math.max(due + 50, performance.now() + 1);
      probe();
    }, Math.max(0, due - performance.now()));
  };
  probe();
  return () => {
    stopped = true;
    clearInterval(tick);
    return { longestBlockMs: round(Math.max(block, performance.now() - last - 10)), unrelatedQueryMs: stats(probes), peakRssMB: Math.round(peak / MB), riseMB: Math.round((peak - baseline) / MB) };
  };
}

describe.skipIf(!RUN)("G1 graph measurement", () => {
  afterAll(async () => {
    await dropRelatedHost();
    const out = process.env.THREADATLAS_BENCH_REPORT;
    if (out) fs.writeFileSync(out, JSON.stringify(report, null, 1));
  });

  it("large synthetic archive", { timeout: 1_800_000 }, async () => {
    const db = createPrismaClient({ env: testEnv(KEPT), root });
    try {
      dropVectorCache();
      dropCorrectedVectors();
      dropAtlasCache();
      await dropRelatedHost();
      const all = (await db.conversation.findMany({ select: { id: true }, orderBy: [{ source: "asc" }, { sourceId: "asc" }] })).map((c) => c.id);
      report.conversations = all.length;
      const pick = (offset: number) => Array.from({ length: 20 }, (_, i) => all[Math.floor(((i + offset) * all.length) / 20)]!);
      const [firstSet, secondSet, stepSet, readerSet] = [pick(0), pick(0.5), pick(0.25), pick(0.75)];

      // Cold: the first graph after a restart.
      let stop = monitor(db);
      let t = performance.now();
      const cold = await exploreGraph(db, { focus: all[0]!, open: [] });
      report.coldGraph = { ms: round(performance.now() - t), ...stop() };
      expect(cold.status).toBe("ok");

      const run = async (label: string, focuses: readonly string[]) => {
        const alone: number[] = [];
        const expanded: number[] = [];
        const sizes: number[] = [];
        const stopRun = monitor(db);
        for (const focus of focuses) {
          await pause();
          t = performance.now();
          const first = await exploreGraph(db, { focus, open: [] });
          alone.push(performance.now() - t);
          if (first.status !== "ok") continue;
          await pause();
          t = performance.now();
          const grown = await exploreGraph(db, { focus, open: first.graph.conversations.slice(1, 1 + GRAPH_LIMITS.open).map((c) => c.id) });
          expanded.push(performance.now() - t);
          if (grown.status === "ok") sizes.push(grown.graph.conversations.length + grown.graph.themes.length);
        }
        report[label] = { focusAloneMs: stats(alone), sixExpansionsMs: stats(expanded), nodes: stats(sizes), ...stopRun() };
      };
      await run("firstVisitsWithoutThemes", firstSet);
      expect((await cachedProductionAtlas(db)).status).toBe("absent"); // the graph prepared nothing
      t = performance.now();
      await buildAtlas(db, { method: "sections" });
      report.sectionMapPreparedSeparatelyMs = round(performance.now() - t);
      await run("firstVisitsWithThemes", secondSet);
      await run("repeatVisitsWithThemes", secondSet);

      // One expansion at a time, as a reader clicks Expand.
      const steps: number[] = [];
      stop = monitor(db);
      for (const focus of stepSet) {
        await pause();
        const first = await exploreGraph(db, { focus, open: [] });
        if (first.status !== "ok") continue;
        const neighbours = first.graph.conversations.slice(1).map((c) => c.id);
        for (let k = 1; k <= Math.min(GRAPH_LIMITS.open, neighbours.length); k++) {
          await pause();
          t = performance.now();
          await exploreGraph(db, { focus, open: neighbours.slice(0, k) });
          steps.push(performance.now() - t);
        }
      }
      report.oneExpansionAtATime = { expandMs: stats(steps), ...stop() };

      // The conversation page's related conversations.
      const page = async (label: string) => {
        const times: number[] = [];
        const stopPage = monitor(db);
        for (const id of readerSet) {
          await pause();
          t = performance.now();
          expect((await findRelated(db, id)).status).toBe("ok");
          times.push(performance.now() - t);
        }
        report[label] = { findRelatedMs: stats(times), ...stopPage() };
      };
      await page("readerFirstVisits");
      await page("readerRepeatVisits");
      await dropRelatedHost();
      stop = monitor(db);
      t = performance.now();
      await findRelated(db, firstSet[3]!);
      report.readerColdAfterRestart = { ms: round(performance.now() - t), ...stop() };
      report.host = relatedHostStats();

      // Equivalence with the computation on the server thread, as before G1c.1, and its cost.
      const sample = [...firstSet.slice(0, 10), ...readerSet.slice(0, 10)];
      stop = monitor(db);
      t = performance.now();
      const snapshot = (await currentSnapshot(db))!;
      const loadMs = performance.now() - t;
      const inlineTimes: number[] = [];
      const answers = [];
      for (const id of sample) {
        await pause();
        t = performance.now();
        answers.push(await relatedIn(db, snapshot, id));
        inlineTimes.push(performance.now() - t);
      }
      report.previousImplementationOnServerThread = { loadIndexMs: round(loadMs), firstVisitMs: stats(inlineTimes), ...stop() };
      let equal = 0;
      for (let i = 0; i < sample.length; i++) if (JSON.stringify(await findRelated(db, sample[i]!)) === JSON.stringify(answers[i])) equal++;
      report.equivalence = { conversations: sample.length, identical: equal };
      expect(equal).toBe(sample.length);
    } finally {
      await db.$disconnect();
    }
  });
});
