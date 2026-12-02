/**
 * `npm run diagnose:sections` as a process, on temporary databases only: JSON on stdout and
 * nothing private on stdout or stderr, even when a review file is written; a review path inside
 * the repository is refused before any work. Synthetic data only.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { SectionsReport } from "../src/lib/diagnostics/sections-run";
import { importText } from "./helpers/import";
import { conversationWithTexts, indexWith } from "./helpers/semantic-index";
import { exportText } from "./helpers/synthetic-export";
import { createTestDb, testEnv, type TestDb } from "./helpers/test-db";

const CANARY = "zqsectionclicanary";
const LONG = "with enough words in it to count as a full chunk for the index";
let dbs: TestDb[] = [];
let dirs: string[] = [];
afterEach(async () => {
  for (const t of dbs) await t.cleanup();
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  dbs = [];
  dirs = [];
});
const run = (file: string, ...args: string[]) =>
  spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/sections.ts", ...args], { cwd: process.cwd(), env: { ...process.env, ...testEnv(file) }, encoding: "utf8", timeout: 60_000 });

it("prints numbers only; the review file gets the private text, the output never does", { timeout: 90_000 }, async () => {
  const t = createTestDb();
  dbs.push(t);
  const a = `First ${CANARY} subject ${LONG}.`;
  const b = `Second subject unlike it ${LONG}.`;
  const list = [
    { ...conversationWithTexts("mixed", [...Array(12).fill(a), ...Array(12).fill(b)]), title: `${CANARY} title` },
    ...["c", "d"].map((x) => ({ ...conversationWithTexts(`${CANARY}-${x}`, [`Topic ${x} ${LONG}.`, `More ${x} ${LONG}.`]), title: `${CANARY} ${x}` })),
  ];
  expect((await importText(exportText(list), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "threadatlas-d2-cli-"));
  dirs.push(dir);
  const review = path.join(dir, "review.txt");

  const r = run(t.file, "--review", review, "--review-size", "3", "--min-depth", "0.1");
  expect(r.status).toBe(0);
  expect(SectionsReport.parse(JSON.parse(r.stdout)).conversations).toBe(3);
  expect(r.stderr).toMatch(/^Review file written: \d+ conversations\./);
  for (const s of [CANARY, review, dir, t.file, os.homedir(), os.userInfo().username]) {
    expect(r.stdout).not.toContain(s);
    expect(r.stderr).not.toContain(s);
  }
  expect(fs.readFileSync(review, "utf8")).toContain(`${CANARY} title`);
});

it("refuses a review file inside the repository, and bad options, before reading anything", { timeout: 30_000 }, () => {
  const missing = path.join(os.tmpdir(), `threadatlas-d2-missing-${process.pid}.db`);
  const inside = path.join(process.cwd(), "d2-review.txt");
  const r = run(missing, "--review", inside);
  expect(r.status).toBe(1);
  expect(r.stderr).toMatch(/^diagnose:sections failed: REVIEW_PATH\. The review file must be outside the repository\./);
  expect(r.stderr).not.toContain(inside);
  expect(fs.existsSync(inside)).toBe(false);
  expect(run(missing, "--min-depth", "abc").status).toBe(64);
  expect(run(missing, "--verbose").status).toBe(64);
  expect(run(missing).stderr).toMatch(/^diagnose:sections failed: DB_MISSING\./);
});
