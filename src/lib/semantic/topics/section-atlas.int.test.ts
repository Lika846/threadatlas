/**
 * The section-based map (`method: "sections"`, D4.1b) on temporary databases: the real import,
 * indexer (fake, deterministic vectors: one pseudo-random vector per chunk text) and vector
 * reader. A subject is a pair of texts repeated turn after turn, so a conversation's chunks on
 * one subject are alike and a switch of subject is a clear dip. Synthetic data only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importText } from "../../../../tests/helpers/import";
import { conversationWithTexts, indexWith } from "../../../../tests/helpers/semantic-index";
import { BASE_TIME, exportText } from "../../../../tests/helpers/synthetic-export";
import { createTestDb, type TestDb } from "../../../../tests/helpers/test-db";
import { dropCorrectedVectors } from "../conversation-vectors";
import { buildSectionTree } from "../sections/tree";
import { dropVectorCache } from "../search/vector-cache";
import { buildAtlas, dropAtlasCache, warmAtlas, type Atlas } from "./atlas";
import { computeSectionTree, lastRun } from "./hierarchy-host";
import { SEGMENTER_VERSION } from "./section-atlas";
import { parseAtlasParams, sectionDetails, selectionOf } from "./atlas-view";
import { messageHrefs, targetKey } from "./message-links";

let dbs: TestDb[] = [];
const db = () => {
  const t = createTestDb();
  dbs.push(t);
  return t;
};
const dropCaches = () => {
  dropVectorCache();
  dropCorrectedVectors();
  dropAtlasCache();
};
beforeEach(dropCaches);
afterEach(async () => {
  for (const t of dbs) await t.cleanup();
  dbs = [];
});

const LONG = "with enough words in it to count as a full chunk for the index";
/** `turns` turns on one subject: the same question and answer each time. */
const subject = (name: string, turns: number) => Array.from({ length: turns }, () => [`The ${name} question ${LONG}.`, `The ${name} answer ${LONG}.`]).flat();
/** A focused conversation: a private opening, then its family's subject. */
const focused = (name: string, i: number, offset: number) => conversationWithTexts(`${name}-${i}`, [`Opening of ${name}-${i} ${LONG}.`, ...subject(name, 6).slice(1)], BASE_TIME + offset + i);
const family = (name: string, members: number, offset: number) => Array.from({ length: members }, (_, i) => focused(name, i, offset));
const loner = (name: string, offset: number) => conversationWithTexts(name, [`Only ${name} asks this ${LONG}.`, `Only ${name} hears this ${LONG}.`], BASE_TIME + offset);
/** Seven turns on alpha, then five on beta: two sections, alpha the heavier. */
const mixed = () => conversationWithTexts("mixed", [...subject("alpha", 7), ...subject("beta", 5)], BASE_TIME + 50);
const archive = () => [...family("alpha", 4, 0), ...family("beta", 4, 10), ...family("gamma", 3, 20), loner("solo-1", 30), loner("solo-2", 31), mixed()];

async function load(t: TestDb, list: unknown[]) {
  expect((await importText(exportText(list), { writer: t.writer })).complete).toBe(true);
}
async function sources(t: TestDb) {
  return new Map((await t.db.conversation.findMany({ select: { id: true, sourceId: true } })).map((c) => [c.id, c.sourceId]));
}
/** Themes, secondaries and Other as ChatGPT ids; section keys with the ChatGPT id instead of the row id. */
async function bySource(t: TestDb, atlas: Atlas) {
  const src = await sources(t);
  const ids = (cs: readonly { id: string }[]) => cs.map((c) => src.get(c.id)!).sort();
  const key = (k: string) => `${src.get(k.slice(0, k.indexOf(":")))}${k.slice(k.indexOf(":"))}`;
  return {
    themes: atlas.themes.map((x) => ({ primary: ids(x.typical), secondary: ids(x.secondary ?? []) })).sort((a, b) => (a.primary[0]! < b.primary[0]! ? -1 : 1)),
    other: ids(atlas.other),
    keys: (atlas.sections?.sections ?? []).map((s) => key(s.key)).sort(),
  };
}

describe("the section-based map", { timeout: 60_000 }, () => {
  it("is empty without conversations, and says what was asked for", async () => {
    expect(await buildAtlas(db().db, { method: "sections" })).toEqual({ method: "sections", requested: "sections", total: 0, indexed: false, cuts: null, themes: [], other: [], ungrouped: [] });
  });

  it("configuration A: lists a mixed conversation under its primary theme and as a secondary of the other; focused ones once", async () => {
    const t = db();
    await load(t, archive());
    expect((await indexWith(t)).status).toBe("finished");
    // D2's cut and associations exactly: configuration A, for evaluation (map experiments).
    const atlas = await buildAtlas(t.db, { method: "sections", experiments: true, config: "baseline" });
    expect(atlas.sections!.config).toBe("baseline");
    expect(atlas).toMatchObject({ method: "sections", requested: "sections", indexed: true, ungrouped: [] });
    expect(atlas.fallback).toBeUndefined();
    const shown = await bySource(t, atlas);
    expect(shown.themes).toEqual([
      { primary: ["alpha-0", "alpha-1", "alpha-2", "alpha-3", "mixed"], secondary: [] },
      { primary: ["beta-0", "beta-1", "beta-2", "beta-3"], secondary: ["mixed"] },
      { primary: ["gamma-0", "gamma-1", "gamma-2"], secondary: [] },
    ]);
    expect(shown.other).toEqual(["solo-1", "solo-2"]);
    // One section per conversation, two for the mixed one: it starts again at message 15.
    expect(shown.keys).toEqual([...["alpha-0", "alpha-1", "alpha-2", "alpha-3", "beta-0", "beta-1", "beta-2", "beta-3", "gamma-0", "gamma-1", "gamma-2"].map((s) => `${s}:n1`), "mixed:n1", "mixed:n15", "solo-1:n1", "solo-2:n1"].sort());
    expect(atlas.sections).toMatchObject({ segmenterVersion: SEGMENTER_VERSION, total: 15, limit: 8000 });

    const src = await sources(t);
    const mixedId = [...src].find(([, s]) => s === "mixed")![0];
    const themeOf = (name: string) => atlas.themes.find((x) => x.typical.some((c) => src.get(c.id) === name))!.id;
    const assoc = atlas.sections!.associations.find((a) => a.conversationId === mixedId)!;
    expect(assoc.themes.map((a) => [a.theme, a.primary, a.sections])).toEqual([
      [themeOf("alpha-0"), true, [`${mixedId}:n1`]],
      [themeOf("beta-0"), false, [`${mixedId}:n15`]],
    ]);
    expect(assoc.themes[0]!.weight).toBeCloseTo(14 / 24, 10);
    expect(assoc.themes[1]!.weight).toBeCloseTo(10 / 24, 10);
    const sec = atlas.sections!.sections.find((s) => s.key === `${mixedId}:n15`)!;
    expect(sec).toMatchObject({ conversationId: mixedId, firstSourceNodeId: "n15", lastSourceNodeId: "n24", chunks: 10, theme: themeOf("beta-0") });
    // Every other indexed conversation in a theme has exactly one association.
    for (const a of atlas.sections!.associations) if (a.conversationId !== mixedId) expect(a.themes.map((x) => x.primary)).toEqual([true]);
    // Theme and topic ids look as on the conversation map; names exist.
    expect(atlas.themes.every((x) => /^th-[0-9a-z]{8}$/.test(x.id) && x.name !== "" && x.topics.every((p) => p.id.startsWith(`${x.id}.tp-`)))).toBe(true);
  });

  it("production (D4.1e): configuration C with improved labels; the mixed conversation keeps its primary and its section's secondary", async () => {
    const t = db();
    await load(t, archive());
    expect((await indexWith(t)).status).toBe("finished");
    const atlas = await buildAtlas(t.db, { method: "sections" });
    expect(atlas).toMatchObject({ method: "sections", requested: "sections", indexed: true, ungrouped: [] });
    expect(atlas.fallback).toBeUndefined();
    expect(atlas.sections!.config).toBe("adaptive-votes");
    // The same atlas with map experiments: C's key and content don't depend on them.
    expect(await buildAtlas(t.db, { method: "sections", experiments: true })).toBe(atlas);
    expect(atlas.themes.every((x) => x.improved !== undefined && x.improved.name !== "")).toBe(true);

    const src = await sources(t);
    const mixedId = [...src].find(([, s]) => s === "mixed")![0];
    const themeOf = (name: string) => atlas.themes.find((x) => x.typical.some((c) => src.get(c.id) === name))!.id;
    // Every focused conversation is mainly in its family's theme.
    for (const f of ["alpha", "beta", "gamma"]) for (const i of [0, 1, 2]) expect(themeOf(`${f}-${i}`)).toBe(themeOf(`${f}-0`));
    expect(new Set([themeOf("alpha-0"), themeOf("beta-0"), themeOf("gamma-0")]).size).toBe(3);
    const assoc = atlas.sections!.associations.find((a) => a.conversationId === mixedId)!;
    expect(assoc.themes[0]).toMatchObject({ theme: themeOf("alpha-0"), primary: true, sections: [`${mixedId}:n1`] });
    expect(assoc.themes.find((x) => x.theme === themeOf("beta-0"))).toMatchObject({ primary: false, sections: [`${mixedId}:n15`] });
    const beta = atlas.themes.find((x) => x.id === themeOf("beta-0"))!;
    expect(beta.secondary!.map((c) => c.id)).toContain(mixedId);
    // Panel details as the page builds them: the part on beta starts at message 15.
    const params = { ...parseAtlasParams({}), theme: beta.id };
    const details = sectionDetails(atlas, selectionOf(atlas, params), params)!;
    expect(details.secondary.map((c) => c.id)).toContain(mixedId);
    expect(details.partStart.get(mixedId)).toEqual({ conversationId: mixedId, sourceNodeId: "n15" });
    expect(details.related.map((r) => r.theme.id)).toContain(themeOf("alpha-0"));
  });

  it("is deterministic: the same index and settings give the same atlas and keys, whatever the import order", async () => {
    const [a, b] = [db(), db()];
    await load(a, archive());
    await load(b, [...archive()].reverse());
    await indexWith(a);
    await indexWith(b);
    const first = await buildAtlas(a.db, { method: "sections" });
    dropCaches();
    expect(await buildAtlas(a.db, { method: "sections" })).toEqual(first);
    // Re-importing the same export changes nothing.
    await load(a, archive());
    dropCaches();
    expect(await buildAtlas(a.db, { method: "sections" })).toEqual(first);
    dropCaches();
    expect(await bySource(b, await buildAtlas(b.db, { method: "sections" }))).toEqual(await bySource(a, first));
  });

  it("is invalidated for the whole archive when the index changes, never by hand", async () => {
    const t = db();
    await load(t, archive());
    await indexWith(t);
    const before = await buildAtlas(t.db, { method: "sections" });
    expect(await buildAtlas(t.db, { method: "sections" })).toBe(before); // cached
    await load(t, family("gamma", 4, 20).slice(3)); // gamma-3: imported, not indexed yet
    const late = await buildAtlas(t.db, { method: "sections" });
    expect(late).not.toBe(before);
    expect(late.ungrouped.map((c) => c.title)).toEqual(["Synthetic gamma-3"]);
    expect(late.sections).toEqual(before.sections);
    await indexWith(t);
    const after = await buildAtlas(t.db, { method: "sections" });
    expect(after.ungrouped).toEqual([]);
    expect(after.sections!.total).toBe(16);
    expect((await bySource(t, after)).themes.find((x) => x.primary.includes("gamma-0"))!.primary).toEqual(expect.arrayContaining(["gamma-0", "gamma-1", "gamma-2", "gamma-3"]));
  });

  it("above the size safeguard: shows the conversation map and says so, never silently", async () => {
    const t = db();
    await load(t, archive());
    await indexWith(t);
    const topics = await buildAtlas(t.db);
    const atlas = await buildAtlas(t.db, { method: "sections", sectionLimit: 14 });
    expect(atlas).toMatchObject({ method: "topics", requested: "sections", fallback: { reason: "too-many-sections", sections: 15, limit: 14 } });
    expect(atlas.sections).toBeUndefined();
    expect(atlas.themes).toEqual(topics.themes);
    expect((await buildAtlas(t.db, { method: "sections", sectionLimit: 15 })).method).toBe("sections"); // the limit is inclusive, and part of the key
  });

  it("leaves the default map and the k-means baseline as they were", async () => {
    const t = db();
    await load(t, archive());
    await indexWith(t);
    const topics = await buildAtlas(t.db);
    const kmeans = await buildAtlas(t.db, { method: "kmeans" });
    await buildAtlas(t.db, { method: "sections" });
    dropCaches();
    expect(await buildAtlas(t.db)).toEqual(topics);
    expect(await buildAtlas(t.db, { method: "kmeans" })).toEqual(kmeans);
    expect(topics.method).toBe("topics");
    for (const k of ["requested", "fallback", "sections"]) expect(topics).not.toHaveProperty(k);
    expect(topics.themes.every((x) => !("secondary" in x))).toBe(true);
  });

  it("logs nothing", async () => {
    const t = db();
    await load(t, archive());
    await indexWith(t);
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    try {
      await buildAtlas(t.db, { method: "sections" });
      for (const s of spies) expect(s).not.toHaveBeenCalled();
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });

  it("warms the section map after indexing only once it is in use, after the default", async () => {
    const t = db();
    await load(t, archive());
    await indexWith(t);
    const before = await buildAtlas(t.db, { method: "sections" });
    await load(t, family("gamma", 4, 20).slice(3));
    await indexWith(t);
    warmAtlas(t.db);
    await vi.waitFor(async () => expect((await buildAtlas(t.db, { method: "sections" })).sections!.total).toBe(16), { timeout: 20_000 });
    expect(before.sections!.total).toBe(15);
  });
});

describe("the section tree off the request path", { timeout: 60_000 }, () => {
  it("computes in a worker thread with the same result as inline, and falls back inline", async () => {
    let x = 5;
    const r = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) - 0.5;
    const centres = Array.from({ length: 3 }, () => Float64Array.from({ length: 24 }, r));
    const vectors = Array.from({ length: 30 }, (_, i) => {
      const v = centres[i % 3]!.map((c) => c + 0.2 * r());
      const n = Math.hypot(...v);
      return v.map((c) => c / n);
    });
    const inline = buildSectionTree(vectors);
    expect(await computeSectionTree(vectors)).toEqual(inline);
    expect(lastRun.mode).toBe("worker");
    expect(await computeSectionTree(vectors, { entry: "/nonexistent/worker.ts" })).toEqual(inline);
    expect(lastRun.mode).toBe("inline");
    expect(inline.hierarchy.themes.length).toBeGreaterThan(0);
  });
});

describe("section map: discovery through several themes (D4.1c)", { timeout: 60_000 }, () => {
  // Three conversations mostly on alpha that end on delta: no conversation is mainly about delta.
  const touching = (i: number) => conversationWithTexts(`touch-${i}`, [`Opening of touch-${i} ${LONG}.`, ...subject("alpha", 7).slice(1), ...subject("delta", 4)], BASE_TIME + 60 + i);

  it("lists a theme that conversations only touch on, with those conversations as its secondary ones", async () => {
    const t = db();
    await load(t, [...family("alpha", 4, 0), ...family("beta", 4, 10), touching(0), touching(1), touching(2)]);
    expect((await indexWith(t)).status).toBe("finished");
    const atlas = await buildAtlas(t.db, { method: "sections" });
    const shown = await bySource(t, atlas);
    const delta = shown.themes.find((x) => x.primary.length === 0);
    expect(delta).toEqual({ primary: [], secondary: ["touch-0", "touch-1", "touch-2"] });
    const theme = atlas.themes.find((x) => x.typical.length === 0)!;
    expect(theme.topics).toEqual([]);
    expect(theme.name).not.toBe("");
    // Its sections point at it, and its conversations' associations name it (not primary).
    const src = await sources(t);
    for (const a of atlas.sections!.associations.filter((x) => src.get(x.conversationId)!.startsWith("touch-")))
      expect(a.themes.map((x) => [x.theme === theme.id, x.primary])).toEqual([
        [false, true],
        [true, false],
      ]);
    // Each conversation's delta part is a later section (where segmentation put the switch).
    const starts = atlas.sections!.sections.filter((s) => s.theme === theme.id).map((s) => s.firstSourceNodeId);
    expect(starts).toHaveLength(3);
    expect(new Set(starts).size).toBe(1);
    expect(starts[0]).not.toBe("n1");
  });

  it("links a part by its first message, as search does: the message's position on the page, no section key", async () => {
    const t = db();
    await load(t, archive());
    await indexWith(t);
    const atlas = await buildAtlas(t.db, { method: "sections" });
    const src = await sources(t);
    const mixedId = [...src].find(([, s]) => s === "mixed")![0];
    const beta = atlas.themes.find((x) => x.secondary?.some((c) => c.id === mixedId))!;
    const p = parseAtlasParams({ method: "sections", theme: beta.id });
    const details = sectionDetails(atlas, selectionOf(atlas, p), p)!;
    expect(details.secondary.map((c) => c.id)).toEqual([mixedId]);
    const target = details.partStart.get(mixedId)!;
    expect(target).toEqual({ conversationId: mixedId, sourceNodeId: "n15" });
    const hrefs = await messageHrefs(t.db, [target, { conversationId: mixedId, sourceNodeId: "no-such-node" }]);
    expect([...hrefs.values()]).toEqual([`/conversations/${encodeURIComponent(mixedId)}#m-15`]);
    expect(hrefs.get(targetKey(target))).not.toContain(":n15");
  });
});
