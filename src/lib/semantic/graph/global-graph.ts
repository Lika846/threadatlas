/**
 * The global semantic graph (G1e): every indexed conversation on one prepared 2-d layout, with
 * the related conversations as its edges. Server-only. A derived read model (ADR 0004 decision
 * 10): nothing is stored, no table, migration or file.
 *
 * **Preparation, off the server's main thread.**
 * 1. The related conversations' worker, which already holds the index state's centred vectors,
 *    exports a packed copy with their ids (`exportCentredVectors`; no second index load).
 * 2. A short-lived graph worker (`graph-worker.ts`) receives only those vectors: it computes the
 *    exact layout neighbours and the semantic edges (`global-knn.ts`, the related list's own
 *    arithmetic, ranking, ties and thresholds) and the layout (`global-layout.ts`: UMAP, PCA
 *    start, `minDist` 0.5, fixed seed), and exits. The related worker stays free for related
 *    lists meanwhile.
 * 3. The server thread keeps the result (typed arrays) and assembles the overview per request:
 *    titles from one query, the theme overlay from the cached section map.
 *
 * **One index state.** A graph belongs to the state its vectors came from, and is cached under
 * that state's key (the database, the state, `GRAPH_VERSION` and `LAYOUT`). It is shown only while
 * the index is in that state; a request in another state drops it and prepares the new one.
 * Theme colours are an overlay, used only when the cached section map was prepared from the same
 * state, and never move a node. Deterministic: the same state gives the same coordinates and
 * edges, after a restart too.
 *
 * **Bounded.** One preparation at a time (a request for a newer state waits for the running one).
 * Above `GRAPH_MAX_CONVERSATIONS` no graph is prepared (`too-large`). The graph worker has a time
 * limit and a heap limit. Fallbacks: UMAP's supported random start if the start can't be written;
 * PCA when UMAP can't or shouldn't run (`global-layout.ts`), and when the graph worker died while
 * laying out (it is run once more with PCA only). Any other failure is remembered for the
 * atlas's cool-down (`FAILURE_COOLDOWN_MS`), so a failing preparation isn't retried on every
 * request. A graph worker whose code can't load is a failure too: the graph is never computed on
 * the server thread.
 *
 * **Lazy evidence.** Selecting a conversation needs only the prepared edges (scores, provenance,
 * reciprocity). The passages explaining a relationship are computed when it is inspected
 * (`relationshipEvidence`, in the related worker, with the related list's own evidence rules),
 * and only for an edge of the current graph: proximity on the layout is not a relationship.
 *
 * Titles and passages are imported text, returned as plain data and never logged.
 */
import path from "node:path";
import type { DbClient } from "../../db/client";
import { readIndexRow } from "../index/store.ts";
import { linked, type RelatedPassage } from "../related/related.ts";
import { exportCentredVectors, pairEvidence, RelatedUnavailableError, type ExportedVectors } from "../related/related-host.ts";
import { FAILURE_COOLDOWN_MS } from "../topics/atlas.ts";
import { runWorker, TreeUnavailableError } from "../topics/hierarchy-host.ts";
import { messageHrefs, targetKey } from "../topics/message-links.ts";
import type { Membership, ThemeSource } from "./assemble.ts";
import { FROM_A, FROM_B, type SemanticEdges } from "./global-knn.ts";
import type { LayoutFallback, LayoutResult } from "./global-layout.ts";
import { GRAPH_HEAP_LIMIT_MB, GRAPH_MAX_CONVERSATIONS, GRAPH_TIME_LIMIT_MS, GRAPH_VERSION, LAYOUT, UMAP_BUDGET_MS, UMAP_MAX_CONVERSATIONS } from "./global-params.ts";
import type { GraphStage, GraphWorkerData, GraphWorkerMessage, GraphWorkerResult } from "./graph-worker.ts";
import { themeSource } from "./neighbourhood.ts";

/** The worker entry, resolved from the project root (as the atlas's worker is). */
export function graphWorkerEntry(root: string = process.cwd()): string {
  return path.resolve(root, "src", "lib", "semantic", "graph", "graph-worker.ts");
}

/** A prepared graph of one index state. Indices are positions in `ids` (the related worker's order). */
export type PreparedGraph = {
  key: string;
  state: string;
  ids: readonly string[];
  /** `ids.length × 2`, normalised (centred, root-mean-square radius 1). */
  positions: Float64Array;
  edges: SemanticEdges;
  layout: Omit<LayoutResult, "positions">;
  /** Measurements (tests, benchmarks; never shown). */
  timings: { exportMs: number; workerMs: number; neighboursMs: number; totalMs: number; heapPeakMB: number; workerRuns: number };
};

export type GlobalGraphStatus =
  | { status: "ready"; graph: PreparedGraph }
  /** Being prepared for the current state (or waiting for the one before it). */
  | { status: "preparing" }
  | { status: "no-index" }
  | { status: "too-large"; conversations: number; limit: number }
  /** The last preparation failed; retried after the cool-down. */
  | { status: "failed" }
  /** Not prepared for the current state, and `start: false` was asked. */
  | { status: "absent" };

/** A preparation's stages: the vectors from the related worker (its cold index load), then the graph worker's. */
export type PreparationStage = "vectors" | GraphStage;

type Entry = { key: string; graph: PreparedGraph } | { key: string; tooLarge: number } | { key: string; failed: true; until: number };
type Host = {
  entry: Entry | null;
  /** The running preparation, with the key it prepares. */
  running: { key: string; done: Promise<void> } | null;
  /** What the running preparation is doing (loading feedback, G1f). */
  stage: PreparationStage | null;
  /** The graph has been asked for since the process started (the warm-up prepares only then). */
  inUse: boolean;
  stats: { preparations: number; workerRuns: number; pcaRetries: number; failures: number };
};
const holder = globalThis as unknown as { __threadatlasGlobalGraph?: Host };
const host = (): Host => (holder.__threadatlasGlobalGraph ??= { entry: null, running: null, stage: null, inUse: false, stats: { preparations: 0, workerRuns: 0, pcaRetries: 0, failures: 0 } });

/** Tests: forgets the graph and the counters (a running preparation finishes unobserved). */
export function dropGlobalGraph(): void {
  holder.__threadatlasGlobalGraph = { entry: null, running: null, stage: null, inUse: false, stats: { preparations: 0, workerRuns: 0, pcaRetries: 0, failures: 0 } };
}

/** The running preparation's stage, if one is running (loading feedback). */
export function preparationStage(): PreparationStage | null {
  const h = host();
  return h.running ? h.stage : null;
}

/** Tests and measurements. */
export function globalGraphStats(): Readonly<Host["stats"]> & { preparing: boolean; inUse: boolean } {
  const h = host();
  return { ...h.stats, preparing: h.running !== null, inUse: h.inUse };
}

async function databaseFile(db: DbClient): Promise<string | null> {
  const rows = await db.$queryRawUnsafe<{ name: string; file: string }[]>("PRAGMA database_list");
  const file = rows.find((r) => r.name === "main")?.file ?? "";
  return file === "" ? null : file;
}

const layoutKey = `v${GRAPH_VERSION}|${LAYOUT.method}-${LAYOUT.init}|k${LAYOUT.neighbours}|md${LAYOUT.minDist}|s${LAYOUT.seed}|p${LAYOUT.pcaSeed}.${LAYOUT.pcaIterations}`;
const keyOf = (dbPath: string | null, state: string) => `${dbPath ?? ":memory:"}|${state}|${layoutKey}`;

/** Options for tests and measurements. */
export type GraphOptions = {
  /** Another graph worker entry (failures). */
  entry?: string;
  /** Another related worker entry. */
  relatedEntry?: string;
  timeLimitMs?: number;
  maxConversations?: number;
  maxUmapRows?: number;
  umapBudgetMs?: number;
  heapLimitMb?: number;
  /** Fewer UMAP epochs. */
  nEpochs?: number;
};

/** One graph-worker run; the stage it had reached when it failed, with the failure. */
async function runGraphWorker(exported: Extract<ExportedVectors, { status: "ok" }>, mode: "umap" | "pca", reason: LayoutFallback | undefined, opts: GraphOptions): Promise<{ ok: true; value: GraphWorkerResult } | { ok: false; stage: GraphStage | null; error: unknown }> {
  let stage: GraphStage | null = null;
  const data: GraphWorkerData = {
    n: exported.n,
    dims: exported.dims,
    vectors: exported.vectors,
    mode,
    ...(reason ? { reason } : {}),
    maxUmapRows: opts.maxUmapRows ?? UMAP_MAX_CONVERSATIONS,
    umapBudgetMs: opts.umapBudgetMs ?? UMAP_BUDGET_MS,
    ...(opts.nEpochs ? { nEpochs: opts.nEpochs } : {}),
  };
  host().stats.workerRuns++;
  try {
    const outcome = await runWorker<GraphWorkerResult>(opts.entry ?? graphWorkerEntry(), data, {
      timeLimitMs: opts.timeLimitMs ?? GRAPH_TIME_LIMIT_MS,
      transferList: [exported.vectors.buffer as ArrayBuffer],
      resourceLimits: { maxOldGenerationSizeMb: opts.heapLimitMb ?? GRAPH_HEAP_LIMIT_MB },
      onMessage: (m) => {
        const msg = m as GraphWorkerMessage;
        if (msg.type === "progress") stage = host().stage = msg.stage;
      },
    });
    // Its code couldn't load: never computed on the server thread instead.
    if (!outcome.ok) return { ok: false, stage: null, error: new TreeUnavailableError("worker-unavailable") };
    return { ok: true, value: outcome.value };
  } catch (error) {
    return { ok: false, stage, error };
  }
}

/** Prepares the graph of `state` and caches the outcome under its key. Never rejects. */
async function prepare(db: DbClient, dbPath: string | null, state: string, opts: GraphOptions): Promise<void> {
  const h = host();
  const key = keyOf(dbPath, state);
  const fail = () => {
    h.stats.failures++;
    h.entry = { key, failed: true, until: Date.now() + FAILURE_COOLDOWN_MS };
  };
  h.stats.preparations++;
  h.stage = "vectors";
  const started = performance.now();
  try {
    let t = performance.now();
    let exported = await exportCentredVectors(db, { expectState: state, ...(opts.relatedEntry ? { entry: opts.relatedEntry } : {}) });
    let exportMs = performance.now() - t;
    // The index changed meanwhile (or is gone): nothing for this state; the next request prepares its own.
    if (exported.status !== "ok") return;
    const n = exported.n;
    if (n > (opts.maxConversations ?? GRAPH_MAX_CONVERSATIONS)) {
      h.entry = { key, tooLarge: n };
      return;
    }
    const ids = exported.ids;
    t = performance.now();
    let run = await runGraphWorker(exported, "umap", undefined, opts);
    let workerRuns = 1;
    if (!run.ok && run.stage === "layout") {
      // The worker died while laying out (out of memory, a crash, its time limit): PCA only, once.
      // The vectors went to the failed worker; the related worker exports them again (milliseconds).
      h.stats.pcaRetries++;
      const t2 = performance.now();
      exported = await exportCentredVectors(db, { expectState: state, ...(opts.relatedEntry ? { entry: opts.relatedEntry } : {}) });
      exportMs += performance.now() - t2;
      if (exported.status !== "ok") return;
      run = await runGraphWorker(exported, "pca", "umap-worker-failed", opts);
      workerRuns++;
    }
    const workerMs = performance.now() - t;
    if (!run.ok) return fail();
    const { edges, layout, neighboursMs, heapPeakMB } = run.value;
    const { positions, ...about } = layout;
    h.entry = { key, graph: { key, state, ids, positions, edges, layout: about, timings: { exportMs, workerMs, neighboursMs, totalMs: performance.now() - started, heapPeakMB, workerRuns } } };
  } catch (e) {
    // The related worker is busy (too many waiting requests): not remembered, tried again next time.
    if (e instanceof RelatedUnavailableError && e.reason === "busy") return;
    fail();
  } finally {
    h.stage = null;
  }
}

/**
 * The global graph of the current index state, or why there is none yet. Starts its preparation
 * in the background when needed (unless `start` is false) and waits for it at most `wait` ms
 * (default 0). Never prepares the map, never computes on the server thread beyond reading.
 */
export async function globalGraph(db: DbClient, opts: { wait?: number; start?: boolean } & GraphOptions = {}): Promise<GlobalGraphStatus> {
  const h = host();
  h.inUse = true;
  const { row } = await readIndexRow(db);
  if (!row) return { status: "no-index" };
  const state = `${row.epoch}:${row.changeCounter}:${row.dimensions}`;
  const dbPath = await databaseFile(db);
  const key = keyOf(dbPath, state);
  const answer = (): GlobalGraphStatus | null => {
    const e = h.entry;
    if (!e || e.key !== key) return null;
    if ("graph" in e) return { status: "ready", graph: e.graph };
    if ("tooLarge" in e) return { status: "too-large", conversations: e.tooLarge, limit: opts.maxConversations ?? GRAPH_MAX_CONVERSATIONS };
    return Date.now() < e.until ? { status: "failed" } : null;
  };
  const known = answer();
  if (known) return known;
  // Another state's graph (or an expired failure) is never shown: forgotten at once.
  if (h.entry && h.entry.key !== key) h.entry = null;
  if (opts.start === false) return h.running?.key === key ? { status: "preparing" } : { status: "absent" };
  if (h.running?.key !== key) {
    const before = h.running?.done ?? Promise.resolve();
    const done: Promise<void> = before.then(async () => {
      // Prepared meanwhile (by an earlier request for this key)?
      if (h.entry?.key === key && !("failed" in h.entry)) return;
      await prepare(db, dbPath, state, opts);
    });
    h.running = { key, done };
    void done.finally(() => {
      if (h.running?.done === done) h.running = null;
    });
  }
  const wait = opts.wait ?? 0;
  if (wait > 0) {
    const running = h.running!.done;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([running, new Promise<void>((resolve) => (timer = setTimeout(resolve, wait)))]);
    clearTimeout(timer);
  }
  return answer() ?? { status: "preparing" };
}

/**
 * Prepares the graph in the background after an indexing run, but only once it has been asked
 * for since the process started (no page uses it before G1f). One preparation at a time with the
 * map's warm-up: the caller chains it after `warmAtlas`. Never rejects.
 */
export async function warmGlobalGraph(db: DbClient, opts: GraphOptions = {}): Promise<void> {
  const h = host();
  if (!h.inUse) return;
  try {
    await globalGraph(db, { ...opts, wait: 0 });
    await h.running?.done;
  } catch {
    // Only means the graph is prepared on demand.
  }
}

// ------------------------------------------------------------------------------- overview

/** Edge provenance as sent: which side's related list found it. */
export const PROVENANCE = { a: FROM_A, b: FROM_B } as const;

/** `conversations`: how many have it as their primary theme; `also`: as a secondary one. */
export type OverviewTheme = { id: string; name: string | null; conversations: number; also: number };
export type Overview = {
  status: "ready";
  state: string;
  version: number;
  layout: { method: "umap" | "pca"; init: "pca" | "random" | null; fallback: LayoutFallback | null };
  /**
   * Columns, one entry per conversation; `theme`: index into `themes.list`, or −1; `also`: its
   * secondary themes (indices), strongest first (G1f: filtering by theme).
   */
  conversations: { count: number; id: string[]; title: (string | null)[]; x: number[]; y: number[]; theme: number[]; also: number[][] };
  /** `status`: whether the cached section map of this state was available (otherwise no colours). */
  themes: { status: "ready" | "fallback" | "preparing" | "absent" | "unavailable"; list: OverviewTheme[] };
  /**
   * Semantic edges (`a < b`, indices into the conversations): similarity, and `from`: 1 when
   * `a`'s related list has `b`, 2 when `b`'s has `a`, 3 when reciprocal.
   */
  edges: { count: number; a: number[]; b: number[]; similarity: number[]; from: number[] };
};
export type OverviewResult =
  | Overview
  /** `stage`: what the running preparation is doing, when known (loading feedback). */
  | { status: "preparing"; stage?: PreparationStage }
  | { status: "no-index" | "empty" | "failed" | "absent" }
  | { status: "too-large"; conversations: number; limit: number };

const round = (x: number, digits: number) => Math.round(x * 10 ** digits) / 10 ** digits;

/**
 * What an assembled overview depends on besides the prepared graph: the theme overlay (the cached
 * section map object, by identity, and its status) and the stored conversations (their count and
 * the latest import, which is what can change a title or remove a conversation without the index
 * state changing). Cheap: one small query.
 */
type OverviewToken = { themes: ThemeSource["status"]; lookup: unknown; data: string };
const memo = new WeakMap<PreparedGraph, { token: OverviewToken; value: Overview; json: string | null }>();
const sameToken = (x: OverviewToken, y: OverviewToken) => x.themes === y.themes && x.lookup === y.lookup && x.data === y.data;

async function dataToken(db: DbClient): Promise<string> {
  const rows = await db.$queryRawUnsafe<{ n: number | bigint; last: string | null }[]>(
    `SELECT (SELECT COUNT(*) FROM "Conversation") AS n, (SELECT "id" || ':' || "status" || ':' || COALESCE(CAST("finishedAt" AS TEXT), '') FROM "ImportBatch" ORDER BY "startedAt" DESC, "id" DESC LIMIT 1) AS last`,
  );
  const r = rows[0];
  return `${String(r?.n ?? 0)}|${r?.last ?? ""}`;
}

/**
 * The overview for the browser: every conversation (id, title, position, primary and secondary
 * themes) and every semantic edge. Conversations deleted since the vectors were read are left out
 * with their edges, as the related list leaves them out. Coordinates and similarities are rounded
 * for size (4 decimals; the prepared graph keeps them exact).
 *
 * Kept per prepared graph (G1f) and assembled again only when the theme overlay or the stored
 * conversations change (`OverviewToken`), so polling for themes and repeat visits cost one small
 * query instead of the full assembly (about 95 ms at 10,000 conversations). Themes are never stale:
 * a newly cached section map is a new token.
 */
export async function overview(db: DbClient, opts: { wait?: number } & GraphOptions = {}): Promise<OverviewResult> {
  const r = await assembled(db, opts);
  return "value" in r ? r.value : r.result;
}

/** The overview as JSON text (the HTTP endpoint), serialised once per assembled overview. */
export async function overviewJson(db: DbClient, opts: { wait?: number } & GraphOptions = {}): Promise<string> {
  const r = await assembled(db, opts);
  if (!("value" in r)) return JSON.stringify(r.result);
  const m = memo.get(r.graph)!;
  m.json ??= JSON.stringify(m.value);
  return m.json;
}

type Assembled = { value: Overview; graph: PreparedGraph } | { result: Exclude<OverviewResult, Overview> };

async function assembled(db: DbClient, opts: { wait?: number } & GraphOptions): Promise<Assembled> {
  const g = await globalGraph(db, opts);
  if (g.status === "preparing") {
    const stage = preparationStage();
    return { result: stage ? { status: "preparing", stage } : { status: "preparing" } };
  }
  if (g.status !== "ready") return { result: g };
  const { graph } = g;
  if (graph.ids.length === 0) return { result: { status: "empty" } };
  const themes = await themeSource(db, graph.state);
  const token: OverviewToken = { themes: themes.status, lookup: themes.status === "ready" || themes.status === "fallback" ? themes.membershipsOf : null, data: await dataToken(db) };
  const known = memo.get(graph);
  if (known && sameToken(known.token, token)) return { value: known.value, graph };
  const value = await assemble(db, graph, themes);
  memo.set(graph, { token, value, json: null });
  return { value, graph };
}

async function assemble(db: DbClient, graph: PreparedGraph, themes: ThemeSource): Promise<Overview> {
  const rows = await db.conversation.findMany({ where: { id: { in: [...graph.ids] } }, select: { id: true, title: true } });
  const titles = new Map(rows.map((r) => [r.id, r.title]));
  const withThemes = themes.status === "ready" || themes.status === "fallback";
  const memberships = (id: string) => (withThemes ? themes.membershipsOf(id) : []);

  const kept: number[] = [];
  const at = new Int32Array(graph.ids.length).fill(-1);
  graph.ids.forEach((id, i) => {
    if (titles.has(id)) {
      at[i] = kept.length;
      kept.push(i);
    }
  });
  const themeOf: (string | null)[] = [];
  const alsoOf: string[][] = [];
  const sizes = new Map<string, { primary: number; also: number }>();
  const size = (t: string) => sizes.get(t) ?? (sizes.set(t, { primary: 0, also: 0 }), sizes.get(t)!);
  for (const i of kept) {
    const ms = memberships(graph.ids[i]!);
    const main = ms.find((m) => m.primary)?.theme ?? null;
    // Secondary themes strongest first (then by id), without the primary one.
    const also = ms
      .filter((m) => !m.primary && m.theme !== main)
      .sort((x, y) => y.weight - x.weight || (x.theme < y.theme ? -1 : 1))
      .map((m) => m.theme);
    themeOf.push(main);
    alsoOf.push(also);
    if (main !== null) size(main).primary++;
    for (const t of also) size(t).also++;
  }
  // Largest first (primary members, then secondary, then id): deterministic within a state;
  // colours aren't promised across states.
  const list: OverviewTheme[] = [...sizes.entries()]
    .sort((x, y) => y[1].primary - x[1].primary || y[1].also - x[1].also || (x[0] < y[0] ? -1 : 1))
    .map(([id, n]) => ({ id, name: withThemes ? themes.name(id) : null, conversations: n.primary, also: n.also }));
  const themeIndex = new Map(list.map((t, i) => [t.id, i]));

  const e = graph.edges;
  const edges: Overview["edges"] = { count: 0, a: [], b: [], similarity: [], from: [] };
  for (let i = 0; i < e.count; i++) {
    const a = at[e.a[i]!]!;
    const b = at[e.b[i]!]!;
    if (a < 0 || b < 0) continue;
    edges.a.push(a);
    edges.b.push(b);
    edges.similarity.push(round(e.similarity[i]!, 4));
    edges.from.push(e.from[i]!);
  }
  edges.count = edges.a.length;
  return {
    status: "ready",
    state: graph.state,
    version: GRAPH_VERSION,
    layout: { method: graph.layout.method, init: graph.layout.init, fallback: graph.layout.fallback },
    conversations: {
      count: kept.length,
      id: kept.map((i) => graph.ids[i]!),
      title: kept.map((i) => titles.get(graph.ids[i]!) ?? null),
      x: kept.map((i) => round(graph.positions[i * 2]!, 4)),
      y: kept.map((i) => round(graph.positions[i * 2 + 1]!, 4)),
      theme: themeOf.map((t) => (t === null ? -1 : themeIndex.get(t)!)),
      also: alsoOf.map((ts) => ts.map((t) => themeIndex.get(t)!)),
    },
    themes: { status: themes.status, list },
    edges,
  };
}

// ------------------------------------------------------------------------------- one conversation

export type ConversationThemes =
  | {
      status: "ok";
      state: string;
      /** The theme overlay's status (as the overview's). */
      themes: ThemeSource["status"];
      /**
       * Primary first, then secondary by weight. `href`: where its part on the theme starts (the
       * section map's supporting section), or null when that is the conversation's start.
       */
      memberships: { theme: string; name: string | null; primary: boolean; weight: number; via: Membership["via"]; href: string | null }[];
    }
  /** Not in the current graph. */
  | { status: "not-in-graph" }
  | { status: "preparing" | "no-index" | "failed" | "absent" }
  | { status: "too-large"; conversations: number; limit: number };

/**
 * One conversation's theme associations in the current graph's state, with the links to its
 * supporting sections (G1f: the selected conversation's panel). A lookup in the cached section
 * map: never prepares the map or the graph, never computes evidence.
 */
export async function conversationThemes(db: DbClient, id: string, opts: GraphOptions = {}): Promise<ConversationThemes> {
  const g = await globalGraph(db, { ...opts, start: false });
  if (g.status !== "ready") return g;
  if (indexOf(g.graph, id) < 0) return { status: "not-in-graph" };
  const themes = await themeSource(db, g.graph.state);
  if (themes.status !== "ready" && themes.status !== "fallback") return { status: "ok", state: g.graph.state, themes: themes.status, memberships: [] };
  const ms = [...themes.membershipsOf(id)].sort((x, y) => Number(y.primary) - Number(x.primary) || y.weight - x.weight || (x.theme < y.theme ? -1 : 1));
  const targets = ms.flatMap((m) => m.parts.slice(0, 1));
  const hrefs = targets.length > 0 ? await messageHrefs(db, targets).catch(() => new Map<string, string>()) : new Map<string, string>();
  return {
    status: "ok",
    state: g.graph.state,
    themes: themes.status,
    memberships: ms.map((m) => ({
      theme: m.theme,
      name: themes.name(m.theme),
      primary: m.primary,
      weight: round(m.weight, 3),
      via: m.via,
      href: m.parts[0] ? (hrefs.get(targetKey(m.parts[0])) ?? null) : null,
    })),
  };
}

// ------------------------------------------------------------------------------- evidence

export type RelationshipEvidence =
  | {
      status: "ok";
      /** From `a`'s side: `focus` is a passage of `a`, `other` of `b`. */
      similarity: number;
      /** Which side's related list found it, and whether both did. */
      foundBy: { a: boolean; b: boolean };
      reciprocal: boolean;
      evidence: { focus: RelatedPassage; other: RelatedPassage } | null;
    }
  /** Not an edge of the current graph: positions alone are never a relationship. */
  | { status: "not-related" }
  | { status: "preparing" | "no-index" | "failed" | "absent" }
  | { status: "too-large"; conversations: number; limit: number };

/** Where edge `a`–`b` is in a graph's edge list (`a`, `b` as indices), or −1. Edges are sorted by `a`, then `b`. */
export function findEdge(edges: SemanticEdges, i: number, j: number): number {
  const a = Math.min(i, j);
  const b = Math.max(i, j);
  let lo = 0;
  let hi = edges.count - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const ma = edges.a[mid]!;
    const mb = edges.b[mid]!;
    if (ma === a && mb === b) return mid;
    if (ma < a || (ma === a && mb < b)) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

const positions = new WeakMap<PreparedGraph, Map<string, number>>();
function indexOf(graph: PreparedGraph, id: string): number {
  let p = positions.get(graph);
  if (!p) {
    p = new Map(graph.ids.map((x, i) => [x, i]));
    positions.set(graph, p);
  }
  return p.get(id) ?? -1;
}

/**
 * The passages explaining one relationship of the current graph, from `a`'s side, computed on
 * inspection (in the related worker; cached there per state). Never starts the graph's own
 * preparation. Rejects with `RelatedUnavailableError` when the related worker can't answer.
 */
export async function relationshipEvidence(db: DbClient, a: string, b: string, opts: GraphOptions = {}): Promise<RelationshipEvidence> {
  const g = await globalGraph(db, { ...opts, start: false });
  if (g.status !== "ready") return g;
  const { graph } = g;
  const i = indexOf(graph, a);
  const j = indexOf(graph, b);
  const at = i < 0 || j < 0 || i === j ? -1 : findEdge(graph.edges, i, j);
  if (at < 0) return { status: "not-related" };
  const from = graph.edges.from[at]!;
  const aFound = (i < j ? from & FROM_A : from & FROM_B) !== 0;
  const bFound = (i < j ? from & FROM_B : from & FROM_A) !== 0;
  const p = await pairEvidence(db, a, b, { expectState: graph.state, ...(opts.relatedEntry ? { entry: opts.relatedEntry } : {}) });
  // The index changed since the graph was prepared: the graph is being prepared again.
  if (p.status === "state-changed") return { status: "preparing" };
  if (p.status === "no-index") return { status: "no-index" };
  if (p.result.status !== "ok") return { status: "not-related" };
  const ev = p.result.evidence;
  return { status: "ok", similarity: graph.edges.similarity[at]!, foundBy: { a: aFound, b: bFound }, reciprocal: aFound && bFound, evidence: ev ? { focus: linked(ev.focus), other: linked(ev.other) } : null };
}
