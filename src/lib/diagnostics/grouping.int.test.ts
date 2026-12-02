/**
 * D1 grouping comparison on temporary databases: the real import and indexer (fake,
 * deterministic vectors), read through `openReadOnly`. Proves the file is unchanged, that the
 * current variant is the app's own map, and that no text, title, id or path reaches the report.
 * Synthetic data only.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { importText } from "../../../tests/helpers/import";
import { conversationWithTexts, indexWith } from "../../../tests/helpers/semantic-index";
import { BASE_TIME, exportText } from "../../../tests/helpers/synthetic-export";
import { createTestDb, type TestDb } from "../../../tests/helpers/test-db";
import type { DbClient } from "../db/client";
import { dropVectorCache } from "../semantic/search/vector-cache";
import { buildAtlas, dropAtlasCache } from "../semantic/topics/atlas";
import { openReadOnly } from "./diagnose";
import { CODE_INDEX_CONFIG } from "../semantic/index/config";
import { correctedVectors, dropCorrectedVectors } from "../semantic/conversation-vectors";
import { currentVectors } from "../semantic/search/vector-cache";
import { conversationShapes, D1Report, runGroupingDiagnostics } from "./grouping-run";

const CANARY = "zqgroupcanary";
const LONG = "with enough words in it to count as a full chunk for the index";
const family = (name: string, members: number) =>
  Array.from({ length: members }, (_, i) => ({
    ...conversationWithTexts(`${name}-${i}`, [`The shared ${CANARY} question about ${name} ${LONG}.`, `A private answer number ${i} for ${name} ${LONG}.`], BASE_TIME + i),
    title: `${CANARY} title ${name} ${i}`,
  }));
const loner = (name: string) => conversationWithTexts(name, [`Only ${name} asks this ${CANARY} ${LONG}.`, `Only ${name} hears this ${LONG}.`], BASE_TIME);
const archive = () => [...family("alpha", 4), ...family("beta", 3), ...family("gamma", 3), loner("solo-1"), loner("solo-2")];

let dbs: TestDb[] = [];
let readers: DbClient[] = [];
const dropCaches = () => {
  dropVectorCache();
  dropCorrectedVectors();
  dropAtlasCache();
};
beforeEach(dropCaches);
afterEach(async () => {
  for (const r of readers) await r.$disconnect();
  for (const t of dbs) await t.cleanup();
  readers = [];
  dbs = [];
});
const readOnly = (t: TestDb) => {
  const r = openReadOnly(t.file);
  readers.push(r);
  return r;
};
async function indexed(): Promise<TestDb> {
  const t = createTestDb();
  dbs.push(t);
  expect((await importText(exportText(archive()), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
  return t;
}
const siblings = (file: string) => fs.readdirSync(path.dirname(file)).filter((f) => f.startsWith(path.basename(file))).sort();
const sha = (file: string) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

describe("runGroupingDiagnostics", { timeout: 60_000 }, () => {
  it("compares on the app's own tree, as numbers only, and leaves the file unchanged", async () => {
    const t = await indexed();
    const ids = (await t.db.conversation.findMany({ select: { id: true, sourceId: true } })).flatMap((c) => [c.id, c.sourceId]);
    const atlas = await buildAtlas(t.db);
    dropCaches();
    await t.db.$disconnect();
    const before = { sha: sha(t.file), mtimeMs: fs.statSync(t.file).mtimeMs };
    const filesBefore = siblings(t.file);

    const report = D1Report.parse(await runGroupingDiagnostics(readOnly(t)));

    expect({ sha: sha(t.file), mtimeMs: fs.statSync(t.file).mtimeMs }).toEqual(before);
    expect(siblings(t.file)).toEqual(filesBefore);
    expect(report.conversations).toBe(12);
    // The current variant is the map the app shows.
    expect(report.topicCut).toBe(atlas.cuts?.topic);
    expect(report.variants.current.themeCut).toBe(atlas.cuts?.theme);
    expect(report.variants.current.themes).toBe(atlas.themes.length);
    expect(report.variants.current.themeSizeShares).toEqual(atlas.themes.map((th) => Math.round((th.typical.length / 12) * 1e4) / 1e4));
    expect(report.variants.current.coverage.alone).toBeCloseTo(atlas.other.length / 12, 4);
    expect(Object.values(report.lengths).reduce((s, b) => s + b.conversations, 0)).toBe(12);
    const out = JSON.stringify(report);
    for (const s of [CANARY, "alpha", "solo", t.file, path.dirname(t.file), ...ids]) expect(out).not.toContain(s);
  });

  it("windows follow the reading order (path), not the order of message ids", async () => {
    // Messages n1…n12: n1–n6 say one thing, n7–n12 another. By id, n10–n12 sort before n2.
    const a = `First subject ${CANARY} kept the same ${LONG}.`;
    const b = `Second subject entirely unlike it ${LONG}.`;
    const t = createTestDb();
    dbs.push(t);
    const list = [conversationWithTexts("mixed", [...Array(6).fill(a), ...Array(6).fill(b)]), conversationWithTexts("only-a", Array(4).fill(a)), conversationWithTexts("only-b", Array(4).fill(b)), ...archive()];
    expect((await importText(exportText(list), { writer: t.writer })).complete).toBe(true);
    expect((await indexWith(t)).status).toBe("finished");
    const r = readOnly(t);
    const v = await currentVectors(r, { embeddingVersion: CODE_INDEX_CONFIG.embeddingVersion, chunkerVersion: CODE_INDEX_CONFIG.chunkerVersion });
    if (!v.ok) throw new Error(v.code);
    const cv = await correctedVectors(r, v.cache);
    const { shapes } = await conversationShapes(r, v.cache, cv);
    const at = async (sourceId: string) => cv.position.get((await t.db.conversation.findFirstOrThrow({ where: { sourceId } })).id)!;
    const mixed = shapes[await at("mixed")]!;
    expect(mixed.length).toBe(12);
    expect(mixed.windows).toHaveLength(2);
    const sim = (x: Float64Array, y: Float64Array) => x.reduce((s, xi, d) => s + xi * y[d]!, 0);
    expect(sim(mixed.windows[0]!, cv.centred[await at("only-a")]!)).toBeGreaterThan(0.95);
    expect(sim(mixed.windows[1]!, cv.centred[await at("only-b")]!)).toBeGreaterThan(0.95);
  });

  it("size guard: stops above the limit after a warning; --full computes it", async () => {
    const t = await indexed();
    const warnings: string[] = [];
    await expect(runGroupingDiagnostics(readOnly(t), { limit: 5, warn: (m) => warnings.push(m) })).rejects.toMatchObject({ code: "TOO_LARGE" });
    expect(warnings).toEqual([expect.stringMatching(/^Stopping: 12 indexed conversations would need about [\d.]+ MB for the two n × n matrices alone/)]);
    warnings.length = 0;
    const full = await runGroupingDiagnostics(readOnly(t), { limit: 5, full: true, warn: (m) => warnings.push(m) });
    expect(full.conversations).toBe(12);
    expect(warnings).toEqual([expect.stringMatching(/^Comparing groupings for 12 indexed conversations/)]);
  });

  it("fails with a fixed code when there is nothing to compare", async () => {
    const empty = createTestDb();
    dbs.push(empty);
    await expect(runGroupingDiagnostics(readOnly(empty))).rejects.toMatchObject({ code: "NO_CONVERSATIONS" });
  });
});
