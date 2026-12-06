import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { sectionAtlas } from "../../../tests/helpers/section-atlas-fixture";
import { atlasConversation, parseAtlasParams, sectionDetails, selectionOf, themesOf } from "@/lib/semantic/topics/atlas-view";
import { AtlasOutline } from "./atlas-outline";
import { AtlasPanel } from "./atlas-panel";
import { FallbackNote } from "./fallback-note";
import { ConfigSwitch } from "./config-switch";
import { MethodSwitch } from "./method-switch";
import { NamingSwitch } from "./naming-switch";

/** The section map's interface (D4.1c), rendered from a synthetic atlas. */

const render = (q: Record<string, string>) => {
  const params = parseAtlasParams({ method: "sections", ...q });
  const selection = selectionOf(sectionAtlas, params);
  const d = sectionDetails(sectionAtlas, selection, params);
  // As the page resolves them: s1's part starts at its 7th shown message, p2's at its 5th.
  const partHref = new Map([
    ["s1", "/conversations/s1#m-7"],
    ["p2", "/conversations/p2#m-5"],
  ]);
  const details = d ? { ...d, partHref: new Map([...d.partStart.keys()].map((id) => [id, partHref.get(id)!])) } : null;
  return {
    panel: renderToStaticMarkup(<AtlasPanel atlas={sectionAtlas} params={params} selection={selection} details={details} />),
    outline: renderToStaticMarkup(<AtlasOutline atlas={sectionAtlas} params={params} selection={selection} />),
  };
};
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]!);
/** The `<li>` of a conversation in the panel. */
const item = (html: string, id: string) => html.split('<li class="break-words">').find((li) => li.includes(`href="/conversations/${id}"`))?.split("</li>")[0] ?? "";
/** The opening tag of the link with this text (attribute order is React's). */
const link = (html: string, text: string) => html.split("<a ").find((a) => a.slice(a.indexOf(">") + 1).startsWith(text))?.split(">")[0] ?? "";

describe("section map: the panel", () => {
  it("a theme: its main conversations with their other themes, then those that touch on it with their main theme and a link to the part", () => {
    const { panel } = render({ theme: "th-a" });
    expect(panel).toMatch(/role="status" aria-live="polite"[^>]*>2 conversations mainly about this theme, and 1 more touches on it\./);
    expect(panel).toContain(">Mainly about this theme</h3>");
    expect(item(panel, "p1")).toContain("Also in <span>");
    expect(link(item(panel, "p1"), "Travel")).toContain('href="/map?theme=th-b"');
    expect(item(panel, "p2")).toContain(">Pottery</a>");
    expect(item(panel, "p1")).not.toContain("Go to the part");

    expect(panel).toContain(">Also touching on this theme</h3>");
    const s1 = item(panel, "s1");
    expect(s1).toContain('href="/conversations/s1"'); // the whole conversation
    expect(s1).toContain("Mainly about <span>");
    expect(link(s1, "Garden")).toContain('href="/map?theme=th-c"');
    const part = link(s1, "Go to the part on this theme");
    expect(part).toContain('href="/conversations/s1#m-7"');
    expect(part).toContain('aria-label="Go to the part on this theme: Conversation s1"');
  });

  it("related themes link to each theme, with the number of shared conversations", () => {
    const { panel } = render({ theme: "th-a" });
    expect(panel).toContain(">Related themes</h3>");
    expect(panel).toMatch(/aria-label="Related themes"[\s\S]*>Travel<\/a><\/span> <span[^>]*>\(1 shared conversation\)/);
  });

  it("a theme that no conversation is mainly about: says so and lists what touches on it", () => {
    const { panel, outline } = render({ theme: "th-d" });
    expect(panel).toContain(">Pottery</h2>");
    expect(panel).toMatch(/role="status"[^>]*>No conversation is mainly about this theme; 1 conversation touches on it\./);
    expect(panel).not.toContain('aria-label="Conversations"');
    expect(panel).not.toContain("Mainly about this theme</h3>");
    expect(item(panel, "p2")).toContain(">Cooking</a>");
    expect(item(panel, "p2")).toContain('href="/conversations/p2#m-5"');
    expect(outline).toMatch(/aria-current="page"[^>]*><span[^>]*>Pottery<\/span><span[^>]*>1</);
  });

  it("counts in the outline include the conversations that touch on a theme; links keep the method", () => {
    const { outline } = render({});
    expect(outline).toMatch(/>Cooking<\/span><span[^>]*>3</);
    expect(outline).toMatch(/>Travel<\/span><span[^>]*>2</);
    expect(hrefs(outline).every((h) => h.startsWith("/map?theme="))).toBe(true);
  });

  it("no weights, scores or section keys: links name conversations, messages and themes only", () => {
    for (const q of [{ theme: "th-a" }, { theme: "th-b" }, { theme: "th-d" }]) {
      const { panel } = render(q);
      expect(panel).not.toMatch(/0\.5|%|weight|score/i);
      for (const h of hrefs(panel)) expect(h).toMatch(/^\/map(\?[a-z=&;.\-0-9]*)?$|^\/conversations\/[a-z0-9]+(#m-[0-9]+)?$/);
    }
  });

  it("a conversation is listed once per theme it belongs to; no content is copied, only links", () => {
    const pages = ["th-a", "th-b", "th-c", "th-d"].map((t) => render({ theme: t }).panel);
    const where = (id: string) => pages.filter((p) => p.includes(`href="/conversations/${id}"`)).length;
    expect([where("p1"), where("p2"), where("s1"), where("b1")]).toEqual([2, 2, 2, 1]);
  });
});

describe("selected conversation (G1)", () => {
  const picked = (id: string, q: Record<string, string>) => {
    const params = parseAtlasParams({ conversation: id, ...q });
    const selection = selectionOf(sectionAtlas, params);
    return renderToStaticMarkup(<AtlasPanel atlas={sectionAtlas} params={params} selection={selection} picked={{ conversation: atlasConversation(sectionAtlas, id)!, ...themesOf(sectionAtlas, id) }} />);
  };

  it("shows the conversation with its themes, a link to its connections and a way to clear it; marks its row", () => {
    const panel = picked("p2", { theme: "th-a" });
    const card = panel.split('data-testid="selected-conversation"')[1]!.split("</section>")[0]!;
    expect(card).toContain(">Selected conversation</h2>");
    expect(card).toContain('href="/conversations/p2"');
    expect(card).toContain('href="/map?theme=th-a&amp;conversation=p2"'); // its main theme, keeping it selected
    expect(card).toContain('href="/map?theme=th-d&amp;conversation=p2"'); // the theme it touches on
    expect(card).toContain('href="/graph?focus=p2"');
    expect(card).toContain('aria-label="Explore connections: Conversation p2"');
    expect(card).toContain('href="/graph?conversation=p2"'); // the landscape, with it selected (G1f)
    expect(card).toContain('aria-label="Show in the landscape: Conversation p2"');
    expect(card).toContain('href="/map?theme=th-a"'); // Clear: the theme stays
    expect(panel).toMatch(/<li[^>]*aria-current="true"[^>]*data-picked=""><a[^>]*href="\/conversations\/p2"/);
    expect(panel.match(/aria-current="true"/g)).toHaveLength(1);
  });

  it("no other row gets a control of its own", () => {
    const panel = picked("p2", { theme: "th-a" });
    const card = panel.split('data-testid="selected-conversation"')[1]!.split("</section>")[0]!;
    // The card's two graph links (focus mode and landscape), and none anywhere else.
    expect(card.match(/href="\/graph/g)).toHaveLength(2);
    expect(panel.match(/href="\/graph/g)).toHaveLength(2);
  });
});

describe("grouping switch", () => {
  const html = (q: Record<string, string>) => renderToStaticMarkup(<MethodSwitch params={parseAtlasParams(q)} />);

  it("the section map is the default; whole conversations are one link away (D4.1e)", () => {
    const s = html({});
    expect(s).toContain('aria-label="Grouping"');
    const sections = link(s, "Sections");
    expect(sections).toContain('aria-current="page"');
    expect(sections).toContain('href="/map"');
    const whole = link(s, "Whole conversations");
    expect(whole).toContain('href="/map?method=conversations"');
    expect(whole).not.toContain("aria-current");
    expect(s).not.toContain("experimental");
    // Sections first: the default leads.
    expect(s.indexOf(">Sections<")).toBeLessThan(s.indexOf(">Whole conversations<"));
  });

  it("marks the requested method, keeps the small-screen view and drops the selection", () => {
    const s = html({ method: "conversations", theme: "th-a", view: "map" });
    expect(link(s, "Whole conversations")).toContain('aria-current="page"');
    expect(link(s, "Whole conversations")).toContain('href="/map?method=conversations&amp;view=map"');
    expect(link(s, "Sections")).toContain('href="/map?view=map"');
    expect(s).not.toContain("theme=");
  });

  it("the k-means baseline is neither", () => {
    expect(html({ method: "kmeans" })).not.toContain("aria-current");
  });

  it("keeps the section map's evaluation configuration both ways (D4.1d)", () => {
    const s = html({ config: "adaptive" });
    expect(link(s, "Whole conversations")).toContain('href="/map?method=conversations&amp;config=adaptive"');
    expect(link(s, "Sections")).toContain('href="/map?config=adaptive"');
  });
});

describe("configuration switch (D4.1d)", () => {
  const html = (q: Record<string, string>) => renderToStaticMarkup(<ConfigSwitch params={parseAtlasParams(q)} />);

  it("offers A, B and C, marks the current one (C by default), and is a labelled navigation", () => {
    const s = html({});
    expect(s).toContain('aria-label="Section map configuration"');
    expect(link(s, "C: Adaptive themes + chunk votes")).toContain('aria-current="page"');
    expect(link(s, "C: Adaptive themes + chunk votes")).toContain('href="/map"');
    expect(link(s, "A: Baseline")).toContain('href="/map?config=baseline"');
    expect(link(s, "B: Adaptive themes")).toContain('href="/map?config=adaptive"');
    expect(link(html({ config: "adaptive" }), "B: Adaptive themes")).toContain('aria-current="page"');
  });

  it("keeps the selection and the small-screen view, drops the long list", () => {
    const s = html({ config: "adaptive", theme: "th-a", topic: "th-a.tp-x", view: "map", all: "1" });
    expect(link(s, "C: Adaptive themes + chunk votes")).toContain('href="/map?theme=th-a&amp;topic=th-a.tp-x&amp;view=map"');
    expect(link(s, "A: Baseline")).toContain('href="/map?config=baseline&amp;theme=th-a&amp;topic=th-a.tp-x&amp;view=map"');
    expect(s).not.toContain("all=1");
  });

  it("keeps the naming (D4.1d.1)", () => {
    expect(link(html({ naming: "original" }), "B: Adaptive themes")).toContain('href="/map?config=adaptive&amp;naming=original"');
  });
});

describe("naming switch (D4.1d.1)", () => {
  const html = (q: Record<string, string>) => renderToStaticMarkup(<NamingSwitch params={parseAtlasParams(q)} />);

  it("offers the original and the improved names, marks the current one (improved by default), and is a labelled navigation", () => {
    const s = html({});
    expect(s).toContain('aria-label="Theme naming"');
    expect(link(s, "Improved")).toContain('aria-current="page"');
    expect(link(s, "Improved")).toContain('href="/map"');
    expect(link(s, "Original")).toContain('href="/map?naming=original"');
    expect(link(s, "Original")).not.toContain("aria-current");
    expect(link(html({ naming: "original" }), "Original")).toContain('aria-current="page"');
  });

  it("changes names only: keeps the grouping, its configuration, the selection and the view", () => {
    const s = html({ method: "sections", config: "baseline", theme: "th-a", topic: "th-a.tp-x", view: "map", all: "1" });
    expect(link(s, "Original")).toContain('href="/map?config=baseline&amp;naming=original&amp;theme=th-a&amp;topic=th-a.tp-x&amp;view=map"');
    expect(link(html({ method: "conversations", theme: "th-b", naming: "original" }), "Improved")).toContain('href="/map?method=conversations&amp;theme=th-b"');
    expect(s).not.toContain("all=1");
  });

  it("is kept by the grouping switch both ways", () => {
    const s = renderToStaticMarkup(<MethodSwitch params={parseAtlasParams({ naming: "original" })} />);
    expect(link(s, "Whole conversations")).toContain('href="/map?method=conversations&amp;naming=original"');
    expect(link(s, "Sections")).toContain('href="/map?naming=original"');
  });
});

describe("fallback note", () => {
  it("says why the section map isn't shown, what is shown instead and what that means (D4.1e)", () => {
    const big = renderToStaticMarkup(<FallbackNote fallback={{ reason: "too-many-sections", sections: 9123, limit: 8000 }} />);
    expect(big).toContain('role="status"');
    const instead = "Showing whole conversations instead: each conversation is listed under one theme, so the themes it only touches on aren&#x27;t shown.";
    expect(big).toContain(`Grouping by sections isn&#x27;t available for an archive this size (9,123 sections; the limit is 8,000). ${instead}`);
    const failed = renderToStaticMarkup(<FallbackNote fallback={{ reason: "section-map-failed" }} />);
    expect(failed).toContain(`Grouping by sections couldn&#x27;t be prepared this time; it will be tried again in a few minutes. ${instead}`);
  });
});
