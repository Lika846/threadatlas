import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { attachPrivacyGuards } from "./support/guards";

/**
 * The section-based map's interface (D4.1c), the map's default since D4.1e, on the shared
 * production server after the map project, on the archive the earlier projects imported and
 * indexed (synthetic conversations with fake, deterministic vectors; many of them long enough to
 * split into several sections). The shared server enables map experiments, so the evaluation
 * switches (D4.1d configurations, D4.1d.1 naming) are tested here too; the production interface
 * without them is `map-experiments-off.spec.ts`.
 *
 * Which conversation touches on which theme depends on that archive's grouping, so the tests
 * find one rather than name it: a theme listing a conversation that "also touches on" it, with
 * a link to its part. The exact associations of a known mixed conversation are pinned by the
 * integration tests (`section-atlas.int.test.ts`). Synthetic data only.
 * `THREADATLAS_E2E_SHOTS=<dir>` also saves screenshots there.
 */

test.describe.configure({ mode: "serial", timeout: 180_000 });

const outlineThemes = (page: Page) => page.getByTestId("atlas-outline").locator(":scope > ol > li > a");
const mainList = (page: Page) => page.getByTestId("atlas-panel").locator("ol[aria-label=Conversations]");
const secondaryList = (page: Page) => page.getByTestId("atlas-secondary");
const PART = /^Go to the part on this theme: /;
const shots = process.env.THREADATLAS_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) });
};
/** Section keys are `<conversation id>:<message id>`: never in a URL. */
const SECTION_KEY = /(%3A|:)n\d/i;

/** A theme of the default map whose panel lists a conversation that touches on it, with a link to its part. */
async function themeWithPart(page: Page): Promise<{ href: string; title: string }> {
  await page.goto("/map");
  await expect(outlineThemes(page).first()).toBeVisible({ timeout: 60_000 });
  const hrefs = await outlineThemes(page).evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
  for (const href of hrefs) {
    await page.goto(`${href}&all=1`);
    const item = secondaryList(page).locator("li").filter({ has: page.getByRole("link", { name: PART }) }).first();
    if ((await item.count()) > 0) return { href, title: (await item.locator("a").first().innerText()).trim() };
  }
  throw new Error("no theme lists a conversation that touches on it");
}

test("the grouping switch: sections by default, whole conversations one link away, by keyboard", async ({ page, baseURL }) => {
  const guards = attachPrivacyGuards(page, baseURL);
  await page.goto("/map");
  const grouping = page.getByRole("navigation", { name: "Grouping" });
  await expect(grouping.getByRole("link", { name: "Sections", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText(/Grouped by sections/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("atlas-fallback")).toHaveCount(0);
  await expect(page.getByText(/experimental/i)).toHaveCount(0);
  await shot(page, "1-sections-overview");
  const whole = grouping.getByRole("link", { name: "Whole conversations" });
  await expect(whole).not.toHaveAttribute("aria-current", /.*/);
  await whole.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/map\?method=conversations$/);
  await expect(grouping.getByRole("link", { name: "Whole conversations" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText(/Grouped by whole conversations/)).toBeVisible({ timeout: 60_000 });
  await grouping.getByRole("link", { name: "Sections", exact: true }).click();
  await expect(page).toHaveURL(/\/map$/);
  await guards.assertClean();
});

test("a conversation is found through its main theme and the themes it touches on, with a link to each part", async ({ page, baseURL }) => {
  const guards = attachPrivacyGuards(page, baseURL);
  const { href: themeHref, title } = await themeWithPart(page);
  const name = { name: title, exact: true };
  const other = secondaryList(page).locator("li").filter({ has: page.getByRole("link", name) }).first();
  await expect(other.getByTestId("main-theme")).toContainText("Mainly about");
  await expect(page.getByTestId("atlas-panel").getByRole("list", { name: "Related themes" }).getByRole("link").first()).toBeVisible();
  // On the map: dashed lines to the few related themes (never more than three), with a legend.
  await expect(page.getByTestId("map-legend")).toHaveText("Shares conversations with the selected theme");
  const lines = await page.locator('[data-testid^="rf__edge-e:rel:"]').count();
  expect(lines).toBeGreaterThanOrEqual(1);
  expect(lines).toBeLessThanOrEqual(3);
  await expect(page.getByTestId("topic-map").locator('.react-flow__node-theme a[aria-label$=", shares conversations with the selected theme"]')).toHaveCount(lines);
  await shot(page, "3-touches-on-theme");
  if (shots) {
    await other.scrollIntoViewIfNeeded();
    await shot(page, "3b-touches-on-theme-item");
  }

  // Its main theme lists it among the conversations mainly about it, with a way back.
  const themeUrl = page.url();
  await other.getByTestId("main-theme").getByRole("link").click();
  await expect(page).toHaveURL(/\/map\?theme=th-[0-9a-z-]+$/);
  await page.goto(`${page.url()}&all=1`);
  const main = mainList(page).locator("li").filter({ has: page.getByRole("link", name) }).first();
  await expect(main).toBeVisible();
  await expect(main.getByTestId("also-in").locator(`a[href="${themeHref}"]`)).toHaveCount(1);
  await shot(page, "2-main-theme");

  // The part: the conversation page at its first message, with the whole conversation there.
  await page.goto(themeUrl);
  await secondaryList(page).locator("li").filter({ has: page.getByRole("link", name) }).first().getByRole("link", { name: PART }).click();
  await expect(page).toHaveURL(/\/conversations\/[^/?#]+(\?page=\d+)?#m-\d+$/);
  expect(Number(page.url().match(/#m-(\d+)$/)![1])).toBeGreaterThan(1);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(page.locator("article[data-linked]")).toHaveCount(1);
  await expect(page.locator("article[data-linked]")).toBeInViewport();
  await shot(page, "4-part-of-conversation");
  await page.goBack();
  await expect(page).toHaveURL(themeUrl);
  await expect(secondaryList(page).getByRole("link", name).first()).toBeVisible();
  await guards.assertClean();
});

test("every link keeps the grouping as you move around; no section key reaches a URL", async ({ page }) => {
  const visited: string[] = [];
  page.on("framenavigated", (f) => f === page.mainFrame() && visited.push(f.url()));
  const scopes = [page.getByTestId("atlas-outline"), page.getByTestId("atlas-panel"), page.getByTestId("topic-map"), page.getByRole("navigation", { name: "Mind map view" })];
  const mapLinks = async () => {
    const out: string[][] = [];
    for (const scope of scopes) out.push(await scope.locator("a[href^='/map']").evaluateAll((as) => as.map((a) => a.getAttribute("href")!)));
    return out;
  };
  // The section map, the default: its links name no method, so they stay on it.
  const { href } = await themeWithPart(page);
  await page.goto(href);
  await expect(page.getByTestId("topic-map").locator(".react-flow__node-theme a").first()).toBeVisible();
  for (const [i, hrefs] of (await mapLinks()).entries()) {
    if (i < 2) expect(hrefs.length).toBeGreaterThan(0); // the outline and the panel always have some
    for (const h of hrefs) expect(h).not.toContain("method=");
  }
  const all = await page.locator("a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
  await page.getByTestId("atlas-panel").getByRole("navigation", { name: "Map breadcrumb" }).getByRole("link", { name: "All themes" }).click();
  await expect(page).toHaveURL(/\/map$/);
  for (const u of [...visited, ...all]) expect(u).not.toMatch(SECTION_KEY);

  // Whole conversations, once chosen: every map link keeps the choice, and reload restores it.
  await page.goto("/map?method=conversations");
  await outlineThemes(page).first().click();
  await expect(page).toHaveURL(/\/map\?method=conversations&theme=th-[0-9a-z-]+$/);
  await expect(page.getByTestId("topic-map").locator(".react-flow__node-theme a").first()).toBeVisible();
  for (const hrefs of await mapLinks()) for (const h of hrefs) expect(h).toContain("method=conversations");
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Grouping" }).getByRole("link", { name: "Whole conversations" })).toHaveAttribute("aria-current", "page");
});

test("the configuration switch (D4.1d, evaluation): C by default, A and B by keyboard, kept in every link and across the grouping switch", async ({ page }) => {
  const visited: string[] = [];
  page.on("framenavigated", (f) => f === page.mainFrame() && visited.push(f.url()));
  const configs = page.getByRole("navigation", { name: "Section map configuration" });
  await page.goto("/map?method=conversations");
  await expect(page.getByRole("navigation", { name: "Grouping" })).toBeVisible();
  await expect(configs).toHaveCount(0); // only on the section map
  await page.goto("/map");
  await expect(configs.getByRole("link", { name: "C: Adaptive themes + chunk votes" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText(/Grouped by sections \(configuration C:/)).toBeVisible({ timeout: 60_000 });
  for (const [letter, name, config] of [
    ["A", "A: Baseline", "baseline"],
    ["B", "B: Adaptive themes", "adaptive"],
  ] as const) {
    await configs.getByRole("link", { name, exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/map\\?config=${config}$`));
    await expect(page.getByText(new RegExp(`Grouped by sections \\(configuration ${letter}:`))).toBeVisible({ timeout: 60_000 });
    await expect(configs.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("atlas-fallback")).toHaveCount(0);
  }
  // Every map link keeps the configuration: outline, then a theme's panel and the map.
  await outlineThemes(page).first().click();
  await expect(page).toHaveURL(/\/map\?config=adaptive&theme=th-[0-9a-z-]+$/);
  await expect(page.getByTestId("topic-map").locator(".react-flow__node-theme a").first()).toBeVisible();
  for (const scope of [page.getByTestId("atlas-outline"), page.getByTestId("atlas-panel"), page.getByTestId("topic-map")]) {
    const hrefs = await scope.locator("a[href^='/map']").evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
    for (const h of hrefs) expect(h).toContain("config=adaptive");
  }
  // To whole conversations and back: the configuration comes back with the section map.
  await page.getByRole("navigation", { name: "Grouping" }).getByRole("link", { name: "Whole conversations" }).click();
  await expect(page).toHaveURL(/\/map\?method=conversations&config=adaptive$/);
  await expect(configs).toHaveCount(0);
  await page.getByRole("navigation", { name: "Grouping" }).getByRole("link", { name: "Sections", exact: true }).click();
  await expect(page).toHaveURL(/\/map\?config=adaptive$/);
  await expect(configs.getByRole("link", { name: "B: Adaptive themes", exact: true })).toHaveAttribute("aria-current", "page");
  for (const u of visited) expect(u).not.toMatch(SECTION_KEY);
});

test("the naming switch (D4.1d.1, evaluation): improved by default, on both maps, by keyboard; names change, groups don't; kept across every switch", async ({ page, baseURL }) => {
  const guards = attachPrivacyGuards(page, baseURL);
  const naming = page.getByRole("navigation", { name: "Theme naming" });
  const hrefsOf = (p: Page) => outlineThemes(p).evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
  for (const [start, prefix] of [
    ["/map?method=conversations", "/map?method=conversations&"],
    ["/map?config=adaptive", "/map?config=adaptive&"],
  ] as const) {
    await page.goto(start);
    await expect(outlineThemes(page).first()).toBeVisible({ timeout: 60_000 });
    await expect(naming.getByRole("link", { name: "Improved" })).toHaveAttribute("aria-current", "page");
    const before = await hrefsOf(page);
    await naming.getByRole("link", { name: "Original" }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`${prefix}naming=original`);
    await expect(naming.getByRole("link", { name: "Original" })).toHaveAttribute("aria-current", "page");
    // The same themes in the same order (their ids); only names may differ. Every map link keeps the naming.
    const after = await hrefsOf(page);
    expect(after.map((h) => h.replace(/naming=original&?/, ""))).toEqual(before);
    for (const h of after) expect(h).toContain("naming=original");
  }
  // A selected theme stays selected across a naming switch, and the naming survives the configuration and grouping switches.
  await outlineThemes(page).first().click();
  await expect(page).toHaveURL(/naming=original&theme=th-/);
  const selected = new URL(page.url()).searchParams.get("theme");
  await naming.getByRole("link", { name: "Improved" }).click();
  await expect(page).toHaveURL(new RegExp(`/map\\?config=adaptive&theme=${selected}$`));
  await naming.getByRole("link", { name: "Original" }).click();
  await page.getByRole("navigation", { name: "Section map configuration" }).getByRole("link", { name: "C: Adaptive themes + chunk votes" }).click();
  await expect(page).toHaveURL(new RegExp(`/map\\?naming=original&theme=${selected}$`));
  await page.getByRole("navigation", { name: "Grouping" }).getByRole("link", { name: "Whole conversations" }).click();
  await expect(page).toHaveURL(/\/map\?method=conversations&naming=original$/);
  await expect(naming.getByRole("link", { name: "Original" })).toHaveAttribute("aria-current", "page");
  await guards.assertClean();
});

test("phones and 200% zoom: the switch and the lists fit; the map tab keeps the state", async ({ browser }) => {
  for (const viewport of [{ width: 375, height: 812 }, { width: 640, height: 360 }]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
    const page = await context.newPage();
    const { href } = await themeWithPart(page);
    await page.goto(href);
    await expect(page.getByRole("navigation", { name: "Grouping" })).toBeVisible();
    await expect(page.getByTestId("atlas-panel")).toBeVisible();
    await expect(page.getByTestId("atlas-outline")).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    if (viewport.width === 375) await shot(page, "5-phone");
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole("navigation", { name: "Mind map view" }).getByRole("link", { name: "Mind map" }).click();
    await expect(page).toHaveURL((u) => `${u.pathname}${u.search}` === `${href}&view=map`);
    await expect(page.getByTestId("topic-map")).toBeVisible();
    await context.close();
  }
});
