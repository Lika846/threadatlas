/**
 * `npm run diagnose` as a process (Node type stripping, as the npm script runs it), on temporary
 * databases only: JSON report on stdout, nothing from the archive or the file system in stdout
 * or stderr, fixed codes on failure. Synthetic data only.
 */
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { DiagnosticsReport } from "../src/lib/diagnostics/diagnose";
import { importText } from "./helpers/import";
import { conversationWithTexts, indexWith } from "./helpers/semantic-index";
import { exportText } from "./helpers/synthetic-export";
import { createTestDb, testEnv, type TestDb } from "./helpers/test-db";

const CANARY = "zqclicanary";
const LONG = "with enough words in it to count as a full chunk for the index";
let dbs: TestDb[] = [];
afterEach(async () => {
  for (const t of dbs) await t.cleanup();
  dbs = [];
});

function run(file: string, ...args: string[]) {
  const env = { ...process.env, ...testEnv(file) }; // TMPDIR included: the isolation guard checks it
  return spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/diagnose.ts", ...args], { cwd: process.cwd(), env, encoding: "utf8", timeout: 60_000 });
}

it("prints the report as JSON and nothing that identifies the archive or the machine", { timeout: 90_000 }, async () => {
  const t = createTestDb();
  dbs.push(t);
  const list = ["a", "b", "c", "d"].map((x) => ({ ...conversationWithTexts(`${CANARY}-${x}`, [`Shared ${CANARY} question ${LONG}.`, `Answer ${x} ${LONG}.`]), title: `${CANARY} ${x}` }));
  expect((await importText(exportText(list), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
  const ids = (await t.db.conversation.findMany({ select: { id: true } })).map((c) => c.id);

  const r = run(t.file);
  expect(r.status).toBe(0);
  expect(r.stderr).toBe("");
  expect(DiagnosticsReport.parse(JSON.parse(r.stdout)).archive.conversations).toBe(4);
  for (const s of [CANARY, t.file, path.dirname(t.file), os.homedir(), os.userInfo().username, process.cwd(), ...ids]) {
    expect(r.stdout).not.toContain(s);
  }
});

it("fails with a fixed code and hint, never a path", () => {
  const missing = path.join(os.tmpdir(), `threadatlas-d0-missing-${process.pid}.db`);
  const r = run(missing);
  expect(r.status).toBe(1);
  expect(r.stdout).toBe("");
  expect(r.stderr).toMatch(/^diagnose failed: DB_MISSING\. No ThreadAtlas database found\./);
  expect(r.stderr).not.toContain(missing);
  expect(r.stderr).not.toContain(os.homedir());
  expect(run(missing, "--verbose").status).toBe(64);
});
