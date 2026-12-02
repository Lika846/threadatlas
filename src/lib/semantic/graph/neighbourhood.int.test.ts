/**
 * The knowledge graph (G1) on temporary databases: the real import, indexer (fake, deterministic
 * vectors: one pseudo-random vector per chunk text), vector reader, related conversations and
 * section map. Synthetic data only.
 *
 * A chain links conversations one hop at a time: chain-0 shares two messages with chain-1,
 * chain-1 two others with chain-2, and chain-0 and chain-2 share nothing, so chain-2 is found only
 * by expanding chain-1. Families give the section map its themes.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { importText } from "../../../../tests/helpers/import";
import { conversationWithTexts, indexWith } from "../../../../tests/helpers/semantic-index";
import { BASE_TIME, exportText } from "../../../../tests/helpers/synthetic-export";
import { createTestDb, type TestDb } from "../../../../tests/helpers/test-db";
import { dropCorrectedVectors } from "../conversation-vectors";
import { findRelated } from "../related/related";
import { dropRelatedHost } from "../related/related-host";
import { dropVectorCache } from "../search/vector-cache";
import { buildAtlas, cachedProductionAtlas, dropAtlasCache } from "../topics/atlas";
import { withNaming } from "../topics/atlas-view";
import { GRAPH_LIMITS } from "./assemble";
import { exploreGraph, themeLookup } from "./neighbourhood";

let dbs: TestDb[] = [];
const db = () => {
  const t = createTestDb();
  dbs.push(t);
  return t;
};
beforeEach(() => {
  dropVectorCache();
  dropCorrectedVectors();
  dropAtlasCache();
});
afterEach(async () => {
  await dropRelatedHost();
  for (const t of dbs) await t.cleanup();
  dbs = [];
});

const LONG = "with enough words in it to count as a full chunk for the index";
const subject = (name: string, turns: number) => Array.from({ length: turns }, () => [`The ${name} question ${LONG}.`, `The ${name} answer ${LONG}.`]).flat();
const family = (name: string, members: number, offset: number) =>
  Array.from({ length: members }, (_, i) => conversationWithTexts(`${name}-${i}`, [`Opening of ${name}-${i} ${LONG}.`, ...subject(name, 6).slice(1)], BASE_TIME + offset + i));
const loner = (name: string, offset: number) => conversationWithTexts(name, [`Only ${name} asks this ${LONG}.`, `Only ${name} hears this ${LONG}.`], BASE_TIME + offset);
const X = [`The first shared x message ${LONG}.`, `The second shared x message ${LONG}.`];
const Y = [`The first shared y message ${LONG}.`, `The second shared y message ${LONG}.`];
const archive = () => [
  ...family("alpha", 4, 0),
  ...family("beta", 4, 10),
  ...family("gamma", 3, 20),
  conversationWithTexts("mixed", [...subject("alpha", 7), ...subject("beta", 5)], BASE_TIME + 50),
  conversationWithTexts("chain-0", [...X, `Chain zero alone ${LONG}.`], BASE_TIME + 60),
  conversationWithTexts("chain-1", [...X, ...Y], BASE_TIME + 61),
  conversationWithTexts("chain-2", [...Y, `Chain two alone ${LONG}.`], BASE_TIME + 62),
  ...Array.from({ length: 12 }, (_, i) => loner(`other-${i}`, 70 + i)),
];

async function indexed(list: unknown[] = archive()): Promise<TestDb> {
  const t = db();
  expect((await importText(exportText(list), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
  return t;
}
const idOf = async (t: TestDb, sourceId: string) => (await t.db.conversation.findFirstOrThrow({ where: { sourceId }, select: { id: true } })).id;
const ok = async (t: TestDb, focus: string, open: string[] = []) => {
  const r = await exploreGraph(t.db, { focus, open });
  if (r.status !== "ok") throw new Error(`graph: ${r.status}`);
  return r;
};

describe("exploreGraph", { timeout: 120_000 }, () => {
  it("states: an unknown conversation, no index, a conversation not in the index", async () => {
    const t = db();
    expect((await importText(exportText(archive()), { writer: t.writer })).complete).toBe(true);
    expect(await exploreGraph(t.db, { focus: "no-such-id", open: [] })).toEqual({ status: "not-found" });
    expect(await exploreGraph(t.db, { focus: await idOf(t, "chain-0"), open: [] })).toEqual({ status: "no-index", title: "Synthetic chain-0" });
    expect((await indexWith(t)).status).toBe("finished");
    // A conversation imported after indexing isn't in the index yet.
    expect((await importText(exportText([loner("late", 99)]), { writer: t.writer })).complete).toBe(true);
    expect(await exploreGraph(t.db, { focus: await idOf(t, "late"), open: [] })).toEqual({ status: "not-indexed", title: "Synthetic late" });
  });

  it("the focus's links are exactly its related conversations, with their scores and passages", async () => {
    const t = await indexed();
    const focus = await idOf(t, "alpha-0");
    const { graph } = await ok(t, focus);
    const related = await findRelated(t.db, focus);
    if (related.status !== "ok") throw new Error();
    expect(graph.conversations.slice(1).map((c) => c.id)).toEqual(related.related.map((r) => r.id).slice(0, GRAPH_LIMITS.neighbours));
    for (const r of related.related) {
      const e = graph.similar.find((x) => x.a === focus && x.b === r.id)!;
      expect(e).toMatchObject({ similarity: r.similarity, provenance: "related", foundBy: [focus] });
      expect(e.passages).toEqual(r.evidence ? [{ conversation: focus, passage: r.evidence.focus }, { conversation: r.id, passage: r.evidence.other }] : null);
    }
  });

  it("expanding discovers a conversation the focus isn't linked to; nodes and links are never duplicated", async () => {
    const t = await indexed();
    const [c0, c1, c2] = [await idOf(t, "chain-0"), await idOf(t, "chain-1"), await idOf(t, "chain-2")];
    const first = (await ok(t, c0)).graph;
    expect(first.conversations.map((c) => c.id)).toContain(c1);
    expect(first.conversations.map((c) => c.id)).not.toContain(c2);
    const grown = (await ok(t, c0, [c1])).graph;
    expect(grown.conversations.find((c) => c.id === c2)).toMatchObject({ depth: 2, parent: c1 });
    const ids = grown.conversations.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const edges = grown.similar.map((e) => e.id);
    expect(new Set(edges).size).toBe(edges.length);
    expect(grown.similar.find((e) => [e.a, e.b].sort().join() === [c0, c1].sort().join())!.foundBy.sort()).toEqual([c0, c1].sort());
  });

  it("never prepares the map: without a cached section map, links only; while it prepares, 'preparing'", async () => {
    const t = await indexed();
    const focus = await idOf(t, "alpha-0");
    const { graph } = await ok(t, focus);
    expect(graph.themeStatus).toBe("absent");
    expect(graph.themes).toEqual([]);
    expect(graph.memberships).toEqual([]);
    expect(graph.similar.length).toBeGreaterThan(0);
    expect((await cachedProductionAtlas(t.db)).status).toBe("absent"); // nothing started

    const preparing = buildAtlas(t.db, { method: "sections" });
    expect((await ok(t, focus)).graph.themeStatus).toBe("preparing");
    await preparing;
  });

  it("with the section map cached: its themes (as the map names them) and associations, with links to the parts", async () => {
    const t = await indexed();
    const atlas = await buildAtlas(t.db, { method: "sections" });
    expect(atlas.method).toBe("sections");
    const mixed = await idOf(t, "mixed");
    const { graph, partHref } = await ok(t, mixed);
    expect(graph.themeStatus).toBe("ready");
    const shown = withNaming(atlas, "improved");
    const names = new Map(shown.themes.map((x) => [x.id, x.name]));
    for (const th of graph.themes) expect(th.name).toBe(names.get(th.id));
    // The focus's memberships are its associations in the section map, primary first, theme for theme.
    const assoc = atlas.sections!.associations.find((a) => a.conversationId === mixed)!.themes.filter((x) => names.has(x.theme));
    const own = graph.memberships.filter((m) => m.conversation === mixed);
    expect(own.map((m) => [m.theme, m.primary, m.weight])).toEqual(assoc.map((x) => [x.theme, x.primary, x.weight]));
    expect(own.length).toBeGreaterThanOrEqual(2);
    // Its second part has a link to where it starts.
    const parts = own.flatMap((m) => m.parts);
    expect(parts.length).toBeGreaterThan(0);
    for (const p of parts) expect(partHref.get(`${p.conversationId}\u0000${p.sourceNodeId}`)).toMatch(new RegExp(`^/conversations/${mixed}(\\?page=\\d+)?#m-\\d+$`));
    // Similar links between conversations mainly about different themes are marked.
    for (const e of graph.similar) expect(typeof e.acrossThemes).toBe("boolean");
    expect(themeLookup(atlas)).toBe(themeLookup(atlas)); // built once per atlas
  });

  it("never combines states: after a reindex the old section map isn't used, and the graph is rebuilt from the new index", async () => {
    const t = await indexed();
    await buildAtlas(t.db, { method: "sections" });
    const [c0, c1, c2] = [await idOf(t, "chain-0"), await idOf(t, "chain-1"), await idOf(t, "chain-2")];
    const before = (await ok(t, c0, [c1])).graph;
    expect(before.themeStatus).toBe("ready");
    expect(before.conversations.map((c) => c.id)).toContain(c2);

    // A newer export: chain-1 no longer shares anything with chain-0 or chain-2.
    const changed = archive().map((c) => ((c as { title: string }).title === "Synthetic chain-1" ? conversationWithTexts("chain-1", [`Chain one changed ${LONG}.`, `Chain one changed again ${LONG}.`], BASE_TIME + 90) : c));
    expect((await importText(exportText(changed), { writer: t.writer })).complete).toBe(true);
    expect((await indexWith(t)).status).toBe("finished");
    const after = await ok(t, c0, [c1]);
    expect(after.graph.state).not.toBe(before.state);
    expect(after.graph.themeStatus).toBe("absent"); // the cached map belongs to the old state
    expect(after.graph.memberships).toEqual([]);
    expect(after.graph.conversations.map((c) => c.id)).not.toContain(c1);
    expect(after.graph.dropped).toBe(1); // the expansion of chain-1, no longer connected
  });

  it("measures: the focus and six expansions", async () => {
    const t = await indexed();
    await buildAtlas(t.db, { method: "sections" });
    const focus = await idOf(t, "alpha-0");
    const first = (await ok(t, focus)).graph;
    const open = first.conversations.slice(1).map((c) => c.id);
    const started = performance.now();
    const { graph } = await ok(t, focus, open);
    const ms = performance.now() - started;
    expect(graph.open.length + graph.refused.length).toBeLessThanOrEqual(GRAPH_LIMITS.open);
    expect(graph.conversations.length + graph.themes.length).toBeLessThanOrEqual(GRAPH_LIMITS.nodes);
    expect(ms).toBeLessThan(5_000); // generous; the number is what's reported
  });
});
