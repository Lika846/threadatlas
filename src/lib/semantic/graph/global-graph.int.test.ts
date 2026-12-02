/**
 * The global semantic graph (G1e) on temporary databases: the real import, indexer (fake,
 * deterministic vectors), related worker and graph worker. Synthetic data only.
 *
 * - Its edges are exactly the related conversations' lists (members, similarities bit for bit,
 *   which side found each, reciprocity), for every conversation.
 * - Deterministic coordinates for one index state, after a restart too; a new state never shows
 *   the old graph; themes are an overlay that never moves a node and is never prepared here.
 * - Worker lifecycle and every fallback: PCA after a worker that dies or hangs while laying out,
 *   failures remembered for the cool-down, no computation on the server thread.
 * - Evidence only when a relationship is inspected, identical to the related list's, and only
 *   for an edge.
 */
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { importText } from "../../../../tests/helpers/import";
import { conversationWithTexts, indexWith } from "../../../../tests/helpers/semantic-index";
import { BASE_TIME, exportText } from "../../../../tests/helpers/synthetic-export";
import { createTestDb, type TestDb } from "../../../../tests/helpers/test-db";
import { dropCorrectedVectors } from "../conversation-vectors";
import { findRelated } from "../related/related";
import { dropRelatedHost, relatedHostStats } from "../related/related-host";
import { dropVectorCache } from "../search/vector-cache";
import { buildAtlas, cachedProductionAtlas, dropAtlasCache } from "../topics/atlas";
import { FROM_A, FROM_B } from "./global-knn";
import { conversationThemes, dropGlobalGraph, globalGraph, globalGraphStats, overview, preparationStage, relationshipEvidence, warmGlobalGraph, type Overview, type PreparedGraph } from "./global-graph";
import { handleGraphConversation, handleGraphEvidence, handleGraphOverview } from "./global-http";

let dbs: TestDb[] = [];
const db = () => {
  const t = createTestDb();
  dbs.push(t);
  return t;
};
const restart = async () => {
  dropVectorCache();
  dropCorrectedVectors();
  dropAtlasCache();
  dropGlobalGraph();
  await dropRelatedHost();
};
beforeEach(restart);
afterEach(async () => {
  await restart();
  for (const t of dbs) await t.cleanup();
  dbs = [];
});

const LONG = "with enough words in it to count as a full passage for the semantic index";
const member = (family: string, i: number, time: number) =>
  conversationWithTexts(`${family}-${i}`, [`The first shared question about ${family} ${LONG}.`, `The shared answer about ${family} ${LONG}.`, `A private follow-up ${i} about ${family} ${LONG}.`], time);
const loner = (name: string, time: number) => conversationWithTexts(name, [`Only ${name} asks this ${LONG}.`, `Only ${name} hears this ${LONG}.`], time);
/** 25 conversations: enough for UMAP (each needs 15 neighbours). */
const archive = () => [
  ...[0, 1, 2, 3, 4].map((i) => member("alpha", i, BASE_TIME + i)),
  ...[0, 1, 2, 3].map((i) => member("beta", i, BASE_TIME + 10 + i)),
  ...[0, 1, 2].map((i) => member("gamma", i, BASE_TIME + 20 + i)),
  ...Array.from({ length: 13 }, (_, i) => loner(`solo-${i}`, BASE_TIME + 40 + i)),
];
async function indexed(list: unknown[] = archive()): Promise<TestDb> {
  const t = db();
  expect((await importText(exportText(list), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
  return t;
}
const helper = (name: string) => path.resolve(process.cwd(), "tests", "helpers", name);
const FAST = { nEpochs: 60 };
async function ready(t: TestDb, opts: Parameters<typeof globalGraph>[1] = {}): Promise<PreparedGraph> {
  const g = await globalGraph(t.db, { ...FAST, wait: 60_000, ...opts });
  if (g.status !== "ready") throw new Error(`graph ${g.status}`);
  return g.graph;
}
const bytes = (a: Float64Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("hex");

describe("the global graph", { timeout: 120_000 }, () => {
  it("its edges are exactly every conversation's related list, with provenance and reciprocity", async () => {
    const t = await indexed();
    const graph = await ready(t);
    expect(graph.ids).toHaveLength(25);
    expect(graph.layout).toMatchObject({ method: "umap", init: "pca", fallback: null });
    const directed = new Map<string, number>();
    for (const id of graph.ids) {
      const r = await findRelated(t.db, id);
      if (r.status !== "ok") throw new Error(r.status);
      for (const x of r.related) directed.set(`${id}>${x.id}`, x.similarity);
    }
    const fromGraph = new Map<string, number>();
    let reciprocal = 0;
    for (let e = 0; e < graph.edges.count; e++) {
      const a = graph.ids[graph.edges.a[e]!]!;
      const b = graph.ids[graph.edges.b[e]!]!;
      const from = graph.edges.from[e]!;
      expect(from & (FROM_A | FROM_B)).not.toBe(0);
      if (from & FROM_A) fromGraph.set(`${a}>${b}`, graph.edges.similarity[e]!);
      if (from & FROM_B) fromGraph.set(`${b}>${a}`, graph.edges.similarity[e]!);
      if (from === (FROM_A | FROM_B)) reciprocal++;
    }
    expect(fromGraph).toEqual(directed); // same pairs, same similarities (exact), same direction
    expect(directed.size).toBeGreaterThan(0);
    expect(reciprocal).toBeGreaterThan(0);
  });

  it("gives the same coordinates and edges for the same index state, after a restart too", async () => {
    const t = await indexed();
    const first = await ready(t);
    expect((await ready(t)).positions).toBe(first.positions); // cached: no second preparation
    expect(globalGraphStats().preparations).toBe(1);
    await restart();
    const again = await ready(t);
    expect(again).not.toBe(first);
    expect(bytes(again.positions)).toBe(bytes(first.positions));
    expect(bytes(again.edges.similarity)).toBe(bytes(first.edges.similarity));
    expect([...again.edges.from]).toEqual([...first.edges.from]);
  });

  it("follows the index: a new state is prepared anew, and the old graph is never shown", async () => {
    const t = await indexed();
    const before = await ready(t);
    expect((await importText(exportText([member("beta", 9, BASE_TIME + 99)]), { writer: t.writer })).complete).toBe(true);
    expect((await indexWith(t)).status).toBe("finished");
    expect(await globalGraph(t.db, { start: false })).toEqual({ status: "absent" });
    const after = await ready(t);
    expect(after.state).not.toBe(before.state);
    expect(after.ids).toHaveLength(26);
    expect(globalGraphStats().preparations).toBe(2);
  });

  it("shares the related worker, which stays free for related lists; the graph worker exits", async () => {
    const t = await indexed();
    const focus = (await t.db.conversation.findFirstOrThrow({ where: { sourceId: "alpha-0" } })).id;
    // A related list and the graph at the same time: both answered, by one related worker.
    const [graph, related] = await Promise.all([ready(t), findRelated(t.db, focus)]);
    expect(related.status).toBe("ok");
    expect(graph.ids).toContain(focus);
    expect(relatedHostStats()).toMatchObject({ workersStarted: 1, inline: 0, running: true });
    expect(globalGraphStats()).toMatchObject({ preparing: false, workerRuns: 1, pcaRetries: 0 });
    expect(graph.timings.workerRuns).toBe(1);
  });

  it("states: no index, an empty graph's overview, the size safeguard", async () => {
    const t = db();
    expect((await importText(exportText(archive()), { writer: t.writer })).complete).toBe(true);
    expect(await globalGraph(t.db)).toEqual({ status: "no-index" });
    expect(await overview(t.db)).toEqual({ status: "no-index" });
    expect((await indexWith(t)).status).toBe("finished");
    expect(await globalGraph(t.db, { wait: 60_000, maxConversations: 10 })).toEqual({ status: "too-large", conversations: 25, limit: 10 });
    expect(globalGraphStats().workerRuns).toBe(0); // refused before any worker
  });

  it("falls back to PCA when UMAP shouldn't run, runs out of time, or its worker dies or hangs while laying out", async () => {
    const t = await indexed();
    expect((await ready(t, { maxUmapRows: 10 })).layout).toMatchObject({ method: "pca", fallback: "too-many" });
    dropGlobalGraph();
    expect((await ready(t, { umapBudgetMs: 0 })).layout).toMatchObject({ method: "pca", fallback: "umap-time" });
    dropGlobalGraph();
    const pca = await ready(t, { entry: helper("graph-worker-dies-in-layout.mts") });
    expect(pca.layout).toMatchObject({ method: "pca", init: null, fallback: "umap-worker-failed" });
    expect(globalGraphStats()).toMatchObject({ workerRuns: 2, pcaRetries: 1, failures: 0 });
    dropGlobalGraph();
    const hung = await ready(t, { entry: helper("graph-worker-hangs-in-layout.mts"), timeLimitMs: 2_000 });
    expect(hung.layout).toMatchObject({ method: "pca", fallback: "umap-worker-failed" });
    // The edges never depend on the layout.
    const umap = (dropGlobalGraph(), await ready(t));
    expect(bytes(hung.edges.similarity)).toBe(bytes(umap.edges.similarity));
    expect(bytes(hung.positions)).toBe(bytes(pca.positions));
  });

  it("remembers a failure for the cool-down, and never computes on the server thread", async () => {
    const t = await indexed();
    expect(await globalGraph(t.db, { entry: helper("graph-worker-dies-early.mts"), wait: 60_000 })).toEqual({ status: "failed" });
    expect(await globalGraph(t.db, { entry: helper("graph-worker-dies-early.mts"), wait: 60_000 })).toEqual({ status: "failed" });
    expect(globalGraphStats()).toMatchObject({ preparations: 1, workerRuns: 1, pcaRetries: 0, failures: 1 });
    dropGlobalGraph();
    expect(await globalGraph(t.db, { entry: helper("no-such-graph-worker.mts"), wait: 60_000 })).toEqual({ status: "failed" });
    expect(await overview(t.db)).toEqual({ status: "failed" });
  });

  it("evidence only when a relationship is inspected, exactly the related list's, from either side", async () => {
    const t = await indexed();
    const graph = await ready(t);
    const before = relatedHostStats().workerRequests; // the vector export
    const asked: { a: string; b: string; got: Awaited<ReturnType<typeof relationshipEvidence>> }[] = [];
    for (let e = 0; e < graph.edges.count; e++) {
      const a = graph.ids[graph.edges.a[e]!]!;
      const b = graph.ids[graph.edges.b[e]!]!;
      asked.push({ a, b, got: await relationshipEvidence(t.db, a, b) });
      asked.push({ a: b, b: a, got: await relationshipEvidence(t.db, b, a) });
    }
    expect(relatedHostStats().workerRequests - before).toBe(graph.edges.count); // one per pair; the reverse is reused
    let withPassages = 0;
    for (const { a, b, got } of asked) {
      if (got.status !== "ok") throw new Error(got.status);
      const own = await findRelated(t.db, a);
      const theirs = await findRelated(t.db, b);
      if (own.status !== "ok" || theirs.status !== "ok") throw new Error("not ok");
      const ab = own.related.find((r) => r.id === b);
      const ba = theirs.related.find((r) => r.id === a);
      expect(got.foundBy).toEqual({ a: ab !== undefined, b: ba !== undefined });
      expect(got.reciprocal).toBe(ab !== undefined && ba !== undefined);
      expect(got.similarity).toBe((ab ?? ba)!.similarity);
      const expected = ab ? ab.evidence : ba!.evidence && { focus: ba!.evidence.other, other: ba!.evidence.focus };
      expect(got.evidence).toEqual(expected);
      if (got.evidence) withPassages++;
    }
    expect(withPassages).toBeGreaterThan(0);
    // Once the related lists are known, inspecting needs no computation.
    dropGlobalGraph();
    await ready(t);
    const requests = relatedHostStats().workerRequests;
    await relationshipEvidence(t.db, asked[0]!.a, asked[0]!.b);
    expect(relatedHostStats().workerRequests).toBe(requests);
  });

  it("refuses evidence for anything that isn't an edge: proximity is not a relationship", async () => {
    const t = await indexed();
    const graph = await ready(t);
    const linked = new Set<string>();
    for (let e = 0; e < graph.edges.count; e++) linked.add(`${graph.edges.a[e]}-${graph.edges.b[e]}`);
    let pair: [number, number] | null = null;
    for (let i = 0; i < graph.ids.length && !pair; i++) for (let j = i + 1; j < graph.ids.length && !pair; j++) if (!linked.has(`${i}-${j}`)) pair = [i, j];
    const requests = relatedHostStats().workerRequests;
    expect(await relationshipEvidence(t.db, graph.ids[pair![0]]!, graph.ids[pair![1]]!)).toEqual({ status: "not-related" });
    expect(await relationshipEvidence(t.db, graph.ids[0]!, graph.ids[0]!)).toEqual({ status: "not-related" });
    expect(await relationshipEvidence(t.db, graph.ids[0]!, "no-such-conversation")).toEqual({ status: "not-related" });
    expect(relatedHostStats().workerRequests).toBe(requests);
    // Never prepares the graph itself.
    dropGlobalGraph();
    expect(await relationshipEvidence(t.db, graph.ids[0]!, graph.ids[1]!)).toEqual({ status: "absent" });
    expect(globalGraphStats().preparations).toBe(0);
  });

  it("overview: columns per conversation, edges with provenance; themes are an overlay that never moves a node and is never prepared", async () => {
    const t = await indexed();
    const first = (await overview(t.db, { ...FAST, wait: 60_000 })) as Overview;
    expect(first.status).toBe("ready");
    expect(first.layout).toEqual({ method: "umap", init: "pca", fallback: null });
    const c = first.conversations;
    expect(c.count).toBe(25);
    for (const col of [c.id, c.title, c.x, c.y, c.theme]) expect(col).toHaveLength(25);
    expect(c.title).toContain("Synthetic alpha-0");
    expect(first.themes).toEqual({ status: "absent", list: [] });
    expect(c.theme.every((x) => x === -1)).toBe(true);
    expect(first.edges.from.every((f) => f >= 1 && f <= 3)).toBe(true);
    expect(first.edges.count).toBe(first.edges.a.length);
    expect((await cachedProductionAtlas(t.db)).status).toBe("absent"); // the graph prepared no map

    await buildAtlas(t.db, { method: "sections" });
    const themed = (await overview(t.db)) as Overview;
    expect(["ready", "fallback"]).toContain(themed.themes.status);
    expect(themed.conversations.x).toEqual(c.x);
    expect(themed.conversations.y).toEqual(c.y);
    expect(themed.edges).toEqual(first.edges);
    expect(globalGraphStats().preparations).toBe(1);
    const coloured = themed.conversations.theme.filter((x) => x >= 0).length;
    expect(themed.themes.list.reduce((s, x) => s + x.conversations, 0)).toBe(coloured);
  });

  it("warms up after indexing only once the graph is in use", async () => {
    const t = await indexed();
    await warmGlobalGraph(t.db, FAST);
    expect(globalGraphStats()).toMatchObject({ preparations: 0, inUse: false });
    await ready(t);
    expect((await importText(exportText([member("gamma", 9, BASE_TIME + 98)]), { writer: t.writer })).complete).toBe(true);
    expect((await indexWith(t)).status).toBe("finished");
    await warmGlobalGraph(t.db, FAST);
    expect(globalGraphStats().preparations).toBe(2);
    expect((await globalGraph(t.db, { start: false })).status).toBe("ready");
  });
});

describe("the graph's HTTP endpoints", { timeout: 120_000 }, () => {
  const request = (url: string, headers: Record<string, string> = {}) => new Request(`http://127.0.0.1:3000${url}`, { headers: { host: "127.0.0.1:3000", ...headers } });

  it("answer same-origin requests with JSON, and refuse other hosts, other sites and malformed ids", async () => {
    const t = await indexed();
    await ready(t);
    const deps = { db: () => t.db };
    const ok = await handleGraphOverview(request("/api/graph", { "sec-fetch-site": "same-origin" }), deps);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    const body = (await ok.json()) as Overview;
    expect(body.status).toBe("ready");
    expect((await handleGraphOverview(request("/api/graph", { host: "evil.example" }), deps)).status).toBe(403);
    expect((await handleGraphOverview(request("/api/graph", { "sec-fetch-site": "cross-site" }), deps)).status).toBe(403);
    expect((await handleGraphEvidence(request("/api/graph/evidence?a=x&b=%3Cscript%3E"), deps)).status).toBe(400);
    const [a, b] = [body.conversations.id[body.edges.a[0]!]!, body.conversations.id[body.edges.b[0]!]!];
    const ev = await handleGraphEvidence(request(`/api/graph/evidence?a=${a}&b=${b}`), deps);
    expect(ev.status).toBe(200);
    expect(((await ev.json()) as { status: string }).status).toBe("ok");
  });
});

describe("the landscape's server additions (G1f)", { timeout: 120_000 }, () => {
  const request = (url: string, headers: Record<string, string> = {}) => new Request(`http://127.0.0.1:3000${url}`, { headers: { host: "127.0.0.1:3000", ...headers } });

  it("overview: secondary themes as a column; kept per graph and assembled again only when the themes or the stored conversations change", async () => {
    const t = await indexed();
    await ready(t);
    const before = (await overview(t.db)) as Overview;
    expect(before.conversations.also).toHaveLength(25);
    expect(before.conversations.also.every((x) => x.length === 0)).toBe(true);
    // Same graph, same themes, same data: the same object (no assembly).
    expect(await overview(t.db)).toBe(before);
    await buildAtlas(t.db, { method: "sections" });
    const themed = (await overview(t.db)) as Overview;
    expect(themed).not.toBe(before);
    expect(themed.conversations.x).toEqual(before.conversations.x);
    expect(themed.edges).toEqual(before.edges);
    // Every secondary theme is in the list and never the conversation's primary one.
    themed.conversations.also.forEach((also, i) => {
      for (const s of also) {
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThan(themed.themes.list.length);
        expect(s).not.toBe(themed.conversations.theme[i]);
      }
    });
    const alsoCount = themed.conversations.also.reduce((s, x) => s + x.length, 0);
    expect(themed.themes.list.reduce((s, x) => s + x.also, 0)).toBe(alsoCount);
    expect(await overview(t.db)).toBe(themed);
    // A title changed by an import without an index change: assembled again, with the new title.
    const id = themed.conversations.id[0]!;
    await t.db.conversation.update({ where: { id }, data: { title: "Renamed synthetic title" } });
    await t.db.importBatch.create({ data: { status: "succeeded", adapter: "chatgpt", adapterVersion: "test", sourceFilename: "x.json", sourceSha256: "0".repeat(64), sourceBytes: 1 } });
    const renamed = (await overview(t.db)) as Overview;
    expect(renamed).not.toBe(themed);
    expect(renamed.conversations.title[0]).toBe("Renamed synthetic title");
    expect(globalGraphStats().preparations).toBe(1);
  });

  it("preparing answers say what the preparation is doing", async () => {
    const t = await indexed();
    const first = await overview(t.db, FAST);
    expect(first.status).toBe("preparing");
    expect(["vectors", "neighbours", "layout", undefined]).toContain((first as { stage?: string }).stage);
    await ready(t);
    expect(preparationStage()).toBeNull();
  });

  it("one conversation's themes: primary first, with links to its supporting sections; never prepares the map or the graph", async () => {
    const t = await indexed();
    expect(await conversationThemes(t.db, "anything")).toEqual({ status: "absent" });
    expect(globalGraphStats().preparations).toBe(0);
    const graph = await ready(t);
    const id = graph.ids[0]!;
    expect(await conversationThemes(t.db, id)).toEqual({ status: "ok", state: graph.state, themes: "absent", memberships: [] });
    expect(await conversationThemes(t.db, "not-a-conversation")).toEqual({ status: "not-in-graph" });
    expect((await cachedProductionAtlas(t.db)).status).toBe("absent");
    await buildAtlas(t.db, { method: "sections" });
    const ov = (await overview(t.db)) as Overview;
    for (const cid of ov.conversations.id) {
      const r = await conversationThemes(t.db, cid);
      if (r.status !== "ok") throw new Error(r.status);
      expect(["ready", "fallback"]).toContain(r.themes);
      const i = ov.conversations.id.indexOf(cid);
      const primary = r.memberships.filter((m) => m.primary);
      if (ov.conversations.theme[i]! >= 0) {
        expect(primary).toHaveLength(1);
        expect(r.memberships[0]!.primary).toBe(true);
        expect(primary[0]!.theme).toBe(ov.themes.list[ov.conversations.theme[i]!]!.id);
      }
      expect(r.memberships.filter((m) => !m.primary).map((m) => ov.themes.list.findIndex((x) => x.id === m.theme))).toEqual(ov.conversations.also[i]);
      for (const m of r.memberships) if (m.href !== null) expect(m.href).toMatch(new RegExp(`^/conversations/${cid}(\\?page=\\d+)?#m-\\d+$`));
    }
  });

  it("GET /api/graph/conversation: same-origin JSON, refuses other hosts, other sites and malformed ids", async () => {
    const t = await indexed();
    const graph = await ready(t);
    const deps = { db: () => t.db };
    const ok = await handleGraphConversation(request(`/api/graph/conversation?id=${graph.ids[0]}`, { "sec-fetch-site": "same-origin" }), deps);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    expect(((await ok.json()) as { status: string }).status).toBe("ok");
    expect((await handleGraphConversation(request(`/api/graph/conversation?id=${graph.ids[0]}`, { host: "evil.example" }), deps)).status).toBe(403);
    expect((await handleGraphConversation(request(`/api/graph/conversation?id=${graph.ids[0]}`, { "sec-fetch-site": "cross-site" }), deps)).status).toBe(403);
    expect((await handleGraphConversation(request("/api/graph/conversation?id=%3Cscript%3E"), deps)).status).toBe(400);
    expect((await handleGraphConversation(request("/api/graph/conversation"), deps)).status).toBe(400);
    // The overview endpoint serves the kept JSON text.
    const body = await (await handleGraphOverview(request("/api/graph"), deps)).text();
    expect(body).toBe(await (await handleGraphOverview(request("/api/graph"), deps)).text());
    expect(JSON.parse(body)).toEqual(await overview(t.db));
  });
});
