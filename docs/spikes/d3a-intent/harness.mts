// The section-grouping benchmark shared by D3a (`intent.mts`) and D3b (`../d3b-content/`): the
// labelled v2 conversations split in two halves, D2's composites built from a half, scenario
// conversations added one scenario per run, the production vector pipeline with roles, and the
// scoring (extended B³, primary and secondary correctness, technical false associations,
// fragmentation). Labels are read only to score. Synthetic data only; no database is opened.
import fs from "node:fs";
import { compareGrouping } from "../../../src/lib/diagnostics/grouping.ts";
import { groupSections, segment, SECTION_DEFAULTS, type Association, type Section } from "../../../src/lib/diagnostics/sections.ts";
import { centre, chunkSelection, correctChunk, languageCorrectedVectors, languageMeans, textKey, type ChunkInput } from "../../../src/lib/semantic/conversation-vectors.ts";
import { dequantizeInt8, quantizeInt8 } from "../../../src/lib/semantic/quantize.ts";
import { MIN_SEARCH_TOKENS } from "../../../src/lib/semantic/search/vector-cache.ts";
import { detectLanguage, resolveLanguages } from "../../../src/lib/semantic/topics/lang.ts";
import { makeComposites, theme1 } from "../d2-sections/composites.mts";
import { load, type Item } from "../mindmap/v3/shared-v3.mts";

export type Half = "dev" | "heldout";
export const TECH = new Set(["code", "tech"]);

/** One conversation of the benchmark: its item, kind, truth labels and per-chunk labels. */
export type Conv = { kind: string; item: Item; truth: string[]; chunkLabel: string[]; id: string };

const hashBit = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0) & 1;
};
/** The v2 test set, split in two halves by a hash of the id. */
export function v2Halves(v2File: string, root: string): Record<Half, Item[]> {
  const v2 = load("test", v2File, root);
  return { dev: v2.filter((c) => hashBit(c.id) === 0), heldout: v2.filter((c) => hashBit(c.id) === 1) };
}

const int8 = (v: number[]) => Float64Array.from(dequantizeInt8(quantizeInt8(Float32Array.from(v)), v.length));
export type ScenarioMessage = { role: string; text: string; spans?: [number, number, string][] };
type Meta = { id: string; set: string; subject: string; scenario: string; lang: string; messages: ScenarioMessage[] };
type Raw = { id: string; chunks: { msg: number; role: string; tokenCount: number; start: number; end: number; text: string; v: number[] }[] };
export type ScenarioItem = { set: string; scenario: string; item: Item; messages: ScenarioMessage[]; offsets: [number, number][] };

/** Scenario conversations (text with labels, and their production chunks and vectors). */
export function loadScenarios(metaFile: string, embeddedFile: string): ScenarioItem[] {
  const meta = new Map((JSON.parse(fs.readFileSync(metaFile, "utf8")) as Meta[]).map((m) => [m.id, m]));
  return (JSON.parse(fs.readFileSync(embeddedFile, "utf8")) as Raw[]).map((r) => {
    const m = meta.get(r.id)!;
    const item: Item = { id: r.id, set: "test", lang: m.lang, title: null, messages: m.messages.map((x) => x.text), messageLangs: null, chunks: r.chunks.map((k) => ({ msg: k.msg, role: k.role, tokenCount: k.tokenCount, text: k.text, v: int8(k.v) })), titleV: null, topics: [`scn:${m.subject}`], themes: [m.subject], oneoff: false };
    return { set: m.set, scenario: m.scenario, item, messages: m.messages, offsets: r.chunks.map((k) => [k.start, k.end]) };
  });
}

/**
 * One archive: a v2 half and its composites, plus (when `scenario` is given) one conversation per
 * subject of that scenario from the scenario set. Scenario conversations of one subject share
 * their hand-written answers, so adding them all at once would let them cluster with each other
 * rather than with the v2 conversations; one per subject per run avoids that.
 */
export function benchmark(halves: Record<Half, Item[]>, scenarios: readonly ScenarioItem[], half: Half, seed: number, scenario: string | null, scenarioSet: string = half): Conv[] {
  const singles = halves[half].map((item): Conv => ({ id: item.id, kind: "single", item, truth: item.themes, chunkLabel: item.chunks.map(() => theme1(item)) }));
  const composites = makeComposites(halves[half], seed, 6).map((c): Conv => ({ id: c.item.id, kind: c.kind, item: c.item, truth: c.digression ? [...c.target, c.digression] : c.target, chunkLabel: c.chunkLabel }));
  const pool = scenarios.filter((s) => s.set === scenarioSet && s.scenario === scenario);
  const bySubject = new Map<string, typeof pool>();
  for (const s of pool) bySubject.set(s.item.themes[0]!, [...(bySubject.get(s.item.themes[0]!) ?? []), s]);
  // Several conversations of one label in a scenario (D3b's code-centric set) are spread over the runs' seeds.
  const picked = [...bySubject.values()].flatMap((list) => (list.length > 3 ? list.filter((_, k) => k % 3 === seed % 3) : [list[seed % list.length]!]));
  const added = picked.map((s): Conv => ({ id: s.item.id, kind: s.scenario, item: s.item, truth: s.item.themes, chunkLabel: s.item.chunks.map(() => s.item.themes[0]!) }));
  return [...singles, ...composites, ...added];
}

/** One turn: its used chunks (vector, role, label, position in the item) and its short user chunks. */
export type TurnData = { vectors: Float64Array[]; user: boolean[]; labels: string[]; pos: number[]; context: Float64Array[] };

/** The production pipeline, with roles: conversation vectors and, per conversation, turns. */
export function pipeline(convs: readonly Conv[]) {
  const items = convs.map((c) => c.item);
  const inputs: ChunkInput[] = [];
  const own: number[][] = items.map(() => []);
  items.forEach((c, ci) => {
    const langs = resolveLanguages(c.messages.map((m) => detectLanguage(m)));
    c.chunks.forEach((k) => {
      own[ci]!.push(inputs.length);
      inputs.push({ conversation: ci, lang: langs[k.msg]!, short: k.tokenCount < MIN_SEARCH_TOKENS, vector: k.v, key: k.text !== undefined ? textKey(k.text) : undefined });
    });
  });
  const dims = items[0]!.chunks[0]!.v.length;
  const means = languageMeans(dims, inputs);
  const used = chunkSelection(inputs);
  const centred = centre(languageCorrectedVectors(items.length, dims, inputs, means, used));
  const turns = items.map((c, ci) => {
    const out: TurnData[] = [];
    let msg = -1;
    own[ci]!.forEach((i, pos) => {
      const k = c.chunks[pos]!;
      if (k.msg !== msg && (k.role === "user" || out.length === 0)) out.push({ vectors: [], user: [], labels: [], pos: [], context: [] });
      msg = k.msg;
      const t = out.at(-1)!;
      const v = correctChunk(inputs[i]!.vector, means.get(inputs[i]!.lang)!);
      if (used[i]) {
        t.vectors.push(v);
        t.user.push(k.role === "user");
        t.labels.push(convs[ci]!.chunkLabel[pos]!);
        t.pos.push(pos);
      } else if (k.role === "user" && inputs[i]!.short) t.context.push(v);
    });
    return out;
  });
  return { centred, turns };
}

export const majority = (xs: readonly string[]) => {
  const c = new Map<string, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? "?";
};
export const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

/** D2's sections of every conversation, with the turns behind each and its majority chunk label. */
export function sectionsOf(turns: readonly TurnData[][]) {
  const sections: Section[] = [];
  const owner: number[] = [];
  const ranges: TurnData[][] = [];
  const sectionLabel: string[] = [];
  turns.forEach((ts, ci) => {
    const seg = segment(ts.map((t) => ({ vectors: t.vectors })), SECTION_DEFAULTS);
    for (const s of seg.sections) {
      const range = ts.slice(s.firstTurn, s.lastTurn + 1);
      sections.push(s);
      owner.push(ci);
      ranges.push(range);
      sectionLabel.push(majority(range.flatMap((t) => t.labels)));
    }
  });
  return { sections, owner, ranges, sectionLabel };
}

/** A grouping to score: associations per conversation, and each cluster's label. */
export type Grouped = { assoc: Association[][]; clusterLabel: Map<number, string>; cohesion: number; negative: number; themes: number; theme: Int32Array | null };

/** The conversation-level map, for reference. */
export function groupMap(convs: readonly Conv[], centred: Float64Array[]): Grouped {
  const cmp = compareGrouping(centred);
  const p = cmp.placements[0]!;
  const per = new Map<number, string[]>();
  p.theme.forEach((t, i) => t >= 0 && convs[i]!.kind === "single" && per.set(t, [...(per.get(t) ?? []), theme1(convs[i]!.item)]));
  return {
    assoc: Array.from(p.theme, (t) => (t >= 0 ? [{ cluster: t, weight: 1, primary: true, kept: true, sections: [] }] : [])),
    clusterLabel: new Map([...per].map(([t, l]) => [t, majority(l)])),
    cohesion: cmp.report.variants.current.withinSimilarity.weightedMean,
    negative: cmp.report.variants.current.margin.negativeShare,
    themes: p.themes,
    theme: null,
  };
}

/** Sections with their vectors (D2's, or a variant's) grouped by D2's tree and rules. */
export function groupVectors(convs: readonly Conv[], sections: readonly Section[], owner: readonly number[], sectionLabel: readonly string[]): Grouped {
  const g = groupSections(sections, owner, convs.length, SECTION_DEFAULTS);
  const per = new Map<number, string[]>();
  g.theme.forEach((t, s) => t >= 0 && convs[owner[s]!]!.kind === "single" && per.set(t, [...(per.get(t) ?? []), sectionLabel[s]!]));
  const themed = Array.from(g.theme).flatMap((t, s) => (t >= 0 ? [s] : []));
  const wsum = themed.reduce((a, s) => a + sections[s]!.chunks, 0) || 1;
  return {
    assoc: g.themeAssociations,
    clusterLabel: new Map([...per].map(([t, l]) => [t, majority(l)])),
    cohesion: themed.reduce((a, s) => a + sections[s]!.chunks * (Number.isFinite(g.own[s]!) ? g.own[s]! : 0), 0) / wsum,
    negative: themed.filter((s) => g.margin[s]! < 0).length / (themed.length || 1),
    themes: g.themes,
    theme: g.theme,
  };
}

/** Extended B³ (overlapping clusters, several labels), per item. Items without a cluster are alone. */
export function bcubed(clusters: number[][], labels: string[][]) {
  const n = clusters.length;
  const C = clusters.map((cs, i) => (cs.length ? cs.map(String) : [`alone${i}`]));
  const p: number[] = [];
  const r: number[] = [];
  for (let i = 0; i < n; i++) {
    let ps = 0;
    let pn = 0;
    let rs = 0;
    let rn = 0;
    for (let j = 0; j < n; j++) {
      const c = C[i]!.filter((x) => C[j]!.includes(x)).length;
      const l = labels[i]!.filter((x) => labels[j]!.includes(x)).length;
      if (c > 0) {
        ps += Math.min(c, l) / c;
        pn++;
      }
      if (l > 0) {
        rs += Math.min(c, l) / l;
        rn++;
      }
    }
    p.push(ps / pn);
    r.push(rs / rn);
  }
  return { p, r };
}

export type Row = Record<string, number>;

/** Scores of one grouping: an overall row and one row per kind of conversation. */
export function score(convs: readonly Conv[], g: Grouped, ms: number, longSingleSubject: ReadonlySet<string>) {
  const kept = g.assoc.map((a) => a.filter((x) => x.kept));
  const labelOf = (c: number) => g.clusterLabel.get(c) ?? "?";
  const { p, r } = bcubed(kept.map((a) => a.map((x) => x.cluster)), convs.map((c) => c.truth));
  const perConv = convs.map((c, i) => {
    const labels = kept[i]!.map((x) => labelOf(x.cluster));
    const truth = new Set(c.truth);
    const primary = labels[0];
    const secondary = labels.slice(1);
    const found = new Set(labels.filter((l) => truth.has(l)));
    return {
      p: p[i]!,
      r: r[i]!,
      primaryOk: primary !== undefined && truth.has(primary) ? 1 : 0,
      count: labels.length,
      secondaryTp: secondary.filter((l, k) => truth.has(l) && l !== primary && secondary.indexOf(l) === k).length,
      secondaryN: secondary.length,
      secondaryRecall: truth.size >= 2 ? Math.max(0, found.size - 1) / (truth.size - 1) : NaN,
      tech: !c.truth.some((l) => TECH.has(l)) ? (labels.some((l) => TECH.has(l)) ? 1 : 0) : NaN,
    };
  });
  const summarise = (is: number[]): Row => {
    const pick = (f: (x: (typeof perConv)[number]) => number) => is.map((i) => f(perConv[i]!)).filter((x) => !Number.isNaN(x));
    const P = mean(pick((x) => x.p));
    const R = mean(pick((x) => x.r));
    const secN = pick((x) => x.secondaryN).reduce((a, b) => a + b, 0);
    return {
      conversations: is.length,
      b3P: P,
      b3R: R,
      b3F: (2 * P * R) / (P + R),
      primary: mean(pick((x) => x.primaryOk)),
      associations: mean(pick((x) => x.count)),
      exactlyOne: mean(pick((x) => (x.count === 1 ? 1 : 0))),
      secondaryPrecision: secN ? pick((x) => x.secondaryTp).reduce((a, b) => a + b, 0) / secN : NaN,
      secondaryRecall: mean(pick((x) => x.secondaryRecall)),
      tech: mean(pick((x) => x.tech)),
    };
  };
  const all = convs.map((_, i) => i);
  const kinds = [...new Set(convs.map((c) => c.kind))];
  const long = all.filter((i) => longSingleSubject.has(convs[i]!.kind));
  const multi = all.filter((i) => convs[i]!.truth.length >= 2 && convs[i]!.kind !== "single");
  // Single v2 conversations labelled code or tech: where code is the subject.
  const codeSingles = all.filter((i) => convs[i]!.kind === "single" && convs[i]!.truth.some((l) => TECH.has(l)));
  return {
    overall: { ...summarise(all), fragmentation: 1 - summarise(long).exactlyOne!, multiSecondaryRecall: summarise(multi).secondaryRecall!, cohesion: g.cohesion, negative: g.negative, themes: g.themes, ms },
    byKind: { ...Object.fromEntries(kinds.map((k) => [k, summarise(all.filter((i) => convs[i]!.kind === k))])), codeSingles: summarise(codeSingles) } as Record<string, Row>,
  };
}

export const avgRows = (rows: Row[]): Row => Object.fromEntries(Object.keys(rows[0]!).map((k) => [k, mean(rows.map((r) => r[k]!).filter((x) => !Number.isNaN(x)))]));
export const pct = (x: number | undefined) => (x === undefined || Number.isNaN(x) ? "–" : `${Math.round(x * 100)}%`);
export const f2 = (x: number | undefined) => (x === undefined || Number.isNaN(x) ? "–" : x.toFixed(2));
