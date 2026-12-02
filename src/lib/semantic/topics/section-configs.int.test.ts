/**
 * The section map's experimental configurations (D4.1d) on temporary databases: the real import,
 * indexer (fake, deterministic vectors: one pseudo-random vector per chunk text) and vector reader.
 * Synthetic data only.
 *
 * A: D2's themes; B: the adaptive cut; C: B plus chunk votes. The archive has three families, two
 * loners, a mixed conversation (two sections) and an "aside" too short to split: four alpha
 * turns and two beta turns in one section, so a third of its chunks vote for beta.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { importText } from "../../../../tests/helpers/import";
import { conversationWithTexts, indexWith } from "../../../../tests/helpers/semantic-index";
import { BASE_TIME, exportText } from "../../../../tests/helpers/synthetic-export";
import { createTestDb, type TestDb } from "../../../../tests/helpers/test-db";
import { dropCorrectedVectors } from "../conversation-vectors";
import { dropVectorCache } from "../search/vector-cache";
import { buildAtlas, dropAtlasCache, warmAtlas, type Atlas } from "./atlas";
import { lastPreparation } from "./atlas-host";
import { withNaming } from "./atlas-view";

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
const subject = (name: string, turns: number) => Array.from({ length: turns }, () => [`The ${name} question ${LONG}.`, `The ${name} answer ${LONG}.`]).flat();
const focused = (name: string, i: number, offset: number) => conversationWithTexts(`${name}-${i}`, [`Opening of ${name}-${i} ${LONG}.`, ...subject(name, 6).slice(1)], BASE_TIME + offset + i);
const family = (name: string, members: number, offset: number) => Array.from({ length: members }, (_, i) => focused(name, i, offset));
const loner = (name: string, offset: number) => conversationWithTexts(name, [`Only ${name} asks this ${LONG}.`, `Only ${name} hears this ${LONG}.`], BASE_TIME + offset);
const archive = () => [
  ...family("alpha", 4, 0),
  ...family("beta", 4, 10),
  ...family("gamma", 3, 20),
  loner("solo-1", 30),
  loner("solo-2", 31),
  conversationWithTexts("mixed", [...subject("alpha", 7), ...subject("beta", 5)], BASE_TIME + 50),
  conversationWithTexts("aside", [...subject("alpha", 4), ...subject("beta", 2)], BASE_TIME + 60),
];

async function indexed(list: unknown[] = archive()): Promise<TestDb> {
  const t = db();
  expect((await importText(exportText(list), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
  return t;
}
async function idOf(t: TestDb, sourceId: string): Promise<string> {
  return (await t.db.conversation.findFirstOrThrow({ where: { sourceId }, select: { id: true } })).id;
}
/** The atlas without the improved labels (D4.1d.1). */
const withoutLabels = (a: Atlas): Atlas => ({
  ...a,
  themes: a.themes.map((t) => {
    const copy = { ...t };
    delete copy.improved;
    return copy;
  }),
});
/** What a configuration shows, apart from the associations: themes with their names, members and topics. */
const themesOf = (a: Atlas) => a.themes.map((t) => ({ id: t.id, name: t.name, typical: t.typical.map((c) => c.id), topics: t.topics.map((p) => p.id), loose: t.loose.map((c) => c.id) }));

describe("section map configurations (D4.1d)", { timeout: 60_000 }, () => {
  it("production, without map experiments (D4.1e): the configuration is ignored and only C is prepared", async () => {
    const t = await indexed();
    lastPreparation.mode = null;
    const c = await buildAtlas(t.db, { method: "sections", experiments: false });
    expect(lastPreparation.mode).toBe("worker");
    for (const config of ["baseline", "adaptive"] as const) expect(await buildAtlas(t.db, { method: "sections", config, experiments: false })).toBe(c);
    expect(c.sections!.config).toBe("adaptive-votes");
    expect(c.sections!.associations.flatMap((x) => x.themes).some((x) => x.via === "votes")).toBe(true);
    expect(c.themes.every((x) => x.improved !== undefined)).toBe(true);
    // C is the same atlas with map experiments (one key), but A and B were never prepared.
    lastPreparation.mode = null;
    expect(await buildAtlas(t.db, { method: "sections", experiments: true })).toBe(c);
    expect(lastPreparation.mode).toBeNull();
    const b = await buildAtlas(t.db, { method: "sections", config: "adaptive", experiments: true });
    expect(lastPreparation.mode).toBe("worker");
    expect(b.sections!.config).toBe("adaptive");
  });

  it("with map experiments: one preparation assembles A, B and C, each cached under its own key", async () => {
    const t = await indexed();
    const plain = await buildAtlas(t.db, { method: "sections", experiments: false });
    dropCaches();
    lastPreparation.mode = null;
    const c = await buildAtlas(t.db, { method: "sections", config: "adaptive-votes", experiments: true });
    expect(lastPreparation.mode).toBe("worker");
    lastPreparation.mode = null;
    const a = await buildAtlas(t.db, { method: "sections", config: "baseline", experiments: true });
    const b = await buildAtlas(t.db, { method: "sections", config: "adaptive", experiments: true });
    expect(lastPreparation.mode).toBeNull(); // both came from the cache
    expect([a.sections!.config, b.sections!.config, c.sections!.config]).toEqual(["baseline", "adaptive", "adaptive-votes"]);
    // C assembled beside A and B is the production atlas, prepared alone.
    expect(c).toEqual(plain);
    expect(a.themes.every((x) => x.improved !== undefined)).toBe(true);
    // C has B's themes, names, topics and placements; it only adds secondary associations.
    expect(themesOf(c)).toEqual(themesOf(b));
    expect(b.sections!.sections).toEqual(c.sections!.sections);
    const kept = (x: Atlas) => new Map(x.sections!.associations.map((r) => [r.conversationId, r.themes.filter((y) => y.via !== "votes")]));
    expect(kept(c)).toEqual(kept(b));
    // The defaults are untouched by the experiments.
    expect((await buildAtlas(t.db, { method: "topics" })).sections).toBeUndefined();
  });

  it("C: chunk votes add a secondary theme to a conversation too short to split, with the part to go to", async () => {
    const t = await indexed();
    const aside = await idOf(t, "aside");
    const b = await buildAtlas(t.db, { method: "sections", config: "adaptive", experiments: true });
    const c = await buildAtlas(t.db, { method: "sections", config: "adaptive-votes", experiments: true });
    const asideSections = c.sections!.sections.filter((s) => s.conversationId === aside);
    expect(asideSections).toHaveLength(1);
    const inB = b.sections!.associations.find((r) => r.conversationId === aside)!.themes;
    const inC = c.sections!.associations.find((r) => r.conversationId === aside)!.themes;
    expect(inB).toHaveLength(1);
    expect(inC).toHaveLength(2);
    const voted = inC.find((x) => x.via === "votes")!;
    expect(voted).toMatchObject({ primary: false, sections: [asideSections[0]!.key] });
    expect(voted.weight).toBeCloseTo(4 / 12, 10);
    expect(voted.theme).not.toBe(inC[0]!.theme);
    // Listed under the voted theme as a conversation that touches on it.
    expect(c.themes.find((x) => x.id === voted.theme)!.secondary!.map((x) => x.id)).toContain(aside);
    expect(b.themes.find((x) => x.id === voted.theme)!.secondary!.map((x) => x.id)).not.toContain(aside);
  });

  it("is invalidated for every configuration when the index changes", async () => {
    const t = await indexed();
    const before = await buildAtlas(t.db, { method: "sections", config: "adaptive", experiments: true });
    expect((await importText(exportText([focused("gamma", 3, 20)]), { writer: t.writer })).complete).toBe(true);
    await indexWith(t);
    for (const config of ["baseline", "adaptive", "adaptive-votes"] as const) {
      const after = await buildAtlas(t.db, { method: "sections", config, experiments: true });
      expect(after.sections!.total).toBe(before.sections!.total + 1);
    }
  });

  it("naming (D4.1d.1, D4.1e): improved labels on both maps with or without experiments, from one cache entry; k-means has none", async () => {
    const t = await indexed();
    for (const method of ["topics", "sections"] as const) {
      const off = await buildAtlas(t.db, { method, experiments: false });
      for (const x of off.themes) expect(["subject", "mixed", "unmatched"]).toContain(x.improved!.kind);
      lastPreparation.mode = null;
      // The original names are in the same atlas (`name`), so evaluation needs no other preparation.
      expect(await buildAtlas(t.db, { method, experiments: true })).toBe(off);
      expect(lastPreparation.mode).toBeNull();
      expect(off.themes.every((x) => x.name !== "")).toBe(true);
    }
    expect((await buildAtlas(t.db, { method: "kmeans", experiments: true })).themes.some((x) => x.improved !== undefined)).toBe(false);
  });

  it("naming (D4.1d.1): switching the naming only picks names, from the same cached atlas", async () => {
    const t = await indexed();
    for (const config of ["baseline", "adaptive-votes"] as const) {
      const atlas = await buildAtlas(t.db, { method: "sections", config, experiments: true });
      lastPreparation.mode = null;
      const again = await buildAtlas(t.db, { method: "sections", config, experiments: true });
      expect(again).toBe(atlas);
      expect(lastPreparation.mode).toBeNull();
      const original = withNaming(again, "original");
      const improved = withNaming(again, "improved");
      expect(original).toBe(atlas);
      expect(improved.themes.map((x) => x.name)).toEqual(atlas.themes.map((x) => x.improved!.name));
      // Everything but the names is the same: ids, members, topics, sections and associations.
      expect(withoutLabels({ ...improved, themes: improved.themes.map((x, i) => ({ ...x, name: atlas.themes[i]!.name })) })).toEqual(withoutLabels(atlas));
      expect(improved.sections).toBe(atlas.sections);
    }
  });

  it("the warm-up after indexing prepares a configuration already in use", async () => {
    const t = await indexed();
    const before = await buildAtlas(t.db, { method: "sections", config: "adaptive-votes", experiments: true });
    expect((await importText(exportText([focused("gamma", 3, 20)]), { writer: t.writer })).complete).toBe(true);
    await indexWith(t);
    const prev = process.env.THREADATLAS_MAP_EXPERIMENTS;
    process.env.THREADATLAS_MAP_EXPERIMENTS = "1";
    try {
      await warmAtlas(t.db);
      lastPreparation.mode = null;
      const after = await buildAtlas(t.db, { method: "sections", config: "adaptive-votes" });
      expect(lastPreparation.mode).toBeNull();
      expect(after.sections!.total).toBe(before.sections!.total + 1);
    } finally {
      if (prev === undefined) delete process.env.THREADATLAS_MAP_EXPERIMENTS;
      else process.env.THREADATLAS_MAP_EXPERIMENTS = prev;
    }
  });

  it("production warm-up after indexing (D4.1e): prepares the section map in C only; the conversation map only once in use", async () => {
    const t = await indexed();
    const prev = process.env.THREADATLAS_MAP_EXPERIMENTS;
    delete process.env.THREADATLAS_MAP_EXPERIMENTS;
    try {
      await warmAtlas(t.db);
      lastPreparation.mode = null;
      const c = await buildAtlas(t.db, { method: "sections" });
      expect(lastPreparation.mode).toBeNull();
      expect(c.sections!.config).toBe("adaptive-votes");
      const topics = await buildAtlas(t.db, { method: "topics" });
      expect(lastPreparation.mode).toBe("worker"); // not warmed: it hadn't been viewed
      // Once viewed, the next index change warms it too.
      expect((await importText(exportText([focused("gamma", 3, 20)]), { writer: t.writer })).complete).toBe(true);
      await indexWith(t);
      await warmAtlas(t.db);
      lastPreparation.mode = null;
      expect((await buildAtlas(t.db, { method: "topics" })).total).toBe(topics.total + 1);
      expect((await buildAtlas(t.db, { method: "sections" })).sections!.total).toBe(c.sections!.total + 1);
      expect(lastPreparation.mode).toBeNull();
    } finally {
      if (prev !== undefined) process.env.THREADATLAS_MAP_EXPERIMENTS = prev;
    }
  });
});
