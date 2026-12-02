/**
 * G1e measurement (opt-in): the global graph on synthetic archives. Synthetic data only; numbers
 * only (no titles, no text, no ids) in the report.
 *
 *   THREADATLAS_BENCH=1 THREADATLAS_BENCH_KEEP=1 THREADATLAS_GRAPH_BENCH=<archive>:<scenario> \
 *   THREADATLAS_BENCH_REPORT=<absolute file.jsonl> npm run test:model -- global-graph.bench
 *
 * One archive and one scenario per run, so every run starts in a fresh process (its memory
 * baseline and peak mean something). Appends one JSON line to the report.
 *
 * Archives:
 * - `words1000`, `words3000`, `words10000`: synthetic conversations (60 topics with their own
 *   vocabularies, a quarter with a second topic, 4–10 messages each) indexed with the fake
 *   embedder's bag-of-words vectors (no model): texts sharing words are similar, so the archives
 *   have a structure to lay out. Built once and kept with `THREADATLAS_BENCH_KEEP=1`
 *   (`threadatlas-bench-keep/graph-words<n>.db` in the system temp directory).
 * - `longLarge`: the section-map benchmark's kept archive (2,953 long conversations indexed with
 *   the real model), when present.
 *
 * Scenarios:
 * - `alone`: the related worker's cold load (one related list), then the graph's preparation
 *   with that worker warm (so the graph's own cost is apart from the index load), the overview's
 *   assembly on the server thread, lazy evidence, related lists while the graph worker runs,
 *   determinism after a restart, and equivalence with the related lists (every conversation's
 *   `nearestConversations`, and `findRelated` for a sample).
 * - `concurrent`: from cold, at the same time: the map's preparation (production section map),
 *   the graph's preparation and 20 related-list requests (30 ms apart), as after a restart with
 *   the map, the graph and a conversation page open. The process's peak resident memory (every
 *   worker thread included) is the combined memory.
 * The server thread throughout: the longest gap between 10 ms timer ticks and an unrelated query
 * every 50 ms (latency from when it was due).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { importText } from "../../../../tests/helpers/import";
import { migrateTestDatabase } from "../../../../tests/helpers/migrate";
import { conversationWithTexts, fakeIndexEmbedder } from "../../../../tests/helpers/semantic-index";
import { BASE_TIME, exportText } from "../../../../tests/helpers/synthetic-export";
import { testEnv } from "../../../../tests/helpers/test-db";
import { createPrismaClient, type DbClient } from "../../db/client";
import { runIndexer } from "../index/indexer";
import { currentSnapshot, findRelated } from "../related/related";
import { dropRelatedHost } from "../related/related-host";
import { nearestConversations } from "../related/similarity";
import { buildAtlas, dropAtlasCache } from "../topics/atlas";
import { FROM_A, FROM_B } from "./global-knn";
import { dropGlobalGraph, globalGraph, globalGraphStats, overview, relationshipEvidence, type PreparedGraph } from "./global-graph";

const root = process.cwd();
const KEEP = path.join(os.tmpdir(), "threadatlas-bench-keep");
const [ARCHIVE, SCENARIO] = (process.env.THREADATLAS_GRAPH_BENCH ?? "").split(":");
const RUN = process.env.THREADATLAS_BENCH === "1" && ARCHIVE !== undefined && SCENARIO !== undefined;
const MB = 1024 * 1024;
const round = (x: number) => Math.round(x * 10) / 10;
const stats = (xs: number[]) => {
  if (xs.length === 0) return { n: 0 };
  const s = [...xs].sort((a, b) => a - b);
  return { n: s.length, p50: round(s[Math.floor(s.length / 2)]!), p95: round(s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]!), max: round(s[s.length - 1]!) };
};
const pause = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
const maxRssMB = () => Math.round(process.resourceUsage().maxRSS / 1024);

/** The server thread while work runs: timer gaps, an unrelated query every 50 ms, resident memory. */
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
    peak = Math.max(peak, process.memoryUsage().rss);
    return { longestBlockMs: round(Math.max(block, performance.now() - last - 10)), unrelatedQueryMs: stats(probes), rssBeforeMB: Math.round(baseline / MB), rssPeakMB: Math.round(peak / MB), rssRiseMB: Math.round((peak - baseline) / MB) };
  };
}

// ------------------------------------------------------------------- synthetic archives

/** mulberry32 */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const FUNCTION_WORDS = "the and is to of in it you that with my what how can on this be are your do if or from should when not have will about".split(" ");
const SYLLABLES = "ka ren tol mi sar vel dor pin lu bek tas no ri gal fen shu mor zi pal ter qua ost lim bra vin".split(" ");

/** `n` synthetic conversations: 60 topics with their own words, a quarter with a second topic. Deterministic. */
function wordsArchive(n: number): unknown[] {
  const r = rng(20261130);
  const word = () => Array.from({ length: 2 + Math.floor(r() * 2) }, () => SYLLABLES[Math.floor(r() * SYLLABLES.length)]!).join("");
  const general = Array.from({ length: 300 }, word);
  const topics = Array.from({ length: 60 }, () => Array.from({ length: 18 }, word));
  const out: unknown[] = [];
  for (let i = 0; i < n; i++) {
    const primary = Math.floor(60 * r() ** 1.6); // some topics much larger than others
    const secondary = r() < 0.25 ? Math.floor(60 * r()) : null;
    const messages = Array.from({ length: 4 + Math.floor(r() * 7) }, () => {
      const length = 20 + Math.floor(r() * 31);
      return Array.from({ length }, () => {
        const p = r();
        if (p < 0.45) return FUNCTION_WORDS[Math.floor(r() * FUNCTION_WORDS.length)]!;
        if (p < 0.8 || (p < 0.9 && secondary === null)) return topics[primary]![Math.floor(r() * 18)]!;
        if (p < 0.9) return topics[secondary!]![Math.floor(r() * 18)]!;
        return general[Math.floor(r() * general.length)]!;
      }).join(" ");
    });
    out.push(conversationWithTexts(`words-${i}`, messages, BASE_TIME + i));
  }
  return out;
}

async function openArchive(name: string): Promise<{ db: DbClient; built?: Record<string, number> }> {
  if (name === "longLarge") {
    const file = path.join(KEEP, "longLarge.db");
    if (!fs.existsSync(file)) throw new Error("longLarge.db is not kept; run the section-map benchmark with THREADATLAS_BENCH_KEEP=1");
    return { db: createPrismaClient({ env: testEnv(file), root }) };
  }
  const n = Number(/^words(\d+)$/.exec(name)?.[1]);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`unknown archive ${name}`);
  const file = path.join(KEEP, `graph-${name}.db`);
  if (fs.existsSync(file)) return { db: createPrismaClient({ env: testEnv(file), root }) };
  if (process.env.THREADATLAS_BENCH_KEEP !== "1") throw new Error("building an archive needs THREADATLAS_BENCH_KEEP=1");
  fs.mkdirSync(KEEP, { recursive: true });
  migrateTestDatabase(file);
  const env = testEnv(file);
  const db = createPrismaClient({ env, root });
  const list = wordsArchive(n);
  let t = performance.now();
  for (let i = 0; i < list.length; i += 2_000) expect((await importText(exportText(list.slice(i, i + 2_000)), { writer: { db, dbPath: file } })).complete).toBe(true);
  const importMs = performance.now() - t;
  const reader = createPrismaClient({ env, root });
  t = performance.now();
  const r = await runIndexer({ writer: { db, dbPath: file }, reader, openEmbedder: fakeIndexEmbedder({ vectors: "words" }) });
  await reader.$disconnect();
  expect(r.status).toBe("finished");
  return { db, built: { importSeconds: Math.round(importMs / 1000), indexSeconds: Math.round((performance.now() - t) / 1000) } };
}

// ------------------------------------------------------------------- scenarios

async function prepared(db: DbClient): Promise<PreparedGraph> {
  const g = await globalGraph(db, { wait: 30 * 60_000 });
  if (g.status !== "ready") throw new Error(`graph ${g.status}`);
  return g.graph;
}
const describeGraph = (g: PreparedGraph) => {
  let reciprocal = 0;
  for (let e = 0; e < g.edges.count; e++) if (g.edges.from[e] === (FROM_A | FROM_B)) reciprocal++;
  return { conversations: g.ids.length, edges: g.edges.count, edgesPerConversation: round(g.edges.count / Math.max(1, g.ids.length)), reciprocalShare: round((100 * reciprocal) / Math.max(1, g.edges.count)) / 100, layout: g.layout.method + (g.layout.init ? `-${g.layout.init}` : ""), fallback: g.layout.fallback, epochs: g.layout.epochs };
};
const timingsOf = (g: PreparedGraph) => ({ exportMs: round(g.timings.exportMs), graphWorkerMs: round(g.timings.workerMs), neighboursMs: round(g.timings.neighboursMs), pcaMs: round(g.layout.pcaMs), umapMs: g.layout.umapMs === null ? null : round(g.layout.umapMs), totalMs: round(g.timings.totalMs), graphWorkerHeapPeakMB: g.timings.heapPeakMB });

async function alone(db: DbClient, ids: string[], report: Record<string, unknown>) {
  const pick = (offset: number, k = 20) => Array.from({ length: k }, (_, i) => ids[Math.floor(((i + offset) * ids.length) / k)]!);
  // The related worker's cold load (the index state), apart from the graph.
  let stop = monitor(db);
  let t = performance.now();
  expect((await findRelated(db, ids[0]!)).status).toBe("ok");
  report.relatedColdLoad = { ms: round(performance.now() - t), ...stop() };

  // The graph's own preparation, with the related worker warm.
  stop = monitor(db);
  t = performance.now();
  const graph = await prepared(db);
  report.graphPreparation = { ms: round(performance.now() - t), ...timingsOf(graph), ...stop() };
  report.graph = describeGraph(graph);

  // The overview assembled on the server thread, and its size.
  stop = monitor(db);
  t = performance.now();
  const ov = await overview(db);
  const assembleMs = performance.now() - t;
  t = performance.now();
  const json = JSON.stringify(ov);
  report.overview = { assembleMs: round(assembleMs), stringifyMs: round(performance.now() - t), payloadMB: round(Buffer.byteLength(json) / MB), ...stop() };

  // Lazy evidence: 20 edges spread over the graph, inspected for the first time, then again.
  const edges = Array.from({ length: Math.min(20, graph.edges.count) }, (_, i) => Math.floor((i * graph.edges.count) / Math.min(20, graph.edges.count)));
  const inspect = async () => {
    const times: number[] = [];
    for (const e of edges) {
      await pause();
      const s = performance.now();
      expect((await relationshipEvidence(db, graph.ids[graph.edges.a[e]!]!, graph.ids[graph.edges.b[e]!]!)).status).toBe("ok");
      times.push(performance.now() - s);
    }
    return stats(times);
  };
  stop = monitor(db);
  report.evidenceFirstInspection = { ms: await inspect(), ...stop() };
  report.evidenceRepeat = { ms: await inspect() };

  // Related lists while the graph worker runs (the related worker warm), against without it.
  const relatedTimes = async (focuses: string[], during: () => boolean) => {
    const times: number[] = [];
    let duringGraph = 0;
    for (const id of focuses) {
      await pause();
      const s = performance.now();
      expect((await findRelated(db, id)).status).toBe("ok");
      times.push(performance.now() - s);
      if (during()) duringGraph++;
    }
    return { ms: stats(times), requestsWhileGraphWorkerRan: duringGraph };
  };
  report.relatedWithoutGraph = await relatedTimes(pick(0.25), () => false);
  dropGlobalGraph();
  stop = monitor(db);
  void globalGraph(db, { wait: 0 });
  await pause(100); // the export is done (milliseconds); the graph worker is computing
  report.relatedWhileGraphPrepares = { ...(await relatedTimes(pick(0.5), () => globalGraphStats().preparing)), ...stop() };
  const second = await prepared(db);

  // Deterministic: the same coordinates and edges after a restart (all caches and workers dropped).
  dropGlobalGraph();
  await dropRelatedHost();
  dropAtlasCache();
  const third = await prepared(db);
  const same = (x: PreparedGraph, y: PreparedGraph) =>
    Buffer.from(x.positions.buffer).equals(Buffer.from(y.positions.buffer)) && Buffer.from(x.edges.similarity.buffer).equals(Buffer.from(y.edges.similarity.buffer)) && Buffer.from(x.edges.from.buffer).equals(Buffer.from(y.edges.from.buffer));
  report.deterministic = { afterRepreparation: same(graph, second), afterRestart: same(graph, third) };

  // Equivalence: every conversation's related list (the rule, on this thread) and a sample of findRelated.
  t = performance.now();
  const snapshot = (await currentSnapshot(db))!;
  const index = new Map(graph.ids.map((id, i) => [id, i]));
  expect(snapshot.cv.ids).toEqual(graph.ids);
  const directed = new Map<string, number>();
  for (let e = 0; e < graph.edges.count; e++) {
    const a = graph.edges.a[e]!;
    const b = graph.edges.b[e]!;
    if (graph.edges.from[e]! & FROM_A) directed.set(`${a}>${b}`, graph.edges.similarity[e]!);
    if (graph.edges.from[e]! & FROM_B) directed.set(`${b}>${a}`, graph.edges.similarity[e]!);
  }
  let identical = 0;
  let total = 0;
  for (let i = 0; i < graph.ids.length; i++) {
    const want = nearestConversations(snapshot.cv.centred, i);
    total += want.length;
    identical += want.filter((x) => directed.get(`${i}>${x.index}`) === x.similarity).length;
  }
  const sample = pick(0.75);
  let sampleIdentical = 0;
  for (const id of sample) {
    const r = await findRelated(db, id);
    if (r.status !== "ok") continue;
    const i = index.get(id)!;
    const fromGraph = [...directed.entries()].filter(([k]) => k.startsWith(`${i}>`)).length;
    if (fromGraph === r.related.length && r.related.every((x) => directed.get(`${i}>${index.get(x.id)}`) === x.similarity)) sampleIdentical++;
  }
  report.equivalence = { directedLinks: total, graphDirectedLinks: directed.size, identicalLinks: identical, findRelatedSample: sample.length, findRelatedIdentical: sampleIdentical, checkMs: round(performance.now() - t) };
  expect(identical).toBe(total);
  expect(directed.size).toBe(total);
  expect(sampleIdentical).toBe(sample.length);
  expect(report.deterministic).toEqual({ afterRepreparation: true, afterRestart: true });
}

async function concurrent(db: DbClient, ids: string[], report: Record<string, unknown>) {
  const focuses = Array.from({ length: 20 }, (_, i) => ids[Math.floor(((i + 0.5) * ids.length) / 20)]!);
  const stop = monitor(db);
  const t = performance.now();
  const done: Record<string, number> = {};
  const map = buildAtlas(db, { method: "sections" }).then((a) => {
    done.mapMs = round(performance.now() - t);
    return a;
  });
  const graph = prepared(db).then((g) => {
    done.graphMs = round(performance.now() - t);
    return g;
  });
  const related = (async () => {
    const times: number[] = [];
    for (const id of focuses) {
      await pause();
      const s = performance.now();
      expect((await findRelated(db, id)).status).toBe("ok");
      times.push(performance.now() - s);
    }
    done.relatedMs = round(performance.now() - t);
    return stats(times);
  })();
  const [atlas, g, relatedMs] = await Promise.all([map, graph, related]);
  report.concurrent = { ...done, relatedRequestMs: relatedMs, map: { method: atlas.method, fallback: atlas.fallback?.reason ?? null, themes: atlas.themes.length }, graph: describeGraph(g), graphTimings: timingsOf(g), ...stop(), processMaxRssMB: maxRssMB() };
}

describe.skipIf(!RUN)("G1e global graph measurement", () => {
  it(`${ARCHIVE} ${SCENARIO}`, { timeout: 3 * 60 * 60_000 }, async () => {
    const report: Record<string, unknown> = { archive: ARCHIVE, scenario: SCENARIO, node: process.version, platform: `${process.platform} ${process.arch}`, cpus: os.cpus().length };
    const { db, built } = await openArchive(ARCHIVE!);
    if (built) report.built = built;
    try {
      dropGlobalGraph();
      await dropRelatedHost();
      dropAtlasCache();
      const ids = (await db.conversation.findMany({ select: { id: true }, orderBy: [{ source: "asc" }, { sourceId: "asc" }] })).map((c) => c.id);
      report.processStartRssMB = Math.round(process.memoryUsage().rss / MB);
      if (SCENARIO === "alone") await alone(db, ids, report);
      else if (SCENARIO === "concurrent") await concurrent(db, ids, report);
      else if (SCENARIO !== "build") throw new Error(`unknown scenario ${SCENARIO}`);
      report.processMaxRssMB = maxRssMB();
    } finally {
      dropGlobalGraph();
      await dropRelatedHost();
      await db.$disconnect();
      const out = process.env.THREADATLAS_BENCH_REPORT;
      if (out) fs.appendFileSync(out, JSON.stringify(report) + "\n");
    }
  });
});
