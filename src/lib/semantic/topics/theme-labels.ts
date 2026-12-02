/**
 * Improved theme labels (D4.1d.1; the production names since D4.1e, `naming-config.ts`).
 * Server-only, pure.
 *
 * The candidate rule from the D4.1d naming audit (`docs/spikes/d4.1d-naming/`). It changes only
 * how a theme's name is chosen: never a group, and never the vocabulary or the model.
 *
 * 1. **Consistent representations.** A theme is its *mean* used chunk minus the archive's mean
 *    used chunk; each vocabulary name is its query vector minus the mean of its level (broad or
 *    specific). Raw passage-to-query cosines share large common components and are compressed
 *    into a narrow band (0.04–0.08 between a theme's best and worst name in the audit), too
 *    narrow to rank names reliably or to judge confidence; centred cosines separate them. Chunks
 *    are passage vectors as stored in the index (unit length, not language-corrected: correcting
 *    for language also removes the subject of a language with one subject, as the audit showed).
 * 2. **Nearest broad name, duplicates allowed.** Every theme takes its own nearest broad name,
 *    so a theme never inherits a name another theme didn't want; two themes may share one.
 * 3. **Mixed, from the members' content only.** The theme's members (conversations, or sections on
 *    the section map) are split into their two most different parts (two-means of the members'
 *    own mean chunks). The theme is **mixed** ("Mixed: Food and cooking · Programming and
 *    software") only when both parts hold `LABEL_RULE.mixed.minMembers` members and `minShare` of
 *    them, each part fits a *different* broad name clearly (step 4's test), and the parts are
 *    less similar than `maxSimilarity`. A coherent theme splits into parts with one name; a
 *    subject the vocabulary lacks splits into parts no name fits clearly. Low confidence alone
 *    is never taken as heterogeneity.
 * 4. **Subject.** Otherwise the nearest broad name is used when its similarity and its margin
 *    over the next broad name reach `LABEL_RULE.broad`.
 * 5. **Qualifier, when supported.** The nearest specific name is added ("Programming and
 *    software: Machine learning and AI") only when its similarity reaches
 *    `LABEL_RULE.qualifier.similarity` *and* it is the members' own nearest specific name for at
 *    least `share` of them, so it describes the theme rather than a few members. Otherwise the
 *    broad name stands alone; a qualifier is never forced.
 * 6. **Unmatched.** Neither mixed nor a clear subject: the vocabulary doesn't cover the theme.
 *    It is named from its content as the original rule's fallback is (its titles' words, then
 *    its most typical title), and not called mixed.
 * 7. **Distinguishable.** Themes that would show the same label get their title words (or a
 *    title) appended (`distinguishLabels`).
 *
 * The thresholds were set on the development fixture of the audit only
 * (`docs/spikes/d4.1d-naming/`, with merged clusters as mixed probes) and frozen before the
 * independent evaluation (`docs/spikes/d4.1d1-naming/`); they are exploratory and still to be
 * checked on a real archive.
 */
import { conceptVectors, type ConceptVector } from "./concept-names.ts";

/** Most rounds of the two-means split of a theme's members (mixed test). */
const SPLIT_ROUNDS = 10;

/** Bump with any change to the rule or its thresholds (part of the atlas's cache key). */
export const LABEL_RULE_VERSION = 1;

export const LABEL_RULE = {
  /** Centred cosine of the nearest broad name, and its margin over the second (D4.1d audit). */
  broad: { similarity: 0.2, margin: 0.05 },
  /** A specific name qualifies the broad one at this centred cosine, when it is also the nearest specific name of this share of the members. */
  qualifier: { similarity: 0.25, share: 0.5 },
  /** A theme is mixed when its two most different parts each hold this many members and this share of them, fit different broad names (each clearly), and are less similar than this. */
  mixed: { minMembers: 2, minShare: 0.2, maxSimilarity: 0.3 },
} as const;

/** What an improved label says and why. Similarities are centred cosines, rounded. */
export type ThemeLabel = {
  name: string;
  /** `subject`: a vocabulary name fits; `mixed`: parts fit different names; `unmatched`: no vocabulary name fits. */
  kind: "subject" | "mixed" | "unmatched";
  /** Where the name comes from (`words` and `title`: the theme's content, as the original fallback). */
  source: "vocabulary" | "mixed" | "words" | "title";
  /** The nearest broad name and its specific qualifier, when used. */
  broad: string | null;
  qualifier: string | null;
  /** The nearest broad name's similarity and its margin over the second. */
  similarity: number;
  margin: number;
  /** `mixed`: the broad names of its two largest parts. */
  subjects?: string[];
};

type Name = { name: string; vector: Float64Array; norm: number };
/** The vocabulary centred per level, for the improved rule. */
export type LabelVocabulary = { broad: Name[]; specific: Name[] };

const norm = (v: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i]! * v[i]!;
  return Math.sqrt(s);
};

/** The vocabulary with each level's mean subtracted, or null when its vectors don't match the model. */
export function labelVocabulary(vocabulary: readonly ConceptVector[] | null = conceptVectors()): LabelVocabulary | null {
  if (vocabulary === null || vocabulary.length === 0) return null;
  const level = (broad: boolean): Name[] => {
    const names = vocabulary.filter((c) => c.broad === broad);
    const dims = names[0]?.vector.length ?? 0;
    const mean = new Float64Array(dims);
    for (const c of names) for (let d = 0; d < dims; d++) mean[d]! += c.vector[d]! / names.length;
    return names.map((c) => {
      const vector = Float64Array.from(c.vector, (x, d) => x - mean[d]!);
      return { name: c.name, vector, norm: norm(vector) };
    });
  };
  const out = { broad: level(true), specific: level(false) };
  return out.broad.length >= 2 ? out : null;
}

/**
 * Centred mean chunk vectors of groups of units (conversations, or sections). `chunksOf(u)`: the
 * vector-cache indices of unit `u`'s used chunks; the archive's mean is over every unit's.
 */
export type ChunkSpace = { meanOf(units: readonly number[]): Float64Array | null };

export function chunkSpace(dims: number, units: number, chunksOf: (unit: number) => readonly number[], vectorOf: (chunk: number) => ArrayLike<number>): ChunkSpace {
  const sumOf = (us: Iterable<number>) => {
    const sum = new Float64Array(dims);
    let n = 0;
    for (const u of us)
      for (const c of chunksOf(u)) {
        const v = vectorOf(c);
        for (let d = 0; d < dims; d++) sum[d]! += v[d]!;
        n++;
      }
    return { sum, n };
  };
  const all = sumOf(Array.from({ length: units }, (_, u) => u));
  const mean = all.sum.map((x) => (all.n > 0 ? x / all.n : 0));
  return {
    meanOf(us) {
      const { sum, n } = sumOf(us);
      return n === 0 ? null : sum.map((x, d) => x / n - mean[d]!);
    },
  };
}

const cos = (a: Float64Array, b: Name) => {
  let s = 0;
  for (let d = 0; d < a.length; d++) s += a[d]! * b.vector[d]!;
  const na = norm(a);
  return na > 0 && b.norm > 0 ? s / (na * b.norm) : 0;
};
const round = (x: number) => Math.round(x * 1000) / 1000;

/** The nearest name of a list and its margin over the second. */
function nearest(v: Float64Array, names: readonly Name[]): { name: string; s: number; margin: number } {
  let best = { name: "", s: -Infinity };
  let second = -Infinity;
  for (const c of names) {
    const s = cos(v, c);
    if (s > best.s || (s === best.s && c.name < best.name)) {
      second = Math.max(second, best.s);
      best = { name: c.name, s };
    } else second = Math.max(second, s);
  }
  return { ...best, margin: best.s - second };
}

/** Names by centred similarity to a centred vector, best first (diagnostics and evaluation). */
export function rankedNames(v: Float64Array, names: readonly Name[]): { name: string; similarity: number }[] {
  return names.map((c) => ({ name: c.name, similarity: round(cos(v, c)) })).sort((a, b) => b.similarity - a.similarity || (a.name < b.name ? -1 : 1));
}

/** Centred cosine of two centred vectors (diagnostics and evaluation). */
export function similarity(a: Float64Array, b: Float64Array): number {
  return round(cos(a, { name: "", vector: b, norm: norm(b) }));
}

const confident = (x: { s: number; margin: number }) => x.s >= LABEL_RULE.broad.similarity && x.margin >= LABEL_RULE.broad.margin;

/** Content-based names for a theme: its titles' words and its most typical title (the original fallback's inputs). */
export type ContentName = { words: readonly string[]; title: string | null };

const contentName = (c: ContentName, base: Omit<ThemeLabel, "name" | "source" | "kind">): ThemeLabel => {
  const words = c.words.length > 0;
  const name = words ? [c.words[0]!.charAt(0).toLocaleUpperCase() + c.words[0]!.slice(1), ...c.words.slice(1)].join(", ") : (c.title ?? "Untitled conversations");
  return { ...base, name, kind: "unmatched", source: words ? "words" : "title" };
};

/** Labels groups of one space's units; each unit's own nearest names are computed once and shared by every call (the section map's configurations). */
export type Labeler = {
  label(groups: readonly (readonly number[])[], content: (group: number) => ContentName): ThemeLabel[];
  /** What the mixed test sees for a group (evaluation): its two parts' sizes, nearest broad names and similarity. */
  splitOf(units: readonly number[]): { sizes: number[]; names: { name: string; similarity: number; margin: number }[]; similarity: number } | null;
};

export function createLabeler(space: ChunkSpace, vocabulary: LabelVocabulary | null): Labeler {
  const unitMeans = new Map<number, Float32Array | null>();
  /** A unit's own centred mean chunk, unit length (null: no used chunks). */
  const unitMean = (u: number) => {
    if (!unitMeans.has(u)) {
      const m = space.meanOf([u]);
      const n = m ? norm(m) : 0;
      unitMeans.set(u, m && n > 0 ? Float32Array.from(m, (x) => x / n) : null);
    }
    return unitMeans.get(u)!;
  };
  const ownSpecific = new Map<number, string | null>();
  /** A unit's own nearest specific name. */
  const ownName = (u: number) => {
    if (!ownSpecific.has(u)) {
      const m = unitMean(u);
      ownSpecific.set(u, m && vocabulary && vocabulary.specific.length > 0 ? nearest(Float64Array.from(m), vocabulary.specific).name : null);
    }
    return ownSpecific.get(u)!;
  };
  /**
   * The theme's two most different parts: two-means of its members' own mean chunks (cosine),
   * started from the member least like the theme and the member least like that one; at most
   * `SPLIT_ROUNDS` rounds. Null when there are fewer than two members with chunks.
   */
  const split = (units: readonly number[]): [number[], number[]] | null => {
    const us = units.filter((u) => unitMean(u) !== null);
    if (us.length < 2) return null;
    const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => {
      let s = 0;
      for (let d = 0; d < a.length; d++) s += a[d]! * b[d]!;
      return s;
    };
    const centroid = (group: readonly number[]) => {
      const c = new Float64Array(unitMean(group[0]!)!.length);
      for (const u of group) unitMean(u)!.forEach((x, d) => (c[d]! += x));
      return c;
    };
    const farthest = (from: ArrayLike<number>) => us.reduce((best, u) => (dot(unitMean(u)!, from) < dot(unitMean(best)!, from) ? u : best), us[0]!);
    const a0 = farthest(centroid(us));
    let centres = [Float64Array.from(unitMean(a0)!), Float64Array.from(unitMean(farthest(unitMean(a0)!))!)];
    let parts: [number[], number[]] = [[], []];
    for (let round = 0; round < SPLIT_ROUNDS; round++) {
      const next: [number[], number[]] = [[], []];
      for (const u of us) next[dot(unitMean(u)!, centres[0]!) / (norm(centres[0]!) || 1) >= dot(unitMean(u)!, centres[1]!) / (norm(centres[1]!) || 1) ? 0 : 1].push(u);
      if (next[0].length === 0 || next[1].length === 0) return null;
      const same = next[0].length === parts[0].length && next[0].every((u, i) => parts[0][i] === u);
      parts = next;
      if (same) break;
      centres = [centroid(parts[0]), centroid(parts[1])];
    }
    return parts;
  };
  return {
    splitOf(units) {
      const parts = vocabulary ? split(units) : null;
      if (!parts || !vocabulary) return null;
      const [a, b] = parts.map((p) => space.meanOf(p)!);
      return {
        sizes: parts.map((p) => p.length),
        names: [a!, b!].map((m) => {
          const n = nearest(m, vocabulary.broad);
          return { name: n.name, similarity: round(n.s), margin: round(n.margin) };
        }),
        similarity: similarity(a!, b!),
      };
    },
    label(groups, content) {
      return groups.map((units, g) => {
        const v = vocabulary ? space.meanOf(units) : null;
        if (vocabulary === null || v === null) return contentName(content(g), { broad: null, qualifier: null, similarity: 0, margin: 0 });
        const broad = nearest(v, vocabulary.broad);
        const base = { similarity: round(broad.s), margin: round(broad.margin) };
        // Mixed, from the members only (never from low confidence): its two most different parts are both large enough,
        // each fits a different broad name clearly, and they really differ.
        const parts = split(units);
        if (parts && parts.every((p) => p.length >= LABEL_RULE.mixed.minMembers && p.length >= LABEL_RULE.mixed.minShare * units.length)) {
          const [a, b] = parts.map((p) => space.meanOf(p)!);
          const [na, nb] = [nearest(a!, vocabulary.broad), nearest(b!, vocabulary.broad)];
          if (confident(na) && confident(nb) && na.name !== nb.name && similarity(a!, b!) < LABEL_RULE.mixed.maxSimilarity) {
            const subjects = parts[0].length >= parts[1].length ? [na.name, nb.name] : [nb.name, na.name];
            return { ...base, name: `Mixed: ${subjects.join(" · ")}`, kind: "mixed", source: "mixed", broad: null, qualifier: null, subjects };
          }
        }
        if (confident(broad)) {
          // The qualifier must fit the theme and be the members' own nearest specific name for enough of them, so it names the theme, not a few members.
          const specific = vocabulary.specific.length > 0 ? nearest(v, vocabulary.specific) : null;
          const shared = specific ? units.filter((u) => ownName(u) === specific.name).length / Math.max(1, units.length) : 0;
          const qualifier = specific && specific.s >= LABEL_RULE.qualifier.similarity && shared >= LABEL_RULE.qualifier.share ? specific.name : null;
          return { ...base, name: qualifier ? `${broad.name}: ${qualifier}` : broad.name, kind: "subject", source: "vocabulary", broad: broad.name, qualifier };
        }
        // Not mixed and no name fits clearly: the vocabulary doesn't cover the theme; named from its content.
        return contentName(content(g), { ...base, broad: null, qualifier: null });
      });
    },
  };
}

/** The improved label of each group (its units: conversations or sections); `createLabeler` for several calls. */
export function labelThemes(groups: readonly (readonly number[])[], space: ChunkSpace, vocabulary: LabelVocabulary | null, content: (group: number) => ContentName): ThemeLabel[] {
  return createLabeler(space, vocabulary).label(groups, content);
}

/**
 * Makes equal labels distinguishable: each theme sharing its label with another gets its own
 * content name appended ("Programming and software · react, hooks"). `content(i)` as for
 * `labelThemes`; labels that are content names already are left as they are.
 */
export function distinguishLabels(labels: readonly ThemeLabel[], content: (i: number) => ContentName): ThemeLabel[] {
  const count = new Map<string, number>();
  for (const l of labels) count.set(l.name, (count.get(l.name) ?? 0) + 1);
  return labels.map((l, i) => {
    if ((count.get(l.name) ?? 0) < 2 || l.kind === "unmatched") return l;
    const c = content(i);
    const extra = c.words.length > 0 ? c.words.slice(0, 2).join(", ") : c.title;
    return extra ? { ...l, name: `${l.name} · ${extra}` } : l;
  });
}
