import { expect, test, type Page } from "@playwright/test";
import { attachPrivacyGuards } from "./support/guards";

/**
 * The map (phase 2): the outline of themes and topics, the map and the selected conversations,
 * on the shared production server after the semantic project has indexed it (fake,
 * deterministic vectors) and imported one conversation late, which is therefore not grouped yet.
 * `/map` is the section map, the default since D4.1e; whole conversations are the alternative
 * (`?method=conversations`). Synthetic data only.
 */

test.describe.configure({ mode: "serial" });

const MAX_THEMES = 15; // THEME_CUT.maxThemes
const FIT_MIN_ZOOM = 0.8;

const outlineThemes = (page: Page) => page.getByTestId("atlas-outline").locator(":scope > ol > li > a");
const mapThemes = (page: Page) => page.getByTestId("topic-map").locator(".react-flow__node-theme a");
const zoom = async (page: Page) => Number(((await page.locator(".react-flow__viewport").getAttribute("style")) ?? "").match(/scale\(([\d.]+)\)/)?.[1]);

test("outline, map and panel show the same themes; selecting one is in the URL; nothing leaves the machine", async ({ page, baseURL }) => {
  const guards = attachPrivacyGuards(page, baseURL);
  await page.goto("/map");
  await expect(page.getByRole("heading", { level: 1, name: "Mind map" })).toBeVisible();
  // The section map (the default) may be prepared now, after the late import; "Preparing the map…" shows meanwhile.
  await expect(page.getByText(/indexed\s+yet, so (it isn't|they aren't) on the mind map/)).toBeVisible({ timeout: 60_000 }); // the late import
  await expect(mapThemes(page).first()).toBeVisible();
  const n = await outlineThemes(page).count();
  expect(n).toBeGreaterThan(1);
  expect(n).toBeLessThanOrEqual(MAX_THEMES);
  const names = (await outlineThemes(page).locator("span:first-child").allTextContents()).sort();
  const onMap = (await mapThemes(page).locator("span:first-child").allTextContents()).sort();
  expect(onMap).toEqual(names); // one source of data
  await expect(page.locator("#atlas-panel-title")).toHaveText("All themes");

  const first = outlineThemes(page).first();
  const name = (await first.locator("span:first-child").textContent())!;
  await first.click();
  await expect(page).toHaveURL(/\/map\?theme=th-[0-9a-z-]+$/);
  await expect(page.locator("#atlas-panel-title")).toHaveText(name);
  await expect(first).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("topic-map").locator(`.react-flow__node-theme a[aria-current="true"]`)).toContainText(name);
  expect(await page.getByTestId("topic-map").locator(".react-flow__node-topic").count()).toBeLessThanOrEqual(12);
  await expect(page.getByTestId("atlas-panel").getByRole("status")).toContainText(/conversations?/);
  await guards.assertClean();
});

test("Back and reload restore the selected theme and topic", async ({ page }) => {
  await page.goto("/map");
  await expect(outlineThemes(page).first()).toBeVisible({ timeout: 60_000 });
  // The first theme with topics (on the section map, a theme can have none: D4.1e's default).
  const topic = page.getByTestId("topic-map").locator(".react-flow__node-topic a").first();
  const hrefs = await outlineThemes(page).evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
  for (const href of hrefs) {
    await page.goto(href);
    await expect(page.getByTestId("topic-map").locator(".react-flow__node-theme a").first()).toBeVisible();
    if ((await topic.count()) > 0) break;
  }
  await expect(page).toHaveURL(/theme=/);
  expect(await topic.count()).toBeGreaterThan(0);
  await topic.click();
  await expect(page).toHaveURL(/theme=th-[^&]+&topic=th-[^&]+\.tp-/);
  const url = page.url();
  const title = await page.locator("#atlas-panel-title").textContent();
  await page.getByTestId("atlas-panel").locator("ol[aria-label=Conversations] a").first().click();
  await expect(page).toHaveURL(/\/conversations\//);
  await page.goBack();
  await expect(page).toHaveURL(url);
  await expect(page.locator("#atlas-panel-title")).toHaveText(title!);
  await expect(page.getByTestId("topic-map").locator('.react-flow__node-topic a[aria-current="true"]')).toHaveCount(1);
  await page.reload();
  await expect(page.locator("#atlas-panel-title")).toHaveText(title!);
  // The breadcrumb goes back up to the theme, then to all themes.
  await page.getByRole("navigation", { name: "Map breadcrumb" }).getByRole("link").last().click();
  await expect(page).toHaveURL(/\/map\?theme=th-[0-9a-z-]+$/);
  await page.getByRole("navigation", { name: "Map breadcrumb" }).getByRole("link", { name: "All themes" }).click();
  await expect(page).toHaveURL(/\/map$/);
});

test("keyboard: the map's links are its only focus stops, with no editing announcements; Enter selects", async ({ page }) => {
  await page.goto("/map");
  const map = page.getByTestId("topic-map");
  await expect(mapThemes(page).first()).toBeVisible();
  await expect(map.locator(".react-flow__edge[tabindex], .react-flow__node[tabindex='0']")).toHaveCount(0);
  await expect(page.getByText(/press delete|arrow keys to move/i)).toHaveCount(0);
  await map.locator("a").first().focus();
  const stops: string[] = [];
  for (let i = 0; i < 4; i++) {
    stops.push(await page.evaluate(() => `${document.activeElement?.tagName}:${document.activeElement?.closest(".react-flow__node")?.getAttribute("data-id") ?? ""}`));
    await page.keyboard.press("Tab");
  }
  expect(stops[0]).toBe("A:root");
  for (const s of stops.slice(1)) expect(s).toMatch(/^A:theme:/);
  await mapThemes(page).first().focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/theme=/);
});

test("a large selection keeps labels readable; reduced motion changes the view without animation", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/map");
  await expect(mapThemes(page).first()).toBeVisible();
  await outlineThemes(page).first().click(); // the largest theme
  await expect(page).toHaveURL(/theme=/);
  await expect(page.getByTestId("topic-map").locator(`.react-flow__node-theme a[aria-current="true"]`)).toBeVisible();
  const before = await page.locator(".react-flow__viewport").getAttribute("style");
  await page.waitForTimeout(80);
  expect(await page.locator(".react-flow__viewport").getAttribute("style")).toBe(before); // already settled
  expect(await zoom(page)).toBeGreaterThanOrEqual(FIT_MIN_ZOOM);
  await expect(page.getByTestId("topic-map").locator(`.react-flow__node-theme a[aria-current="true"]`)).toBeInViewport();
  await context.close();
});

// UX audit F9: the map keeps its shape, and the view moves only to show the selected branch.
const flow = (page: Page) => page.getByTestId("topic-map").locator(".react-flow");
const viewportStyle = (page: Page) => page.locator(".react-flow__viewport").getAttribute("style");
const themePositions = (page: Page) =>
  page
    .getByTestId("topic-map")
    .locator(".react-flow__node-theme")
    .evaluateAll((ns) => Object.fromEntries(ns.map((n) => [(n as HTMLElement).dataset.id, (n as HTMLElement).style.transform])));
async function inCanvas(page: Page, selector: string): Promise<boolean> {
  const [c, b] = [await flow(page).boundingBox(), await page.getByTestId("topic-map").locator(selector).first().boundingBox()];
  return !!c && !!b && b.x >= c.x - 1 && b.y >= c.y - 1 && b.x + b.width <= c.x + c.width + 1 && b.y + b.height <= c.y + c.height + 1;
}
const SELECTED_THEME = `.react-flow__node-theme:has(a[aria-current="true"])`;
async function selectedThemeId(page: Page): Promise<string> {
  await expect(page.getByTestId("topic-map").locator(SELECTED_THEME)).toHaveCount(1);
  return (await page.getByTestId("topic-map").locator(SELECTED_THEME).getAttribute("data-id"))!.slice("theme:".length);
}

test("opening, closing and switching themes moves no theme; the view moves only to show the branch (F9)", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/map");
  await expect(mapThemes(page).first()).toBeVisible();
  const shape = await themePositions(page);
  expect(Object.keys(shape).length).toBeGreaterThan(2);
  const branchShown = async () => {
    await selectedThemeId(page);
    await expect.poll(() => inCanvas(page, SELECTED_THEME)).toBe(true);
    // Only the selected theme shows topics; the first one is in view (most themes here have some).
    if ((await page.getByTestId("topic-map").locator(".react-flow__node-topic").count()) > 0) {
      await expect.poll(() => inCanvas(page, ".react-flow__node-topic")).toBe(true);
    }
    expect(await zoom(page)).toBeGreaterThanOrEqual(FIT_MIN_ZOOM - 1e-6);
  };

  // Open from the outline.
  await outlineThemes(page).first().click();
  await expect(page).toHaveURL(/theme=/);
  await branchShown();
  expect(await themePositions(page)).toEqual(shape);
  const first = await selectedThemeId(page);
  const opened = await viewportStyle(page);

  // Close from the canvas (the centre): the view stays where it is.
  await page.getByTestId("topic-map").locator(".react-flow__node-root a").click();
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.getByTestId("topic-map").locator(SELECTED_THEME)).toHaveCount(0);
  expect(await themePositions(page)).toEqual(shape);
  expect(await viewportStyle(page)).toBe(opened);

  // Reopen from the canvas: the branch is already in view, so the view doesn't move.
  await page.getByTestId("topic-map").locator(`.react-flow__node[data-id="theme:${first}"] a`).click();
  await expect(page).toHaveURL(/theme=/);
  await branchShown();
  expect(await viewportStyle(page)).toBe(opened);

  // Switch directly, from the canvas and then from the outline: no theme moves, never zooms in.
  for (const choose of [() => mapThemes(page).nth(1).click(), () => outlineThemes(page).nth(2).click()]) {
    const before = { id: await selectedThemeId(page), zoom: await zoom(page) };
    await choose();
    await expect.poll(() => selectedThemeId(page)).not.toBe(before.id);
    await branchShown();
    expect(await themePositions(page)).toEqual(shape);
    expect(await zoom(page)).toBeLessThanOrEqual(before.zoom + 1e-6);
  }
  await context.close();
});

test("a short canvas: never below the readable minimum zoom, every topic reachable (F9)", async ({ browser }) => {
  // A short window: the canvas is at its minimum height, so a large theme's topics can't all fit.
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 600 } });
  const page = await context.newPage();
  await page.goto("/map");
  await expect(mapThemes(page).first()).toBeVisible();
  // The theme with the most topics on this data. (These small fixtures have only a few topics, so
  // the floor itself is reached in the unit tests and the synthetic visual check; here the rules
  // are checked whichever case applies.)
  const counts: number[] = [];
  for (let i = 0; i < (await outlineThemes(page).count()); i++) {
    await outlineThemes(page).nth(i).click();
    await expect(outlineThemes(page).nth(i)).toHaveAttribute("aria-current", "page");
    counts.push(await page.getByTestId("topic-map").locator(".react-flow__node-topic, .react-flow__node-more").count());
  }
  await outlineThemes(page).nth(counts.indexOf(Math.max(...counts))).click();
  const id = await selectedThemeId(page);
  expect(await zoom(page)).toBeGreaterThanOrEqual(FIT_MIN_ZOOM - 1e-6);
  expect(await inCanvas(page, SELECTED_THEME)).toBe(true);
  const topics = page.getByTestId("topic-map").locator(`.react-flow__node-topic, .react-flow__node[data-id="more:${id}"]`);
  const rows = await topics.count();
  expect(rows).toBeGreaterThan(0);
  const canvasHeight = (await flow(page).boundingBox())!.height;
  if (rows * 54 * FIT_MIN_ZOOM > canvasHeight) expect(await zoom(page)).toBeCloseTo(FIT_MIN_ZOOM, 5); // the floor, not lower
  // Every topic can be reached: focusing it (Tab) brings it into view at a readable zoom, also
  // after the view was dragged so far that the whole branch is off-screen. (The browser scrolls
  // the canvas to a focused link before React Flow undoes that scroll, so this checks the view
  // really moves, not only that the link looked visible for a moment.)
  const settledInCanvas = (i: number) =>
    expect
      .poll(async () => {
        await page.waitForTimeout(50);
        const [c, b] = [await flow(page).boundingBox(), await topics.nth(i).boundingBox()];
        return !!c && !!b && b.x >= c.x - 1 && b.x + b.width <= c.x + c.width + 1 && b.y >= c.y - 1 && b.y + b.height <= c.y + c.height + 1;
      })
      .toBe(true);
  // Drags the empty canvas (a point where nothing but the background is) by up to (dx, dy).
  const dragCanvas = async (dx: number, dy: number) => {
    const start = await flow(page).evaluate((f, { dx, dy }) => {
      const c = f.getBoundingClientRect();
      for (let y = c.top + 8; y < c.bottom - 8; y += 16) {
        for (let x = c.left + 60; x < c.right - 8; x += 16) {
          const [ex, ey] = [Math.min(Math.max(x + dx, 1), innerWidth - 1), Math.min(Math.max(y + dy, 1), innerHeight - 1)];
          if (document.elementFromPoint(x, y)?.classList.contains("react-flow__pane") && Math.hypot(ex - x, ey - y) > 150) return { x, y, ex, ey };
        }
      }
      return null;
    }, { dx, dy });
    expect(start).not.toBeNull();
    const { x, y, ex, ey } = start!;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(ex, ey, { steps: 12 });
    await page.mouse.up();
  };
  for (const i of [rows - 1, 0]) {
    for (let n = 0; n < 6 && (await inCanvas(page, SELECTED_THEME)); n++) await dragCanvas(700, 700); // the branch ends up below and to the right, where the browser can scroll to it
    expect(await inCanvas(page, SELECTED_THEME)).toBe(false);
    await topics.nth(i).locator("a").focus();
    await settledInCanvas(i);
    await page.waitForTimeout(150);
    await settledInCanvas(i); // and it stays there
    expect(await zoom(page)).toBeGreaterThanOrEqual(FIT_MIN_ZOOM - 1e-6);
  }
  await context.close();
});

test("phones and 200% zoom: the list first, the selection's conversations next, the map on request", async ({ browser }) => {
  // 640 × 400 and 640 × 360: 1280 × 800 and 1280 × 720 at 200% zoom. The map starts near or
  // below the bottom of the window there, so the Map tab has to scroll it into view.
  for (const viewport of [{ width: 375, height: 812 }, { width: 640, height: 400 }, { width: 640, height: 360 }]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
    const page = await context.newPage();
    await page.goto("/map");
    await expect(page.getByTestId("atlas-outline")).toBeVisible();
    await expect(page.getByTestId("topic-map")).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await outlineThemes(page).first().click();
    await expect(page).toHaveURL(/theme=/);
    await expect(page.getByTestId("atlas-panel")).toBeVisible();
    await expect(page.getByTestId("atlas-outline")).toBeHidden();
    // Back up to the tabs, as a reader does (clicking the theme scrolled the page for us).
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole("navigation", { name: "Mind map view" }).getByRole("link", { name: "Mind map" }).click();
    await expect(page).toHaveURL(/view=map/);
    await expect(page.getByTestId("topic-map")).toBeVisible();
    await expect(page.getByTestId("topic-map")).toBeInViewport({ ratio: 0.75 });
    await expect(page.getByTestId("topic-map").locator(`.react-flow__node-theme a[aria-current="true"]`)).toBeInViewport();
    await context.close();
  }
});

// Audit backlog B1: on phones and at 200% zoom the drawing stayed empty after switching from the
// list to the map view (React Flow kept the nodes it had measured in the hidden canvas hidden).
// Position checks passed regardless, so this checks that the map is actually drawn: every node
// visible, and the selected theme's link is what a tap at its centre would hit.
async function mapDrawn(page: Page, selector = `${SELECTED_THEME} a`) {
  const map = page.getByTestId("topic-map");
  await expect(map.locator(".react-flow__node").first()).toBeAttached();
  await expect.poll(() => map.locator(".react-flow__node").evaluateAll((ns) => ns.filter((n) => getComputedStyle(n).visibility !== "visible").length)).toBe(0);
  const target = map.locator(selector).first();
  await expect(target).toBeVisible();
  await expect(target).toBeInViewport();
  await expect
    .poll(() =>
      target.evaluate((a) => {
        const r = a.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !!hit && a.contains(hit);
      }),
    )
    .toBe(true);
}

test("phones and 200% zoom: the map is drawn after every switch from the list, and when opened directly (B1)", async ({ browser }) => {
  for (const viewport of [{ width: 375, height: 812 }, { width: 640, height: 400 }]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2, reducedMotion: "reduce" });
    const page = await context.newPage();
    const tabs = page.getByRole("navigation", { name: "Mind map view" });
    await page.goto("/map");
    await outlineThemes(page).first().click();
    await expect(page).toHaveURL(/theme=/);
    const theme = new URL(page.url()).searchParams.get("theme")!;
    await expect(page.getByTestId("atlas-panel")).toBeVisible();

    // List → map → list, three times: drawn every time, with the same theme selected.
    for (let round = 0; round < 3; round++) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await tabs.getByRole("link", { name: "Mind map" }).click();
      await expect(page).toHaveURL(/view=map/);
      await mapDrawn(page);
      expect(await selectedThemeId(page)).toBe(theme);
      expect(await inCanvas(page, SELECTED_THEME)).toBe(true); // the whole theme, not cut off
      expect(await zoom(page)).toBeGreaterThanOrEqual(FIT_MIN_ZOOM - 1e-6);
      // Reduced motion: already settled, no animation.
      const settled = await viewportStyle(page);
      await page.waitForTimeout(80);
      expect(await viewportStyle(page)).toBe(settled);
      await page.evaluate(() => window.scrollTo(0, 0));
      await tabs.getByRole("link", { name: "List" }).click();
      await expect(page).not.toHaveURL(/view=map/); // the list is the default view
      await expect(page.getByTestId("topic-map")).toBeHidden();
      await expect(page.getByTestId("atlas-panel")).toBeVisible();
    }

    // The keyboard reaches the drawing's links from the view tabs.
    await page.evaluate(() => window.scrollTo(0, 0));
    await tabs.getByRole("link", { name: "Mind map" }).click();
    await mapDrawn(page);
    await tabs.getByRole("link", { name: "Mind map" }).focus();
    let inMap = false;
    for (let i = 0; i < 60 && !inMap; i++) {
      await page.keyboard.press("Tab");
      inMap = await page.evaluate(() => !!document.activeElement?.closest('[data-testid="topic-map"] .react-flow__node a'));
    }
    expect(inMap).toBe(true);

    // Opened directly: the map view with and without a selection (scrolled to, as a reader would:
    // without `#map` it starts below the fold), and the list view.
    await page.goto(`/map?theme=${encodeURIComponent(theme)}&view=map`);
    await page.getByTestId("topic-map").scrollIntoViewIfNeeded();
    await mapDrawn(page);
    await page.goto("/map?view=map");
    await page.getByTestId("topic-map").scrollIntoViewIfNeeded();
    await mapDrawn(page, ".react-flow__node-root a");
    await page.goto(`/map?theme=${encodeURIComponent(theme)}&view=list`);
    await expect(page.getByTestId("topic-map")).toBeHidden();
    await expect(page.getByTestId("atlas-panel")).toBeVisible();
    await context.close();
  }
});

test("the map follows the dark theme", async ({ page }) => {
  await page.goto("/map");
  const flow = page.getByTestId("topic-map").locator(".react-flow");
  await page.getByRole("group", { name: "Theme" }).getByRole("button", { name: "Dark theme" }).click();
  await expect(flow).toHaveClass(/\bdark\b/);
  await page.getByRole("group", { name: "Theme" }).getByRole("button", { name: "Light theme" }).click();
  await expect(flow).toHaveClass(/\blight\b/);
});

test("sections are the default (D4.1e); whole conversations are one switch away, kept through navigation, and lead back", async ({ page, baseURL }) => {
  const guards = attachPrivacyGuards(page, baseURL);
  await page.goto("/map");
  await expect(page.getByText(/Grouped by sections/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("atlas-fallback")).toHaveCount(0);
  const grouping = page.getByRole("navigation", { name: "Grouping" });
  await expect(grouping.getByRole("link", { name: "Sections" })).toHaveAttribute("aria-current", "page");
  await grouping.getByRole("link", { name: "Whole conversations" }).click();
  await expect(page).toHaveURL(/\/map\?method=conversations$/);
  await expect(page.getByText(/Grouped by whole conversations: each conversation is listed under one theme/)).toBeVisible({ timeout: 60_000 });
  await expect(grouping.getByRole("link", { name: "Whole conversations" })).toHaveAttribute("aria-current", "page");
  const themes = outlineThemes(page);
  expect(await themes.count()).toBeGreaterThan(1);
  await themes.first().click();
  await expect(page).toHaveURL(/\/map\?method=conversations&theme=th-[0-9a-z-]+$/);
  const url = page.url();
  // Into a conversation and back: the grouping is still whole conversations.
  await page.getByTestId("atlas-panel").locator("ol[aria-label=Conversations] a").first().click();
  await expect(page).toHaveURL(/\/conversations\//);
  await page.goBack();
  await expect(page).toHaveURL(url);
  await expect(grouping.getByRole("link", { name: "Whole conversations" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("navigation", { name: "Map breadcrumb" }).getByRole("link", { name: "All themes" }).click();
  await expect(page).toHaveURL(/\/map\?method=conversations$/);
  await grouping.getByRole("link", { name: "Sections" }).click();
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.getByText(/Grouped by sections/)).toBeVisible({ timeout: 60_000 });
  await guards.assertClean();
});

test("Other and Not grouped yet are in the outline; the k-means baseline is one click away", async ({ page, baseURL }) => {
  const guards = attachPrivacyGuards(page, baseURL);
  await page.goto("/map?method=conversations");
  await page.getByTestId("atlas-outline").getByRole("link", { name: /^Not grouped yet/ }).click();
  await expect(page).toHaveURL(/theme=ungrouped/);
  await expect(page.locator("#atlas-panel-title")).toHaveText("Not grouped yet");
  await expect(page.getByTestId("atlas-panel").locator("ol[aria-label=Conversations] a").first()).toBeVisible();

  await page.getByRole("link", { name: "Compare with the k-means baseline" }).click();
  await expect(page).toHaveURL(/\/map\?method=kmeans$/);
  await expect(page.getByText(/Showing the k-means baseline/)).toBeVisible();
  const km = outlineThemes(page);
  expect(await km.count()).toBeGreaterThan(1);
  await km.first().click();
  await expect(page).toHaveURL(/method=kmeans&theme=km-/);
  await expect(page.getByTestId("atlas-panel").locator("ol[aria-label=Conversations] a").first()).toBeVisible();
  await page.getByRole("link", { name: "Back to whole conversations" }).click();
  await expect(page).toHaveURL(/\/map\?method=conversations$/);
  await guards.assertClean();
});
