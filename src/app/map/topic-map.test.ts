import { describe, expect, it } from "vitest";
import { FIT_MIN_ZOOM, fitsAt, layout, revealViewport, viewportFor, type AtlasMapData, type MapTheme, type Viewport } from "./topic-map";

const theme = (id: string, selected = false, topics = 0, more = 0): MapTheme => ({
  id,
  name: `Theme ${id}`,
  count: 10,
  href: `/map?theme=${id}`,
  selected,
  topics: Array.from({ length: topics }, (_, i) => ({ id: `${id}.tp-${i}`, label: `Topic ${i}`, fullName: `Topic ${i}`, count: 2, href: `/map?theme=${id}&topic=${id}.tp-${i}`, selected: false })),
  moreTopics: more,
  moreHref: more > 0 ? `/map?theme=${id}` : null,
});
const data = (themes: MapTheme[]): AtlasMapData => ({ total: 100, homeHref: "/map", themes });

describe("layout (the map)", () => {
  it("lists nodes in reading order: centre, then each theme followed by its topics", () => {
    const { nodes, edges } = layout(data([theme("a"), theme("b", true, 2, 3), theme("c")]));
    expect(nodes.map((n) => n.id)).toEqual(["root", "theme:a", "theme:b", "topic:b.tp-0", "topic:b.tp-1", "more:b", "theme:c"]);
    expect(edges.every((e) => e.focusable === false)).toBe(true); // no edge is a focus stop
  });

  it("puts themes on alternate sides, and a selected theme's topics beside it, outwards", () => {
    const { nodes } = layout(data([theme("a", true, 1), theme("b")]));
    const at = (id: string) => nodes.find((n) => n.id === id)!.position;
    expect(at("theme:a").x).toBeGreaterThan(0);
    expect(at("theme:b").x).toBeLessThan(0);
    expect(at("topic:a.tp-0").x).toBeGreaterThan(at("theme:a").x);
  });
});

describe("layout keeps every theme in place (UX audit F9)", () => {
  const themes = (selected: string | null) => ["a", "b", "c", "d", "e", "f", "g"].map((id) => theme(id, id === selected, id === selected ? 12 : 0, id === selected ? 4 : 0));
  const positions = (selected: string | null) =>
    Object.fromEntries(
      layout(data(themes(selected)))
        .nodes.filter((n) => n.id === "root" || n.id.startsWith("theme:"))
        .map((n) => [n.id, n.position]),
    );

  it("opening, closing or switching a theme moves no theme and not the centre", () => {
    const closed = positions(null);
    for (const id of ["a", "d", "g"]) expect(positions(id)).toEqual(closed);
  });

  it("the selected theme's topics are centred on it, in the outer column", () => {
    const { nodes } = layout(data(themes("c")));
    const at = (id: string) => nodes.find((n) => n.id === id)!.position;
    const column = nodes.filter((n) => n.id.startsWith("topic:c.") || n.id === "more:c").map((n) => n.position);
    expect(column).toHaveLength(13);
    expect(new Set(column.map((p) => p.x))).toEqual(new Set([at("topic:c.tp-0").x]));
    expect(Math.abs(at("topic:c.tp-0").x)).toBeGreaterThan(Math.abs(at("theme:c").x));
    const mid = (Math.min(...column.map((p) => p.y)) + Math.max(...column.map((p) => p.y))) / 2;
    expect(mid).toBeCloseTo(at("theme:c").y, 6);
    // Nothing else lives in the outer column.
    expect(nodes.filter((n) => n.position.x === at("topic:c.tp-0").x && !column.includes(n.position))).toEqual([]);
  });
});

describe("revealViewport: the smallest camera move (UX audit F9)", () => {
  const W = 800;
  const H = 600;
  const opts = { minZoom: FIT_MIN_ZOOM, padding: 0.05 };
  const branch = (topics: number) => {
    const { nodes } = layout(data([theme("a", true, topics), theme("b")]));
    return { nodes: nodes.filter((n) => n.id === "theme:a" || n.id.startsWith("topic:")), anchor: nodes.find((n) => n.id === "theme:a")! };
  };
  const screen = (v: Viewport, x: number, y: number) => [x * v.zoom + v.x, y * v.zoom + v.y];

  it("doesn't move when the branch is already in view", () => {
    const { nodes } = branch(3);
    const v = viewportFor(nodes, W, H, { minZoom: 0.5, maxZoom: 1, padding: 0.1 })!;
    expect(revealViewport(v, nodes, W, H, opts)).toBeNull();
  });

  it("keeps the zoom when the branch fits, and pans only as far as needed", () => {
    const { nodes } = branch(3);
    const current = { x: -600, y: 300, zoom: 1 }; // the view has moved right: the branch is off its left edge
    const v = revealViewport(current, nodes, W, H, opts)!;
    expect(v.zoom).toBe(1);
    expect(v.y).toBe(current.y); // it was already in view vertically
    const left = Math.min(...nodes.map((n) => n.position.x - 144));
    expect(left * v.zoom + v.x).toBeCloseTo(W * 0.05, 6); // just inside the left edge
    expect(revealViewport(v, nodes, W, H, opts)).toBeNull(); // and now it is in view
  });

  it("zooms out only as far as needed; zooms in only from below the readable minimum, to it", () => {
    const { nodes } = branch(8);
    const v = revealViewport({ x: 0, y: 0, zoom: 1.6 }, nodes, W, H, opts)!;
    expect(v.zoom).toBeLessThan(1.6);
    expect(v.zoom).toBeGreaterThanOrEqual(FIT_MIN_ZOOM);
    expect(fitsAt(nodes, v.zoom, W, H, 0.05)).toBe(true);
    expect(revealViewport(v, nodes, W, H, opts)).toBeNull();
    const far = revealViewport({ x: 5000, y: 5000, zoom: 1 }, nodes, W, H, opts)!;
    expect(far.zoom).toBe(1); // it fits at the user's zoom: kept, not raised
    // An overview below the readable minimum (a large map in a small window): the branch is in
    // view but unreadable, so the zoom is raised to the minimum, and no further.
    const overview = viewportFor(nodes, W, H, { minZoom: 0.3, maxZoom: 0.5, padding: 0.1 })!;
    expect(overview.zoom).toBeLessThan(FIT_MIN_ZOOM);
    const raised = revealViewport(overview, nodes, W, H, opts)!;
    expect(raised.zoom).toBe(FIT_MIN_ZOOM);
    expect(revealViewport(raised, nodes, W, H, opts)).toBeNull();
  });

  it("a theme too large for the readable minimum: minimum zoom, the top in view, the theme in view, the rest by panning", () => {
    const { nodes, anchor } = branch(12);
    const small = 400; // a short canvas: 13 rows never fit at the minimum zoom
    expect(fitsAt(nodes, FIT_MIN_ZOOM, W, small, 0.05)).toBe(false);
    const v = revealViewport({ x: 0, y: 0, zoom: 1.1 }, nodes, W, small, { ...opts, anchor })!;
    expect(v.zoom).toBe(FIT_MIN_ZOOM);
    const top = Math.min(...nodes.map((n) => n.position.y - (n.type === "theme" ? 22 : 18)));
    expect(top * v.zoom + v.y).toBeCloseTo(small * 0.05, 6);
    const [ax, ay] = screen(v, anchor.position.x, anchor.position.y);
    expect(ax).toBeGreaterThan(0);
    expect(ax).toBeLessThan(W);
    expect(ay).toBeGreaterThan(0);
    expect(ay).toBeLessThan(small);
  });

  it("too narrow for the branch: the theme's side is aligned, so the theme stays in view", () => {
    const { nodes, anchor } = branch(2);
    const narrow = 400;
    const v = revealViewport({ x: 0, y: 300, zoom: 1 }, nodes, narrow, H, { ...opts, anchor })!;
    expect(v.zoom).toBe(FIT_MIN_ZOOM);
    const [ax] = screen(v, anchor.position.x - 144, anchor.position.y);
    expect(ax).toBeCloseTo(narrow * 0.05, 6); // the theme's left edge at the left padding
  });

  it("does nothing for an empty or hidden canvas", () => {
    expect(revealViewport({ x: 0, y: 0, zoom: 1 }, [], W, H, opts)).toBeNull();
    expect(revealViewport({ x: 0, y: 0, zoom: 1 }, branch(2).nodes, 0, 0, opts)).toBeNull();
  });
});

describe("viewportFor", () => {
  it("fits what fits, centred, at most at maxZoom", () => {
    const { nodes } = layout(data([theme("a"), theme("b")]));
    const v = viewportFor(nodes, 1600, 900, { minZoom: 0.6, maxZoom: 1.1, padding: 0.05 })!;
    expect(v.zoom).toBe(1.1);
  });

  it("never zooms below the floor for a large selection, and keeps the selected theme's top in view", () => {
    const { nodes } = layout(data([theme("a", true, 12, 5)]));
    const selection = nodes.filter((n) => n.id !== "root");
    const v = viewportFor(selection, 800, 400, { minZoom: FIT_MIN_ZOOM, maxZoom: 1.1, padding: 0.05 })!;
    expect(v.zoom).toBe(FIT_MIN_ZOOM);
    const top = Math.min(...selection.map((n) => n.position.y - 20));
    expect(top * v.zoom + v.y).toBeGreaterThanOrEqual(0); // the top of the selection is on screen
  });

  it("does nothing for an empty or hidden canvas", () => {
    expect(viewportFor([], 800, 600, { minZoom: 0.6, maxZoom: 1, padding: 0 })).toBeNull();
    expect(viewportFor(layout(data([theme("a")])).nodes, 0, 0, { minZoom: 0.6, maxZoom: 1, padding: 0 })).toBeNull();
  });
});

describe("layout: related themes on the section map (D4.1c)", () => {
  const related = (t: MapTheme): MapTheme => ({ ...t, related: true });

  it("draws dashed lines from the selected theme to its related themes only", () => {
    const { edges } = layout(data([theme("a", true), related(theme("b")), theme("c"), related(theme("d"))]));
    const rel = edges.filter((e) => e.id.startsWith("e:rel:"));
    expect(rel.map((e) => [e.source, e.target, e.sourceHandle, e.targetHandle])).toEqual([
      ["theme:a", "theme:b", "rel-s", "rel-t"],
      ["theme:a", "theme:d", "rel-s", "rel-t"],
    ]);
    expect(rel.every((e) => e.focusable === false && String(e.style?.strokeDasharray).length > 0)).toBe(true);
  });

  it("no lines without a selection, and none on the conversation map", () => {
    expect(layout(data([related(theme("a")), related(theme("b"))])).edges.some((e) => e.id.startsWith("e:rel:"))).toBe(false);
    expect(layout(data([theme("a", true), theme("b")])).edges.some((e) => e.id.startsWith("e:rel:"))).toBe(false);
  });
});
