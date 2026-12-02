/**
 * D3a: role-aware section vectors, an experiment (`npm run diagnose:intent`,
 * `docs/spikes/d3a-intent/`). Read-only; nothing is stored and the production grouping is
 * unchanged.
 *
 * D2 describes a section by the plain mean of its chunks, so whoever wrote more decides: a long
 * assistant answer (code, logs, boilerplate) outweighs a one-line question. Here the two roles
 * are averaged separately and then mixed with a fixed user weight w:
 *
 *   v = normalise(w · û + (1 − w) · â),  û = normalise(Σ user chunks),  â = normalise(Σ other chunks)
 *
 * Every chunk vector is the map's own (language-corrected unit vector); only the mixing changes.
 * The chunks, the D2 sections, the tree and its cut rules stay as they are.
 *
 * **Which chunks:**
 * - *user*: the user chunks D2 already uses (long, not boilerplate).
 * - *assistant*: every other used chunk (assistant, tool, system).
 * - *context*: short user chunks D2 leaves out ("continue", "yes please"). They are used only
 *   when a section has no other user chunk, because they carry little subject on their own.
 *
 * **Missing roles:** a section with only one role (or only context) takes that role's average
 * whatever w is, so w = 1 on a section without user text falls back to the assistant's.
 */
export const USER_WEIGHTS = [1, 0.75, 0.5, 0.25, 0] as const;
export const INTENT_VARIANTS = ["d2", "u100", "u75", "u50", "u25", "u0"] as const;
export type IntentVariant = (typeof INTENT_VARIANTS)[number];

/** The user weight of a variant; null for D2's plain mean. */
export function userWeightOf(v: IntentVariant): number | null {
  return v === "d2" ? null : Number(v.slice(1)) / 100;
}

/** A section's chunks by role (corrected unit vectors). */
export type RoleChunks = { user: readonly Float64Array[]; assistant: readonly Float64Array[]; context: readonly Float64Array[] };
export type UserSource = "used" | "context" | "none";

function normalisedSum(vs: readonly Float64Array[]): Float64Array | null {
  if (vs.length === 0) return null;
  const s = new Float64Array(vs[0]!.length);
  for (const v of vs) for (let d = 0; d < s.length; d++) s[d]! += v[d]!;
  let l = 0;
  for (const x of s) l += x * x;
  l = Math.sqrt(l);
  if (l === 0) return null;
  return s.map((x) => x / l);
}

/** A section's per-role averages (normalised; null when the role has no chunk). */
export type RoleSums = { user: Float64Array | null; assistant: Float64Array | null; context: Float64Array | null };

export function roleSums(rc: RoleChunks): RoleSums {
  return { user: normalisedSum(rc.user), assistant: normalisedSum(rc.assistant), context: normalisedSum(rc.context) };
}

/** A section's role-weighted vector, and where its user part came from. */
export function roleVector(rc: RoleChunks, userWeight: number): { vector: Float64Array; user: UserSource; assistant: boolean } {
  return mixRoles(roleSums(rc), userWeight);
}

/** The same from precomputed role averages (one pass over the chunks serves every weight). */
export function mixRoles(sums: RoleSums, userWeight: number): { vector: Float64Array; user: UserSource; assistant: boolean } {
  let u = sums.user;
  let source: UserSource = "used";
  if (!u) {
    u = sums.context;
    source = u ? "context" : "none";
  }
  const a = sums.assistant;
  if (!u && !a) throw new Error("a section without chunks");
  let v = u && a ? Float64Array.from(u, (x, d) => userWeight * x + (1 - userWeight) * a[d]!) : (u ?? a)!;
  const len = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  v = len > 0 ? v.map((x) => x / len) : (a ?? u)!; // opposite halves cancelling: keep the assistant's
  return { vector: v, user: source, assistant: a !== null };
}

/**
 * Adjusted Rand index of two assignments; negative ids (outside every group) are singletons.
 * 1 = identical, about 0 = no more agreement than chance.
 */
export function adjustedRand(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = a.length;
  const key = (x: number, i: number) => (x < 0 ? -1 - i : x);
  const table = new Map<string, number>();
  const ra = new Map<number, number>();
  const rb = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const x = key(a[i]!, i);
    const y = key(b[i]!, i);
    table.set(`${x} ${y}`, (table.get(`${x} ${y}`) ?? 0) + 1);
    ra.set(x, (ra.get(x) ?? 0) + 1);
    rb.set(y, (rb.get(y) ?? 0) + 1);
  }
  const c2 = (k: number) => (k * (k - 1)) / 2;
  const sum = (m: Iterable<number>) => [...m].reduce((s, k) => s + c2(k), 0);
  const index = sum(table.values());
  const [sa, sb] = [sum(ra.values()), sum(rb.values())];
  const expected = (sa * sb) / (c2(n) || 1);
  const max = (sa + sb) / 2;
  return max === expected ? 1 : (index - expected) / (max - expected);
}
