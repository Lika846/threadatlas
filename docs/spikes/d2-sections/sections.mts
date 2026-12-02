// D2 on synthetic data: section-based grouping against the current conversation-level grouping.
// Long conversations are built from the labelled v2 test set (median 4 chunks each) by
// `composites.mts` (mixed, gradual, focused, related, digression).
// The 453 conversations stay in the archive. Labels are read only to score. Synthetic data only;
// no database is opened.
// Usage: fnm exec --using=24 -- node docs/spikes/d2-sections/sections.mts <v2.json> <out.md>
import fs from "node:fs";
import { compareGrouping } from "../../../src/lib/diagnostics/grouping.ts";
import { groupSections, segment, SECTION_DEFAULTS, type Section, type SectionOptions, type Turn } from "../../../src/lib/diagnostics/sections.ts";
import { centre, chunkSelection, correctChunk, languageCorrectedVectors, languageMeans, textKey, type ChunkInput } from "../../../src/lib/semantic/conversation-vectors.ts";
import { MIN_SEARCH_TOKENS } from "../../../src/lib/semantic/search/vector-cache.ts";
import { detectLanguage, resolveLanguages } from "../../../src/lib/semantic/topics/lang.ts";
import * as A from "../mindmap/algorithms.mts";
import { load } from "../mindmap/v3/shared-v3.mts";
import { makeComposites, rolesOf, theme1, type Conv, type Kind } from "./composites.mts";

const ROOT = process.cwd();
const [v2File, outFile] = process.argv.slice(2);
if (!v2File || !outFile) throw new Error("usage: sections.mts <v2.json> <out.md>");
const base = load("test", v2File, ROOT);

const composites = (seed: number) => makeComposites(base, seed);

/** The production pipeline: conversation vectors, and per conversation its turns of corrected chunks (with chunk labels). */
function pipeline(convs: readonly Conv[]) {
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
    const roles = rolesOf(c);
    const out: { vectors: Float64Array[]; labels: string[] }[] = [];
    let msg = -1;
    own[ci]!.forEach((i, pos) => {
      const k = c.chunks[pos]!;
      if (k.msg !== msg && (roles[k.msg] === "user" || out.length === 0)) out.push({ vectors: [], labels: [] });
      msg = k.msg;
      if (!used[i]) return;
      out.at(-1)!.vectors.push(correctChunk(inputs[i]!.vector, means.get(inputs[i]!.lang)!));
      out.at(-1)!.labels.push(convs[ci]!.chunkLabel[pos]!);
    });
    return out;
  });
  return { centred, turns };
}

const majority = (xs: readonly string[]) => {
  const c = new Map<string, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? "";
};
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

type Row = Record<string, number>;
function evaluate(convs: Conv[], opts: SectionOptions) {
  const t0 = performance.now();
  const { centred, turns } = pipeline(convs);
  const tBase = performance.now();
  const cmp = compareGrouping(centred);
  const baseTheme = cmp.placements[0]!.theme;
  const msBaseline = performance.now() - tBase;
  const tSec = performance.now();
  const sections: Section[] = [];
  const owner: number[] = [];
  const sectionLabel: string[] = [];
  const bounds: number[][] = [];
  turns.forEach((ts, ci) => {
    const seg = segment(ts.map((t): Turn => ({ vectors: t.vectors })), opts);
    const labels = ts.flatMap((t) => t.labels);
    let pos = 0;
    for (const s of seg.sections) {
      sections.push(s);
      owner.push(ci);
      sectionLabel.push(majority(labels.slice(pos, pos + s.chunks)));
      pos += s.chunks;
    }
    bounds.push(seg.sections.slice(1).map((s) => s.firstTurn));
  });
  const g = groupSections(sections, owner, convs.length, opts);
  const msSections = performance.now() - tSec;
  // Theme labels from single conversations only (both methods).
  const isSingle = (ci: number) => convs[ci]!.kind === "single";
  const baseLabel = new Map<number, string>();
  {
    const per = new Map<number, string[]>();
    baseTheme.forEach((t, i) => t >= 0 && isSingle(i) && per.set(t, [...(per.get(t) ?? []), theme1(convs[i]!.item)]));
    for (const [t, l] of per) baseLabel.set(t, majority(l));
  }
  const secLabel = new Map<number, string>();
  {
    const per = new Map<number, string[]>();
    g.theme.forEach((t, s) => t >= 0 && isSingle(owner[s]!) && per.set(t, [...(per.get(t) ?? []), ...Array<string>(sections[s]!.chunks).fill(sectionLabel[s]!)]));
    for (const [t, l] of per) secLabel.set(t, majority(l));
  }
  const assocLabels = (ci: number, method: "baseline" | "sections") =>
    method === "baseline" ? (baseTheme[ci]! >= 0 ? [baseLabel.get(baseTheme[ci]!) ?? "?"] : []) : g.themeAssociations[ci]!.filter((a) => a.kept).map((a) => secLabel.get(a.cluster) ?? "?");
  const rows: Record<string, Row> = {};
  for (const kind of ["mixed", "gradual", "focused", "related", "digression", "single"] as Kind[]) {
    const is = convs.map((_, i) => i).filter((i) => convs[i]!.kind === kind);
    for (const method of ["baseline", "sections"] as const) {
      const recall = is.map((i) => convs[i]!.target.filter((t) => assocLabels(i, method).includes(t)).length / convs[i]!.target.length);
      const precision = is.flatMap((i) => assocLabels(i, method).map((l) => (convs[i]!.item.themes.includes(l) ? 1 : 0)));
      const count = is.map((i) => assocLabels(i, method).length);
      const row: Row = { conversations: is.length, recall: mean(recall), precision: mean(precision), associations: mean(count), exactlyOne: mean(count.map((c) => (c === 1 ? 1 : 0))) };
      if (method === "sections") {
        row.sections = mean(is.map((i) => owner.filter((o) => o === i).length));
        row.topicAssociations = mean(is.map((i) => g.topicAssociations[i]!.length));
        const sw = is.flatMap((i) => convs[i]!.switches.map(([a, b]) => (bounds[i]!.some((t) => t >= a - 1 && t <= b + 1) ? 1 : 0)));
        row.boundaryRecall = mean(sw);
        row.falseBoundaries = mean(is.map((i) => bounds[i]!.filter((t) => !convs[i]!.switches.some(([a, b]) => t >= a - 1 && t <= b + 1)).length));
        if (kind === "digression")
          {
            const extras = is.flatMap((i) => assocLabels(i, "sections").slice(1).map((l) => (l === convs[i]!.digression ? "digression" : l === convs[i]!.target[0] ? "main" : "other")));
            row.extraIsDigression = mean(extras.map((x) => (x === "digression" ? 1 : 0)));
            row.extraIsMain = mean(extras.map((x) => (x === "main" ? 1 : 0)));
          }
        if (kind === "digression")
          for (const size of [1, 2, 3]) {
            const js = is.filter((i) => convs[i]!.digressionParts === size);
            row[`extra${size}`] = mean(js.map((i) => (assocLabels(i, "sections").length > 1 ? 1 : 0)));
            row[`chunks${size}`] = mean(js.map((i) => convs[i]!.digressionChunks));
          }
      } else if (kind === "digression") for (const size of [1, 2, 3]) row[`extra${size}`] = 0;
      rows[`${kind}/${method}`] = row;
    }
  }
  const singles = convs.map((_, i) => i).filter(isSingle);
  const b3 = (assign: (i: number) => number) => A.bcubed(singles.map((i) => (assign(i) >= 0 ? [assign(i)] : [])), singles.map((i) => convs[i]!.item.themes)).f;
  rows["single/baseline"]!.b3 = b3((i) => baseTheme[i]!);
  rows["single/sections"]!.b3 = b3((i) => g.themeAssociations[i]![0]?.cluster ?? -1);
  return { rows, themes: { baseline: cmp.report.variants.current.themes, sections: g.themes }, sections: sections.length, ms: { pipeline: tBase - t0, baseline: msBaseline, sections: msSections } };
}

const SEEDS = [1, 2, 3];
const runs = SEEDS.map((seed) => {
  const comps = composites(seed);
  const convs: Conv[] = [...base.map((item): Conv => ({ kind: "single", item, chunkLabel: item.chunks.map(() => theme1(item)), target: [theme1(item)], digression: null, digressionChunks: 0, digressionParts: 0, switches: [] })), ...comps];
  return convs;
});
const avg = (rs: Record<string, Row>[]) => Object.fromEntries(Object.keys(rs[0]!).map((k) => [k, Object.fromEntries(Object.keys(rs[0]![k]!).map((f) => [f, mean(rs.map((r) => r[k]![f]!).filter((x) => !Number.isNaN(x)))]))]));
const pct = (x: number | undefined) => (x === undefined || Number.isNaN(x) ? "–" : `${Math.round(x * 100)}%`);
const f2 = (x: number | undefined) => (x === undefined || Number.isNaN(x) ? "–" : x.toFixed(2));
const lines: string[] = ["# D2: section-based grouping, synthetic", "", `Generated by \`sections.mts\`; mean of seeds ${SEEDS.join(", ")}. Theme level; theme labels from the single conversations' majority label.`, ""];

// Sweep of the dip depth (other options at their defaults).
lines.push("## Dip depth sweep (sections method)", "", "| minDepth | Mixed recall | Gradual recall | Mixed / gradual boundary recall | Focused: one theme | Related: one theme | Digression: extra association (1 / 2 / 3 conversations) | False boundaries, focused | Sections per long conversation |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
const sweep: Record<string, ReturnType<typeof avg>> = {};
for (const minDepth of [0.05, 0.1, 0.15, 0.2, 0.3]) {
  const r = avg(runs.map((convs) => evaluate(convs, { ...SECTION_DEFAULTS, minDepth }).rows));
  sweep[minDepth] = r;
  const long = ["mixed", "gradual", "focused", "related", "digression"].map((k) => r[`${k}/sections`]!.sections!);
  lines.push(`| ${minDepth} | ${pct(r["mixed/sections"]!.recall)} | ${pct(r["gradual/sections"]!.recall)} | ${pct(r["mixed/sections"]!.boundaryRecall)} / ${pct(r["gradual/sections"]!.boundaryRecall)} | ${pct(r["focused/sections"]!.exactlyOne)} | ${pct(r["related/sections"]!.exactlyOne)} | ${pct(r["digression/sections"]!.extra1)} / ${pct(r["digression/sections"]!.extra2)} / ${pct(r["digression/sections"]!.extra3)} | ${f2(r["focused/sections"]!.falseBoundaries)} | ${f2(mean(long))} |`);
}
lines.push("");
lines.push("## Smallest secondary weight (minDepth at its default)", "", "| minSecondaryWeight | Mixed recall / precision | Gradual recall / precision | Related: one theme | Digression: extra association (1 / 2 / 3 conversations) |", "| --- | --- | --- | --- | --- |");
for (const minSecondaryWeight of [0, 0.2, 0.3]) {
  const r = avg(runs.map((convs) => evaluate(convs, { ...SECTION_DEFAULTS, minSecondaryWeight }).rows));
  lines.push(`| ${minSecondaryWeight} | ${pct(r["mixed/sections"]!.recall)} / ${pct(r["mixed/sections"]!.precision)} | ${pct(r["gradual/sections"]!.recall)} / ${pct(r["gradual/sections"]!.precision)} | ${pct(r["related/sections"]!.exactlyOne)} | ${pct(r["digression/sections"]!.extra1)} / ${pct(r["digression/sections"]!.extra2)} / ${pct(r["digression/sections"]!.extra3)} |`);
}
lines.push("");

// The comparison at the defaults.
const def = avg(runs.map((convs) => evaluate(convs, SECTION_DEFAULTS).rows));
const one = evaluate(runs[0]!, SECTION_DEFAULTS);
lines.push(`## Baseline against sections (defaults: minChunks ${SECTION_DEFAULTS.minChunks}, minTurns ${SECTION_DEFAULTS.minTurns}, block ${SECTION_DEFAULTS.block}, minDepth ${SECTION_DEFAULTS.minDepth})`, "");
lines.push("| Conversations | Method | Count | Recall | Precision | Theme associations | Exactly one | Sections | Topic associations | Boundary recall | False boundaries |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
for (const kind of ["mixed", "gradual", "focused", "related", "digression", "single"])
  for (const method of ["baseline", "sections"]) {
    const r = def[`${kind}/${method}`]!;
    lines.push(`| ${kind} | ${method} | ${r.conversations!.toFixed(0)} | ${pct(r.recall)} | ${pct(r.precision)} | ${f2(r.associations)} | ${pct(r.exactlyOne)} | ${f2(r.sections)} | ${f2(r.topicAssociations)} | ${pct(r.boundaryRecall)} | ${f2(r.falseBoundaries)} |`);
  }
const dg = def["digression/sections"]!;
lines.push("", `Digressions of 1 / 2 / 3 conversations (${f2(dg.chunks1)} / ${f2(dg.chunks2)} / ${f2(dg.chunks3)} chunks): an extra theme association in ${pct(dg.extra1)} / ${pct(dg.extra2)} / ${pct(dg.extra3)}. Of the extra associations, ${pct(dg.extraIsDigression)} carry the digression's label, ${pct(dg.extraIsMain)} the main label again (a second theme on the same subject), the rest another label.`);
lines.push("", `Single conversations, theme-level B³ F: baseline ${f2(def["single/baseline"]!.b3)}, sections ${f2(def["single/sections"]!.b3)}. Themes (seed ${SEEDS[0]}): baseline ${one.themes.baseline}, sections ${one.themes.sections}; ${one.sections} sections for ${runs[0]!.length} conversations. Time (seed ${SEEDS[0]}): baseline ${Math.round(one.ms.baseline)} ms, sections ${Math.round(one.ms.sections)} ms (segmentation, tree, fit).`, "");
fs.writeFileSync(outFile, lines.join("\n") + "\n");
console.log(lines.join("\n"));
