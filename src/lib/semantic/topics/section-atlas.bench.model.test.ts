/**
 * D4.1b benchmark (opt-in): time and memory of the section-based map against the conversation
 * map, and of the section tree alone as the section count grows. Synthetic data only, temporary
 * databases, the real model and indexer.
 *
 *   THREADATLAS_BENCH=1 THREADATLAS_BENCH_REPORT=/tmp/…/bench.json npm run test:model -- section-atlas.bench
 *
 * Skipped otherwise, including in `npm run test:model` (it takes several minutes).
 * - **Archives:** the mind-map v2 set (453 hand-written conversations), and a scaled set of
 *   3,000 (the 453 plus retitled, re-dated copies, up to six each; for time and memory only).
 * - **Atlas:** `buildAtlas` with every cache dropped before each run (vectors, corrected vectors,
 *   atlas), so each run includes reading the index; two runs per method, alternating.
 * - **Tree alone:** `computeSectionTree` (worker thread) on clustered pseudo-random 384-dimension
 *   unit vectors at 2,000 … 12,000 sections.
 * - **Memory:** peak resident set size of the process (the worker thread included), sampled
 *   every 10 ms, and its rise above the level before the run.
 *
 * D4.1c adds archives whose conversations actually split (the v2 set's conversations are one
 * section each), measured stage by stage:
 * - **Long:** the v2 set, D2's long composites (`docs/spikes/d2-sections/composites.mts`:
 *   mixed, gradual, focused, related and digression conversations chained from v2 ones, seeds
 *   1–3), and the D3c and D3d scenario fixtures (simultaneous, sequential, minor, rare subjects).
 * - **Long, large:** the v2 set and `THREADATLAS_BENCH_COMPOSITES` composites (default 2,500,
 *   seeds 1, 2, …; parts recur across seeds, as the spike's seeds did), for time and memory.
 * - **Stages** (caches dropped before each): reading the index and the corrected vectors;
 *   segmentation (`sectionsOf`); the section tree (`computeSectionTree`); `sectionsAtlas`
 *   (segmentation, tree, associations, naming), so associations and naming are the rest;
 *   the whole `buildAtlas`, against the conversation map's.
 *
 * D4.1e: `buildAtlas` is production (section map C, improved labels on both maps), measured
 * against production before D4.1e (section map A, original names only; `previousProduction`) and
 * against the map experiments preparation (A, B and C); `production.onlyC` checks that a
 * production request leaves A and B unprepared.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importText } from "../../../../tests/helpers/import";
import { migrateTestDatabase } from "../../../../tests/helpers/migrate";
import { conversationWithTexts } from "../../../../tests/helpers/semantic-index";
import { BASE_TIME, exportText } from "../../../../tests/helpers/synthetic-export";
import { testEnv } from "../../../../tests/helpers/test-db";
import { makeComposites, rolesOf } from "../../../../docs/spikes/d2-sections/composites.mts";
import type { Item } from "../../../../docs/spikes/mindmap/v3/shared-v3.mts";
import { createPrismaClient, type DbClient } from "../../db/client";
import { centre, correctedVectors, dropCorrectedVectors } from "../conversation-vectors";
import { Embedder } from "../embedder";
import { CODE_INDEX_CONFIG } from "../index/config";
import { runIndexer } from "../index/indexer";
import { resolveModelDir } from "../model-files";
import { SECTION_DEFAULTS } from "../sections/segment";
import { sectionsOf } from "../sections/turns";
import { currentVectors, dropVectorCache } from "../search/vector-cache";
import { buildAtlas, conversationLangs, dropAtlasCache, prepareAtlas, warmAtlas, type Atlas, type AtlasMethod, type Prepared, type Trees } from "./atlas";
import { lastPreparation, prepareInWorker } from "./atlas-host";
import { computeHierarchy, computeSectionTree, computeSectionTrees, lastRun } from "./hierarchy-host";
import { sectionsAtlas } from "./section-atlas";
import { SECTION_CONFIGS } from "./section-config";
import { withNaming } from "./atlas-view";

const BENCH = process.env.THREADATLAS_BENCH === "1";
const root = process.cwd();
type V2 = { id: string; title: string; messages: { role: string; text: string }[] }[];
const report: Record<string, unknown> = { node: process.version, cpus: os.cpus().length, platform: `${os.platform()} ${os.arch()}` };
const MB = (b: number) => Math.round(b / 1e6);

/** Runs `f`, sampling the process's resident memory every 10 ms. */
async function measure<T>(f: () => Promise<T>): Promise<{ value: T; ms: number; beforeMB: number; peakMB: number; riseMB: number }> {
  const before = process.memoryUsage().rss;
  let peak = before;
  const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 10);
  const t0 = performance.now();
  try {
    const value = await f();
    const ms = Math.round(performance.now() - t0);
    peak = Math.max(peak, process.memoryUsage().rss);
    return { value, ms, beforeMB: MB(before), peakMB: MB(peak), riseMB: MB(peak - before) };
  } finally {
    clearInterval(timer);
  }
}

const dropCaches = () => {
  dropVectorCache();
  dropCorrectedVectors();
  dropAtlasCache();
};

/**
 * `THREADATLAS_BENCH_KEEP=1`: indexed archives are kept in the system temp directory
 * (`threadatlas-bench-keep/<name>.db`) and reused by later runs, so before-and-after comparisons
 * run on the same index (the model is deterministic). Delete the folder when done.
 */
const KEEP = process.env.THREADATLAS_BENCH_KEEP === "1" ? path.join(os.tmpdir(), "threadatlas-bench-keep") : null;

async function indexedArchive(name: string, list: unknown[]): Promise<{ db: DbClient; cleanup: () => Promise<void> }> {
  const kept = KEEP ? path.join(KEEP, `${name}.db`) : null;
  if (kept && fs.existsSync(kept)) {
    const db = createPrismaClient({ env: testEnv(kept), root });
    report[`${name}Indexing`] = { reused: true, conversations: list.length };
    return { db, cleanup: () => db.$disconnect() };
  }
  if (KEEP) fs.mkdirSync(KEEP, { recursive: true });
  const dir = KEEP ?? fs.mkdtempSync(path.join(os.tmpdir(), `threadatlas-bench-${name}-`));
  const file = kept ?? path.join(dir, "bench.db");
  migrateTestDatabase(file);
  const env = testEnv(file);
  const db = createPrismaClient({ env, root });
  expect((await importText(exportText(list), { writer: { db, dbPath: file } })).complete).toBe(true);
  const reader = createPrismaClient({ env, root });
  const modelDir = resolveModelDir({ env: process.env, root });
  const t0 = performance.now();
  const r = await runIndexer({ writer: { db, dbPath: file }, reader, openEmbedder: () => Embedder.start({ modelDir }) });
  await reader.$disconnect();
  expect(r.status).toBe("finished");
  report[`${name}Indexing`] = { seconds: Math.round((performance.now() - t0) / 1000), conversations: list.length };
  return {
    db,
    cleanup: async () => {
      await db.$disconnect();
      if (!KEEP) fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

const v2 = JSON.parse(fs.readFileSync(path.join(root, "docs/spikes/mindmap/v2/conversations.json"), "utf8")) as V2;
const asExport = (c: V2[number], id: string, title: string, offset: number) => ({ ...conversationWithTexts(id, c.messages.map((m) => m.text), BASE_TIME + offset), title });
const v2Archive = () => v2.map((c, i) => asExport(c, c.id, c.title, i));
const scaledArchive = (n: number) => {
  const out = v2Archive();
  for (let k = 1; out.length < n; k++) for (let i = 0; i < v2.length && out.length < n; i++) out.push(asExport(v2[i]!, `${v2[i]!.id}-copy${k}`, `${v2[i]!.title} (${k})`, 10_000 * k + i));
  return out;
};

// ---- D4.1c: conversations that split.
type Msg = { role: string; text: string };
type Label = { theme: string; topic: string; theme2: string | null; topic2: string | null; oneoff: boolean };
const labels = JSON.parse(fs.readFileSync(path.join(root, "docs/spikes/mindmap/v2/labels.json"), "utf8")) as Record<string, Label>;
const scenarios = ["d3c-associations", "d3d-hierarchy"].flatMap((d) => JSON.parse(fs.readFileSync(path.join(root, "docs/spikes", d, "fixtures/scenarios.json"), "utf8")) as { id: string; title: string; messages: Msg[] }[]);

/** An export conversation with the given roles (the synthetic helpers alternate them). */
function withRoles(id: string, title: string, messages: readonly Msg[], time: number) {
  const mapping: Record<string, unknown> = { root: { id: "root", parent: null, children: messages.length > 0 ? ["n1"] : [], message: null } };
  messages.forEach((m, i) => {
    const k = i + 1;
    mapping[`n${k}`] = { id: `n${k}`, parent: k === 1 ? "root" : `n${k - 1}`, children: k < messages.length ? [`n${k + 1}`] : [], message: { id: `m${k}`, author: { role: m.role }, create_time: time + k, content: { content_type: "text", parts: [m.text] }, status: "finished_successfully" } };
  });
  return { conversation_id: id, title, create_time: time, update_time: time + messages.length, mapping, current_node: messages.length > 0 ? `n${messages.length}` : "root" };
}

/** The v2 conversations as the composite builder's items: texts, roles, labels (no vectors). */
const v2Items = (): Item[] =>
  v2.map((c) => {
    const l = labels[c.id]!;
    return { id: c.id, title: c.title, messages: c.messages.map((m) => m.text), chunks: c.messages.map((m, msg) => ({ msg, role: m.role })), themes: [l.theme, ...(l.theme2 ? [l.theme2] : [])], topics: [l.topic, ...(l.topic2 ? [l.topic2] : [])], oneoff: l.oneoff } as unknown as Item;
  });

/** D2's composites for seeds 1, 2, … until `count` (or the given seeds), as export conversations. */
function composites(opts: { seeds?: number[]; count?: number }) {
  const base = v2Items();
  const out: ReturnType<typeof withRoles>[] = [];
  for (let seed = 1; opts.seeds ? seed <= opts.seeds.length : out.length < opts.count!; seed++) {
    const s = opts.seeds ? opts.seeds[seed - 1]! : seed;
    for (const conv of makeComposites(base, s)) {
      if (opts.count !== undefined && out.length >= opts.count) break;
      const roles = rolesOf(conv.item);
      out.push(withRoles(`long-${conv.item.id}`, `Long ${conv.kind} ${conv.item.id}`, conv.item.messages.map((text, i) => ({ role: roles[i]!, text })), BASE_TIME + 100_000 + out.length));
    }
  }
  return out;
}
const scenarioArchive = () => scenarios.map((c, i) => withRoles(`scenario-${c.id}`, c.title, c.messages, BASE_TIME + 50_000 + i));

const pct = (xs: number[], q: number) => (xs.length === 0 ? 0 : [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))]!);
const r1 = (x: number) => Math.round(x * 10) / 10;

/**
 * Main-thread responsiveness while `f` runs (D4.1c.1):
 * - **blocking:** the longest gaps between the ticks of a 10 ms interval (a blocked thread runs
 *   no timer), next to Node's own event-loop delay histogram;
 * - **an unrelated request:** a small query like the conversation list's, due every 50 ms on the
 *   same client the pages use, timed from when it was due (so waiting for a blocked thread
 *   counts), as a page request arriving at that moment would be.
 */
async function responsiveness<T>(db: DbClient, f: () => Promise<T>) {
  const loop = monitorEventLoopDelay({ resolution: 10 });
  loop.enable();
  const gaps: number[] = [];
  let last = performance.now();
  const ticker = setInterval(() => {
    const now = performance.now();
    gaps.push(now - last);
    last = now;
  }, 10);
  let running = true;
  const latency: number[] = [];
  const probe = (async () => {
    let due = performance.now() + 50;
    while (running) {
      await new Promise((r) => setTimeout(r, Math.max(0, due - performance.now())));
      if (!running) break;
      await db.conversation.findMany({ select: { id: true, title: true }, orderBy: { updatedAtSec: "desc" }, take: 50 });
      const done = performance.now();
      latency.push(done - due);
      due = Math.max(due + 50, done);
    }
  })();
  const m = await measure(f);
  running = false;
  await probe;
  clearInterval(ticker);
  loop.disable();
  return {
    value: m.value,
    ms: m.ms,
    peakRiseMB: m.riseMB,
    blockedMs: { max: r1(Math.max(0, ...gaps)), over100msTotal: r1(gaps.filter((g) => g > 100).reduce((a, g) => a + g, 0)) },
    loopDelayMs: { p99: r1(loop.percentile(99) / 1e6), max: r1(loop.max / 1e6) },
    requestMs: { count: latency.length, p50: r1(pct(latency, 0.5)), p95: r1(pct(latency, 0.95)), max: r1(Math.max(0, ...latency)) },
  };
}

/**
 * D4.1e: a preparation in the atlas's worker as production made it before D4.1e (`buildAtlas`
 * now always labels and prepares the section map as C): the section map in configuration A, and
 * either map with the original names only.
 */
async function previousProduction(db: DbClient, method: "topics" | "sections") {
  const rows = await db.$queryRawUnsafe<{ name: string; file: string }[]>("PRAGMA database_list");
  const dbPath = rows.find((r) => r.name === "main")!.file;
  const outcome = await prepareInWorker({ dbPath, method, configs: ["baseline"], labels: false });
  if (!outcome.ok) throw new Error("the atlas worker could not start");
  return outcome.value.atlas;
}

/** D4.1e: whether a production section-map request left A and B unprepared (a cold request for either then prepares). */
async function productionPreparesOnlyC(db: DbClient): Promise<boolean> {
  dropCaches();
  await buildAtlas(db, { method: "sections", experiments: false });
  const unprepared: boolean[] = [];
  for (const config of ["baseline", "adaptive"] as const) {
    lastPreparation.mode = null;
    await buildAtlas(db, { method: "sections", config, experiments: true });
    unprepared.push(lastPreparation.mode !== null);
    // The experiments preparation assembled every configuration; start again from production alone.
    dropCaches();
    await buildAtlas(db, { method: "sections", experiments: false });
  }
  return unprepared.every(Boolean);
}

/** The trees as the server computed them before D4.1c.1: each in its own worker thread. */
const TREE_WORKERS: Trees = { hierarchy: (c) => computeHierarchy(c), sectionTrees: (c, cuts) => computeSectionTrees(c, cuts) };

/**
 * An explicit section-map request and a warm-up (conversation map, then section map), on cold
 * caches, two ways:
 * - **main thread** (as before D4.1c.1): `prepareAtlas` on this thread, trees in their worker;
 * - **worker** (D4.1c.1): `buildAtlas`, which prepares in the atlas's worker.
 * Same code and the same (faster) gap scores in both.
 */
async function responsivenessRuns(db: DbClient) {
  const runs: Record<string, unknown>[] = [];
  const stats = (x: Awaited<ReturnType<typeof responsiveness>>) => ({ ms: x.ms, peakRiseMB: x.peakRiseMB, blockedMs: x.blockedMs, loopDelayMs: x.loopDelayMs, requestMs: x.requestMs });
  for (const round of [1, 2]) {
    dropCaches();
    // The same preparation as `buildAtlas` in production (D4.1e: the section map in C, improved labels), on this thread.
    const mainRequest = await responsiveness(db, () => prepareAtlas(db, { method: "sections", trees: TREE_WORKERS, configs: ["adaptive-votes"], labels: true }));
    dropCaches();
    const mainWarm = await responsiveness(db, async () => {
      for (const method of ["topics", "sections"] as const) await prepareAtlas(db, { method, trees: TREE_WORKERS, configs: ["adaptive-votes"], labels: true });
    });
    dropCaches();
    const workerRequest = await responsiveness(db, () => buildAtlas(db, { method: "sections" }));
    dropCaches();
    const workerWarm = await responsiveness(db, () => warmAtlas(db, { methods: ["topics", "sections"] }));
    // D4.1d.1: with map experiments, a section-map request prepares A, B and C with both namings.
    dropCaches();
    const workerExperiments = await responsiveness(db, () => buildAtlas(db, { method: "sections", experiments: true }));
    // D4.1e: the section-map request as production made it before (configuration A, original names only).
    dropCaches();
    const workerPrevious = await responsiveness(db, () => previousProduction(db, "sections"));
    runs.push({
      round,
      mainThread: { sectionRequest: stats(mainRequest), warmUp: stats(mainWarm) },
      worker: { sectionRequest: stats(workerRequest), warmUp: stats(workerWarm), sectionRequestExperiments: stats(workerExperiments), sectionRequestPreviousProduction: stats(workerPrevious), shown: (workerRequest.value as Atlas).method, config: (workerRequest.value as Atlas).sections?.config ?? null, mode: lastPreparation.mode },
      sameAtlas: JSON.stringify((mainRequest.value as Prepared).atlas) === JSON.stringify(workerRequest.value),
    });
  }
  const rows = await db.$queryRawUnsafe<{ n: number | bigint }[]>(`SELECT COUNT(*) AS n FROM "EmbeddingChunk"`);
  return { chunks: Number(rows[0]?.n ?? 0), runs };
}

/** Each stage on cold caches, then the whole map (sections and conversations), with memory. */
async function stageRuns(db: DbClient) {
  const runs: Record<string, unknown>[] = [];
  for (const round of [1, 2]) {
    dropCaches();
    const read = await measure(async () => {
      const v = await currentVectors(db, { embeddingVersion: CODE_INDEX_CONFIG.embeddingVersion, chunkerVersion: CODE_INDEX_CONFIG.chunkerVersion });
      if (!v.ok) throw new Error("no index");
      return { cache: v.cache, cv: await correctedVectors(db, v.cache) };
    });
    const { cache, cv } = read.value;
    const seg = await measure(() => sectionsOf(db, cache, cv, SECTION_DEFAULTS));
    const usable = seg.value.sections.filter((s) => s.chunks > 0 && s.vector.length === cache.dims);
    const tree = await measure(() => computeSectionTree(centre(usable.map((s) => s.vector))));
    const rows = await db.conversation.findMany({ select: { id: true, title: true, updatedAtSec: true }, orderBy: [{ source: "asc" }, { sourceId: "asc" }] });
    const whole = await measure(() => sectionsAtlas(db, rows, cache, cv, () => conversationLangs(cv)));
    // D4.1d: all three configurations from one segmentation and one tree, as with map experiments enabled.
    const configs = await measure(() => sectionsAtlas(db, rows, cache, cv, () => conversationLangs(cv), { configs: SECTION_CONFIGS }));
    const perConfig = configs.value.ok
      ? Object.fromEntries(
          Object.entries(configs.value.variants).map(([k, g]) => {
            const as = g!.sections.associations;
            return [k, { themes: g!.themes.length, multiThemeShare: Math.round((as.filter((x) => x.themes.length > 1).length / Math.max(1, as.length)) * 1000) / 1000, voteAssociations: as.flatMap((x) => x.themes).filter((x) => x.via === "votes").length }];
          }),
        )
      : null;
    // D4.1d.1: the same with the improved labels (both namings prepared at once), and what they say.
    const labelled = await measure(() => sectionsAtlas(db, rows, cache, cv, () => conversationLangs(cv), { configs: SECTION_CONFIGS, labels: true }));
    const kinds = labelled.value.ok
      ? Object.fromEntries(
          Object.entries(labelled.value.variants).map(([k, g]) => {
            const ls = g!.themes.map((t) => t.improved!);
            return [k, { subject: ls.filter((l) => l.kind === "subject").length, qualified: ls.filter((l) => l.qualifier).length, mixed: ls.filter((l) => l.kind === "mixed").length, unmatched: ls.filter((l) => l.kind === "unmatched").length, sameAsOriginal: g!.themes.filter((t) => t.improved!.name === t.name).length }];
          }),
        )
      : null;
    const perConversation = new Map<number, number>();
    for (const c of seg.value.owner) perConversation.set(c, (perConversation.get(c) ?? 0) + 1);
    const counts = [...perConversation.values()];
    dropCaches();
    const sections = await measure(() => buildAtlas(db, { method: "sections" }));
    dropCaches();
    const topics = await measure(() => buildAtlas(db, { method: "topics" }));
    // With map experiments, as an evaluation session runs: A, B and C with both namings in one worker preparation, and the conversation map with both.
    dropCaches();
    const sectionsExperiments = await measure(() => buildAtlas(db, { method: "sections", config: "adaptive", experiments: true }));
    const t0 = performance.now();
    for (const config of SECTION_CONFIGS) for (const naming of ["original", "improved"] as const) withNaming(await buildAtlas(db, { method: "sections", config, experiments: true }), naming);
    const switching = Math.round((performance.now() - t0) * 10) / 10;
    dropCaches();
    const topicsExperiments = await measure(() => buildAtlas(db, { method: "topics", experiments: true }));
    // D4.1e: production before D4.1e (A and the conversation map, original names only), and whether production now prepares C alone.
    dropCaches();
    const sectionsPrevious = await measure(() => previousProduction(db, "sections"));
    dropCaches();
    const topicsPrevious = await measure(() => previousProduction(db, "topics"));
    const onlyC = await productionPreparesOnlyC(db);
    const a = sections.value;
    const assoc = a.sections?.associations ?? [];
    runs.push({
      round,
      conversations: cv.ids.length,
      sections: usable.length,
      sectionsPerConversation: Math.round((usable.length / Math.max(1, cv.ids.length)) * 100) / 100,
      splitShare: Math.round((counts.filter((n) => n > 1).length / Math.max(1, counts.length)) * 1000) / 1000,
      maxSectionsInOne: Math.max(0, ...counts),
      ms: {
        read: read.ms,
        segmentation: seg.ms,
        tree: tree.ms,
        sectionsAtlas: whole.ms,
        associationsAndNaming: whole.ms - seg.ms - tree.ms,
        sectionsAtlasAllConfigs: configs.ms,
        sectionsAtlasAllConfigsLabelled: labelled.ms,
        sectionMap: sections.ms,
        conversationMap: topics.ms,
        sectionMapExperiments: sectionsExperiments.ms,
        conversationMapExperiments: topicsExperiments.ms,
        /** Six cached requests (three configurations × two namings), each with `withNaming`. */
        switchingAllCached: switching,
        /** D4.1e: as production prepared them before (section map A; both maps with the original names only). */
        sectionMapPreviousProduction: sectionsPrevious.ms,
        conversationMapPreviousProduction: topicsPrevious.ms,
      },
      peakRiseMB: { read: read.riseMB, segmentation: seg.riseMB, tree: tree.riseMB, sectionsAtlasAllConfigs: configs.riseMB, sectionsAtlasAllConfigsLabelled: labelled.riseMB, sectionMap: sections.riseMB, conversationMap: topics.riseMB, sectionMapExperiments: sectionsExperiments.riseMB, conversationMapExperiments: topicsExperiments.riseMB, sectionMapPreviousProduction: sectionsPrevious.riseMB, conversationMapPreviousProduction: topicsPrevious.riseMB },
      /** D4.1e: the production section map's configuration, and whether a production request left A and B unprepared. */
      production: { config: a.sections?.config ?? null, labelled: a.themes.every((t) => t.improved !== undefined), onlyC, labels: { subject: a.themes.filter((t) => t.improved?.kind === "subject").length, mixed: a.themes.filter((t) => t.improved?.kind === "mixed").length, unmatched: a.themes.filter((t) => t.improved?.kind === "unmatched").length } },
      configs: perConfig,
      labels: kinds,
      conversationMapLabels: topicsExperiments.value.themes.map((t) => t.improved?.kind ?? null),
      peakMB: { sectionMap: sections.peakMB, conversationMap: topics.peakMB },
      worker: lastRun.mode,
      shown: a.method,
      fallback: a.fallback ?? null,
      themes: a.themes.length,
      secondaryOnlyThemes: a.themes.filter((t) => t.typical.length === 0).length,
      multiThemeShare: Math.round((assoc.filter((x) => x.themes.length > 1).length / Math.max(1, assoc.length)) * 1000) / 1000,
    });
  }
  return runs;
}

async function atlasRuns(db: DbClient) {
  const runs: Record<string, unknown>[] = [];
  for (const round of [1, 2])
    for (const method of ["topics", "sections"] as AtlasMethod[]) {
      dropCaches();
      const m = await measure(() => buildAtlas(db, { method }));
      const a = m.value;
      const multi = a.sections ? a.sections.associations.filter((x) => x.themes.length > 1).length / Math.max(1, a.sections.associations.length) : null;
      runs.push({ round, method, shown: a.method, ms: m.ms, beforeMB: m.beforeMB, peakMB: m.peakMB, riseMB: m.riseMB, worker: lastRun.mode, themes: a.themes.length, sections: a.sections?.total ?? null, multiThemeShare: multi === null ? null : Math.round(multi * 1000) / 1000, fallback: a.fallback ?? null });
    }
  return runs;
}

describe.skipIf(!BENCH)("D4.1b benchmark", () => {
  afterAll(() => {
    const out = process.env.THREADATLAS_BENCH_REPORT;
    if (out) fs.writeFileSync(out, JSON.stringify(report, null, 1) + "\n");
  });
  beforeAll(dropCaches);

  it("v2 set, 453 conversations", { timeout: 900_000 }, async () => {
    const a = await indexedArchive("v2", v2Archive());
    try {
      report.v2 = await atlasRuns(a.db);
    } finally {
      await a.cleanup();
    }
  });

  it("scaled set, 3,000 conversations", { timeout: 1_800_000 }, async () => {
    const a = await indexedArchive("scaled", scaledArchive(3000));
    try {
      report.scaled = await atlasRuns(a.db);
    } finally {
      await a.cleanup();
    }
  });

  const longList = () => [...v2Archive(), ...composites({ seeds: [1, 2, 3] }), ...scenarioArchive()];
  const largeList = () => [...v2Archive(), ...composites({ count: Number(process.env.THREADATLAS_BENCH_COMPOSITES ?? 2500) })];

  it("long: v2, D2's composites (seeds 1–3) and the D3c and D3d scenarios", { timeout: 1_800_000 }, async () => {
    const a = await indexedArchive("long", longList());
    try {
      report.long = await stageRuns(a.db);
    } finally {
      await a.cleanup();
    }
  });

  it("long, large: v2 and many composites", { timeout: 3_600_000 }, async () => {
    const a = await indexedArchive("longLarge", largeList());
    try {
      report.longLarge = await stageRuns(a.db);
    } finally {
      await a.cleanup();
    }
  });

  for (const [name, list, label] of [
    ["long", longList, "long"],
    ["longLarge", largeList, "long, large"],
  ] as const)
    it(`responsiveness (D4.1c.1): ${label}`, { timeout: 3_600_000 }, async () => {
      const a = await indexedArchive(name, list());
      try {
        report[`${name}Responsiveness`] = await responsivenessRuns(a.db);
      } finally {
        await a.cleanup();
      }
    });

  it("the section tree alone, 2,000 to 12,000 sections", { timeout: 1_800_000 }, async () => {
    let x = 17;
    const r = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) - 0.5;
    const dims = 384;
    const centres = Array.from({ length: 40 }, () => Float64Array.from({ length: dims }, r));
    const rows: Record<string, unknown>[] = [];
    for (const S of [2000, 4000, 6000, 8000, 10000, 12000]) {
      const vectors = Array.from({ length: S }, (_, i) => {
        const v = centres[i % centres.length]!.map((c) => c + 0.6 * r());
        const n = Math.hypot(...v);
        return v.map((c) => c / n);
      });
      const m = await measure(() => computeSectionTree(vectors));
      rows.push({ sections: S, ms: m.ms, beforeMB: m.beforeMB, peakMB: m.peakMB, riseMB: m.riseMB, matrixMB: MB(4 * S * S), worker: lastRun.mode, themes: m.value.hierarchy.themes.length });
    }
    report.tree = rows;
  });
});
