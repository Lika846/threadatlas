// Long synthetic conversations chained from labelled short ones (D2, reused by D3a). Blocks of
// 3–4 conversations on one theme, chained turn by turn:
// - mixed: 2–3 blocks from different themes (abrupt switches);
// - gradual: block A, then 3 conversations of A and 3 of B alternating, then block B;
// - focused: 2–3 blocks from one theme;
// - related: 2 blocks from one theme, different topics (a subtle drift within a theme);
// - digression: block A, 1–3 conversations from another theme, block A again.
// Synthetic data only.
import { random, type Item } from "../mindmap/v3/shared-v3.mts";

export type Kind = "single" | "mixed" | "gradual" | "focused" | "related" | "digression";
export type Conv = {
  kind: Kind;
  item: Item;
  /** Per chunk (in item order): the theme label of the conversation it came from. */
  chunkLabel: string[];
  /** Labels that should be found (blocks), and the digression's label. */
  target: string[];
  digression: string | null;
  digressionChunks: number;
  /** Conversations in the digression (0 when none). */
  digressionParts: number;
  /** True switches as turn indices: [from, to] ranges (a gradual zone, or one turn). */
  switches: [number, number][];
};

export const theme1 = (c: Item) => c.themes[0]!;

/** Each message's role, from its chunks (messages without chunks count as assistant). */
export function rolesOf(c: Item): string[] {
  const roles: string[] = c.messages.map(() => "assistant");
  for (const k of c.chunks) roles[k.msg] = k.role;
  return roles;
}
/** Turn count of an item: user messages (at least one). */
const turnsIn = (c: Item) => Math.max(1, rolesOf(c).filter((r) => r === "user").length);

function chain(kind: Kind, parts: Item[], target: string[], digression: string | null, switchesAt: (turnStarts: number[]) => [number, number][], id: string): Conv {
  const messages: string[] = [];
  const chunks: Item["chunks"] = [];
  const chunkLabel: string[] = [];
  const turnStarts: number[] = [];
  let turns = 0;
  let digressionChunks = 0;
  for (const p of parts) {
    turnStarts.push(turns);
    const off = messages.length;
    messages.push(...p.messages);
    for (const k of p.chunks) {
      chunks.push({ ...k, msg: k.msg + off });
      chunkLabel.push(theme1(p));
      if (theme1(p) === digression) digressionChunks++;
    }
    turns += turnsIn(p);
  }
  const item: Item = { ...parts[0]!, id, title: null, messages, messageLangs: null, chunks, titleV: null, topics: [...new Set(parts.flatMap((p) => p.topics))], themes: [...new Set(parts.map(theme1))], oneoff: false };
  const digressionParts = digression === null ? 0 : parts.filter((p) => theme1(p) === digression).length;
  return { kind, item, chunkLabel, target, digression, digressionChunks, digressionParts, switches: switchesAt(turnStarts) };
}

/**
 * Composites from `base` (each part used within one composite at most once). `minPerTheme`: a
 * theme needs this many single-label conversations to be used (D2: 10).
 */
export function makeComposites(base: readonly Item[], seed: number, minPerTheme = 10): Conv[] {
  const eligible = base.filter((c) => !c.oneoff && c.themes.length === 1);
  const byTheme = new Map<string, Item[]>();
  for (const c of eligible) byTheme.set(theme1(c), [...(byTheme.get(theme1(c)) ?? []), c]);
  const themes = [...byTheme.keys()].filter((t) => byTheme.get(t)!.length >= minPerTheme).sort();
  const rnd = random(seed);
  const shuffle = <T,>(xs: T[]) => {
    for (let k = xs.length - 1; k > 0; k--) {
      const j = Math.floor(rnd() * (k + 1));
      [xs[k], xs[j]] = [xs[j]!, xs[k]!];
    }
    return xs;
  };
  const pick = (t: string, k: number, not: Item[] = []) => shuffle(byTheme.get(t)!.filter((c) => !not.includes(c))).slice(0, k);
  const out: Conv[] = [];
  let id = 0;
  for (let c = 0; c < 10; c++) {
    const ts = shuffle([...themes]).slice(0, 2 + (c % 2));
    const blocks = ts.map((t) => pick(t, 3 + Math.floor(rnd() * 2)));
    out.push(chain("mixed", blocks.flat(), ts, null, (st) => blocks.slice(1).map((_, b) => { const at = st[blocks.slice(0, b + 1).flat().length]!; return [at, at]; }), `mixed-${seed}-${id++}`));
  }
  for (let c = 0; c < 8; c++) {
    const [a, b] = shuffle([...themes]).slice(0, 2) as [string, string];
    const A1 = pick(a, 6);
    const B1 = pick(b, 6);
    const parts = [...A1.slice(0, 3), A1[3]!, B1[0]!, A1[4]!, B1[1]!, A1[5]!, B1[2]!, ...B1.slice(3)];
    out.push(chain("gradual", parts, [a, b], null, (st) => [[st[4]!, st[8]!]], `gradual-${seed}-${id++}`));
  }
  for (let c = 0; c < 8; c++) {
    const t = shuffle([...themes])[0]!;
    out.push(chain("focused", pick(t, 6 + (c % 2) * 3), [t], null, () => [], `focused-${seed}-${id++}`));
  }
  for (let c = 0; c < 8; c++) {
    const t = shuffle([...themes])[0]!;
    const byTopic = new Map<string, Item[]>();
    for (const x of byTheme.get(t)!) byTopic.set(x.topics[0]!, [...(byTopic.get(x.topics[0]!) ?? []), x]);
    const big = shuffle([...byTopic.values()].filter((l) => l.length >= 3)).slice(0, 2);
    if (big.length < 2) continue;
    const parts = [...shuffle([...big[0]!]).slice(0, 4), ...shuffle([...big[1]!]).slice(0, 4)];
    out.push(chain("related", parts, [t], null, () => [], `related-${seed}-${id++}`));
  }
  for (let c = 0; c < 12; c++) {
    const [a, b] = shuffle([...themes]).slice(0, 2) as [string, string];
    const main = pick(a, 8);
    const d = pick(b, 1 + (c % 3));
    out.push(chain("digression", [...main.slice(0, 4), ...d, ...main.slice(4)], [a], b, () => [], `digression-${seed}-${id++}`));
  }
  return out;
}
