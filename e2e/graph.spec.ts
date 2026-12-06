import { expect, test, type Page } from "@playwright/test";
import { exportText, syntheticConversation } from "../tests/helpers/synthetic-export";
import { E2E_DB, importViaRoute, internalId } from "./support/data";
import { attachPrivacyGuards } from "./support/guards";
import { query } from "./support/semantic";

/**
 * The knowledge graph (G1), on the shared production server after the related-conversations
 * project. Imports and indexes its own chain: graph-chain-0 shares two messages with
 * graph-chain-1, graph-chain-1 two others with graph-chain-2, and chain-0 and chain-2 share
 * nothing, so chain-2 is found only by expanding chain-1. The fake inference child gives one
 * pseudo-random vector per chunk text. Synthetic data only.
 */

test.describe.configure({ mode: "serial", timeout: 180_000 });

type Node = { message: { content: { parts: string[] } } | null };
const LONG = "with enough words in it to count as a full passage for the semantic index";
function conversation(id: string, title: string, texts: string[]) {
  const c = syntheticConversation({ id, title, messages: texts.length });
  texts.forEach((t, i) => ((c.mapping as Record<string, Node>)[`n${i + 1}`]!.message!.content.parts = [t]));
  return c;
}
const X = [`Zqgraph first shared kettle message ${LONG}.`, `Zqgraph second shared kettle message ${LONG}.`];
const Y = [`Zqgraph first shared lantern message ${LONG}.`, `Zqgraph second shared lantern message ${LONG}.`];
const chain = [
  conversation("graph-chain-0", "Zqgraph kettle descaling", [...X, `Zqgraph chain zero on its own ${LONG}.`]),
  conversation("graph-chain-1", "Zqgraph kettle and lantern", [...X, ...Y]),
  conversation("graph-chain-2", "Zqgraph lantern wicks", [...Y, `Zqgraph chain two on its own ${LONG}.`]),
];
const id = (sourceId: string) => internalId(sourceId);
const list = (p: Page) => p.getByTestId("graph-list");
const drawing = (p: Page) => p.getByTestId("graph-drawing");
const entry = (p: Page, sourceId: string) => p.locator(`#c-${id(sourceId)}`);
const count = () => query<{ n: number }>(E2E_DB, `SELECT COUNT(*) AS n FROM "Conversation"`)[0]!.n;
/** Titles never reach a URL: only conversation ids. */
const noTitle = (url: string) => expect(decodeURIComponent(url)).not.toMatch(/Zqgraph|kettle|lantern/i);

test("from the conversation page: the graph, why each link exists, and the message behind it", async ({ page: p, baseURL }) => {
  const guards = attachPrivacyGuards(p, baseURL);
  await importViaRoute(baseURL!, exportText(chain));
  await p.goto("/import");
  const start = p.getByRole("button", { name: /^(Start|Resume) indexing$/ });
  if (await start.isEnabled()) await start.click();
  await expect(p.getByTestId("semantic-status")).toHaveText(`All ${count().toLocaleString("en-US")} conversations are indexed.`, { timeout: 120_000 });
  // Let the section map finish preparing (started by indexing), so the graph has themes.
  await p.goto("/map");
  await expect(p.getByTestId("atlas-outline")).toBeVisible({ timeout: 60_000 });

  await p.goto(`/conversations/${id("graph-chain-0")}`);
  const explore = p.getByTestId("related-explore").getByRole("link", { name: "Explore connections" });
  await explore.focus();
  await p.keyboard.press("Enter");
  await expect(p).toHaveURL(new RegExp(`/graph\\?focus=${id("graph-chain-0")}$`));
  await expect(p.getByRole("heading", { level: 1, name: "Connections" })).toBeVisible();
  await expect(entry(p, "graph-chain-0")).toContainText("Zqgraph kettle descaling");
  const neighbour = entry(p, "graph-chain-1");
  await expect(neighbour.getByTestId("graph-similarity").first()).toContainText(/Similarity score: 0\.\d\d/);
  await expect(entry(p, "graph-chain-2")).toHaveCount(0);
  await expect(p.getByText(/related to/i)).toHaveCount(0);

  // Why related?: the passages from both sides; the other side's opens its message.
  const why = neighbour.locator("details").first();
  await why.locator("summary").focus();
  await p.keyboard.press("Enter");
  await expect(why.locator("blockquote")).toHaveCount(2);
  await expect(why.locator("blockquote").first()).toContainText("kettle");
  const passage = why.getByRole("link", { name: /^message \d+$/ }).nth(1);
  const href = (await passage.getAttribute("href"))!;
  expect(href).toMatch(new RegExp(`^/conversations/${id("graph-chain-1")}(\\?page=\\d+)?#m-\\d+$`));
  await passage.click();
  await expect(p).toHaveURL(new URL(href, baseURL).href);
  await expect(p.locator("article[data-linked]")).toHaveCount(1);
  noTitle(p.url());
  await guards.assertClean();
});

test("expand a neighbour to discover more, collapse, Back and reload, make another the focus — by keyboard", async ({ page: p, baseURL }) => {
  const guards = attachPrivacyGuards(p, baseURL);
  await p.goto(`/graph?focus=${id("graph-chain-0")}`);
  const expand = entry(p, "graph-chain-1").getByRole("link", { name: "Expand: Zqgraph kettle and lantern" });
  await expand.focus();
  await p.keyboard.press("Enter");
  await expect(p).toHaveURL(new RegExp(`open=${id("graph-chain-1")}`));
  const found = entry(p, "graph-chain-2");
  await expect(found).toContainText("Zqgraph lantern wicks");
  // Nested under the conversation that led to it, and drawn.
  await expect(entry(p, "graph-chain-1").locator(`#c-${id("graph-chain-2")}`)).toHaveCount(1);
  await expect(drawing(p).getByRole("link", { name: "Zqgraph lantern wicks: show in the list" })).toBeVisible();
  noTitle(p.url());

  await p.reload();
  await expect(found).toBeVisible();
  await p.goBack();
  await expect(p).toHaveURL(new RegExp(`/graph\\?focus=${id("graph-chain-0")}$`));
  await expect(found).toHaveCount(0);
  await p.goForward();
  await expect(found).toBeVisible();

  const collapse = entry(p, "graph-chain-1").getByRole("link", { name: "Collapse: Zqgraph kettle and lantern" });
  await collapse.focus();
  await p.keyboard.press("Enter");
  await expect(found).toHaveCount(0);
  await expect(p).toHaveURL(new RegExp(`/graph\\?focus=${id("graph-chain-0")}$`));

  const refocus = entry(p, "graph-chain-1").getByRole("link", { name: "Make this the focus: Zqgraph kettle and lantern" });
  await refocus.focus();
  await p.keyboard.press("Enter");
  await expect(p).toHaveURL(new RegExp(`/graph\\?focus=${id("graph-chain-1")}$`));
  await expect(entry(p, "graph-chain-0")).toBeVisible();
  await expect(entry(p, "graph-chain-2")).toBeVisible();
  // Back to the conversation, and to the map.
  await expect(p.getByRole("navigation", { name: "Back" }).getByRole("link", { name: "Back to the conversation" })).toHaveAttribute("href", `/conversations/${id("graph-chain-1")}`);
  await guards.assertClean();
});

test("the drawing: every node is a link to its list entry; themes shown and hidden; across to the map and back", async ({ page: p, baseURL }) => {
  const guards = attachPrivacyGuards(p, baseURL);
  await p.goto(`/graph?focus=${id("graph-chain-1")}`);
  const conversations = await list(p).getByTestId("graph-entry").count();
  const nodeLinks = drawing(p).locator(".react-flow__node a");
  await expect(nodeLinks.first()).toBeVisible();
  const themesShown = await p.getByTestId("graph-themes-toggle").count();
  expect(themesShown).toBe(1); // the section map was prepared in the first test
  const themeEntries = await p.locator('[id^="t-"]').count();
  await expect(nodeLinks).toHaveCount(conversations + themeEntries);
  await expect(p.getByTestId("graph-legend")).toContainText("Related conversations (similarity score)");
  await expect(p.getByTestId("graph-legend")).toContainText("Mainly about the theme");
  // The drawing's conversations come in the list's order (its Tab order).
  const listTitles = await list(p).getByTestId("graph-entry").evaluateAll((lis) => lis.map((li) => li.querySelector("a")!.textContent!.trim()));
  const drawnTitles = await drawing(p).locator(".react-flow__node-focus a, .react-flow__node-conversation a").evaluateAll((as) => as.map((a) => a.textContent!.trim()));
  expect(drawnTitles).toEqual(listTitles);
  // Edges and node wrappers are not focus stops: Tab moves between the node links.
  await nodeLinks.first().focus();
  await p.keyboard.press("Tab");
  await expect(nodeLinks.nth(1)).toBeFocused();

  // A node opens its entry in the list.
  await drawing(p).getByRole("link", { name: "Zqgraph lantern wicks: show in the list" }).click();
  await expect(p).toHaveURL(new RegExp(`#c-${id("graph-chain-2")}$`));
  await expect(entry(p, "graph-chain-2")).toBeInViewport();

  // Hide and show themes.
  await p.getByTestId("graph-themes-toggle").click();
  await expect(p).toHaveURL(/themes=hide/);
  await expect(drawing(p).locator(".react-flow__node-theme")).toHaveCount(0);
  await expect(p.getByTestId("graph-legend")).not.toContainText("Mainly about the theme");
  await p.getByTestId("graph-themes-toggle").click();
  await expect(p).not.toHaveURL(/themes=hide/);

  // The focus's main theme leads to the map with the conversation selected, which leads back here.
  const main = entry(p, "graph-chain-1").getByTestId("graph-main-theme").first().getByRole("link");
  const themeHref = (await main.getAttribute("href"))!;
  expect(themeHref).toMatch(new RegExp(`^/map\\?theme=[^&]+&conversation=${id("graph-chain-1")}$`));
  await main.click();
  const card = p.getByTestId("selected-conversation");
  await expect(card).toContainText("Zqgraph kettle and lantern", { timeout: 60_000 });
  // Its row is marked wherever the panel lists it (this archive's themes are longer than the first 50 rows).
  await p.goto(`${themeHref}&all=1`);
  await expect(p.getByTestId("atlas-panel").locator("li[data-picked]")).toHaveCount(1);
  await expect(p.getByTestId("atlas-panel").locator("li[data-picked]")).toContainText("Zqgraph kettle and lantern");
  await card.getByRole("link", { name: "Explore connections: Zqgraph kettle and lantern" }).click();
  await expect(p).toHaveURL(new RegExp(`/graph\\?focus=${id("graph-chain-1")}$`));
  await guards.assertClean();
});

test("from the conversation page to the map: the conversation's main theme is selected", async ({ page: p, baseURL }) => {
  const guards = attachPrivacyGuards(p, baseURL);
  await p.goto(`/conversations/${id("graph-chain-2")}`);
  await p.getByTestId("related-explore").getByRole("link", { name: "Show on the mind map" }).click();
  await expect(p).toHaveURL(new RegExp(`/map\\?conversation=${id("graph-chain-2")}$`));
  await expect(p.getByTestId("selected-conversation")).toContainText("Zqgraph lantern wicks", { timeout: 60_000 });
  await p.goto(`/map?conversation=${id("graph-chain-2")}&all=1`);
  await expect(p.getByTestId("atlas-panel").locator("li[data-picked]")).toContainText("Zqgraph lantern wicks");
  await p.getByTestId("selected-conversation").getByRole("link", { name: "Clear the selected conversation" }).click();
  await expect(p.getByTestId("selected-conversation")).toHaveCount(0);
  await guards.assertClean();
});

test("phones and 200% zoom: the list first, the drawing one tap away; nothing overflows", async ({ browser, baseURL }) => {
  for (const [viewport, scale] of [[{ width: 375, height: 812 }, 2], [{ width: 640, height: 400 }, 2]] as const) {
    const context = await browser.newContext({ baseURL, viewport, deviceScaleFactor: scale });
    const p = await context.newPage();
    await p.goto(`/graph?focus=${id("graph-chain-1")}`);
    await expect(list(p)).toBeVisible();
    await expect(drawing(p)).toBeHidden();
    const tabs = p.getByRole("navigation", { name: "Graph view" });
    await tabs.getByRole("link", { name: "Graph" }).click();
    await expect(p).toHaveURL(/view=graph/);
    await expect(drawing(p)).toBeVisible();
    await expect(list(p)).toBeHidden();
    // A node opens its entry in the list view.
    await drawing(p).locator(".react-flow__node-focus a").click();
    await expect(p).not.toHaveURL(/view=graph/);
    await expect(list(p)).toBeVisible();
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await context.close();
  }
});

test("works without JavaScript: the list, its disclosures and its links", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const p = await context.newPage();
  await p.goto(`/graph?focus=${id("graph-chain-0")}&open=${id("graph-chain-1")}`);
  await expect(entry(p, "graph-chain-2")).toBeVisible();
  const details = entry(p, "graph-chain-1").locator("details").first();
  await details.locator("summary").click();
  await expect(details.locator("blockquote").first()).toBeVisible();
  await context.close();
});

test("states: no focus (the global landscape, G1f), an unknown conversation, unknown expansions", async ({ page: p, baseURL }) => {
  const guards = attachPrivacyGuards(p, baseURL, { allowConsoleErrors: [/404/] });
  await p.goto("/graph");
  await expect(p).toHaveTitle("Landscape · ThreadAtlas");
  await expect(p.getByTestId("landscape-page")).toBeVisible();
  // The ego graph keeps its own title and links back to the landscape.
  await p.goto(`/graph?focus=${id("graph-chain-0")}`);
  await expect(p).toHaveTitle("Connections · ThreadAtlas");
  await expect(p.getByTestId("graph-landscape-link")).toHaveAttribute("href", `/graph?conversation=${id("graph-chain-0")}`);
  const missing = await p.goto("/graph?focus=no-such-conversation");
  expect(missing?.status()).toBe(404);
  await p.goto(`/graph?focus=${id("graph-chain-0")}&open=nope,${id("graph-chain-1")}`);
  await expect(p.getByTestId("graph-dropped")).toContainText("One expanded conversation is no longer connected here");
  await expect(entry(p, "graph-chain-2")).toBeVisible();
  await guards.assertClean();
});
