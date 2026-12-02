/**
 * D0 diagnostics on temporary databases: the real import and indexer (fake, deterministic
 * vectors), read through `openReadOnly`. Proves the connection is read-only and the file
 * unchanged, that the numbers are the app's own (map, related lists), and that no text, title,
 * id or path reaches the report. Synthetic data only.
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
import { dropCorrectedVectors } from "../semantic/conversation-vectors";
import { findRelated } from "../semantic/related/related";
import { dropVectorCache } from "../semantic/search/vector-cache";
import { buildAtlas, dropAtlasCache } from "../semantic/topics/atlas";
import { diagnose, DiagnosticsReport, openReadOnly } from "./diagnose";

const CANARY = "zqdiagcanary";
const LONG = "with enough words in it to count as a full chunk for the index";
const family = (name: string, members: number, created: number) =>
  Array.from({ length: members }, (_, i) => ({
    ...conversationWithTexts(`${name}-${i}`, [`The shared ${CANARY} question about ${name} ${LONG}.`, `A private answer number ${i} for ${name} ${LONG}.`], created + i),
    title: `${CANARY} title ${name} ${i}`,
    create_time: created,
  }));
const loner = (name: string) => conversationWithTexts(name, [`Only ${name} asks this ${CANARY} ${LONG}.`, `Only ${name} hears this ${LONG}.`], BASE_TIME);
const YEAR_2024 = Date.UTC(2024, 5, 1) / 1000;
const archive = () => [...family("alpha", 4, YEAR_2024), ...family("beta", 3, BASE_TIME), ...family("gamma", 3, BASE_TIME), loner("solo-1"), loner("solo-2")];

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
const db = () => {
  const t = createTestDb();
  dbs.push(t);
  return t;
};
const readOnly = (t: TestDb) => {
  const r = openReadOnly(t.file);
  readers.push(r);
  return r;
};
async function indexed(list: unknown[] = archive()): Promise<TestDb> {
  const t = db();
  expect((await importText(exportText(list), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
  return t;
}
const siblings = (file: string) => fs.readdirSync(path.dirname(file)).filter((f) => f.startsWith(path.basename(file))).sort();
const fileState = (file: string) => {
  const s = fs.statSync(file);
  return { size: s.size, mtimeMs: s.mtimeMs, sha256: createHash("sha256").update(fs.readFileSync(file)).digest("hex") };
};

describe("openReadOnly", { timeout: 60_000 }, () => {
  it("reads, runs transactions, and the SQLite connection refuses every write", async () => {
    const t = await indexed();
    const r = readOnly(t);
    expect(await r.conversation.count()).toBe(12);
    expect(await r.$transaction(async (tx) => tx.conversation.count())).toBe(12);
    await expect(r.$executeRawUnsafe(`CREATE TABLE "d0probe" ("x" INTEGER)`)).rejects.toThrow(/readonly/i);
    await expect(r.$executeRawUnsafe(`UPDATE "Conversation" SET "title" = 'changed'`)).rejects.toThrow(/readonly/i);
    await expect(r.conversation.deleteMany({})).rejects.toThrow(/readonly/i);
    expect(await t.db.conversation.count({ where: { title: "changed" } })).toBe(0);
  });
});

describe("diagnose", { timeout: 60_000 }, () => {
  it("reports the app's own numbers, as numbers only, and leaves the file unchanged", async () => {
    const t = await indexed();
    const ids = (await t.db.conversation.findMany({ select: { id: true, sourceId: true } })).flatMap((c) => [c.id, c.sourceId]);
    const atlas = await buildAtlas(t.db);
    const related = await Promise.all((await t.db.conversation.findMany({ select: { id: true } })).map((c) => findRelated(t.db, c.id)));
    dropCaches();
    await t.db.$disconnect(); // no other connection, so a journal file could only come from the diagnostics
    const before = fileState(t.file);
    const filesBefore = siblings(t.file); // the database and the import and index lock files

    const report = DiagnosticsReport.parse(await diagnose(readOnly(t)));

    expect(fileState(t.file)).toEqual(before);
    expect(siblings(t.file)).toEqual(filesBefore); // no journal or other file created
    expect(report.archive).toMatchObject({ conversations: 12, indexed: 12, notIndexed: 0 });
    expect(report.conversationsPerYear).toEqual({ "2024": 4, "2026": 8 });
    expect(report.languages.conversations.en).toBe(1);
    // The map is the app's map.
    expect(report.map.computed).toBe(true);
    if (!report.map.computed) return;
    expect(report.map.themes).toBe(atlas.themes.length);
    expect(report.map.shares.other).toBeCloseTo(atlas.other.length / 12, 4);
    // Links at the app's floor are the related lists the conversation pages show.
    const shown = related.map((r) => (r.status === "ok" ? r.related.length : 0));
    expect(report.similarity.linksPerConversation["0.35"].mean).toBeCloseTo(shown.reduce((a, b) => a + b, 0) / 12, 3);
    expect(report.similarity.linksPerConversation["0.35"].histogram.reduce((a, b) => a + b, 0)).toBe(12);
    expect(report.map.linkBoundaries["0.35"].links).toBe(shown.reduce((a, b) => a + b, 0));
    // Families share a message: their links stay inside their own group.
    expect(report.map.linkBoundaries["0.35"].otherTheme).toBe(0);
    // Nothing from the archive or the file system in the output.
    const out = JSON.stringify(report);
    for (const s of [CANARY, "alpha", "solo", "Synthetic", t.file, path.dirname(t.file), ...ids]) expect(out).not.toContain(s);
  });

  it("size guard: skips the map above the limit after a warning with the estimate; --full computes it", async () => {
    const t = await indexed();
    const warnings: string[] = [];
    const skipped = await diagnose(readOnly(t), { limit: 5, warn: (m) => warnings.push(m) });
    expect(skipped.map).toEqual({ computed: false, reason: "size-guard" });
    expect(skipped.cost.distanceMatrixMB).toBe(0);
    expect(warnings).toEqual([expect.stringMatching(/^Skipping the map: 12 indexed conversations would need about [\d.]+ MB for the grouping's distance matrix alone; the whole process needs considerably more/)]);
    dropCaches();
    warnings.length = 0;
    const full = await diagnose(readOnly(t), { limit: 5, full: true, warn: (m) => warnings.push(m) });
    expect(full.map.computed).toBe(true);
    expect(warnings).toEqual([expect.stringMatching(/^Computing the map for 12 indexed conversations: about [\d.]+ MB for the grouping's distance matrix alone/)]);
  });

  it("warns that the related lists grow with n², above the threshold only", async () => {
    const t = await indexed();
    const warnings: string[] = [];
    await diagnose(readOnly(t), { warn: (m) => warnings.push(m) });
    expect(warnings).toEqual([]);
    dropCaches();
    await diagnose(readOnly(t), { relatedWarnAt: 5, warn: (m) => warnings.push(m) });
    expect(warnings).toEqual([expect.stringMatching(/^Related conversations compare every pair of the 12 indexed conversations, so their time grows with the square of the archive size\. Expect roughly \d+ s/)]);
  });

  it("fails with a fixed code when there is nothing to diagnose", async () => {
    const empty = db();
    await expect(diagnose(readOnly(empty))).rejects.toMatchObject({ code: "NO_CONVERSATIONS" });
    const notIndexed = db();
    expect((await importText(exportText(archive()), { writer: notIndexed.writer })).complete).toBe(true);
    await expect(diagnose(readOnly(notIndexed))).rejects.toMatchObject({ code: "INDEX_EMPTY" });
  });
});
