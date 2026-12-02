import { describe, expect, it } from "vitest";
import { NODE_SIZE, radialLayout, type LayoutInput } from "./layout";

const conv = (id: string, parent: string | null) => ({ id, parent });
/** The focus with 5 neighbours, each expanded with 5 new ones, as far as the 40-node limit allows. */
function full(): LayoutInput {
  const conversations = [conv("f", null)];
  for (let i = 0; i < 5; i++) conversations.push(conv(`n${i}`, "f"));
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) conversations.push(conv(`n${i}.${j}`, `n${i}`));
  for (let j = 0; j < 3; j++) conversations.push(conv(`n0.0.${j}`, "n0.0"));
  const themes = Array.from({ length: 6 }, (_, t) => ({ id: `t${t}`, members: conversations.filter((_, k) => k % 6 === t).map((c) => c.id) }));
  return { conversations, themes };
}

type Box = { x: number; y: number; w: number; h: number };
const boxes = (input: LayoutInput) => {
  const l = radialLayout(input);
  const out: Box[] = [];
  input.conversations.forEach((c, i) => out.push({ ...l.conversations.get(c.id)!, ...(i === 0 ? NODE_SIZE.focus : NODE_SIZE.conversation) }));
  for (const t of input.themes) out.push({ ...l.themes.get(t.id)!, ...NODE_SIZE.theme });
  return out;
};
const overlap = (a: Box, b: Box) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;

describe("radialLayout", () => {
  it("puts the focus in the centre and its neighbours on a ring, the most similar at the top", () => {
    const l = radialLayout({ conversations: [conv("f", null), conv("a", "f"), conv("b", "f")], themes: [] });
    expect(l.conversations.get("f")).toEqual({ x: 0, y: 0 });
    const a = l.conversations.get("a")!;
    expect(a.x).toBe(0);
    expect(a.y).toBeLessThan(0);
    expect(Math.hypot(a.x, a.y)).toBeCloseTo(Math.hypot(l.conversations.get("b")!.x, l.conversations.get("b")!.y), 0);
  });

  it("no two nodes overlap, up to the node limit", () => {
    const input = full();
    expect(input.conversations.length + input.themes.length).toBe(40);
    const b = boxes(input);
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) expect(overlap(b[i]!, b[j]!), `${i} and ${j}`).toBe(false);
  });

  it("expanding a conversation never moves a conversation already placed", () => {
    const input = full();
    for (let n = 2; n < input.conversations.length; n++) {
      const before = radialLayout({ conversations: input.conversations.slice(0, n), themes: [] });
      const after = radialLayout({ conversations: input.conversations, themes: input.themes });
      for (const c of input.conversations.slice(0, n)) {
        // Siblings added together are placed together; a node's own position depends only on what came before it.
        const siblingsComplete = input.conversations.slice(0, n).filter((x) => x.parent === c.parent).length === input.conversations.filter((x) => x.parent === c.parent).length;
        if (siblingsComplete) expect(after.conversations.get(c.id)).toEqual(before.conversations.get(c.id));
      }
    }
  });

  it("places an expansion's neighbours behind it, away from the centre", () => {
    const l = radialLayout({ conversations: [conv("f", null), conv("a", "f"), conv("b", "f"), conv("a1", "a"), conv("a2", "a")], themes: [] });
    const r = (id: string) => Math.hypot(l.conversations.get(id)!.x, l.conversations.get(id)!.y);
    expect(r("a1")).toBeGreaterThan(r("a"));
    expect(r("a2")).toBeGreaterThan(r("a"));
  });

  it("is deterministic", () => {
    expect(radialLayout(full())).toEqual(radialLayout(full()));
  });
});
