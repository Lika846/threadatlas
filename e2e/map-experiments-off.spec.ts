import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { assertDatabaseIsolation, toDatabaseUrl } from "../src/lib/db/path";
import { BASE_TIME, exportText } from "../tests/helpers/synthetic-export";
import { importViaRoute } from "./support/data";
import { attachPrivacyGuards } from "./support/guards";
import { createFakeModelDir, fakeInferenceEnv } from "./support/semantic";

/**
 * The map with map experiments **disabled**, as in normal production (D4.1d.1, D4.1e): on a
 * production server started by this spec without `THREADATLAS_MAP_EXPERIMENTS` (port 3103, its
 * own temporary database, the fake inference child). The shared server runs with experiments
 * enabled, so this is the only end-to-end check of the default behaviour:
 * - the section map is the default and whole conversations the alternative, each kept in links;
 * - no configuration or naming switch, on either map, and nothing called experimental;
 * - `config=` and `naming=` in a URL are ignored: the same names and groups as without them
 *   (configuration C, the improved names), and no map link carries them.
 * - the knowledge graph (G1) is reachable by clicking through, from a conversation and from the map.
 * Synthetic data only.
 */

const ROOT = process.cwd();
const PORT = 3103;
const BASE = `http://127.0.0.1:${PORT}`;
const NEXT_BIN = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");

test.describe.configure({ mode: "serial" });
test.setTimeout(180_000);

let dir: string;
let db: string;
let server: ChildProcess | null = null;

/** A linear export conversation, user and assistant alternating (as `tests/helpers/semantic-index.ts`, which Playwright can't load). */
function conversationWithTexts(id: string, texts: readonly string[], updateTime: number): Record<string, unknown> {
  const mapping: Record<string, unknown> = { root: { id: "root", parent: null, children: texts.length > 0 ? ["n1"] : [], message: null } };
  texts.forEach((text, i) => {
    const k = i + 1;
    mapping[`n${k}`] = { id: `n${k}`, parent: k === 1 ? "root" : `n${k - 1}`, children: k < texts.length ? [`n${k + 1}`] : [], message: { id: `m${k}`, author: { role: k % 2 ? "user" : "assistant" }, create_time: BASE_TIME + k, content: { content_type: "text", parts: [text] }, status: "finished_successfully" } };
  });
  return { conversation_id: id, title: `Synthetic ${id}`, create_time: BASE_TIME, update_time: updateTime, current_node: texts.length ? `n${texts.length}` : "root", mapping };
}

const LONG = "with enough words in it to count as a full chunk for the index";
const subject = (name: string, turns: number) => Array.from({ length: turns }, () => [`The ${name} question ${LONG}.`, `The ${name} answer ${LONG}.`]).flat();
const family = (name: string, members: number, offset: number) =>
  Array.from({ length: members }, (_, i) => ({ ...conversationWithTexts(`${name}-${i}`, [`Opening of ${name}-${i} ${LONG}.`, ...subject(name, 6).slice(1)], BASE_TIME + offset + i), title: `${name} conversation ${i}` }));
const archive = () => [...family("alpha", 4, 0), ...family("beta", 4, 10), ...family("gamma", 3, 20), { ...conversationWithTexts("mixed", [...subject("alpha", 7), ...subject("beta", 5)], BASE_TIME + 50), title: "Mixed conversation" }];

async function startServer(): Promise<ChildProcess> {
  const env: NodeJS.ProcessEnv = { ...process.env, NEXT_TELEMETRY_DISABLED: "1", THREADATLAS_TEST: "1", DATABASE_URL: toDatabaseUrl(db), ...fakeInferenceEnv(path.join(dir, "model"), {}) };
  delete env.THREADATLAS_MAP_EXPERIMENTS;
  const proc = spawn(process.execPath, [NEXT_BIN, "start", "--hostname", "127.0.0.1", "--port", String(PORT)], { cwd: ROOT, env, stdio: "ignore", detached: true });
  const deadline = Date.now() + 60_000;
  for (;;) {
    if (proc.exitCode !== null) throw new Error("the server exited before it was ready");
    try {
      if ((await fetch(`${BASE}/`, { signal: AbortSignal.timeout(5_000) })).ok) return proc;
    } catch {
      /* not up yet */
    }
    if (Date.now() > deadline) throw new Error("the server did not start");
    await new Promise((r) => setTimeout(r, 250));
  }
}

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "threadatlas-map-off-"));
  db = path.join(dir, "map-off.db");
  assertDatabaseIsolation({ env: { THREADATLAS_TEST: "1" }, root: ROOT, dbPath: db });
  execFileSync("npm", ["run", "db:deploy"], { cwd: ROOT, env: { ...process.env, THREADATLAS_TEST: "1", DATABASE_URL: toDatabaseUrl(db) }, stdio: "ignore" });
  createFakeModelDir(path.join(dir, "model"));
  server = await startServer();
  expect((await importViaRoute(BASE, exportText(archive()))).ok).toBe(true);
});

test.afterAll(() => {
  if (server?.pid) {
    try {
      process.kill(-server.pid, "SIGKILL");
    } catch {
      /* gone */
    }
  }
  const tmp = fs.realpathSync(os.tmpdir());
  if (dir && path.dirname(fs.realpathSync(dir)) === tmp && path.basename(dir).startsWith("threadatlas-map-off-")) fs.rmSync(dir, { recursive: true, force: true });
});

const outlineThemes = (page: Page) => page.getByTestId("atlas-outline").locator(":scope > ol > li > a");
const mapLinks = (page: Page) => page.locator("main a[href^='/map']").evaluateAll((as) => as.map((a) => a.getAttribute("href")!));

test("indexes the archive", async ({ page }) => {
  await page.goto(`${BASE}/import`);
  await page.getByRole("button", { name: /^(Start|Resume) indexing$/ }).click();
  await expect(page.getByTestId("semantic-status")).toHaveText(`All ${archive().length} conversations are indexed.`, { timeout: 120_000 });
});

test("production (D4.1e): sections by default, whole conversations one switch away; no evaluation switches, and their URL parameters are ignored", async ({ page }) => {
  const guards = attachPrivacyGuards(page, BASE);
  const grouping = page.getByRole("navigation", { name: "Grouping" });
  for (const method of ["sections", "conversations"] as const) {
    const plain = `${BASE}/map${method === "conversations" ? "?method=conversations" : ""}`;
    await page.goto(plain);
    await expect(outlineThemes(page).first()).toBeVisible({ timeout: 60_000 });
    await expect(grouping.getByRole("link", { name: method === "sections" ? "Sections" : "Whole conversations", exact: true })).toHaveAttribute("aria-current", "page");
    const names = await outlineThemes(page).allInnerTexts();
    const hrefs = await outlineThemes(page).evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
    expect(names.length).toBeGreaterThan(1);

    // Configuration A and the original names, asked for in the URL: ignored.
    await page.goto(`${BASE}/map?${method === "conversations" ? "method=conversations&" : ""}config=baseline&naming=original`);
    await expect(outlineThemes(page).first()).toBeVisible({ timeout: 60_000 });
    await expect(grouping).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Section map configuration" })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Theme naming" })).toHaveCount(0);
    // The same names and groups as without the parameters, and no link carries them.
    expect(await outlineThemes(page).allInnerTexts()).toEqual(names);
    expect(await outlineThemes(page).evaluateAll((as) => as.map((a) => a.getAttribute("href")!))).toEqual(hrefs);
    for (const h of await mapLinks(page)) expect(h).not.toMatch(/config=|naming=/);
    await expect(page.getByText(/experimental|evaluation/i)).toHaveCount(0);
    await expect(page.getByTestId("atlas-fallback")).toHaveCount(0);
    if (method === "sections") {
      await expect(page.getByText(/^Grouped by sections: a conversation that covers several subjects/)).toBeVisible();
      await expect(page.getByText(/configuration [ABC]:/)).toHaveCount(0);
      for (const h of hrefs) expect(h).not.toContain("method=");
    } else {
      await expect(page.getByText(/^Grouped by whole conversations: each conversation is listed under one theme/)).toBeVisible();
      for (const h of hrefs) expect(h).toContain("method=conversations");
    }
  }
  await guards.assertClean();
});

// Regression (G1d blocked): the knowledge graph must be reachable by clicking through the app on a
// server started as in normal production (experiments off), from a conversation and from the map.
test("production (G1): the knowledge graph is reachable from a conversation and from the map", async ({ page }) => {
  const guards = attachPrivacyGuards(page, BASE);
  await page.goto(`${BASE}/conversations`);
  await page.getByRole("link", { name: "alpha conversation 0", exact: true }).click();
  await expect(page).toHaveURL(/\/conversations\/[^/?#]+$/);
  const id = new URL(page.url()).pathname.split("/").pop()!; // the app's own id, not the export's
  const related = page.getByTestId("related-conversations");
  const explore = related.getByRole("link", { name: "Explore connections" });
  await expect(explore).toBeVisible({ timeout: 60_000 });
  await explore.click();
  await expect(page).toHaveURL(`${BASE}/graph?focus=${id}`);
  await expect(page.getByTestId("graph-list")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("graph-list").getByRole("link", { name: /alpha conversation [123]/ }).first()).toBeVisible();

  await page.goBack();
  await related.getByRole("link", { name: "Show on the mind map" }).click();
  await expect(page).toHaveURL(`${BASE}/map?conversation=${id}`);
  const selected = page.getByTestId("selected-conversation");
  await expect(selected).toBeVisible({ timeout: 60_000 });
  await selected.getByRole("link", { name: /^Explore connections/ }).click();
  await expect(page).toHaveURL(`${BASE}/graph?focus=${id}`);
  await expect(page.getByTestId("graph-list")).toBeVisible({ timeout: 60_000 });
  await guards.assertClean();
});
