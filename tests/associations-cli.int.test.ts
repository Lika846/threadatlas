/**
 * `npm run diagnose:associations` as a process, on temporary databases only: JSON on stdout, nothing
 * from the archive or the file system in the output, fixed codes on failure. Synthetic data only.
 */
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { AssociationsReport } from "../src/lib/diagnostics/associations-run";
import { importText } from "./helpers/import";
import { conversationWithTexts, indexWith } from "./helpers/semantic-index";
import { exportText } from "./helpers/synthetic-export";
import { createTestDb, testEnv, type TestDb } from "./helpers/test-db";

const CANARY = "zqassociationsclicanary";
const LONG = "with enough words in it to count as a full chunk for the index";
let dbs: TestDb[] = [];
afterEach(async () => {
  for (const t of dbs) await t.cleanup();
  dbs = [];
});
const run = (file: string, ...args: string[]) =>
  spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/associations.ts", ...args], { cwd: process.cwd(), env: { ...process.env, ...testEnv(file) }, encoding: "utf8", timeout: 60_000 });

it("prints numbers only, and fails with fixed codes", { timeout: 90_000 }, async () => {
  const t = createTestDb();
  dbs.push(t);
  const list = ["a", "b", "c"].map((x) => ({ ...conversationWithTexts(`${CANARY}-${x}`, [`Question ${CANARY} ${x} ${LONG}.`, `Answer ${x} ${LONG}.`]), title: `${CANARY} ${x}` }));
  expect((await importText(exportText(list), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");

  const r = run(t.file, "--min-depth", "0.1");
  expect(r.status).toBe(0);
  expect(r.stderr).toBe("");
  expect(AssociationsReport.parse(JSON.parse(r.stdout)).conversations).toBe(3);
  for (const s of [CANARY, t.file, path.dirname(t.file), os.homedir(), os.userInfo().username]) expect(r.stdout).not.toContain(s);

  const missing = path.join(os.tmpdir(), `threadatlas-d3c-missing-${process.pid}.db`);
  const m = run(missing);
  expect(m.status).toBe(1);
  expect(m.stderr).toMatch(/^diagnose:associations failed: DB_MISSING\./);
  expect(m.stderr).not.toContain(missing);
  expect(run(missing, "--review", "x").status).toBe(64); // no review option
});
