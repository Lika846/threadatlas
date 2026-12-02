/**
 * D3c on a temporary database (the real import and indexer, fake deterministic vectors): D2's
 * sections and themes with each method's added associations; the report is numbers only and the
 * file unchanged. Synthetic data only.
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
import { FROZEN_PARAMS } from "./associations";
import { AssociationsReport, runAssociations } from "./associations-run";
import { openReadOnly } from "./diagnose";
import { runSections } from "./sections-run";

const CANARY = "zqassociationcanary";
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

it("adds associations to D2's unchanged themes; numbers only; the file is unchanged", { timeout: 60_000 }, async () => {
  const t = createTestDb();
  dbs.push(t);
  const code = ["```python", ...Array.from({ length: 8 }, (_, i) => `total_${i} = sum_${CANARY}(rows[${i}])`), "```"].join("\n");
  const list = [
    { ...conversationWithTexts("both", [`How do I track ${CANARY} weekly totals ${LONG}?`, `Here is a script ${LONG}:\n\n${code}`, `And the totals per month ${LONG}?`, `The same idea per month ${LONG}.`]), title: `${CANARY} title` },
    ...["c", "d", "e", "f", "g"].flatMap((x) => [conversationWithTexts(`${x}-1`, [`Topic ${x} ${LONG}.`, `More ${x} ${LONG}.`]), conversationWithTexts(`${x}-2`, [`Topic ${x} ${LONG}.`, `Again ${x} ${LONG}.`])]),
  ];
  expect((await importText(exportText(list), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
  await t.db.$disconnect();
  const sha = () => createHash("sha256").update(fs.readFileSync(t.file)).digest("hex");
  const before = sha();
  const r = openReadOnly(t.file);
  readers.push(r);

  const report = AssociationsReport.parse(await runAssociations(r));
  expect(sha()).toBe(before);
  expect(report.conversations).toBe(11);
  expect(report.params).toEqual(FROZEN_PARAMS);
  expect(Object.keys(report.methods)).toEqual(["section", "chunks", "roles", "content"]);
  // D2's side is D2's own run: the same sections and themes.
  dropVectorCache();
  dropCorrectedVectors();
  const d2 = (await runSections(r)).report;
  expect(report.sections).toBe(d2.sections.total);
  expect(report.themes).toBe(d2.sectionTree.themes);
  expect(report.d2.multiThemeShare).toBe(d2.associations.multiThemeShare);
  for (const m of Object.values(report.methods)) {
    // Adding never removes: every method has at least D2's multi-theme share.
    expect(m.multiThemeShare).toBeGreaterThanOrEqual(report.d2.multiThemeShare);
    expect(m.associationsPerConversation.max).toBeGreaterThanOrEqual(report.d2.associationsPerConversation.max);
  }
  expect(JSON.stringify(report)).not.toContain(CANARY);
  expect(() => AssociationsReport.parse({ ...report, note: "x" })).toThrow();
});
