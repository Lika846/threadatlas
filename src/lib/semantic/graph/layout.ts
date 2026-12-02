/**
 * The knowledge graph's layout (G1): deterministic and radial, computed from the graph alone, so
 * the same graph always looks the same and it can be tested without a browser. Pure.
 *
 * - The focus is in the centre; its similar conversations on a ring around it, most similar at
 *   the top, then clockwise.
 * - An expanded conversation's new neighbours fan out behind it, away from the centre.
 * - Theme nodes sit on an outer ring, each towards the conversations that belong to it.
 *
 * **Stability.** Conversations are placed one at a time, in the order the graph added them (the
 * focus, its neighbours, then each expansion in URL order), and a placed node never moves: a new
 * node takes the first free spot near where it belongs. So expanding a conversation adds nodes
 * without moving any that were shown. Theme nodes follow their members and may shift.
 *
 * Positions are node centres, in pixels.
 */

export type Point = { x: number; y: number };
export type LayoutInput = {
  /** In the order the graph added them, the focus first. */
  conversations: readonly { id: string; parent: string | null }[];
  /** In the order the graph added them, with the conversations shown linked to each. */
  themes: readonly { id: string; members: readonly string[] }[];
};
export type Layout = { conversations: Map<string, Point>; themes: Map<string, Point> };

/** Node sizes used for spacing (the drawing renders them at most this large). */
export const NODE_SIZE = { focus: { w: 220, h: 64 }, conversation: { w: 200, h: 56 }, theme: { w: 180, h: 40 } } as const;
const STEP = 280;
const SPREAD = 0.42;
const MARGIN = 16;

type Box = Point & { w: number; h: number };
const overlaps = (a: Box, b: Box) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + MARGIN && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + MARGIN;
const polar = (r: number, angle: number): Point => ({ x: Math.round(r * Math.cos(angle)), y: Math.round(r * Math.sin(angle)) });

/** The first spot near (`r`, `angle`) that overlaps no placed box: small turns first, then further out. */
function freeSpot(placed: readonly Box[], r: number, angle: number, size: { w: number; h: number }, turn: number): Point {
  const offsets = [0, 1, -1, 2, -2, 3, -3];
  for (let ring = 0; ring < 16; ring++)
    for (const k of offsets) {
      const p = polar(r + (ring * STEP) / 2, angle + k * turn);
      if (!placed.some((b) => overlaps(b, { ...p, ...size }))) return p;
    }
  return polar(r + 8 * STEP, angle);
}

export function radialLayout(input: LayoutInput): Layout {
  const conversations = new Map<string, Point>();
  const angleOf = new Map<string, number>();
  const radiusOf = new Map<string, number>();
  const placed: Box[] = [];
  const children = new Map<string, string[]>();
  for (const c of input.conversations) if (c.parent !== null) children.set(c.parent, [...(children.get(c.parent) ?? []), c.id]);

  const focus = input.conversations[0];
  if (focus) {
    conversations.set(focus.id, { x: 0, y: 0 });
    radiusOf.set(focus.id, 0);
    placed.push({ x: 0, y: 0, ...NODE_SIZE.focus });
  }
  for (const c of input.conversations.slice(1)) {
    const parent = c.parent ?? focus?.id ?? "";
    const siblings = children.get(parent) ?? [c.id];
    const i = siblings.indexOf(c.id);
    const k = siblings.length;
    let angle: number;
    let r: number;
    if (parent === focus?.id) {
      angle = -Math.PI / 2 + (i * 2 * Math.PI) / k;
      r = STEP;
    } else {
      angle = (angleOf.get(parent) ?? 0) + (i - (k - 1) / 2) * SPREAD;
      r = (radiusOf.get(parent) ?? 0) + STEP;
    }
    const p = freeSpot(placed, r, angle, NODE_SIZE.conversation, SPREAD / 2);
    conversations.set(c.id, p);
    angleOf.set(c.id, Math.atan2(p.y, p.x));
    radiusOf.set(c.id, Math.hypot(p.x, p.y));
    placed.push({ ...p, ...NODE_SIZE.conversation });
  }

  const themes = new Map<string, Point>();
  const outer = Math.max(STEP, ...radiusOf.values()) + STEP * 0.8;
  input.themes.forEach((t, ti) => {
    // Towards its members (the focus has no direction of its own).
    let x = 0;
    let y = 0;
    for (const m of t.members) {
      const a = angleOf.get(m);
      if (a !== undefined) {
        x += Math.cos(a);
        y += Math.sin(a);
      }
    }
    const angle = Math.hypot(x, y) > 1e-6 ? Math.atan2(y, x) : Math.PI / 2 + ti * 0.5;
    const p = freeSpot(placed, outer, angle, NODE_SIZE.theme, 0.12);
    themes.set(t.id, p);
    placed.push({ ...p, ...NODE_SIZE.theme });
  });
  return { conversations, themes };
}
