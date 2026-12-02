/**
 * How well each section fits its theme, and group numbering. Pure, erasable syntax and relative
 * `.ts` imports only, so the map's worker thread can load it (`hierarchy-worker.ts`).
 *
 * **Margins** (`themeMargins`): a section's average similarity to the rest of its theme minus
 * its highest average similarity to another theme. Computed from each theme's sum vector (the
 * sum of dot products is the dot product with the sum), so no S × S matrix is needed.
 */
import { dot } from "./vec.ts";

/** Themes of sections: a theme number (≥ 0) per section, or −1. */
export type ThemeCut = { theme: Int32Array; themes: number };

/** Group ids ≥ 0 for groups of two or more (numbered largest first, then by first member), −1 for the rest. */
export function groupsOfTwo(cut: readonly number[]): { id: Int32Array; k: number } {
  const members = new Map<number, number[]>();
  cut.forEach((g, i) => {
    let m = members.get(g);
    if (!m) members.set(g, (m = []));
    m.push(i);
  });
  const groups = [...members.values()].filter((m) => m.length >= 2).sort((a, b) => b.length - a.length || a[0]! - b[0]!);
  const id = new Int32Array(cut.length).fill(-1);
  groups.forEach((m, k) => m.forEach((i) => (id[i] = k)));
  return { id, k: groups.length };
}

/** Each member's average similarity to the rest of its theme (`own`), and that minus its best other theme (`margin`). NaN outside themes. */
export function themeMargins(centred: readonly Float64Array[], cut: ThemeCut): { own: Float64Array; margin: Float64Array } {
  const n = centred.length;
  const dims = centred[0]?.length ?? 0;
  const k = cut.themes;
  const count = new Float64Array(k);
  const sum = Array.from({ length: k }, () => new Float64Array(dims));
  for (let i = 0; i < n; i++) {
    const t = cut.theme[i]!;
    if (t < 0) continue;
    count[t]!++;
    for (let d = 0; d < dims; d++) sum[t]![d]! += centred[i]![d]!;
  }
  const own = new Float64Array(n).fill(NaN);
  const margin = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    const ti = cut.theme[i]!;
    if (ti < 0) continue;
    const a = count[ti]! > 1 ? (dot(centred[i]!, sum[ti]!) - dot(centred[i]!, centred[i]!)) / (count[ti]! - 1) : NaN;
    let b = -Infinity;
    for (let t = 0; t < k; t++) if (t !== ti && count[t]! > 0) b = Math.max(b, dot(centred[i]!, sum[t]!) / count[t]!);
    own[i] = a;
    margin[i] = a - b;
  }
  return { own, margin };
}
