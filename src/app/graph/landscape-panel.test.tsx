import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Overview } from "@/lib/semantic/graph/global-graph";
import { buildLandscape } from "@/lib/semantic/graph/landscape";
import { LandscapeList, PAGE } from "./landscape-list";
import { LandscapePanel, linkCounts } from "./landscape-panel";

/** n conversations in a chain: i–(i+1) linked; 0–1 reciprocal, 1–2 found by 1 only. Titles carry markup. */
function overview(n: number, opts: { themes?: Overview["themes"]["status"]; layout?: Overview["layout"] } = {}): Overview {
  const a = Array.from({ length: n - 1 }, (_, i) => i);
  return {
    status: "ready",
    state: "1:1:384",
    version: 1,
    layout: opts.layout ?? { method: "umap", init: "pca", fallback: null },
    conversations: {
      count: n,
      id: Array.from({ length: n }, (_, i) => `c${i}`),
      title: Array.from({ length: n }, (_, i) => (i === 0 ? "<img src=x onerror=alert(1)> Sourdough" : i === 3 ? null : `Conversation ${i}`)),
      x: Array.from({ length: n }, (_, i) => i),
      y: Array.from({ length: n }, () => 0),
      theme: Array.from({ length: n }, (_, i) => (i % 3 === 0 ? -1 : i % 3)),
      also: Array.from({ length: n }, () => []),
    },
    themes: { status: opts.themes ?? "ready", list: [0, 1, 2].map((i) => ({ id: `t${i}`, name: i === 1 ? "<b>Baking</b>" : `Theme ${i}`, conversations: 1, also: 0 })) },
    edges: { count: a.length, a, b: a.map((i) => i + 1), similarity: a.map(() => 0.5), from: a.map((i) => (i === 0 ? 3 : 1)) },
  };
}
const noop = () => undefined;
const panel = (o: Overview, selected: number | null) =>
  renderToStaticMarkup(
    <LandscapePanel
      model={buildLandscape(o)}
      mode="light"
      selected={selected}
      onSelect={noop}
      themeName={(t) => o.themes.list[t]?.name ?? "?"}
      filter={new Set()}
      setFilter={noop}
      colourByTheme
      setColourByTheme={noop}
      onStale={noop}
    />,
  );

describe("LandscapePanel", () => {
  it("nothing selected: counts, the wording about positions and lines, the theme filter with escaped names", () => {
    const out = panel(overview(5), null);
    expect(out).toContain("5 conversations, 4 links");
    expect(out).toContain("position is approximate");
    expect(out).toContain("not a stated relationship");
    expect(out).toContain("&lt;b&gt;Baking&lt;/b&gt;");
    expect(out).not.toContain("<b>Baking");
    expect(out).toContain('data-testid="landscape-theme-filter"');
    expect(out).toContain("no theme (2)");
  });

  it("the PCA fallback and missing themes are explained", () => {
    expect(panel(overview(5, { layout: { method: "pca", init: null, fallback: "too-few" } }), null)).toContain("simpler projection (PCA) because there are only a few conversations");
    const absent = panel(overview(5, { themes: "absent" }), null);
    expect(absent).toContain("Themes appear once the mind map has been prepared.");
    expect(absent).toContain('href="/map"');
  });

  it("a selection: escaped title, its links with provenance from its own side, evidence not fetched until asked", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const out = panel(overview(5), 1);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    expect(out).toContain("Conversation 1");
    expect(out).toContain("Related conversations (2)");
    // 0–1 reciprocal; 1–2 was found by 1's list (bit 1, lower index).
    expect(out).toContain("each lists the other among its related conversations");
    expect(out).toContain("in this conversation&#x27;s related list");
    expect(out).toContain("&lt;img src=x onerror=alert(1)&gt; Sourdough");
    expect(out).not.toContain("<img");
    expect(out).toContain('href="/conversations/c1"');
    expect(out).toContain('href="/graph?focus=c1"');
    expect(out).toContain('href="/map?conversation=c1"');
    expect(out).toContain("not a stated, causal or dependent relationship");
    expect(out).not.toContain('data-testid="landscape-evidence"');
    // 2's view of the 1–2 link: it is in 1's list.
    expect(panel(overview(5), 2)).toContain("this conversation is in its related list");
    // What the count counts (UX audit F6): both directions, split by side.
    expect(out).toContain("2 in this conversation&#x27;s related list.");
    expect(panel(overview(5), 2)).toContain("1 in this conversation&#x27;s related list, 1 more lists it among its.");
  });

  it("linkCounts: its own list (the reader's count) and the conversations that list it (UX audit F6)", () => {
    const e = (inOwnList: boolean, inOtherList: boolean) => ({ edge: 0, other: 1, similarity: 0.5, inOwnList, inOtherList, reciprocal: inOwnList && inOtherList });
    expect(linkCounts([e(true, true), e(true, false), e(false, true), e(false, true)])).toBe("2 in this conversation's related list, 2 more list it among theirs.");
    expect(linkCounts([e(true, false)])).toBe("1 in this conversation's related list.");
  });

  it("a conversation without links says its position is only approximate", () => {
    const o = overview(3);
    o.edges = { count: 0, a: [], b: [], similarity: [], from: [] };
    expect(panel(o, 0)).toContain("No conversation is close enough in meaning to be linked");
  });
});

describe("LandscapeList", () => {
  const list = (o: Overview, query = "", filter = new Set<number>()) =>
    renderToStaticMarkup(<LandscapeList model={buildLandscape(o)} mode="light" query={query} filter={filter} themeName={(t) => o.themes.list[t]?.name ?? "?"} selected={null} onSelect={noop} canDraw />);

  it("renders one page of rows at most, with a way to show more", () => {
    const out = list(overview(120));
    expect(out.match(/data-testid="landscape-list-row"/g)).toHaveLength(PAGE);
    expect(out).toContain("All 120 conversations, showing the first 50.");
    expect(out).toContain("Show 50 more");
  });

  it("the search and the theme filter narrow it; titles are escaped", () => {
    const out = list(overview(120), "sourdough");
    expect(out.match(/data-testid="landscape-list-row"/g)).toHaveLength(1);
    expect(out).toContain("&lt;img src=x onerror=alert(1)&gt; Sourdough");
    expect(out).not.toContain("<img");
    expect(out).toContain("1 of 120 conversations");
    const themed = list(overview(9), "", new Set([1]));
    expect(themed.match(/data-testid="landscape-list-row"/g)).toHaveLength(3);
    expect(list(overview(9), "nothing matches this")).toContain("No conversation title matches");
  });
});
