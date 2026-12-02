import { describe, expect, it } from "vitest";
import { assembleGraph, collapseOpen, GRAPH_LIMITS, type Membership, type RelatedLike, type ThemeSource } from "./assemble";

/** A small archive of related lists: `links[a]` = a's related conversations, most similar first. */
const links: Record<string, [string, number][]> = {
  f: [["a", 0.6], ["b", 0.5], ["c", 0.4]],
  a: [["f", 0.6], ["d", 0.55], ["b", 0.45], ["e", 0.4]],
  b: [["f", 0.5], ["a", 0.45]],
  c: [["f", 0.4]],
  d: [["a", 0.55], ["g", 0.5]],
  e: [["a", 0.4]],
  g: [["d", 0.5]],
};
const passage = (id: string, other: string) => ({ text: `${id} about ${other}`, messageNumber: 2, href: `/conversations/${id}#m-2` });
const related = (calls: string[] = []) => async (id: string): Promise<RelatedLike[]> => {
  calls.push(id);
  return (links[id] ?? []).map(([o, s]) => ({ id: o, title: o.toUpperCase(), updatedAtSec: null, similarity: s, evidence: o === "c" ? null : { focus: passage(id, o), other: passage(o, id) } }));
};
const primary: Record<string, string> = { f: "t1", a: "t1", b: "t2", c: "t2", d: "t3", e: "t1", g: "t3" };
const themes: ThemeSource = {
  status: "ready",
  name: (t) => ({ t1: "Cooking", t2: "Travel", t3: "Music" })[t] ?? null,
  membershipsOf: (id): Membership[] => [
    { theme: primary[id]!, primary: true, weight: 0.7, via: "sections", parts: [] },
    ...(id === "f" || id === "a" ? [{ theme: "t3", primary: false, weight: 0.3, via: "votes" as const, parts: [{ conversationId: id, sourceNodeId: "n5" }] }] : []),
    // A theme the map doesn't list (no name): never shown.
    { theme: "unlisted", primary: false, weight: 0.1, via: "sections", parts: [] },
  ],
};
const focus = { id: "f", title: "F", updatedAtSec: null };
const build = (open: string[] = [], extra: Partial<Parameters<typeof assembleGraph>[0]> = {}) => assembleGraph({ state: "1:2:384", focus, open, related: related(), themes, ...extra });

describe("assembleGraph", () => {
  it("the focus, its related conversations and their themes, with provenance on every edge", async () => {
    const g = await build();
    expect(g.conversations.map((c) => [c.id, c.depth, c.parent])).toEqual([
      ["f", 0, null],
      ["a", 1, "f"],
      ["b", 1, "f"],
      ["c", 1, "f"],
    ]);
    expect(g.similar.map((e) => [e.a, e.b, e.similarity, e.provenance])).toEqual([
      ["f", "a", 0.6, "related"],
      ["f", "b", 0.5, "related"],
      ["f", "c", 0.4, "related"],
    ]);
    expect(g.similar.find((e) => e.b === "c")!.passages).toBeNull();
    expect(g.similar[0]!.passages).toEqual([
      { conversation: "f", passage: passage("f", "a") },
      { conversation: "a", passage: passage("a", "f") },
    ]);
    // Primary themes for all; the focus also shows the theme it touches on; never an unlisted theme.
    expect(g.memberships.map((m) => [m.conversation, m.theme, m.primary, m.via, m.provenance])).toEqual([
      ["f", "t1", true, "sections", "section-map"],
      ["f", "t3", false, "votes", "section-map"],
      ["a", "t1", true, "sections", "section-map"],
      ["b", "t2", true, "sections", "section-map"],
      ["c", "t2", true, "sections", "section-map"],
    ]);
    expect(g.themes).toEqual([
      { id: "t1", name: "Cooking" },
      { id: "t3", name: "Music" },
      { id: "t2", name: "Travel" },
    ]);
    expect(g.similar.map((e) => e.acrossThemes)).toEqual([false, true, true]);
    expect(g).toMatchObject({ state: "1:2:384", focus: "f", open: [], refused: [], dropped: 0, themeStatus: "ready" });
  });

  it("expanding deduplicates: a known neighbour adds only an edge, a shared edge records both sides", async () => {
    const g = await build(["a"]);
    expect(g.conversations.map((c) => c.id)).toEqual(["f", "a", "b", "c", "d", "e"]);
    expect(g.conversations.find((c) => c.id === "d")).toMatchObject({ depth: 2, parent: "a", expanded: false });
    expect(g.conversations.find((c) => c.id === "a")!.expanded).toBe(true);
    const ids = g.similar.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(g.similar.find((e) => e.id === "a~f")!.foundBy).toEqual(["f", "a"]);
    expect(g.similar.find((e) => e.id === "a~b")).toMatchObject({ a: "a", b: "b", foundBy: ["a"] });
    // An expanded conversation shows the themes it touches on too.
    expect(g.memberships.some((m) => m.conversation === "a" && m.theme === "t3" && !m.primary)).toBe(true);
    expect(g.open).toEqual(["a"]);
  });

  it("further expansion discovers conversations not linked to the focus; collapse removes what it led to", async () => {
    const g = await build(["a", "d"]);
    expect(g.conversations.find((c) => c.id === "g")).toMatchObject({ depth: 3, parent: "d" });
    expect(collapseOpen(g, "a")).toEqual([]);
    expect(collapseOpen(g, "d")).toEqual(["a"]);
    const back = await build(collapseOpen(g, "d"));
    expect(back.conversations.map((c) => c.id)).toEqual(["f", "a", "b", "c", "d", "e"]);
  });

  it("is deterministic, and the same expansions in the same order give the same graph", async () => {
    expect(await build(["a", "d"])).toEqual(await build(["a", "d"]));
  });

  it("drops expansions no longer in the graph, ignores repeats and the focus, and computes nothing for them", async () => {
    const calls: string[] = [];
    const g = await build(["zz", "a", "a", "f", "g"], { related: related(calls) });
    expect(g.open).toEqual(["a"]);
    expect(g.dropped).toBe(2); // zz (unknown) and g (only reachable through d, not expanded)
    expect(calls).toEqual(["f", "a"]);
  });

  it("refuses expansions beyond the open limit and those that would exceed the node limit, whole", async () => {
    const g = await build(["a", "b", "d"], { limits: { neighbours: 5, open: 2, nodes: 40 } });
    expect(g.open).toEqual(["a", "b"]);
    expect(g.refused).toEqual([{ id: "d", reason: "open" }]);
    // f, a, b, c + 3 themes = 7 nodes; expanding a adds d, e (and a's theme t3 is already there) = 9.
    const capped = await build(["a"], { limits: { neighbours: 5, open: 6, nodes: 8 } });
    expect(capped.open).toEqual([]);
    expect(capped.refused).toEqual([{ id: "a", reason: "nodes" }]);
    expect(capped.conversations.map((c) => c.id)).toEqual(["f", "a", "b", "c"]);
    expect(GRAPH_LIMITS).toEqual({ neighbours: 5, open: 6, nodes: 40 });
  });

  it("theme nodes count towards the node limit even when no theme is available to count", async () => {
    const without = await build(["a"], { themes: { status: "preparing" }, limits: { neighbours: 5, open: 6, nodes: 6 } });
    expect(without.open).toEqual(["a"]);
    const withThemes = await build(["a"], { limits: { neighbours: 5, open: 6, nodes: 6 } });
    expect(withThemes.open).toEqual([]);
  });

  it("caps each list at the neighbour limit", async () => {
    const g = await build([], { limits: { neighbours: 2, open: 6, nodes: 40 } });
    expect(g.conversations.map((c) => c.id)).toEqual(["f", "a", "b"]);
  });

  it("without themes (preparing, absent, unavailable): similar links only, nothing marked across themes", async () => {
    for (const status of ["preparing", "absent", "unavailable"] as const) {
      const g = await build(["a"], { themes: { status } });
      expect(g.themeStatus).toBe(status);
      expect(g.themes).toEqual([]);
      expect(g.memberships).toEqual([]);
      expect(g.similar.every((e) => e.acrossThemes === null)).toBe(true);
      expect(g.conversations.every((c) => c.primaryTheme === null)).toBe(true);
    }
  });

  it("the whole-conversation fallback: one theme per conversation, marked as such", async () => {
    const fallback: ThemeSource = { status: "fallback", name: themes.status === "ready" ? themes.name : () => null, membershipsOf: (id) => [{ theme: primary[id]!, primary: true, weight: 1, via: "conversation", parts: [] }] };
    const g = await build([], { themes: fallback });
    expect(g.themeStatus).toBe("fallback");
    expect(g.memberships.every((m) => m.primary && m.provenance === "conversation-map" && m.via === "conversation")).toBe(true);
  });
});
