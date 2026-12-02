/**
 * D3d on a temporary database (the real import and indexer, fake deterministic vectors): D2's
 * sections, tree and topics cut four ways; the report is numbers only and the file unchanged.
 * Synthetic data only.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import { afterEach, beforeEach, expect, it } from "vitest";
import { importText } from "../../../tests/helpers/import";
import { conversationWithTexts, indexWith } from "../../../tests/helpers/semantic-index";
import { exportText } from "../../../tests/helpers/synthetic-export";
import { createTestDb, type TestDb } from "../../../tests/helpers/test-db";
import type { DbClient } from "../db/client";
import { dropCorrectedVectors } from "../semantic/conversation-vectors";
import { dropVectorCache } from "../semantic/search/vector-cache";
import { dropAtlasCache } from "../semantic/topics/atlas";
import { openReadOnly } from "./diagnose";
import { FROZEN_HIERARCHY } from "./hierarchy-variants";
import { HierarchyReport, runHierarchy } from "./hierarchy-run";
import { runSections } from "./sections-run";

const CANARY = "zqhierarchycanary";
const LONG = "with enough words in it to count as a full chunk for the index";
let dbs: TestDb[] = [];
let readers: DbClient[] = [];
beforeEach(() => {
  dropVectorCache();
  dropCorrectedVectors();
  dropAtlasCache();
});
afterEach(async () => {
  for (const r of readers) await r.$disconnect();
  for (const t of dbs) await t.cleanup();
  readers = [];
  dbs = [];
});

it("cuts D2's unchanged tree four ways; numbers only; the file is unchanged", { timeout: 60_000 }, async () => {
  const t = createTestDb();
  dbs.push(t);
  const list = [
    { ...conversationWithTexts("long", [`How do I track ${CANARY} weekly totals ${LONG}?`, `Here is a way ${LONG}.`, `And the totals per month ${LONG}?`, `The same idea per month ${LONG}.`]), title: `${CANARY} title` },
    ...["c", "d", "e", "f", "g", "h"].flatMap((x) => [conversationWithTexts(`${x}-1`, [`Topic ${x} ${LONG}.`, `More ${x} ${LONG}.`]), conversationWithTexts(`${x}-2`, [`Topic ${x} ${LONG}.`, `Again ${x} ${LONG}.`])]),
  ];
  expect((await importText(exportText(list), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
  await t.db.$disconnect();
  const sha = () => createHash("sha256").update(fs.readFileSync(t.file)).digest("hex");
  const before = sha();
  const r = openReadOnly(t.file);
  readers.push(r);

  const report = HierarchyReport.parse(await runHierarchy(r));
  expect(sha()).toBe(before);
  expect(report.conversations).toBe(13);
  expect(report.params.adaptiveMinShare).toBe(FROZEN_HIERARCHY.adaptive.minShare);
  expect(report.params.topicMinShare).toBe(FROZEN_HIERARCHY.topic.minShare);
  expect(Object.keys(report.hierarchies)).toEqual(["d2", "count", "adaptive", "topic"]);
  // D2's side is D2's own run: the same sections, topics and themes.
  dropVectorCache();
  dropCorrectedVectors();
  const d2 = (await runSections(r)).report;
  expect(report.sections).toBe(d2.sections.total);
  expect(report.hierarchies.d2.themes).toBe(d2.sectionTree.themes);
  expect(report.hierarchies.d2.agreementWithD2).toBe(1);
  expect(report.hierarchies.d2.d2ThemesSplit).toBe(0);
  for (const h of Object.values(report.hierarchies)) expect(h.themes).toBeLessThanOrEqual(report.params.maxThemes);
  expect(JSON.stringify(report)).not.toContain(CANARY);
  expect(() => HierarchyReport.parse({ ...report, note: "x" })).toThrow();
});
