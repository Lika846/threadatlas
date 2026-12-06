import { expect, test, type Page } from "@playwright/test";
import { exportText, syntheticConversation } from "../tests/helpers/synthetic-export";
import { E2E_DB, importViaRoute, internalId } from "./support/data";
import { attachPrivacyGuards } from "./support/guards";
import { query } from "./support/semantic";

/**
 * The global semantic landscape (G1f), on the shared production server after the knowledge graph
 * project: its chain (graph-chain-0 shares two messages with graph-chain-1, graph-chain-1 two
 * others with graph-chain-2) is indexed and the map prepared. Synthetic data only.
 */

test.describe.configure({ mode: "serial", timeout: 180_000 });

const id = (sourceId: string) => internalId(sourceId);
const canvas = (p: Page) => p.getByTestId("landscape-canvas");
const ready = (p: Page) => expect(canvas(p)).toHaveAttribute("data-ready", "true", { timeout: 120_000 });
const panel = (p: Page) => p.getByTestId("landscape-panel");
const selected = (p: Page) => p.getByTestId("landscape-selected");
/** Titles never reach a URL: only conversation ids. */
const noTitle = (url: string) => expect(decodeURIComponent(url)).not.toMatch(/Zqgraph|kettle|lantern/i);
async function find(p: Page, text: string) {
  const search = p.getByTestId("landscape-search");
  await search.fill(text);
  await expect(p.getByRole("listbox", { name: "Matching conversations" }).getByRole("option").first()).toBeVisible();
  await search.press("Enter");
}

test("the Graph item opens the landscape; find a conversation, its measured links with provenance, the evidence on request, the message behind it", async ({ page: p, baseURL }) => {
  const guards = attachPrivacyGuards(p, baseURL);
  await p.goto("/");
  const nav = p.getByRole("navigation", { name: "Main" });
  const items = await nav.getByRole("link").allTextContents();
  expect(items.indexOf("Graph")).toBe(items.indexOf("Mind map") + 1);
  expect(items.indexOf("Import")).toBe(items.indexOf("Graph") + 1);
  await nav.getByRole("link", { name: "Graph" }).click();
  await expect(p).toHaveURL(/\/graph$/);
  await expect(p).toHaveTitle("Landscape · ThreadAtlas");
  await expect(nav.getByRole("link", { name: "Graph" })).toHaveAttribute("aria-current", "page");
  await ready(p);
  await expect(p.getByTestId("landscape-overview-panel")).toContainText(/[\d,]+ conversations, [\d,]+ links/);
  await expect(p.getByTestId("landscape-overview-panel")).toContainText("not a stated relationship");

  // Find by title: selected, the URL carries its id only.
  await find(p, "zqgraph kettle and");
  await expect(selected(p).getByRole("heading", { level: 2 })).toHaveText("Zqgraph kettle and lantern");
  await expect(p).toHaveURL(new RegExp(`/graph\\?conversation=${id("graph-chain-1")}$`));
  noTitle(p.url());
  await expect(p.getByTestId("landscape-announce")).toContainText("Selected Zqgraph kettle and lantern");
  const links = p.getByTestId("landscape-link");
  await expect(links).toHaveCount(await links.count());
  const toZero = links.filter({ hasText: "Zqgraph kettle descaling" });
  const toTwo = links.filter({ hasText: "Zqgraph lantern wicks" });
  await expect(toZero).toHaveCount(1);
  await expect(toTwo).toHaveCount(1);
  await expect(toZero.getByTestId("landscape-provenance")).toHaveText(/related list|each lists the other/);
  await expect(toZero).toContainText(/0\.\d\d/);
  // Themes: the map was prepared by the graph project.
  await expect(selected(p).getByTestId("landscape-themes")).toContainText("Mainly about");
  await expect(selected(p)).toContainText("not a stated, causal or dependent relationship");

  // Evidence only on request: no evidence request until "Why related?".
  const evidence: string[] = [];
  p.on("request", (r) => {
    if (r.url().includes("/api/graph/evidence")) evidence.push(r.url());
  });
  expect(evidence).toEqual([]);
  // Found by what it controls; its name stays "Why related?" and aria-expanded carries the state.
  const why = toZero.locator('button[aria-controls^="why-"]');
  await expect(why).toHaveText("Why related?");
  await why.focus();
  await p.keyboard.press("Enter");
  await expect(why).toHaveAttribute("aria-expanded", "true");
  const box = toZero.getByTestId("landscape-evidence");
  await expect(box.locator("blockquote")).toHaveCount(2);
  await expect(box.locator("blockquote").first()).toContainText("kettle");
  expect(evidence).toHaveLength(1);
  const message = box.getByRole("link", { name: /^message \d+$/ }).nth(1);
  const href = (await message.getAttribute("href"))!;
  expect(href).toMatch(new RegExp(`^/conversations/${id("graph-chain-0")}(\\?page=\\d+)?#m-\\d+$`));
  await message.click();
  await expect(p).toHaveURL(new URL(href, baseURL).href);
  await expect(p.locator("article[data-linked]")).toHaveCount(1);
  await guards.assertClean();
});

test("across: a linked conversation, the focus mode and back, the map, the reader", async ({ page: p, baseURL }) => {
  const guards = attachPrivacyGuards(p, baseURL);
  // From the reader.
  await p.goto(`/conversations/${id("graph-chain-0")}`);
  await p.getByTestId("related-explore").getByRole("link", { name: "Show in the landscape" }).click();
  await expect(p).toHaveURL(new RegExp(`/graph\\?conversation=${id("graph-chain-0")}$`));
  await ready(p);
  await expect(selected(p).getByRole("heading", { level: 2 })).toHaveText("Zqgraph kettle descaling");
  // Select a linked conversation from the panel (the camera moves; nothing else does).
  await p.getByTestId("landscape-link").filter({ hasText: "Zqgraph kettle and lantern" }).getByRole("button", { name: "Select Zqgraph kettle and lantern" }).click();
  await expect(selected(p).getByRole("heading", { level: 2 })).toHaveText("Zqgraph kettle and lantern");
  await expect(p).toHaveURL(new RegExp(`conversation=${id("graph-chain-1")}`));
  // The focus mode (the ego graph) and back.
  await selected(p).getByTestId("landscape-focus-mode").click();
  await expect(p).toHaveURL(new RegExp(`/graph\\?focus=${id("graph-chain-1")}$`));
  await expect(p.getByRole("heading", { level: 1, name: "Connections" })).toBeVisible();
  await p.getByTestId("graph-landscape-link").click();
  await expect(p).toHaveURL(new RegExp(`/graph\\?conversation=${id("graph-chain-1")}$`));
  await ready(p);
  await expect(selected(p).getByRole("heading", { level: 2 })).toHaveText("Zqgraph kettle and lantern");
  // To the map and back.
  await selected(p).getByRole("link", { name: "Show on the mind map" }).click();
  await expect(p).toHaveURL(new RegExp(`/map\\?conversation=${id("graph-chain-1")}`));
  await p.getByRole("link", { name: "Show in the landscape: Zqgraph kettle and lantern" }).click();
  await expect(p).toHaveURL(new RegExp(`/graph\\?conversation=${id("graph-chain-1")}$`));
  await ready(p);
  // The reader.
  await selected(p).getByRole("link", { name: "Open conversation" }).click();
  await expect(p).toHaveURL(new RegExp(`/conversations/${id("graph-chain-1")}$`));
  await guards.assertClean();
});

test("keyboard: the camera keys, Escape clears; the list view as the accessible equivalent", async ({ page: p, baseURL }) => {
  const guards = attachPrivacyGuards(p, baseURL);
  await p.goto(`/graph?conversation=${id("graph-chain-2")}`);
  await ready(p);
  await canvas(p).focus();
  for (const key of ["ArrowLeft", "ArrowUp", "+", "-", "0"]) await p.keyboard.press(key);
  await p.keyboard.press("Escape");
  await expect(selected(p)).toHaveCount(0);
  await expect(p).toHaveURL(/\/graph$/);
  await expect(p.getByTestId("landscape-announce")).toHaveText("Selection cleared.");
  // The panel can be hidden and shown.
  const toggle = p.getByTestId("landscape-panel-toggle");
  await toggle.click();
  await expect(panel(p)).toBeHidden();
  await toggle.click();
  await expect(panel(p)).toBeVisible();

  // The list: every conversation reachable, a page at a time; the search filters it.
  await p.getByTestId("landscape-list-toggle").click();
  await expect(p).toHaveURL(/view=list/);
  const list = p.getByTestId("landscape-list");
  await expect(list).toBeVisible();
  const total = ((await (await p.request.get("/api/graph")).json()) as { conversations: { count: number } }).conversations.count;
  expect(await list.getByTestId("landscape-list-row").count()).toBe(Math.min(50, total));
  await p.getByTestId("landscape-search").fill("zqgraph lantern");
  await expect(list.getByTestId("landscape-list-row")).toHaveCount(2);
  await expect(p.getByTestId("landscape-list-count")).toContainText("2 of");
  const row = list.getByTestId("landscape-list-row").filter({ hasText: "Zqgraph lantern wicks" });
  await row.getByRole("button", { name: "Show in the landscape: Zqgraph lantern wicks" }).click();
  await expect(p).toHaveURL(new RegExp(`/graph\\?conversation=${id("graph-chain-2")}$`));
  await ready(p);
  await expect(selected(p).getByRole("heading", { level: 2 })).toHaveText("Zqgraph lantern wicks");
  await guards.assertClean();
});

test("themes: colour switch and filter change only the styling; reduced motion and dark mode", async ({ page: p, baseURL }) => {
  const guards = attachPrivacyGuards(p, baseURL);
  await p.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await p.goto("/graph");
  await ready(p);
  const before = await (await p.request.get("/api/graph")).json();
  const filter = p.getByTestId("landscape-theme-filter").getByRole("checkbox");
  await expect(filter.first()).toBeVisible();
  await filter.first().check();
  await expect(p.getByRole("button", { name: "Show all themes" })).toBeVisible();
  await p.getByTestId("landscape-colour-toggle").uncheck();
  await p.getByTestId("landscape-colour-toggle").check();
  await p.getByRole("button", { name: "Show all themes" }).click();
  await expect(filter.first()).not.toBeChecked();
  await find(p, "zqgraph lantern wicks");
  await expect(selected(p)).toBeVisible();
  // The prepared positions are what the server sent, unchanged by any of this.
  const after = await (await p.request.get("/api/graph")).json();
  expect(after.conversations.x).toEqual(before.conversations.x);
  expect(after.conversations.y).toEqual(before.conversations.y);
  await guards.assertClean();
});

test("without WebGL: a note and the list, with the same selection and links", async ({ page: p, baseURL }) => {
  const guards = attachPrivacyGuards(p, baseURL);
  await p.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (/webgl/i.test(type)) return null;
      return (original as (...a: unknown[]) => RenderingContext | null).call(this, type, ...rest);
    } as typeof original;
  });
  await p.goto(`/graph?conversation=${id("graph-chain-1")}`);
  await expect(p.getByTestId("landscape-no-webgl")).toBeVisible({ timeout: 120_000 });
  await expect(canvas(p)).toHaveCount(0);
  await expect(p.getByTestId("landscape-list")).toBeVisible();
  await expect(p.getByRole("button", { name: "Landscape", exact: true })).toBeDisabled();
  await expect(selected(p).getByRole("heading", { level: 2 })).toHaveText("Zqgraph kettle and lantern");
  await expect(p.getByTestId("landscape-link")).not.toHaveCount(0);
  await guards.assertClean();
});

test("phones: the landscape, then the panel below it; nothing overflows", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await context.newPage();
  const guards = attachPrivacyGuards(p, baseURL);
  await p.goto(`${baseURL}/graph?conversation=${id("graph-chain-0")}`);
  await ready(p);
  const c = (await canvas(p).boundingBox())!;
  const s = (await panel(p).boundingBox())!;
  expect(s.y).toBeGreaterThanOrEqual(c.y + c.height - 1);
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(selected(p).getByRole("heading", { level: 2 })).toHaveText("Zqgraph kettle descaling");
  await guards.assertClean();
  await context.close();
});

test("an index change while the landscape is open: it says so and reloads into the new state", async ({ page: p, baseURL, browser }) => {
  const guards = attachPrivacyGuards(p, baseURL);
  await p.goto("/graph");
  await ready(p);
  // Elsewhere: a new conversation is imported and indexed.
  const LONG = "with enough words in it to count as a full passage for the semantic index";
  const fresh = syntheticConversation({ id: "landscape-fresh", title: "Zqland freshly indexed", messages: 2 });
  (fresh.mapping as Record<string, { message: { content: { parts: string[] } } | null }>)["n1"]!.message!.content.parts = [`Zqland a brand new subject ${LONG}.`];
  (fresh.mapping as Record<string, { message: { content: { parts: string[] } } | null }>)["n2"]!.message!.content.parts = [`Zqland another new message ${LONG}.`];
  expect((await importViaRoute(baseURL!, exportText([fresh]))).ok).toBe(true);
  const other = await browser.newPage();
  await other.goto(`${baseURL}/import`);
  const start = other.getByRole("button", { name: /^(Start|Resume) indexing$/ });
  if (await start.isEnabled()) await start.click();
  const n = query<{ n: number }>(E2E_DB, `SELECT COUNT(*) AS n FROM "Conversation"`)[0]!.n;
  await expect(other.getByTestId("semantic-status")).toHaveText(`All ${n.toLocaleString("en-US")} conversations are indexed.`, { timeout: 120_000 });
  await other.close();
  // Here: the next answer from the server is from another state.
  await find(p, "zqgraph kettle descaling");
  await expect(p.getByTestId("landscape-stale")).toBeVisible({ timeout: 30_000 });
  await p.getByTestId("landscape-stale").getByRole("button", { name: "Reload the landscape" }).click();
  await ready(p);
  await expect(p.getByTestId("landscape-stale")).toHaveCount(0);
  await find(p, "zqland freshly");
  await expect(selected(p).getByRole("heading", { level: 2 })).toHaveText("Zqland freshly indexed");
  expect(id("landscape-fresh")).toBeTruthy();
  await guards.assertClean();
});
