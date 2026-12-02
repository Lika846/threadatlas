/**
 * D2 on temporary databases (the real import and indexer, fake deterministic vectors): sections
 * follow turns on the visible path, the report is numbers only and the file unchanged, and the
 * review file is written only where allowed. Synthetic data only.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { importText } from "../../../tests/helpers/import";
import { conversationWithTexts, indexWith } from "../../../tests/helpers/semantic-index";
import { exportText } from "../../../tests/helpers/synthetic-export";
import { createTestDb, type TestDb } from "../../../tests/helpers/test-db";
import type { DbClient } from "../db/client";
import { dropCorrectedVectors } from "../semantic/conversation-vectors";
import { dropVectorCache } from "../semantic/search/vector-cache";
import { dropAtlasCache } from "../semantic/topics/atlas";
import { openReadOnly } from "./diagnose";
import { checkReviewPath, ReviewPathError, runSections, SectionsReport, writeReview } from "./sections-run";

const CANARY = "zqsectioncanary";
const LONG = "with enough words in it to count as a full chunk for the index";
// 24 messages: turns 1–6 on one subject, turns 7–12 on another (message ids n1…n24: id order ≠ path order).
const A = `A first subject ${CANARY} kept the same ${LONG}.`;
const B = `A second subject entirely unlike it ${LONG}.`;
const mixed = () => ({ ...conversationWithTexts("mixed", [...Array(12).fill(A), ...Array(12).fill(B)]), title: `${CANARY} mixed title` });
const others = () => ["c", "d", "e", "f"].flatMap((x) => [conversationWithTexts(`${x}-1`, [`Topic ${x} ${LONG}.`, `More ${x} ${LONG}.`]), conversationWithTexts(`${x}-2`, [`Topic ${x} ${LONG}.`, `Again ${x} ${LONG}.`])]);

let dbs: TestDb[] = [];
let readers: DbClient[] = [];
let dirs: string[] = [];
beforeEach(() => {
  dropVectorCache();
  dropCorrectedVectors();
  dropAtlasCache();
});
afterEach(async () => {
  for (const r of readers) await r.$disconnect();
  for (const t of dbs) await t.cleanup();
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  readers = [];
  dbs = [];
  dirs = [];
});
async function indexed(): Promise<{ t: TestDb; r: DbClient }> {
  const t = createTestDb();
  dbs.push(t);
  expect((await importText(exportText([mixed(), ...others()]), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
  await t.db.$disconnect();
  const r = openReadOnly(t.file);
  readers.push(r);
  return { t, r };
}
const sha = (f: string) => createHash("sha256").update(fs.readFileSync(f)).digest("hex");

describe("runSections", { timeout: 60_000 }, () => {
  it("splits where the subject changes, at a turn on the visible path; numbers only; file unchanged", async () => {
    const { t, r } = await indexed();
    const before = sha(t.file);
    const run = await runSections(r);
    const report = SectionsReport.parse(run.report);
    expect(sha(t.file)).toBe(before);
    const ci = run.cv.position.get((await r.conversation.findFirstOrThrow({ where: { sourceId: "mixed" } })).id)!;
    const own = run.sections.filter((_, s) => run.owner[s] === ci);
    expect(own.map((s) => [s.firstTurn, s.lastTurn, s.chunks])).toEqual([
      [0, 5, 12],
      [6, 11, 12],
    ]);
    expect(run.layouts[ci]!.turnPath[6]).toEqual([13, 14]); // turn 7 = messages 13–14 on the path
    expect(report.conversations).toBe(9);
    expect(report.sections.total).toBe(10);
    expect(Object.values(report.byLength).reduce((a, b) => a + b.conversations, 0)).toBe(9);
    expect(JSON.stringify(report)).not.toContain(CANARY);
    expect(() => SectionsReport.parse({ ...report, note: "x" })).toThrow();
  });
});

describe("review file", { timeout: 60_000 }, () => {
  const outside = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "threadatlas-d2-review-"));
    dirs.push(d);
    return d;
  };

  it("allowed only as a new file, by absolute path, outside the repository", () => {
    const d = outside();
    expect(checkReviewPath(path.join(d, "review.txt"), process.cwd())).toBe(path.join(fs.realpathSync(d), "review.txt"));
    expect(() => checkReviewPath("review.txt", process.cwd())).toThrow(ReviewPathError);
    expect(() => checkReviewPath(path.join(process.cwd(), "review.txt"), process.cwd())).toThrow(/outside the repository/);
    expect(() => checkReviewPath(path.join(process.cwd(), "docs", "review.txt"), process.cwd())).toThrow(/outside the repository/);
    expect(() => checkReviewPath(path.join(d, "missing", "review.txt"), process.cwd())).toThrow(/doesn't exist/);
    fs.writeFileSync(path.join(d, "taken.txt"), "");
    expect(() => checkReviewPath(path.join(d, "taken.txt"), process.cwd())).toThrow(/already exists/);
  });

  it("holds titles, ranges and excerpts; private file mode; never overwrites", async () => {
    const { r } = await indexed();
    const run = await runSections(r);
    const file = checkReviewPath(path.join(outside(), "review.txt"), process.cwd());
    expect(await writeReview(r, run, file, 5)).toBeGreaterThan(0);
    const text = fs.readFileSync(file, "utf8");
    expect(text).toContain(`${CANARY} mixed title`);
    expect(text).toMatch(/Section 2: messages 13–24 \(turns 7–12, 12 chunks\)/);
    expect(text).toContain("Excerpt: \"A second subject");
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    await expect(writeReview(r, run, file, 5)).rejects.toThrow(/EEXIST/);
  });
});
