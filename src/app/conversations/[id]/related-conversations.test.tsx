import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { RelatedResult } from "@/lib/semantic/related/related";
import { RelatedConversations } from "./related-conversations";

// The pending state's refresh needs the App Router, which a static render doesn't have.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

const html = (result: RelatedResult | null | "pending") => renderToStaticMarkup(<RelatedConversations result={result} conversationId="c1" />);

describe("RelatedConversations", () => {
  it("lists related conversations in the given order, with links, and the passages under 'Why related'", () => {
    const out = html({
      status: "ok",
      related: [
        {
          id: "c2",
          title: "Hiking boots or trail runners",
          updatedAtSec: 1_700_000_000,
          similarity: 0.53,
          evidence: {
            focus: { text: "… Trail shoes grip better on wet rock …", messageNumber: 2, href: "/conversations/c1#m-2" },
            other: { text: "Boots support the ankle on long descents", messageNumber: 4, href: "/conversations/c2#m-4" },
          },
        },
        { id: "c3", title: null, updatedAtSec: null, similarity: 0.4, evidence: null },
      ],
    });
    expect(out).toContain('<h2 id="related-title"');
    expect(out).toContain('href="/conversations/c2"');
    expect(out.indexOf("/conversations/c2")).toBeLessThan(out.indexOf("/conversations/c3"));
    expect(out).toContain("Untitled conversation");
    expect(out.match(/<details/g)).toHaveLength(1); // only the link with evidence
    expect(out).toContain("Why related?");
    expect(out).toContain('href="/conversations/c1#m-2"');
    expect(out).toContain('href="/conversations/c2#m-4"');
    expect(out).toContain("message 4");
    expect(out).not.toContain("0.53"); // no scores or confidence labels yet
  });

  it("renders passages as text, never as markup", () => {
    const out = html({
      status: "ok",
      related: [{ id: "c2", title: "<b>t</b>", updatedAtSec: null, similarity: 0.5, evidence: { focus: { text: '<img src=x onerror="alert(1)">', messageNumber: 1, href: "/conversations/c1#m-1" }, other: { text: "<script>x</script>", messageNumber: 1, href: "/conversations/c2#m-1" } } }],
    });
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<script>");
    expect(out).not.toContain("<b>t</b>");
    expect(out).toContain("&lt;script&gt;");
  });

  it("shows passages as plain text: Markdown syntax goes, code and the message link stay (UX audit F17)", () => {
    const out = html({
      status: "ok",
      related: [
        {
          id: "c2",
          title: "Sourdough",
          updatedAtSec: null,
          similarity: 0.5,
          evidence: {
            focus: { text: "**Short answer:** let it *rest* overnight.", messageNumber: 2, href: "/conversations/c1#m-2" },
            other: { text: "```python\nhydration = water / flour * 100\n```", messageNumber: 3, href: "/conversations/c2#m-3" },
          },
        },
      ],
    });
    expect(out).toContain("Short answer: let it rest overnight.");
    expect(out).toContain("hydration = water / flour * 100");
    expect(out).not.toContain("**");
    expect(out).not.toContain("```");
    expect(out).toContain('href="/conversations/c1#m-2"');
    expect(out).toContain('href="/conversations/c2#m-3"');
  });

  it.each([
    [{ status: "ok", related: [] } as RelatedResult, "No close conversations."],
    [{ status: "not-indexed" } as RelatedResult, "isn&#x27;t in the semantic index"],
    [{ status: "no-index" } as RelatedResult, "once your conversations are indexed"],
    [null, "could not be loaded"],
  ])("states: %j", (result, text) => {
    const out = html(result);
    expect(out).toContain("Related conversations");
    expect(out).toContain(text);
    expect(out).not.toContain("<ol");
  });

  it("while being found (G1c.1): a status line with a link to check again", () => {
    const out = renderToStaticMarkup(<RelatedConversations result="pending" conversationId="c1" pageHref="/conversations/c1?page=2" />);
    expect(out).toContain('role="status"');
    expect(out).toContain("Finding related conversations");
    expect(out).toContain('href="/conversations/c1?page=2#related-title"');
    expect(out).toContain("Check again");
  });

  // Regression (G1d blocked): the graph's only entry points start here, so they must not wait for
  // the related list. Hidden while it was being found or couldn't be loaded, the graph was
  // unreachable from the whole app.
  it("links to the knowledge graph and the map unless the conversation can't be in the graph (G1)", () => {
    const shown: (RelatedResult | null | "pending")[] = [{ status: "ok", related: [] }, { status: "ok", related: [{ id: "c2", title: "t", updatedAtSec: null, similarity: 0.5, evidence: null }] }, "pending", null];
    for (const result of shown) {
      const out = renderToStaticMarkup(<RelatedConversations result={result} conversationId="c1" />);
      expect(out).toContain('href="/graph?focus=c1"');
      expect(out).toContain('href="/map?conversation=c1"');
      expect(out).toContain("Explore connections");
    }
    for (const result of [{ status: "not-indexed" }, { status: "no-index" }] as RelatedResult[]) {
      const out = html(result);
      expect(out).not.toContain("/graph");
      expect(out).not.toContain("conversation=c1");
    }
  });
});
