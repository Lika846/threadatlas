import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";
import { assertDatabaseIsolation, toDatabaseUrl } from "../src/lib/db/path";
import { attachPrivacyGuards } from "./support/guards";

/**
 * G1f browser measurement (opt-in): the global landscape on a production server, on a temporary
 * copy of a kept synthetic archive (`landscape-archive.bench.model.test.ts`). Numbers only in the
 * report (no titles, ids or text); screenshots only of synthetic archives, only when asked.
 *
 *   npm run build && THREADATLAS_LANDSCAPE_BENCH=1000 \
 *     THREADATLAS_BENCH_REPORT=<absolute file.jsonl> [THREADATLAS_LANDSCAPE_SHOTS=<absolute dir>] \
 *     npx playwright test --project landscape-bench
 *
 * Measures: the cold preparation as the page sees it, a warm page load (fetch, model, Sigma's
 * start), frame times while panning and zooming with the mouse, the redraw after a selection, a
 * hover and a theme filter, search suggestions, the first evidence, and the page's JavaScript heap.
 * Runs its own server (port 3109) and browser with GPU flags; the WebGL renderer is reported,
 * since a software renderer and a GPU can differ widely.
 */

const ROOT = process.cwd();
const PORT = 3109;
const BASE = `http://127.0.0.1:${PORT}`;
const NEXT_BIN = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
const SIZE = Number(process.env.THREADATLAS_LANDSCAPE_BENCH ?? "");
const REPORT = process.env.THREADATLAS_BENCH_REPORT ?? "";
const SHOTS = process.env.THREADATLAS_LANDSCAPE_SHOTS ?? "";
const RUN = Number.isInteger(SIZE) && SIZE > 0 && path.isAbsolute(REPORT);
const KEEP = path.join(os.tmpdir(), "threadatlas-bench-keep");

test.describe.configure({ mode: "serial" });
test.setTimeout(30 * 60_000);
test.skip(!RUN, "opt-in: THREADATLAS_LANDSCAPE_BENCH=<size> and an absolute THREADATLAS_BENCH_REPORT");

let dir = "";
let server: ChildProcess | null = null;
let browser: Browser | null = null;

async function startServer(db: string): Promise<ChildProcess> {
  const env: NodeJS.ProcessEnv = { ...process.env, NEXT_TELEMETRY_DISABLED: "1", THREADATLAS_TEST: "1", DATABASE_URL: toDatabaseUrl(db) };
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
  const kept = path.join(KEEP, `landscape-${SIZE}.db`);
  if (!fs.existsSync(`${kept}.done`)) throw new Error(`landscape-${SIZE}.db is not built: run landscape-archive.bench.model.test.ts first`);
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "threadatlas-landscape-bench-"));
  const db = path.join(dir, "landscape.db");
  assertDatabaseIsolation({ env: { THREADATLAS_TEST: "1" }, root: ROOT, dbPath: db });
  fs.copyFileSync(kept, db);
  execFileSync("npm", ["run", "db:deploy"], { cwd: ROOT, env: { ...process.env, THREADATLAS_TEST: "1", DATABASE_URL: toDatabaseUrl(db) }, stdio: "ignore" });
  server = await startServer(db);
  browser = await launchWithWebgl();
});

/** Hardware WebGL if this machine's Chromium offers it headless (Metal), else the software renderer. */
async function launchWithWebgl(): Promise<Browser> {
  const attempts = [
    { channel: "chromium", args: ["--enable-gpu", "--use-angle=metal", "--ignore-gpu-blocklist"] },
    { args: ["--enable-unsafe-swiftshader"] },
  ];
  for (const options of attempts) {
    const b = await chromium.launch(options).catch(() => null);
    if (!b) continue;
    const page = await b.newPage();
    const ok = await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"));
    await page.close();
    if (ok) return b;
    await b.close();
  }
  throw new Error("no WebGL in any Chromium configuration");
}

test.afterAll(async () => {
  await browser?.close();
  if (server?.pid) {
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {
      /* already gone */
    }
  }
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

const round = (x: number) => Math.round(x * 10) / 10;
const stats = (xs: number[]) => {
  if (xs.length === 0) return { n: 0 };
  const s = [...xs].sort((a, b) => a - b);
  return { n: s.length, p50: round(s[Math.floor(s.length / 2)]!), p95: round(s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]!), max: round(s[s.length - 1]!) };
};
const measures = (p: Page, name: string) => p.evaluate((n) => performance.getEntriesByName(n, "measure").map((e) => e.duration), name);
const clearMeasures = (p: Page) => p.evaluate(() => performance.clearMeasures());
const canvas = (p: Page) => p.getByTestId("landscape-canvas");
/** The drawing is ready; fails at once on the page's fallback states (no WebGL, failure). */
async function ready(p: Page, timeout = 10 * 60_000): Promise<void> {
  const done = canvas(p).and(p.locator('[data-ready="true"]'));
  const stop = p.getByTestId("landscape-no-webgl").or(p.getByTestId("landscape-drawing-failed")).or(p.getByTestId("landscape-failed")).or(p.getByTestId("landscape-too-large"));
  await expect(done.or(stop)).toBeVisible({ timeout });
  await expect(stop, "the landscape fell back").toHaveCount(0);
}

/** Frame intervals (ms) while `action` runs. */
async function frames(p: Page, action: () => Promise<void>): Promise<number[]> {
  await p.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __stop: boolean };
    w.__frames = [];
    w.__stop = false;
    let last = performance.now();
    const tick = (now: number) => {
      w.__frames.push(now - last);
      last = now;
      if (!w.__stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await action();
  return p.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __stop: boolean };
    w.__stop = true;
    return w.__frames.slice(1);
  });
}

test(`landscape at ${SIZE} conversations`, async () => {
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, baseURL: BASE });
  const p = await context.newPage();
  try {
    await measure(p);
  } catch (e) {
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `landscape-${SIZE}-failure.png`) }).catch(() => undefined);
    throw e;
  } finally {
    await context.close();
  }
});

async function measure(p: Page): Promise<void> {
  // The full Chromium asks for /favicon.ico, which this app has none of (a 404 logged as an error).
  const guards = attachPrivacyGuards(p, BASE, { allowConsoleErrors: [/status of 404/] });
  const report: Record<string, unknown> = { archive: `landscape-${SIZE}`, node: process.version, platform: `${process.platform} ${process.arch}`, viewport: "1440x900" };

  // Themes: the map's preparation first (as after indexing), so the landscape has its colours.
  let t = Date.now();
  await p.goto("/map");
  await expect(p.getByTestId("atlas-outline")).toBeVisible({ timeout: 15 * 60_000 });
  report.mapPreparedSeconds = round((Date.now() - t) / 1000);

  // Cold: the first visit prepares the graph (the related worker's index load, then the graph worker).
  t = Date.now();
  await p.goto("/graph");
  await ready(p);
  report.coldReadySeconds = round((Date.now() - t) / 1000);
  // Only the kind of renderer is recorded, never the GPU's model (it identifies the machine).
  report.webgl = await p.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2") as WebGL2RenderingContext | null;
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    if (!gl) return "none";
    if (!ext) return "webgl2 (renderer hidden)";
    return /swiftshader|llvmpipe|software/i.test(String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))) ? "software" : "hardware";
  });

  // Warm: reload; the overview is kept on the server.
  const loads: Record<string, number[]> = { totalMs: [], fetchMs: [], modelMs: [], sigmaMs: [] };
  let payload = 0;
  for (let k = 0; k < 3; k++) {
    const response = p.waitForResponse((r) => r.url().endsWith("/api/graph"));
    t = Date.now();
    await p.goto("/graph");
    payload = (await (await response).body()).length;
    await ready(p);
    loads.totalMs!.push(Date.now() - t);
    loads.fetchMs!.push(...(await measures(p, "landscape:fetch")));
    loads.modelMs!.push(...(await measures(p, "landscape:build-model")));
    loads.sigmaMs!.push(...(await measures(p, "landscape:sigma-init")));
  }
  report.warmLoad = Object.fromEntries(Object.entries(loads).map(([k, v]) => [k, stats(v)]));
  report.payloadMB = round(payload / (1024 * 1024));
  const overview = await p.evaluate(async () => {
    const o = (await (await fetch("/api/graph")).json()) as { conversations: { count: number }; edges: { count: number }; themes: { status: string; list: unknown[] }; layout: { method: string } };
    return { conversations: o.conversations.count, edges: o.edges.count, themes: o.themes.list.length, themeStatus: o.themes.status, layout: o.layout.method };
  });
  report.overview = overview;
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `landscape-${SIZE}-overview.png`) });

  const box = (await canvas(p).boundingBox())!;
  const cx = box.x + box.width * 0.4;
  const cy = box.y + box.height / 2;

  // Pan and zoom with the mouse.
  await clearMeasures(p);
  const panZoom = await frames(p, async () => {
    for (let k = 0; k < 12; k++) {
      await p.mouse.move(cx, cy);
      await p.mouse.wheel(0, k % 2 ? 240 : -300);
      await p.waitForTimeout(120);
    }
    await p.mouse.move(cx, cy);
    await p.mouse.down();
    for (let k = 0; k < 40; k++) await p.mouse.move(cx + Math.sin(k / 6) * 220, cy + Math.cos(k / 6) * 140, { steps: 2 });
    await p.mouse.up();
  });
  report.panZoomFrameMs = stats(panZoom);
  await p.getByTestId("landscape-fit").click();
  await p.waitForTimeout(400);

  // Search, select (the camera moves to it), then hover and filter.
  const search = p.getByTestId("landscape-search");
  const suggest: number[] = [];
  for (const q of ["sourdough", "espresso", "kyoto"]) {
    await search.fill("");
    t = Date.now();
    await search.fill(q);
    await expect(p.getByRole("option").first()).toBeVisible();
    suggest.push(Date.now() - t);
  }
  report.searchSuggestMs = stats(suggest);
  await clearMeasures(p);
  const selectMs: number[] = [];
  for (const q of ["sourdough", "marathon", "espresso", "lisbon", "guitar"]) {
    await search.fill(q);
    await expect(p.getByRole("option").first()).toBeVisible();
    t = Date.now();
    await search.press("Enter");
    await expect(p.getByTestId("landscape-selected")).toBeVisible();
    selectMs.push(Date.now() - t);
    await p.waitForTimeout(600);
  }
  report.selectToPanelMs = stats(selectMs);
  report.updateAfterSelectMs = stats(await measures(p, "landscape:update"));

  if (SHOTS) {
    await p.screenshot({ path: path.join(SHOTS, `landscape-${SIZE}-zoomed-selected.png`) });
    await p.getByRole("button", { name: "Clear the selection" }).click();
    await p.waitForTimeout(300);
    await p.mouse.move(box.x + 5, box.y + 5);
    await p.screenshot({ path: path.join(SHOTS, `landscape-${SIZE}-zoomed.png`) });
  }

  // Hover: sweep the mouse over the selected area (enter/leave redraws).
  await clearMeasures(p);
  const hover = await frames(p, async () => {
    for (let k = 0; k < 60; k++) await p.mouse.move(cx + ((k * 37) % 300) - 150, cy + ((k * 53) % 200) - 100);
  });
  report.hoverFrameMs = stats(hover);
  report.updateOnHoverMs = stats(await measures(p, "landscape:update"));

  // Evidence: the first "Why related?" of a selected conversation.
  await search.fill("sourdough");
  await search.press("Enter");
  const why = p.getByTestId("landscape-link").first().getByRole("button", { name: "Why related?" });
  if (await why.count()) {
    t = Date.now();
    await why.click();
    await expect(p.getByTestId("landscape-evidence").first().locator("blockquote, p").first()).toBeVisible();
    await expect(p.getByTestId("landscape-evidence").first().getByText("Finding the passages…")).toHaveCount(0, { timeout: 120_000 });
    report.firstEvidenceMs = Date.now() - t;
  }
  if (SHOTS) {
    await p.getByTestId("landscape-fit").click();
    await p.waitForTimeout(600);
    await p.screenshot({ path: path.join(SHOTS, `landscape-${SIZE}-overview-selected.png`) });
  }

  // A theme filter (positions unchanged; colours and labels only).
  await p.getByRole("button", { name: "Clear the selection" }).click();
  await clearMeasures(p);
  const boxes = p.getByTestId("landscape-theme-filter").getByRole("checkbox");
  if (await boxes.count()) {
    await boxes.nth(1).check();
    await boxes.nth(3).check();
    report.updateOnFilterMs = stats(await measures(p, "landscape:update"));
    // Region names fade out over 200 ms.
    if (SHOTS) await p.waitForTimeout(400).then(() => p.screenshot({ path: path.join(SHOTS, `landscape-${SIZE}-filtered.png`) }));
    await p.getByRole("button", { name: "Show all themes" }).click();
  }

  // The page's JavaScript heap (Chromium only).
  report.jsHeapMB = await p.evaluate(() => {
    const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    return m ? Math.round(m.usedJSHeapSize / (1024 * 1024)) : null;
  });

  if (SHOTS) {
    await p.emulateMedia({ colorScheme: "dark" });
    await p.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(SHOTS, `landscape-${SIZE}-overview-dark.png`) });
  }
  await guards.assertClean();
  fs.appendFileSync(REPORT, `${JSON.stringify(report)}\n`);
}
