/**
 * D3a on temporary databases (the real import and indexer, fake deterministic vectors): roles
 * come from the visible path, the report is numbers only and the file unchanged. Synthetic data only.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import { afterEach, beforeEach, expect, it } from "vitest";
import { importText } from "../../../tests/helpers/import";
import { conversationWithTexts, indexWith } from "../../../tests/helpers/semantic-index";
import { exportText } from "../../../tests/helpers/synthetic-export";
import { createTestDb, type TestDb } from "../../../tests/helpers/test-db";
import type { DbClient } from "../db/client";
import { correctedVectors, dropCorrectedVectors } from "../semantic/conversation-vectors";
import { CODE_INDEX_CONFIG } from "../semantic/index/config";
import { currentVectors, dropVectorCache } from "../semantic/search/vector-cache";
import { dropAtlasCache } from "../semantic/topics/atlas";
import { openReadOnly } from "./diagnose";
import { IntentReport, runIntent } from "./intent-run";
import { sectionsOf } from "./sections-run";
import { SECTION_DEFAULTS } from "./sections";

const CANARY = "zqintentcanary";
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

it("roles follow the visible path; numbers only; the file is unchanged", { timeout: 60_000 }, async () => {
  const t = createTestDb();
  dbs.push(t);
  // Messages n1…n12 alternate user (odd) and assistant (even); message ids sort n1, n10, n11, n12, n2, …
  const texts = Array.from({ length: 12 }, (_, i) => (i % 2 === 0 ? `Question ${i} from the user ${CANARY} ${LONG}.` : `Answer ${i} from the assistant ${LONG}.`));
  const list = [{ ...conversationWithTexts("roles", texts), title: `${CANARY} title` }, ...["c", "d", "e"].map((x) => conversationWithTexts(`other-${x}`, [`Topic ${x} ${LONG}.`, `More ${x} ${LONG}.`]))];
  expect((await importText(exportText(list), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
  await t.db.$disconnect();
  const sha = () => createHash("sha256").update(fs.readFileSync(t.file)).digest("hex");
  const before = sha();
  const r = openReadOnly(t.file);
  readers.push(r);

  const v = await currentVectors(r, { embeddingVersion: CODE_INDEX_CONFIG.embeddingVersion, chunkerVersion: CODE_INDEX_CONFIG.chunkerVersion });
  if (!v.ok) throw new Error(v.code);
  const cv = await correctedVectors(r, v.cache);
  const { layouts } = await sectionsOf(r, v.cache, cv, SECTION_DEFAULTS);
  const ci = cv.position.get((await r.conversation.findFirstOrThrow({ where: { sourceId: "roles" } })).id)!;
  expect(layouts[ci]!.usedUser).toEqual(texts.map((_, i) => i % 2 === 0));

  const report = IntentReport.parse(await runIntent(r));
  expect(sha()).toBe(before);
  expect(report.conversations).toBe(4);
  expect(report.roles.sectionsWithUserChunks).toBe(1);
  expect(report.variants.d2.agreementWithD2).toBe(1);
  expect(Object.keys(report.variants)).toEqual(["d2", "u100", "u75", "u50", "u25", "u0"]);
  expect(JSON.stringify(report)).not.toContain(CANARY);
  expect(() => IntentReport.parse({ ...report, note: "x" })).toThrow();
});
