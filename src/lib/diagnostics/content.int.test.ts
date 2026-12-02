/**
 * D3b on temporary databases (the real import and indexer, fake deterministic vectors): message
 * text is classified against the stored chunk offsets, the report is numbers only and the file
 * unchanged. Synthetic data only.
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
import { ContentReport, runContent } from "./content-run";
import { openReadOnly } from "./diagnose";
import { runSections } from "./sections-run";

const CANARY = "zqcontentcanary";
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

it("classifies the stored text by chunk; numbers only; the file is unchanged", { timeout: 60_000 }, async () => {
  const t = createTestDb();
  dbs.push(t);
  const code = ["```python", ...Array.from({ length: 12 }, (_, i) => `value_${i} = compute_${CANARY}(rows[${i}], weight=${i})`), "```"].join("\n");
  const log = Array.from({ length: 6 }, (_, i) => `2026-03-02 07:15:0${i} ERROR ${CANARY} job ${i} failed`).join("\n");
  const list = [
    { ...conversationWithTexts("tech", [`How do I compute the ${CANARY} values ${LONG}?`, `Here is the script ${LONG}:\n\n${code}`, `It failed:\n${log}`, `The input was empty ${LONG}.`]), title: `${CANARY} title` },
    ...["c", "d", "e"].map((x) => conversationWithTexts(`other-${x}`, [`Topic ${x} ${LONG}.`, `More ${x} ${LONG}.`])),
  ];
  expect((await importText(exportText(list), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
  await t.db.$disconnect();
  const sha = () => createHash("sha256").update(fs.readFileSync(t.file)).digest("hex");
  const before = sha();
  const r = openReadOnly(t.file);
  readers.push(r);

  const report = ContentReport.parse(await runContent(r));
  expect(sha()).toBe(before);
  expect(report.conversations).toBe(4);
  expect(report.content.chunkTypes.code).toBeGreaterThan(0);
  expect(report.content.userChunkTypes.log).toBeGreaterThan(0);
  expect(report.content.userChunkTypes.code).toBe(0);
  expect(report.content.otherChunkTypes.log).toBe(0);
  expect(report.content.conversationsWithNonProse).toBe(0.25);
  expect(report.variants.d2.agreementWithD2).toBe(1);
  expect(Object.keys(report.variants)).toEqual(["d2", "prose", "down25", "guarded"]);
  expect(JSON.stringify(report)).not.toContain(CANARY);
  expect(() => ContentReport.parse({ ...report, note: "x" })).toThrow();
});

it("counts every chunk on the visible path; D2 counts only the chunks its vectors use", { timeout: 60_000 }, async () => {
  // Why the real archive's D3b report counts more chunks than D2's: chunks under 8 model tokens
  // (when the conversation has longer ones) and text repeated in 10 or more conversations are
  // left out of conversation and section vectors, but D3b classifies them too.
  const t = createTestDb();
  dbs.push(t);
  const shared = `This exact closing sentence is repeated in every one of the conversations ${LONG}.`;
  const list = [
    conversationWithTexts("short", [`A question about tides ${LONG}.`, `An answer about tides ${LONG}.`, "ok", `More about tides ${LONG}.`, "yes", `Even more ${LONG}.`]),
    ...Array.from({ length: 10 }, (_, k) => conversationWithTexts(`rep-${k}`, [`Subject number ${k} is described here ${LONG}.`, shared])),
  ];
  expect((await importText(exportText(list), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
  await t.db.$disconnect();
  const r = openReadOnly(t.file);
  readers.push(r);

  const d3b = ContentReport.parse(await runContent(r));
  dropVectorCache();
  dropCorrectedVectors();
  const d2 = (await runSections(r)).report;
  // Two short user messages ("ok", "yes") and ten copies of the shared sentence: 12 chunks.
  expect(d3b.content.chunks - d2.chunks).toBe(12);
});
