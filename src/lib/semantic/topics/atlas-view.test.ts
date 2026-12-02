import { describe, expect, it } from "vitest";
import type { Atlas, AtlasTheme } from "./atlas";
import { sectionAtlas } from "../../../../tests/helpers/section-atlas-fixture";
import { atlasConversation, atlasHref, baseOf, honouredParams, mainThemeOf, PANEL_LIMIT, parseAtlasParams, RELATED_THEMES, sectionDetails, selectionConversations, selectionOf, themeCount, themesOf, topicName, withNaming } from "./atlas-view";

const c = (id: string) => ({ id, title: id, updatedAtSec: null });
const theme: AtlasTheme = {
  id: "th-a",
  name: "Food and cooking",
  nameSource: "vocabulary",
  typical: [c("1"), c("2"), c("3")],
  topics: [{ id: "th-a.tp-x", titles: ["Bread", "Rolls"], conversations: [c("1"), c("2")] }],
  loose: [c("3")],
};
const atlas: Pick<Atlas, "themes" | "other" | "ungrouped"> = { themes: [theme], other: [c("9")], ungrouped: [] };

describe("parseAtlasParams and atlasHref", () => {
  it("round-trips a state, leaving defaults out of the URL", () => {
    const p = { method: "kmeans" as const, config: "baseline" as const, naming: "original" as const, theme: "th-a", topic: "th-a.tp-x", view: "map" as const, all: true, conversation: "c1" };
    expect(atlasHref(p)).toBe("/map?method=kmeans&config=baseline&naming=original&theme=th-a&topic=th-a.tp-x&view=map&all=1&conversation=c1");
    expect(parseAtlasParams(Object.fromEntries(new URLSearchParams(atlasHref(p).split("?")[1])))).toEqual(p);
    expect(atlasHref({})).toBe("/map");
    expect(atlasHref({ topic: "th-a.tp-x" })).toBe("/map"); // a topic needs its theme
  });

  it("defaults to the section map in configuration C with the improved names (D4.1e)", () => {
    expect(parseAtlasParams({})).toEqual({ method: "sections", config: "adaptive-votes", naming: "improved", theme: null, topic: null, view: "list", all: false, conversation: null });
    expect(atlasHref({ ...parseAtlasParams({}), theme: "th-b" })).toBe("/map?theme=th-b");
    // Earlier links to the section map still open it.
    expect(parseAtlasParams({ method: "sections" }).method).toBe("sections");
    expect(atlasHref(parseAtlasParams({ method: "sections" }))).toBe("/map");
  });

  it("keeps whole conversations in every link once chosen (D4.1e)", () => {
    const p = { ...parseAtlasParams({ method: "conversations" }), theme: "th-b", view: "map" as const };
    expect(p.method).toBe("topics");
    expect(atlasHref(p)).toBe("/map?method=conversations&theme=th-b&view=map");
    expect(atlasHref({ ...baseOf(p), theme: "th-c" })).toBe("/map?method=conversations&theme=th-c&view=map");
    expect(parseAtlasParams(Object.fromEntries(new URLSearchParams(atlasHref(p).split("?")[1])))).toEqual(p);
    expect(parseAtlasParams({ method: "topics" }).method).toBe("topics"); // the internal name
    expect(parseAtlasParams({ method: "Conversations" }).method).toBe("sections");
  });

  it("keeps the section map's evaluation configuration in every link, C left out (D4.1d)", () => {
    for (const config of ["baseline", "adaptive"] as const) {
      const p = { ...parseAtlasParams({ config }), theme: "th-b" };
      expect(p.config).toBe(config);
      expect(atlasHref(p)).toBe(`/map?config=${config}&theme=th-b`);
      expect(parseAtlasParams(Object.fromEntries(new URLSearchParams(atlasHref(p).split("?")[1])))).toEqual({ ...p, topic: null });
      // Kept while the conversation map is shown, so switching back restores it.
      expect(atlasHref({ ...baseOf(p), method: "topics" })).toBe(`/map?method=conversations&config=${config}`);
    }
    expect(atlasHref(parseAtlasParams({ method: "sections", config: "adaptive-votes" }))).toBe("/map");
    expect(parseAtlasParams({ config: "Adaptive" }).config).toBe("adaptive-votes");
    expect(parseAtlasParams({ config: ["adaptive", "baseline"] }).config).toBe("adaptive-votes");
  });

  it("keeps the naming in every link, on either map and with any configuration, the improved left out (D4.1d.1, D4.1e)", () => {
    const p = { ...parseAtlasParams({ config: "adaptive", naming: "original" }), theme: "th-b", topic: "th-b.tp-1" };
    expect(p.naming).toBe("original");
    expect(atlasHref(p)).toBe("/map?config=adaptive&naming=original&theme=th-b&topic=th-b.tp-1");
    expect(parseAtlasParams(Object.fromEntries(new URLSearchParams(atlasHref(p).split("?")[1])))).toEqual(p);
    expect(atlasHref({ ...baseOf(p), method: "topics" })).toBe("/map?method=conversations&config=adaptive&naming=original");
    expect(atlasHref(baseOf(parseAtlasParams({ naming: "original" })))).toBe("/map?naming=original");
    expect(atlasHref(parseAtlasParams({ naming: "improved" }))).toBe("/map");
    for (const v of ["Original", "d", ["original", "original"]]) expect(parseAtlasParams({ naming: v }).naming).toBe("improved");
  });

  it("ignores unknown or oversized values, and repeated parameters", () => {
    expect(parseAtlasParams({ method: "other", config: "d", naming: "x", view: "grid", all: "yes", theme: ["a", "b"] })).toEqual({ method: "sections", config: "adaptive-votes", naming: "improved", theme: null, topic: null, view: "list", all: false, conversation: null });
    expect(parseAtlasParams({ theme: "x".repeat(201) }).theme).toBeNull();
  });

  it("reads earlier list links (view=list&open=…)", () => {
    expect(parseAtlasParams({ view: "list", open: "th-a.tp-x" })).toMatchObject({ theme: "th-a", topic: "th-a.tp-x" });
    expect(parseAtlasParams({ view: "list", open: "th-a" })).toMatchObject({ theme: "th-a", topic: null });
  });
});

describe("a selected conversation (G1)", () => {
  it("is read from ?conversation= when it is an id, and isn't kept by map links (baseOf)", () => {
    expect(parseAtlasParams({ conversation: "c1" }).conversation).toBe("c1");
    for (const bad of ["<b>", "a/b", "x".repeat(65)]) expect(parseAtlasParams({ conversation: bad }).conversation).toBeNull();
    expect(atlasHref({ conversation: "c1" })).toBe("/map?conversation=c1");
    expect(atlasHref({ ...baseOf(parseAtlasParams({ conversation: "c1", theme: "th-a" })), theme: "th-b" })).toBe("/map?theme=th-b");
  });

  it("finds the conversation, its main theme and the themes it touches on (section map)", () => {
    expect(atlasConversation(sectionAtlas, "p2")).toEqual({ id: "p2", title: "Conversation p2", updatedAtSec: null });
    expect(atlasConversation(sectionAtlas, "zz")).toBeNull();
    expect(mainThemeOf(sectionAtlas, "s1")).toBe("th-c");
    expect(themesOf(sectionAtlas, "p2")).toEqual({ main: { id: "th-a", name: "Cooking" }, also: [{ id: "th-d", name: "Pottery" }] });
    expect(themesOf(sectionAtlas, "zz")).toEqual({ main: null, also: [] });
  });

  it("whole conversations: the one theme listing it", () => {
    expect(mainThemeOf({ themes: [theme], sections: undefined }, "2")).toBe("th-a");
    expect(atlasConversation(atlas, "9")).toEqual(c("9"));
    expect(themesOf({ themes: [theme] }, "2")).toEqual({ main: { id: "th-a", name: "Food and cooking" }, also: [] });
  });
});

describe("selectionOf", () => {
  const p = (theme: string | null, topic: string | null = null) => ({ ...parseAtlasParams({}), theme, topic });
  it("selects a theme, a topic, its loose conversations, Other, or nothing", () => {
    expect(selectionOf(atlas, p("th-a")).kind).toBe("theme");
    expect(selectionOf(atlas, p("th-a", "th-a.tp-x")).kind).toBe("topic");
    expect(selectionOf(atlas, p("th-a", "loose")).kind).toBe("loose");
    expect(selectionOf(atlas, p("other")).kind).toBe("other");
    expect(selectionOf(atlas, p("ungrouped")).kind).toBe("none"); // empty list
    expect(selectionOf(atlas, p("th-gone")).kind).toBe("none"); // a stale link selects nothing
    expect(selectionOf(atlas, p("th-a", "th-a.tp-gone")).kind).toBe("theme");
  });

  it("lists each selection's conversations", () => {
    expect(selectionConversations(atlas, selectionOf(atlas, p("th-a"))).map((x) => x.id)).toEqual(["1", "2", "3"]);
    expect(selectionConversations(atlas, selectionOf(atlas, p("th-a", "th-a.tp-x"))).map((x) => x.id)).toEqual(["1", "2"]);
    expect(selectionConversations(atlas, selectionOf(atlas, p("th-a", "loose"))).map((x) => x.id)).toEqual(["3"]);
    expect(selectionConversations(atlas, selectionOf(atlas, p(null)))).toEqual([]);
    expect(topicName(theme.topics[0]!)).toBe("Bread / Rolls");
  });
});

describe("section map details (D4.1c)", () => {
  const select = (q: Record<string, string>) => {
    const p = parseAtlasParams({ method: "sections", ...q });
    return sectionDetails(sectionAtlas, selectionOf(sectionAtlas, p), p);
  };

  it("counts a theme's main conversations and those that touch on it", () => {
    expect(sectionAtlas.themes.map(themeCount)).toEqual([3, 2, 1, 1]);
    expect(themeCount(theme)).toBe(3); // the conversation map: its conversations
  });

  it("a theme: what touches on it, each listed conversation's other themes, and where its part starts", () => {
    const d = select({ theme: "th-a" })!;
    expect(d.secondary.map((x) => x.id)).toEqual(["s1"]);
    expect([...d.mainTheme]).toEqual([["s1", { id: "th-c", name: "Garden" }]]);
    expect([...d.alsoIn]).toEqual([
      ["p1", [{ id: "th-b", name: "Travel" }]],
      ["p2", [{ id: "th-d", name: "Pottery" }]],
    ]);
    // p1's and p2's parts on Cooking are where they begin: no part link. s1's starts at n7.
    expect([...d.partStart]).toEqual([["s1", { conversationId: "s1", sourceNodeId: "n7" }]]);
    expect(d.related.map((r) => [r.theme.name, r.shared])).toEqual([
      ["Travel", 1],
      ["Garden", 1],
      ["Pottery", 1],
    ]);
  });

  it("a theme only touched on: no main conversations, its secondary ones with their main theme and part", () => {
    const d = select({ theme: "th-d" })!;
    expect(selectionOf(sectionAtlas, parseAtlasParams({ method: "sections", theme: "th-d" })).kind).toBe("theme");
    expect(d.secondary.map((x) => x.id)).toEqual(["p2"]);
    expect(d.mainTheme.get("p2")).toEqual({ id: "th-a", name: "Cooking" });
    expect(d.partStart.get("p2")).toEqual({ conversationId: "p2", sourceNodeId: "n5" });
    expect(d.related.map((r) => r.theme.id)).toEqual(["th-a"]);
  });

  it("at most RELATED_THEMES related themes, most shared conversations first", () => {
    const many = { ...sectionAtlas, sections: { ...sectionAtlas.sections!, associations: [...sectionAtlas.sections!.associations, { conversationId: "x", themes: [{ theme: "th-d", weight: 0.6, primary: true, sections: [] }, { theme: "th-a", weight: 0.4, primary: false, sections: [] }] }] } };
    const p = parseAtlasParams({ method: "sections", theme: "th-a" });
    const d = sectionDetails(many, selectionOf(many, p), p)!;
    expect(d.related).toHaveLength(RELATED_THEMES);
    expect(d.related[0]).toEqual({ theme: { id: "th-d", name: "Pottery" }, shared: 2 });
  });

  it("nothing for other methods, no selection, Other or Not grouped yet", () => {
    expect(select({})).toBeNull();
    const p = parseAtlasParams({ theme: "th-a" });
    expect(sectionDetails(atlas as Atlas, selectionOf(atlas, p), p)).toBeNull();
  });

  it("only the conversations the panel shows: the first PANEL_LIMIT of each list unless all=1", () => {
    const many = Array.from({ length: PANEL_LIMIT + 5 }, (_, i) => `m${i}`);
    const big: Atlas = {
      ...sectionAtlas,
      themes: [{ ...sectionAtlas.themes[0]!, typical: many.map(c) }, ...sectionAtlas.themes.slice(1)],
      sections: { ...sectionAtlas.sections!, associations: many.map((id) => ({ conversationId: id, themes: [{ theme: "th-a", weight: 0.5, primary: true, sections: [] }, { theme: "th-b", weight: 0.5, primary: false, sections: [] }] })) },
    };
    const at = (all: string | undefined) => {
      const p = parseAtlasParams({ method: "sections", theme: "th-a", ...(all ? { all } : {}) });
      return sectionDetails(big, selectionOf(big, p), p)!.alsoIn.size;
    };
    expect(at(undefined)).toBe(PANEL_LIMIT);
    expect(at("1")).toBe(PANEL_LIMIT + 5);
  });
});

const label = { name: "Food and cooking: Bread and baking", kind: "subject", source: "vocabulary", broad: "Food and cooking", qualifier: "Bread and baking", similarity: 0.4, margin: 0.2 } as const;
const full = { method: "topics", total: 3, indexed: true, cuts: null, themes: [{ ...theme, name: "Gardening and plants", improved: label }], other: [], ungrouped: [] } as Atlas;

describe("withNaming (D4.1d.1)", () => {
  it("shows each theme's improved label, changing nothing else", () => {
    const shown = withNaming(full, "improved");
    expect(shown.themes[0]!.name).toBe(label.name);
    expect({ ...shown.themes[0], name: "Gardening and plants" }).toEqual(full.themes[0]);
    expect(shown.themes[0]!.typical).toBe(full.themes[0]!.typical);
    expect(full.themes[0]!.name).toBe("Gardening and plants"); // the cached atlas is not changed
  });

  it("is the same atlas for the original naming, or when no labels were prepared", () => {
    expect(withNaming(full, "original")).toBe(full);
    const plain = { ...full, themes: [theme] } as Atlas;
    expect(withNaming(plain, "improved")).toBe(plain);
  });
});

describe("honouredParams (D4.1e)", () => {
  it("without map experiments: configuration C and the improved names, whatever the URL says; the grouping and selection as given", () => {
    for (const method of ["sections", "conversations", "kmeans"]) {
      const asked = parseAtlasParams({ method, config: "baseline", naming: "original", theme: "th-a", view: "map" });
      const shown = honouredParams(asked, false);
      expect(shown).toEqual({ ...asked, config: "adaptive-votes", naming: "improved" });
      // So every link the page renders leaves both out.
      expect(atlasHref(baseOf(shown))).not.toMatch(/config=|naming=/);
      expect(withNaming(full, shown.naming).themes[0]!.name).toBe(label.name);
    }
  });

  it("with map experiments: as given", () => {
    const asked = parseAtlasParams({ config: "baseline", naming: "original" });
    expect(honouredParams(asked, true)).toBe(asked);
  });
});
