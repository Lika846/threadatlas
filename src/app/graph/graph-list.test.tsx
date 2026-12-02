import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { assembleGraph, type Graph, type RelatedLike, type ThemeSource } from "@/lib/semantic/graph/assemble";
import { drawingData } from "@/lib/semantic/graph/drawing";
import { GraphList } from "./graph-list";

/** f → a, b; a → f, d, b. Themes: f and a mainly Cooking, b mainly Travel, d mainly Music; f touches on Music with a part from n5. */
const links: Record<string, [string, number][]> = { f: [["a", 0.6], ["b", 0.5]], a: [["f", 0.6], ["d", 0.55], ["b", 0.45]], b: [["f", 0.5]], d: [["a", 0.55]] };
const titles: Record<string, string | null> = { f: "Sourdough starter", a: "Rye bread", b: "<b>Trip</b> to Rome", d: null };
const related = async (id: string): Promise<RelatedLike[]> =>
  (links[id] ?? []).map(([o, s]) => ({ id: o, title: titles[o]!, updatedAtSec: null, similarity: s, evidence: o === "b" ? null : { focus: { text: `<img src=x> ${id}`, messageNumber: 2, href: `/conversations/${id}#m-2` }, other: { text: `passage of ${o}`, messageNumber: 3, href: `/conversations/${o}#m-3` } } }));
const primary: Record<string, string> = { f: "th-1", a: "th-1", b: "th-2", d: "th-3" };
const themes: ThemeSource = {
  status: "ready",
  name: (t) => ({ "th-1": "Cooking", "th-2": "Travel", "th-3": "Music" })[t] ?? null,
  membershipsOf: (id) => [
    { theme: primary[id]!, primary: true, weight: 0.8, via: "sections", parts: [] },
    ...(id === "f" ? [{ theme: "th-3", primary: false, weight: 0.2, via: "sections" as const, parts: [{ conversationId: "f", sourceNodeId: "n5" }] }] : []),
  ],
};
const graph = (open: string[] = [], source: ThemeSource = themes) => assembleGraph({ state: "1:1:384", focus: { id: "f", title: titles.f!, updatedAtSec: null }, open, related, themes: source });
const partHref = new Map([["f\u0000n5", "/conversations/f#m-5"]]);
const html = (g: Graph, themesShown = true) => renderToStaticMarkup(<GraphList graph={g} partHref={partHref} params={{ focus: "f", open: g.open, themes: themesShown, view: "list" }} />);

describe("GraphList", () => {
  it("the focus with its themes and parts, its similar conversations with scores, evidence and actions", async () => {
    const out = html(await graph());
    expect(out).toContain('id="c-f"');
    expect(out).toContain('href="/conversations/f"');
    expect(out).toContain("Similar in meaning: 0.60");
    expect(out).toContain('href="/map?theme=th-1&amp;conversation=f"');
    expect(out).toContain("Touches on");
    expect(out).toContain('href="/conversations/f#m-5"'); // the part on Music
    expect(out).toContain("Why connected");
    expect(out).toContain('href="/conversations/a#m-3"');
    expect(out).toContain("No single passage explains this link"); // b has no evidence
    expect(out).toContain("mainly about a different theme"); // f (Cooking) ↔ b (Travel)
    expect(out).toContain('href="/graph?focus=f&amp;open=a"');
    expect(out).toContain('aria-label="Expand: Rye bread"');
    expect(out).toContain('href="/graph?focus=a"');
    // Never a stated relationship.
    expect(out).not.toMatch(/related to|is about/i);
  });

  it("expanded: new neighbours nested, a neighbour already shown listed once under 'Also similar to', collapse", async () => {
    const g = await graph(["a"]);
    const out = html(g);
    // Every similar link appears once: f–a, f–b, a–d nested; a–b as "also similar".
    expect(out.match(/data-testid="graph-similarity"/g)).toHaveLength(3);
    expect(out).toContain("Also similar to, shown elsewhere here");
    expect(out).toContain('href="#c-b"');
    expect(out).toContain("Untitled conversation"); // d
    expect(out).toContain('aria-label="Collapse: Rye bread"');
    expect(out).toContain('href="/graph?focus=f"'); // collapse
    expect(out.indexOf('id="c-a"')).toBeLessThan(out.indexOf('id="c-d"'));
  });

  it("renders imported text as text, never as markup", async () => {
    const out = html(await graph(["a"]));
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<b>Trip</b>");
    expect(out).toContain("&lt;b&gt;Trip&lt;/b&gt;");
  });

  it("lists the themes with their conversations, unless themes are hidden", async () => {
    const g = await graph();
    expect(html(g)).toContain('id="t-th-2"');
    expect(html(g, false)).not.toContain('id="t-th-2"');
  });

  it("without themes: links only, no theme names or markers", async () => {
    const out = html(await graph([], { status: "preparing" }));
    expect(out).not.toContain("Mainly about");
    expect(out).not.toContain("different theme");
    expect(out).toContain("Similar in meaning: 0.50");
  });
});

describe("drawingData", () => {
  it("positions every node, links each to its list entry, and types every edge", async () => {
    const g = await graph(["a"]);
    const d = drawingData(g, { showThemes: true, listHref: "/graph?focus=f&open=a" });
    expect(d.state).toBe("1:1:384");
    // In the list's order: a, then d (which a led to), then b.
    expect(d.nodes.map((n) => [n.id, n.kind])).toEqual([
      ["c:f", "focus"],
      ["c:a", "conversation"],
      ["c:d", "conversation"],
      ["c:b", "conversation"],
      ["t:th-1", "theme"],
      ["t:th-3", "theme"],
      ["t:th-2", "theme"],
    ]);
    expect(d.nodes.find((n) => n.id === "c:a")!.href).toBe("/graph?focus=f&open=a#c-a");
    expect(d.nodes.find((n) => n.id === "c:f")!.ariaLabel).toBe("Sourdough starter, the focus: show in the list");
    expect(d.nodes.find((n) => n.id === "c:a")!.ariaLabel).toBe("Rye bread, expanded: show in the list");
    expect(d.edges.filter((e) => e.kind === "similar").map((e) => [e.source, e.target, e.label, e.across])).toEqual([
      ["c:f", "c:a", "0.60", false],
      ["c:f", "c:b", "0.50", true],
      ["c:a", "c:d", "0.55", true],
      ["c:a", "c:b", "0.45", true],
    ]);
    expect(d.edges.filter((e) => e.kind !== "similar").map((e) => [e.target, e.kind])).toContainEqual(["t:th-3", "secondary"]);
  });

  it("hiding themes removes theme nodes and membership lines, never moving a conversation", async () => {
    const g = await graph(["a"]);
    const shown = drawingData(g, { showThemes: true, listHref: "/graph?focus=f" });
    const hidden = drawingData(g, { showThemes: false, listHref: "/graph?focus=f" });
    expect(hidden.nodes.every((n) => n.kind !== "theme")).toBe(true);
    expect(hidden.edges.every((e) => e.kind === "similar")).toBe(true);
    for (const n of hidden.nodes) expect(shown.nodes.find((x) => x.id === n.id)).toMatchObject({ x: n.x, y: n.y });
  });
});
