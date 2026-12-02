import { describe, expect, it } from "vitest";
import { graphHref, OPEN_PARSE_LIMIT, parseGraphParams } from "./graph-params";

describe("graph URL state", () => {
  it("round-trips focus, expansions in order, hidden themes and the view", () => {
    const p = { focus: "cabc123", open: ["c2", "c1"], themes: false, view: "graph" as const };
    const href = graphHref(p);
    expect(href).toBe("/graph?focus=cabc123&open=c2%2Cc1&themes=hide&view=graph");
    expect(parseGraphParams(Object.fromEntries(new URL(href, "http://x").searchParams))).toEqual(p);
  });

  it("defaults: themes shown, the list view, nothing expanded", () => {
    expect(parseGraphParams({ focus: "c1" })).toEqual({ focus: "c1", open: [], themes: true, view: "list" });
    expect(graphHref({ focus: "c1" })).toBe("/graph?focus=c1");
  });

  it("ignores invalid ids, repeats, the focus itself and more than the parse limit; never echoes them", () => {
    const many = Array.from({ length: 20 }, (_, i) => `c${i}`);
    const p = parseGraphParams({ focus: "c1", open: ["../x", "c1", "c2", "c2", "<b>", ...many].join(",") });
    expect(p.open).toEqual(["c2", ...many.filter((x) => x !== "c1" && x !== "c2")].slice(0, OPEN_PARSE_LIMIT));
    expect(parseGraphParams({ focus: "<script>" }).focus).toBeNull();
    expect(parseGraphParams({ focus: ["a", "b"] }).focus).toBeNull();
    expect(parseGraphParams({ open: "c2" })).toEqual({ focus: null, open: [], themes: true, view: "list" });
  });
});
