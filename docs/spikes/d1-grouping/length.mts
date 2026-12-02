// D1b on synthetic data: does one vector per conversation misplace long conversations that move
// between subjects, and do they make themes broader? The labelled v2 test set is short (median 4
// chunks), so long conversations are built from it: a *mixed* composite joins 2, 4 or 8
// conversations from different themes, a *focused* one 2, 4 or 8 from the same theme (the
// control: as long, but on one subject). Their chunks keep their own vectors and order. Labels
// are read only to score. Synthetic data only; no database is opened.
//
// Scenarios, each with 3 seeds:
// - A (added): the 453 conversations plus 24 composites; the parts stay in the archive.
// - B (replaced): the parts are taken out and live only inside the 24 composites.
// Usage: fnm exec --using=24 -- node docs/spikes/d1-grouping/length.mts <v2.json> <out.md>
import fs from "node:fs";
import { centre, chunkSelection, correctChunk, languageCorrectedVectors, languageMeans, textKey, type ChunkInput } from "../../../src/lib/semantic/conversation-vectors.ts";
import { MIN_SEARCH_TOKENS } from "../../../src/lib/semantic/search/vector-cache.ts";
import { detectLanguage, resolveLanguages } from "../../../src/lib/semantic/topics/lang.ts";
import { compareGrouping, themeFit, type Placement } from "../../../src/lib/diagnostics/grouping.ts";
import { LOW_COHESION, lengthReport, shapeOf, windowCount, windowProbe, type Shape } from "../../../src/lib/diagnostics/representation.ts";
import * as A from "../mindmap/algorithms.mts";
import { load, random, type Item } from "../mindmap/v3/shared-v3.mts";

const ROOT = process.cwd();
const [v2File, outFile] = process.argv.slice(2);
if (!v2File || !outFile) throw new Error("usage: length.mts <v2.json> <out.md>");
const base = load("test", v2File, ROOT);
const PARTS = [2, 4, 8];
const PER_K = 8;

type Comp = Item & { parts: number[]; partOfChunk: number[] };

/** The production vector pipeline, keeping each conversation's used corrected chunks in order. */
function pipeline(items: readonly Item[]) {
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
  const vectors = languageCorrectedVectors(items.length, dims, inputs, means, used);
  const centred = centre(vectors);
  const mean = new Float64Array(dims);
  for (const v of vectors) for (let d = 0; d < dims; d++) mean[d]! += v[d]! / vectors.length;
  const usedOf = own.map((is) => is.filter((i) => used[i]));
  const shapes: Shape[] = usedOf.map((is) => shapeOf(is.length, (k) => correctChunk(inputs[is[k]!]!.vector, means.get(inputs[is[k]!]!.lang)!), mean));
  // Which original chunk (position in the item's chunk list) each used chunk is.
  const usedPos = own.map((is, ci) => is.flatMap((i, pos) => (used[i] ? [pos] : [])).map((p) => p + 0 * ci));
  return { vectors, centred, mean, shapes, usedPos };
}

function composite(parts: readonly Item[], idx: readonly number[], id: string): Comp {
  const messages: string[] = [];
  const chunks: Item["chunks"] = [];
  const partOfChunk: number[] = [];
  parts.forEach((p, k) => {
    const off = messages.length;
    messages.push(...p.messages);
    for (const c of p.chunks) {
      chunks.push({ ...c, msg: c.msg + off });
      partOfChunk.push(k);
    }
  });
  return { id, set: "test", lang: parts[0]!.lang, title: null, messages, messageLangs: null, chunks, titleV: null, topics: [...new Set(parts.flatMap((p) => p.topics))], themes: [...new Set(parts.flatMap((p) => p.themes))], oneoff: false, parts: [...idx], partOfChunk };
}

/** Composites with the given part counts; mixed: parts from different themes; focused: from one theme. Each item at most once. */
function composites(kind: "mixed" | "focused", seed: number, plan: readonly number[]): Comp[] {
  const rnd = random(seed);
  const eligible = base.map((c, i) => i).filter((i) => !base[i]!.oneoff && base[i]!.themes.length === 1);
  const byTheme = new Map<string, number[]>();
  for (const i of eligible) byTheme.set(base[i]!.themes[0]!, [...(byTheme.get(base[i]!.themes[0]!) ?? []), i]);
  for (const list of byTheme.values())
    for (let k = list.length - 1; k > 0; k--) {
      const j = Math.floor(rnd() * (k + 1));
      [list[k], list[j]] = [list[j]!, list[k]!];
    }
  const themes = [...byTheme.keys()].sort();
  const out: Comp[] = [];
  plan.forEach((k, c) => {
    {
      let pick: number[] = [];
      if (kind === "mixed") {
        const order = [...themes].sort(() => rnd() - 0.5).filter((t) => byTheme.get(t)!.length > 0);
        pick = order.slice(0, k).map((t) => byTheme.get(t)!.pop()!);
      } else {
        const t = [...themes].sort(() => rnd() - 0.5).find((x) => byTheme.get(x)!.length >= k)!;
        pick = byTheme.get(t)!.splice(0, k);
      }
      if (pick.length < k) throw new Error(`not enough parts for ${kind} k=${k}`);
      out.push(composite(pick.map((i) => base[i]!), pick, `${kind}-${k}-${c}`));
    }
  });
  return out;
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pct = (x: number) => (Number.isNaN(x) ? "–" : `${Math.round(x * 100)}%`);
const f2 = (x: number) => (Number.isNaN(x) ? "–" : x.toFixed(2));

/** The majority label of each theme of a placement, from the single (non-composite) members. */
function majority(p: Placement, items: readonly Item[], isComp: (i: number) => boolean): Map<number, string> {
  const counts = new Map<number, Map<string, number>>();
  p.theme.forEach((t, i) => {
    if (t < 0 || isComp(i)) return;
    let m = counts.get(t);
    if (!m) counts.set(t, (m = new Map()));
    for (const l of items[i]!.themes) m.set(l, (m.get(l) ?? 0) + 1);
  });
  return new Map([...counts].map(([t, m]) => [t, [...m].sort((a, b) => b[1] - a[1])[0]![0]]));
}

type Row = Record<string, number>;
const MAIN_PLAN = PARTS.flatMap((k) => Array<number>(PER_K).fill(k));
const pooled: Record<string, { cohesion: number[]; margin: number[]; resultant: number[] }> = {};
function run(scenario: "A" | "B", kind: "mixed" | "focused" | "none", seed: number, plan: readonly number[] = MAIN_PLAN, pool?: string): Row {
  const comps = kind === "none" ? [] : composites(kind, seed, plan);
  const taken = new Set(comps.flatMap((c) => c.parts));
  const singles = scenario === "B" ? base.filter((_, i) => !taken.has(i)) : [...base];
  const items: Item[] = [...singles, ...comps];
  const ns = singles.length;
  const isComp = (i: number) => i >= ns;
  const pl = pipeline(items);
  const cmp = compareGrouping(pl.centred);
  const [current, , , coherent] = cmp.placements;
  const fitCur = themeFit(cmp.S, current!.theme, current!.themes);
  const probe = windowProbe(current!, pl.centred, pl.shapes);
  const label = majority(current!, items, isComp);
  const singleIdx = singles.map((_, i) => i);
  const compIdx = comps.map((_, k) => ns + k);
  // B³ over the single conversations only (composites have several labels by construction).
  const b3 = (p: Placement) => A.bcubed(singleIdx.map((i) => (p.theme[i]! >= 0 ? [p.theme[i]!] : [])), singleIdx.map((i) => singles[i]!.themes)).f;
  const inTwo = (p: Placement, is: number[]) => mean(is.map((i) => (p.theme[i] === 0 || p.theme[i] === 1 ? 1 : 0)));
  // Represented: the share of the conversation's parts whose label is its theme's majority label (a single conversation is one part).
  const partsOf = (i: number): Item[] => (isComp(i) ? comps[i - ns]!.parts.map((p) => base[p]!) : [items[i]!]);
  const hit = (is: number[]) => mean(is.filter((i) => current!.theme[i]! >= 0).map((i) => mean(partsOf(i).map((p) => (p.themes.includes(label.get(current!.theme[i]!) ?? "") ? 1 : 0)))));
  const probed = compIdx.filter((i) => probe.agreement[i] !== null);
  // Window accuracy: the window's preferred theme's label is the label of most of its chunks.
  let wHit = 0;
  let wN = 0;
  for (const i of probed) {
    const c = comps[i - ns]!;
    const pos = pl.usedPos[i]!;
    const k = windowCount(pos.length);
    probe.prefer[i]!.forEach((t, w) => {
      const votes = new Map<number, number>();
      pos.forEach((p, u) => Math.min(k - 1, Math.floor((u * k) / pos.length)) === w && votes.set(c.partOfChunk[p]!, (votes.get(c.partOfChunk[p]!) ?? 0) + 1));
      const part = [...votes].sort((a, b) => b[1] - a[1])[0]![0];
      wHit += base[c.parts[part]!]!.themes.includes(label.get(t) ?? "") ? 1 : 0;
      wN++;
    });
  }
  if (pool) {
    const acc = (pooled[pool] ??= { cohesion: [], margin: [], resultant: [] });
    for (const i of probed) acc.cohesion.push(probe.cohesion[i]!);
    for (const i of compIdx) if (current!.theme[i]! >= 0) acc.margin.push(fitCur.margin[i]!);
    for (const i of compIdx) acc.resultant.push(pl.shapes[i]!.resultant);
  }
  const lr = lengthReport(cmp, pl.vectors, pl.centred, pl.shapes, pl.mean);
  const v = cmp.report.variants;
  return {
    themes: v.current.themes,
    themeCut: v.current.themeCut,
    largestTwo: v.current.largestTwoShare,
    withinCur: v.current.withinSimilarity.weightedMean,
    b3Cur: b3(current!),
    b3Coh: b3(coherent!),
    singlesInTwo: inTwo(current!, singleIdx),
    compInTwo: inTwo(current!, compIdx),
    singlesHit: hit(singleIdx),
    compHit: hit(compIdx),
    singlesNeg: mean(singleIdx.filter((i) => current!.theme[i]! >= 0).map((i) => (fitCur.margin[i]! < 0 ? 1 : 0))),
    compNeg: mean(compIdx.filter((i) => current!.theme[i]! >= 0).map((i) => (fitCur.margin[i]! < 0 ? 1 : 0))),
    compOutsideCoh: mean(compIdx.map((i) => (coherent!.theme[i]! < 0 ? 1 : 0))),
    singlesOutsideCoh: mean(singleIdx.map((i) => (coherent!.theme[i]! < 0 ? 1 : 0))),
    probed: probed.length,
    elsewhere: mean(probed.map((i) => (probe.mostlyElsewhere[i] ? 1 : 0))),
    orphaned: mean(probed.map((i) => (probe.orphaned[i] ? 1 : 0))),
    lowCoh: mean(probed.map((i) => (probe.cohesion[i]! < LOW_COHESION ? 1 : 0))),
    anyPart: mean(compIdx.filter((i) => current!.theme[i]! >= 0).map((i) => (items[i]!.themes.includes(label.get(current!.theme[i]!) ?? "") ? 1 : 0))),
    ceiling: mean(compIdx.map((i) => 1 / new Set(comps[i - ns]!.parts.map((p) => base[p]!.themes[0])).size)),
    cohesion: mean(probed.map((i) => probe.cohesion[i]!)),
    windowHit: wN ? wHit / wN : NaN,
    resultantComp: mean(compIdx.map((i) => pl.shapes[i]!.resultant)),
    removedLow: lr.singleVector.withoutLowCohesion?.removed ?? 0,
    reducedThemes: lr.singleVector.withoutLowCohesion?.reduced.current.themes ?? NaN,
    controlThemes: lr.singleVector.withoutLowCohesion?.control.current.themes ?? NaN,
    reducedTwo: lr.singleVector.withoutLowCohesion?.reduced.current.largestTwoShare ?? NaN,
    controlTwo: lr.singleVector.withoutLowCohesion?.control.current.largestTwoShare ?? NaN,
    reducedWithin: lr.singleVector.withoutLowCohesion?.reduced.current.withinSimilarity ?? NaN,
    controlWithin: lr.singleVector.withoutLowCohesion?.control.current.withinSimilarity ?? NaN,
  };
}

const avg = (rows: Row[]): Row => Object.fromEntries(Object.keys(rows[0]!).map((k) => [k, mean(rows.map((r) => r[k]!).filter((x) => !Number.isNaN(x)))]));
const SEEDS = [1, 2, 3];
const results: Record<string, Row> = { none: run("A", "none", 0) };
for (const s of ["A", "B"] as const) for (const k of ["mixed", "focused"] as const) results[`${s}-${k}`] = avg(SEEDS.map((seed) => run(s, k, seed, MAIN_PLAN, s === "A" ? k : undefined)));
// Dose: more of the archive in long conversations (B, composites of 4 parts replacing their parts).
const DOSES = [12, 36, 60];
const dose: Record<string, Row> = {};
for (const d of DOSES) for (const k of ["mixed", "focused"] as const) dose[`${d}-${k}`] = avg(SEEDS.map((seed) => ({ ...run("B", k, seed, Array<number>(d).fill(4)), share: d / (base.length - 3 * d) })));
/** Probability that a mixed composite scores below a focused one (ties count half). */
function auc(low: readonly number[], high: readonly number[]): number {
  let s = 0;
  for (const a of low) for (const b of high) s += a < b ? 1 : a === b ? 0.5 : 0;
  return s / (low.length * high.length || 1);
}

const order = ["none", "A-mixed", "A-focused", "B-mixed", "B-focused"];
const name: Record<string, string> = { none: "453 only", "A-mixed": "A: + 24 mixed", "A-focused": "A: + 24 focused", "B-mixed": "B: parts → 24 mixed", "B-focused": "B: parts → 24 focused" };
const lines = [
  "# D1b: length and the single vector, synthetic composites",
  "",
  `Generated by \`length.mts\`. Composites of ${PARTS.join(", ")} parts, ${PER_K} each (24 per run), mean of seeds ${SEEDS.join(", ")}. *Represented*: the share of a conversation's parts whose label is the majority label of the theme it is in (current variant); a single conversation is one part. B³ F over the single conversations only.`,
  "",
  "## Effect on the themes",
  "",
  "| Archive | Themes | t | Largest two | Within | B³ F current | B³ F coherent |",
  "| --- | --- | --- | --- | --- | --- | --- |",
  ...order.map((k) => {
    const r = results[k]!;
    return `| ${name[k]} | ${r.themes!.toFixed(1)} | ${f2(r.themeCut!)} | ${pct(r.largestTwo!)} | ${f2(r.withinCur!)} | ${f2(r.b3Cur!)} | ${f2(r.b3Coh!)} |`;
  }),
  "",
  "## Where composites land (current variant) and what the probe sees",
  "",
  "| Archive | In largest two: singles / composites | Represented: singles / composites | Negative margin: singles / composites | Outside (coherent): singles / composites | Composites with a part in their theme | Represented ceiling (one theme) | Resultant | Probed | Mostly elsewhere | Low cohesion | Orphaned | Window hit | Cohesion |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ...order.slice(1).map((k) => {
    const r = results[k]!;
    return `| ${name[k]} | ${pct(r.singlesInTwo!)} / ${pct(r.compInTwo!)} | ${pct(r.singlesHit!)} / ${pct(r.compHit!)} | ${pct(r.singlesNeg!)} / ${pct(r.compNeg!)} | ${pct(r.singlesOutsideCoh!)} / ${pct(r.compOutsideCoh!)} | ${pct(r.anyPart!)} | ${pct(r.ceiling!)} | ${f2(r.resultantComp!)} | ${r.probed!.toFixed(1)} | ${pct(r.elsewhere!)} | ${pct(r.lowCoh!)} | ${pct(r.orphaned!)} | ${pct(r.windowHit!)} | ${f2(r.cohesion!)} |`;
  }),
  "",
  "## Without the low-cohesion conversations (the tool's counterfactual) against a length-matched random removal",
  "",
  "| Archive | Removed | Themes: without / control | Largest two: without / control | Within: without / control |",
  "| --- | --- | --- | --- | --- |",
  ...order.slice(1).map((k) => {
    const r = results[k]!;
    return `| ${name[k]} | ${r.removedLow!.toFixed(1)} | ${f2(r.reducedThemes!)} / ${f2(r.controlThemes!)} | ${pct(r.reducedTwo!)} / ${pct(r.controlTwo!)} | ${f2(r.reducedWithin!)} / ${f2(r.controlWithin!)} |`;
  }),
  "",
  "## How well each signal separates mixed from focused composites (scenario A, pooled seeds)",
  "",
  "AUC: the probability that a mixed composite scores lower than a focused one (0.5 = no separation).",
  "",
  "| Signal | AUC |",
  "| --- | --- |",
  `| Window cohesion | ${f2(auc(pooled.mixed!.cohesion, pooled.focused!.cohesion))} |`,
  `| Margin (current variant) | ${f2(auc(pooled.mixed!.margin, pooled.focused!.margin))} |`,
  `| Resultant | ${f2(auc(pooled.mixed!.resultant, pooled.focused!.resultant))} |`,
  "",
  `Cohesion below ${LOW_COHESION}: mixed ${pct(mean(pooled.mixed!.cohesion.map((c) => (c < LOW_COHESION ? 1 : 0))))}, focused ${pct(mean(pooled.focused!.cohesion.map((c) => (c < LOW_COHESION ? 1 : 0))))} of the probed composites.`,
  "",
  "## Dose: more of the archive in long conversations (B, composites of 4 parts replacing them)",
  "",
  "| Composites | Share of archive | Kind | Themes | Largest two | Within | B³ F current | B³ F coherent | Represented: composites | Negative margin: composites | Mostly elsewhere | Low cohesion |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ...DOSES.flatMap((d) =>
    (["mixed", "focused"] as const).map((k) => {
      const r = dose[`${d}-${k}`]!;
      return `| ${d} | ${pct(r.share!)} | ${k} | ${r.themes!.toFixed(1)} | ${pct(r.largestTwo!)} | ${f2(r.withinCur!)} | ${f2(r.b3Cur!)} | ${f2(r.b3Coh!)} | ${pct(r.compHit!)} | ${pct(r.compNeg!)} | ${pct(r.elsewhere!)} | ${pct(r.lowCoh!)} |`;
    }),
  ),
  "",
];
fs.writeFileSync(outFile, lines.join("\n") + "\n");
fs.writeFileSync(outFile.replace(/\.md$/, ".json"), JSON.stringify({ results, dose }, null, 2) + "\n");
console.log(lines.join("\n"));
