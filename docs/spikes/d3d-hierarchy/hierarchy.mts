// D3d: clustering, hierarchy and subject coverage on the shared section benchmark
// (`../d3a-intent/harness.mts`). Synthetic data only; no database.
//
// D2's sections, section vectors, tree and topics are computed once per run and never changed.
// Each hierarchy (`src/lib/diagnostics/hierarchy-variants.ts`) chooses themes from them; D2's
// association rule then gives each conversation its themes, so every hierarchy is scored the
// same way. A theme's label is the majority label of the *labelling* sections in it: single v2
// conversations and D3d's rare-subject conversations (D3d adds the latter so a rare subject can
// name a theme).
//
// One run per seed: the v2 half and its composites, plus D3c's simultaneous conversations and all
// of D3d's (rare subjects and rare + existing) of that set; none of them share text.
//
// Sets:
// - dev: v2 dev half, dev fixtures, seeds 1–3. `--grid` scores every parameter value and applies
//   the selection rule below; the choice and the acceptance criteria are then written to
//   `frozen.json` by hand.
// - heldout: v2 held-out half, held-out fixtures, seeds 21–23 (fresh composites). Needs
//   `frozen.json`; run once.
//
// Usage: fnm exec --using=24 -- node docs/spikes/d3d-hierarchy/hierarchy.mts <v2.json>
//   <d3c-fixtures.json> <d3c-embedded.json> <d3d-fixtures.json> <d3d-embedded.json> <out.md>
//   <dev|heldout> [--grid]
import fs from "node:fs";
import path from "node:path";
import { centringMean, FROZEN_PARAMS, propose, themeCentroids, withProposals, type SectionInput } from "../../../src/lib/diagnostics/associations.ts";
import { associate, buildTree, cutFor, type HierarchyName, type ThemeCut } from "../../../src/lib/diagnostics/hierarchy-variants.ts";
import { groupSections, SECTION_DEFAULTS, type Association } from "../../../src/lib/diagnostics/sections.ts";
import { averageLinkage } from "../../../src/lib/semantic/topics/hierarchy.ts";
import { bcubed, benchmark, loadScenarios, majority, mean, pct, pipeline, sectionsOf, v2Halves, type Conv as HConv, type Half } from "../d3a-intent/harness.mts";

const ROOT = process.cwd();
const HERE = path.dirname(new URL(import.meta.url).pathname);
const grid = process.argv.includes("--grid");
const args = process.argv.slice(2).filter((a) => a !== "--grid");
const [v2File, d3cMeta, d3cEmb, d3dMeta, d3dEmb, outFile, set] = args;
if (!outFile || !["dev", "heldout"].includes(set ?? "")) throw new Error("usage: hierarchy.mts <v2> <d3c-meta> <d3c-emb> <d3d-meta> <d3d-emb> <out.md> <dev|heldout> [--grid]");
const half = set as Half;
const SEEDS = set === "dev" ? [1, 2, 3] : [21, 22, 23];

// ---- Hierarchies: the control, the theme-count control, and the two candidates' parameters.
type Family = HierarchyName;
type Setting = { key: string; family: Family; minShare: number; shed?: "noise" | "keep"; attachQuantile?: number };
const GRID = { minShare: [0.01, 0.015, 0.02, 0.025, 0.03, 0.04], shed: ["noise", "keep"] as const, attachQuantile: [0, 0.05] };
const FROZEN_FILE = path.join(HERE, "frozen.json");
type Frozen = { adaptive: { minShare: number; shed: "noise" | "keep" }; topic: { minShare: number; attachQuantile: number }; criteria: Record<string, number>; chunkCriteria: Record<string, number> };
const frozen: Frozen | null = fs.existsSync(FROZEN_FILE) ? JSON.parse(fs.readFileSync(FROZEN_FILE, "utf8")) : null;
if (set === "heldout" && (!frozen || grid)) throw new Error("held-out needs frozen.json and takes no grid");
const settings: Setting[] = [
  { key: "d2", family: "d2", minShare: 0 },
  { key: "count", family: "count", minShare: 0 },
];
if (grid) {
  for (const minShare of GRID.minShare) for (const shed of GRID.shed) settings.push({ key: `adaptive@${minShare}/${shed}`, family: "adaptive", minShare, shed });
  for (const minShare of GRID.minShare) for (const q of GRID.attachQuantile) settings.push({ key: `topic@${minShare}/q${q}`, family: "topic", minShare, attachQuantile: q });
} else if (frozen) {
  settings.push({ key: "adaptive", family: "adaptive", ...frozen.adaptive });
  settings.push({ key: "topic", family: "topic", ...frozen.topic });
}
function cutOf(st: Setting, g: ReturnType<typeof groupSections>, merges: ReturnType<typeof averageLinkage>): ThemeCut {
  const params = { adaptive: { minShare: st.minShare, shed: st.shed ?? "keep" }, topic: { minShare: st.minShare, attachQuantile: st.attachQuantile ?? 0 } };
  return cutFor(st.family, { ...g, merges }, params);
}

// ---- Benchmark conversations with D3d labels.
type Conv = HConv & { slice: string; labelling: boolean };
type D3Meta = { id: string; scenario: string; subjects: string[] };
const metaOf = (file: string) => new Map((JSON.parse(fs.readFileSync(file, "utf8")) as D3Meta[]).map((m) => [m.id, m]));
const d3cMetaById = metaOf(d3cMeta!);
const d3dMetaById = metaOf(d3dMeta!);
const d3cSim = loadScenarios(d3cMeta!, d3cEmb!).filter((s) => s.set === set && s.scenario === "simultaneous");
const d3d = loadScenarios(d3dMeta!, d3dEmb!).filter((s) => s.set === set);
const halves = v2Halves(v2File!, ROOT);
const RARE = [...new Set(d3d.filter((s) => s.scenario === "rare").map((s) => s.item.themes[0]!))].sort();

function archive(seed: number): Conv[] {
  const base = benchmark(halves, [], half, seed, null).map((c): Conv => {
    if (c.kind === "single") return { ...c, slice: c.item.oneoff ? "oneoff" : c.truth.length >= 2 ? "v2 two themes" : "v2 focused", labelling: true };
    if (c.kind === "focused" || c.kind === "related") return { ...c, slice: "composite focused", labelling: false };
    if (c.kind === "digression") return { ...c, slice: "composite digression", labelling: false };
    return { ...c, slice: "composite sequential", labelling: false };
  });
  const added = [...d3cSim.map((s) => [s, d3cMetaById.get(s.item.id)!, "simultaneous (D3c)"] as const), ...d3d.map((s) => [s, d3dMetaById.get(s.item.id)!, s.scenario === "rare" ? "rare" : "rare + existing"] as const)].map(
    ([s, m, slice]): Conv => ({ id: s.item.id, kind: slice, item: s.item, truth: m.subjects, chunkLabel: s.item.chunks.map(() => m.subjects[0]!), slice, labelling: slice === "rare" }),
  );
  return [...base, ...added];
}

// ---- One run: D2 once, then every hierarchy.
type ConvScore = { slice: string; truth: string[]; labels: string[]; candidates: string[]; themes: number };
type SubjectScore = { subject: string; kind: "v2" | "small" | "rare"; sections: number; recall: number; topic: boolean; knn: number; bestNode: number };
type Shape = { themes: number; sizes: number[]; sections: number; unassigned: number; unassignedOneoff: number; noAssociation: number; ms: number };
type RunOut = { convs: ConvScore[]; chunks: ConvScore[] | null; subjects: SubjectScore[]; shape: Shape; b3: { p: number[]; r: number[] } };

function run(convs: Conv[]): { out: Record<string, RunOut>; d2Ms: number; conversations: number; sections: number } {
  const t0 = performance.now();
  const { turns } = pipeline(convs);
  const { sections, owner, ranges, sectionLabel } = sectionsOf(turns);
  const g = groupSections(sections, owner, convs.length, SECTION_DEFAULTS);
  const merges = averageLinkage(g.centred);
  const d2Ms = performance.now() - t0;
  const n = sections.length;
  const chunks = sections.map((s) => s.chunks);
  const labelling = Array.from({ length: n }, (_, s) => s).filter((s) => convs[owner[s]!]!.labelling);
  // Subjects: v2 labels with at least three labelling sections, and the rare fixture subjects.
  const count = new Map<string, number>();
  for (const s of labelling) count.set(sectionLabel[s]!, (count.get(sectionLabel[s]!) ?? 0) + 1);
  const v2Subjects = [...count].filter(([l, k]) => !l.startsWith("oneoff") && !RARE.includes(l) && k >= 3).map(([l]) => l).sort();
  const median = [...v2Subjects.map((l) => count.get(l)!)].sort((a, b) => a - b)[Math.floor((v2Subjects.length - 1) / 2)]!;
  const subjects = [...v2Subjects, ...RARE.filter((l) => count.has(l))];
  const kindOf = (l: string): SubjectScore["kind"] => (RARE.includes(l) ? "rare" : count.get(l)! <= median ? "small" : "v2");
  const rep = representation(g.centred, merges, labelling, sectionLabel, subjects);
  // Topic level (D2's topics, the same for every hierarchy): a topic whose majority is the subject, with two or more of its sections.
  const topicHas = new Set<string>();
  for (let t = 0; t < g.topics; t++) {
    const ls = labelling.filter((s) => g.topic[s] === t).map((s) => sectionLabel[s]!);
    const m = majority(ls);
    if (ls.length && ls.filter((l) => l === m).length >= 2) topicHas.add(m);
  }
  // Chunk inputs for the frozen D3c chunk votes (only the chunks are used).
  const mean0 = centringMean(sections.map((s) => s.vector));
  const inputs: SectionInput[][] = convs.map(() => []);
  ranges.forEach((range, s) => inputs[owner[s]!]!.push({ centred: g.centred[s]!, chunks: range.flatMap((t) => t.vectors), user: range.flatMap((t) => t.user), prose: range.flatMap((t) => t.vectors.map(() => 1)) }));

  const out: Record<string, RunOut> = {};
  for (const st of settings) {
    const t1 = performance.now();
    const cut = cutOf(st, g, merges);
    const { associations } = associate(cut, g.centred, chunks, owner, convs.length, SECTION_DEFAULTS.minSecondaryWeight);
    const ms = performance.now() - t1;
    if (st.family === "d2") checkD2(associations, g.themeAssociations);
    const per = new Map<number, string[]>();
    for (const s of labelling) if (cut.theme[s]! >= 0) per.set(cut.theme[s]!, [...(per.get(cut.theme[s]!) ?? []), sectionLabel[s]!]);
    const label = new Map([...per].map(([t, l]) => [t, majority(l)]));
    const candidates = new Set(label.values());
    const score = (assoc: Association[][]): ConvScore[] => convs.map((c, ci) => ({ slice: c.slice, truth: c.truth, labels: [...new Set(assoc[ci]!.filter((a) => a.kept).map((a) => label.get(a.cluster) ?? "?"))], candidates: c.truth.filter((l) => candidates.has(l)), themes: assoc[ci]!.filter((a) => a.kept).length }));
    // Chunk votes (frozen D3c parameter) on this hierarchy's themes, for the controlled experiment.
    let chunkScores: ConvScore[] | null = null;
    if (!grid && cut.themes > 0) {
      const centroids = themeCentroids(g.centred, cut.theme, cut.themes);
      chunkScores = score(convs.map((_, ci) => withProposals(associations[ci]!, propose("chunks", inputs[ci]!, associations[ci]!, centroids, mean0, FROZEN_PARAMS.chunks))));
    }
    const subjectScores = subjects.map((l): SubjectScore => {
      const xs = labelling.filter((s) => sectionLabel[s] === l);
      return { subject: l, kind: kindOf(l), sections: xs.length, recall: xs.filter((s) => cut.theme[s]! >= 0 && label.get(cut.theme[s]!) === l).length / xs.length, topic: topicHas.has(l), knn: rep.knn.get(l)!, bestNode: rep.bestNode.get(l)! };
    });
    const sizes = Array.from({ length: cut.themes }, () => 0);
    cut.theme.forEach((t) => t >= 0 && sizes[t]!++);
    const unassigned = Array.from({ length: n }, (_, s) => s).filter((s) => cut.theme[s]! < 0);
    const singles = convs.map((_, i) => i).filter((i) => convs[i]!.labelling);
    out[st.key] = {
      convs: score(associations),
      chunks: chunkScores,
      subjects: subjectScores,
      shape: { themes: cut.themes, sizes: sizes.sort((a, b) => b - a), sections: n, unassigned: unassigned.length, unassignedOneoff: unassigned.filter((s) => convs[owner[s]!]!.slice === "oneoff").length, noAssociation: associations.filter((a) => a.length === 0).length / convs.length, ms },
      b3: bcubed(singles.map((ci) => associations[ci]!.filter((a) => a.kept).map((a) => a.cluster)), singles.map((ci) => convs[ci]!.truth)),
    };
  }
  return { out, d2Ms, conversations: convs.length, sections: n };
}

/** D2 through `associate` must give D2's own associations. */
function checkD2(a: Association[][], b: Association[][]) {
  const key = (x: Association[][]) => JSON.stringify(x.map((l) => l.map((y) => [y.cluster, y.primary, y.kept, y.sections])));
  if (key(a) !== key(b)) throw new Error("associate() does not reproduce D2's associations");
}

/** Per subject: k-nearest-neighbour purity (k = 5, labelling sections) and the best F1 of any node of D2's tree. */
function representation(centred: Float64Array[], merges: ReturnType<typeof averageLinkage>, labelling: number[], sectionLabel: string[], subjects: string[]) {
  const dot = (a: Float64Array, b: Float64Array) => a.reduce((s, x, i) => s + x * b[i]!, 0);
  const knn = new Map<string, number>();
  const bestNode = new Map<string, number>();
  const isLab = new Uint8Array(centred.length);
  for (const s of labelling) isLab[s] = 1;
  const tree = buildTree(centred.length, merges);
  const nodes = tree.left.length;
  for (const l of subjects) {
    const xs = labelling.filter((s) => sectionLabel[s] === l);
    knn.set(l, mean(xs.map((s) => labelling.filter((t) => t !== s).map((t) => [t, dot(centred[s]!, centred[t]!)] as const).sort((a, b) => b[1] - a[1]).slice(0, 5).filter(([t]) => sectionLabel[t] === l).length / 5)));
    const tp = new Float64Array(nodes);
    const all = new Float64Array(nodes);
    for (let x = 0; x < nodes; x++) {
      if (x < tree.n) {
        all[x] = isLab[x]!;
        tp[x] = isLab[x] && sectionLabel[x] === l ? 1 : 0;
      } else {
        all[x] = all[tree.left[x]!]! + all[tree.right[x]!]!;
        tp[x] = tp[tree.left[x]!]! + tp[tree.right[x]!]!;
      }
    }
    let best = 0;
    for (let x = 0; x < nodes; x++) if (tp[x]! > 0) best = Math.max(best, (2 * tp[x]!) / (all[x]! + xs.length));
    bestNode.set(l, best);
  }
  return { knn, bestNode };
}

// ---- Run everything.
const t0 = performance.now();
const pooled: Record<string, RunOut[]> = Object.fromEntries(settings.map((s) => [s.key, []]));
const d2Times: number[] = [];
let first = { conversations: 0, sections: 0 };
for (const seed of SEEDS) {
  const r = run(archive(seed));
  if (first.conversations === 0) first = { conversations: r.conversations, sections: r.sections };
  d2Times.push(r.d2Ms);
  for (const st of settings) pooled[st.key]!.push(r.out[st.key]!);
}
const totalMs = performance.now() - t0;

// ---- Metrics.
const FOCUSED = ["v2 focused", "composite focused", "rare"];
const MULTI = ["composite sequential", "composite digression", "simultaneous (D3c)", "rare + existing", "v2 two themes"];
function convMetrics(xs: ConvScore[]) {
  const v = (f: (c: ConvScore) => number) => mean(xs.map(f).filter((x) => !Number.isNaN(x)));
  const missing = (c: ConvScore) => c.candidates.length < c.truth.length;
  return {
    n: xs.length,
    /** All subjects found (absolute: a subject without a theme counts as not found). */
    allFound: v((c) => (c.truth.every((l) => c.labels.includes(l)) ? 1 : 0)),
    recall: v((c) => c.truth.filter((l) => c.labels.includes(l)).length / c.truth.length),
    primary: v((c) => (c.labels[0] !== undefined && c.truth.includes(c.labels[0]) ? 1 : 0)),
    /** A wrong label while every subject of the conversation has a theme: a real misassignment. */
    incorrect: v((c) => (!missing(c) && c.labels.some((l) => !c.truth.includes(l)) ? 1 : 0)),
    /** A wrong label while a subject has no theme: the cost of the missing candidate. */
    forced: v((c) => (missing(c) && c.labels.some((l) => !c.truth.includes(l)) ? 1 : 0)),
    missingCandidate: v((c) => (missing(c) ? 1 : 0)),
    /** A subject with a theme that the conversation was not given. */
    misassigned: v((c) => (c.candidates.some((l) => !c.labels.includes(l)) ? 1 : 0)),
    multiTheme: v((c) => (c.themes > 1 ? 1 : 0)),
    unassociated: v((c) => (c.labels.length === 0 ? 1 : 0)),
  };
}
function summary(key: string) {
  const runs = pooled[key]!;
  const convs = runs.flatMap((r) => r.convs);
  const of = (slices: string[], xs = convs) => xs.filter((c) => slices.includes(c.slice));
  const subj = runs.flatMap((r) => r.subjects);
  const cov = (xs: SubjectScore[]) => mean(xs.map((s) => (s.recall >= 0.5 ? 1 : 0)));
  const P = mean(runs.flatMap((r) => r.b3.p));
  const R = mean(runs.flatMap((r) => r.b3.r));
  const shapes = runs.map((r) => r.shape);
  const chunkConvs = runs.every((r) => r.chunks) ? runs.flatMap((r) => r.chunks!) : null;
  return {
    coverage: cov(subj.filter((s) => s.kind !== "rare")),
    smallCoverage: cov(subj.filter((s) => s.kind === "small")),
    rareCoverage: cov(subj.filter((s) => s.kind === "rare")),
    subjectRecall: mean(subj.filter((s) => s.kind !== "rare").map((s) => s.recall)),
    rareRecall: mean(subj.filter((s) => s.kind === "rare").map((s) => s.recall)),
    topicCoverage: mean(subj.filter((s) => s.kind !== "rare").map((s) => (s.topic ? 1 : 0))),
    rareTopicCoverage: mean(subj.filter((s) => s.kind === "rare").map((s) => (s.topic ? 1 : 0))),
    lostAtTheme: mean(subj.filter((s) => s.kind !== "rare").map((s) => (s.topic && s.recall < 0.5 ? 1 : 0))),
    b3P: P,
    b3R: R,
    b3F: (2 * P * R) / (P + R),
    focused: convMetrics(of(FOCUSED)),
    v2focused: convMetrics(of(["v2 focused"])),
    rare: convMetrics(of(["rare"])),
    multi: convMetrics(of(MULTI.filter((s) => s !== "v2 two themes"))),
    bySlice: Object.fromEntries(["v2 focused", "v2 two themes", "composite focused", "composite sequential", "composite digression", "rare", "simultaneous (D3c)", "rare + existing"].map((s) => [s, convMetrics(of([s]))])),
    fragmentation: convMetrics(of(["composite focused"])).multiTheme,
    themes: mean(shapes.map((s) => s.themes)),
    largest: mean(shapes.map((s) => s.sizes[0]! / s.sections)),
    topTwo: mean(shapes.map((s) => (s.sizes[0]! + (s.sizes[1] ?? 0)) / s.sections)),
    medianTheme: mean(shapes.map((s) => s.sizes[Math.floor((s.sizes.length - 1) / 2)]! / s.sections)),
    smallestTheme: mean(shapes.map((s) => s.sizes.at(-1)!)),
    unassigned: mean(shapes.map((s) => s.unassigned / s.sections)),
    unassignedOneoff: shapes.reduce((a, s) => a + s.unassignedOneoff, 0) / (shapes.reduce((a, s) => a + s.unassigned, 0) || 1),
    noAssociation: mean(shapes.map((s) => s.noAssociation)),
    ms: mean(shapes.map((s) => s.ms)),
    chunks: chunkConvs ? { focused: convMetrics(of(FOCUSED, chunkConvs)), multi: convMetrics(of(MULTI.filter((s) => s !== "v2 two themes"), chunkConvs)), d3cSim: convMetrics(of(["simultaneous (D3c)"], chunkConvs)), rareSim: convMetrics(of(["rare + existing"], chunkConvs)) } : null,
  };
}
type Summary = ReturnType<typeof summary>;
const S: Record<string, Summary> = Object.fromEntries(settings.map((s) => [s.key, summary(s.key)]));
const d2 = S.d2!;
const d2Ms = mean(d2Times);

// Selection rule (declared before the dev grid ran): per family, among settings with unassigned
// sections ≤ 10%, focused incorrect ≤ D2 + 2 points, composite fragmentation ≤ D2 + 5 points and
// B³ F1 ≥ D2 − 0.01, the highest subject coverage (v2 subjects); ties (within 0.01) go to the
// higher B³ F1, then to fewer unassigned sections.
// Amended after the first dev grid, before any held-out run (README, *Protocol*): conversations
// without a theme ≤ 10% as well, since the section guard alone let through a setting that left
// 11% of conversations without one; and the grid extended from 0.025 to 0.04, where the choice
// had landed on its edge.
function choose(family: Family): Setting | null {
  const ok = settings.filter((st) => {
    const s = S[st.key]!;
    return st.family === family && s.unassigned <= 0.1 + 1e-9 && s.noAssociation <= 0.1 + 1e-9 && s.focused.incorrect <= d2.focused.incorrect + 0.02 + 1e-9 && s.fragmentation <= d2.fragmentation + 0.05 + 1e-9 && s.b3F >= d2.b3F - 0.01 - 1e-9;
  });
  if (!ok.length) return null;
  const best = Math.max(...ok.map((st) => S[st.key]!.coverage));
  return ok.filter((st) => S[st.key]!.coverage >= best - 0.01 - 1e-9).sort((a, b) => S[b.key]!.b3F - S[a.key]!.b3F || S[a.key]!.unassigned - S[b.key]!.unassigned)[0]!;
}

// ---- Report.
const f2 = (x: number) => (Number.isNaN(x) ? "–" : x.toFixed(2));
const f3 = (x: number) => (Number.isNaN(x) ? "–" : x.toFixed(3));
const lines: string[] = [
  `# D3d: hierarchy and subject coverage, synthetic (${set === "dev" ? "development" : "held-out"} set${grid ? ", parameter grid" : ""})`,
  "",
  `Generated by \`hierarchy.mts\`. One archive per seed (${SEEDS.join(", ")}): the v2 ${set === "dev" ? "development" : "held-out"} half and its composites, D3c's simultaneous conversations and D3d's rare-subject conversations (${first.conversations} conversations, ${first.sections} sections in the first). D2's sections, vectors, tree and topics are the same for every hierarchy; only the themes differ. Results pooled over the seeds.`,
  "",
  "- *Coverage*: share of v2 subjects (three or more sections) with at least half of their labelling sections in themes carrying their label; *small*: the subjects at or below the median size of that run; *rare*: D3d's subjects of 3–5 conversations. A theme of two sections can carry a label but does not cover a subject of ten.",
  "- *Recall*: the mean share of a subject's sections in themes carrying its label. *Topic*: share of subjects with a D2 topic whose majority they are (topics are the same for every hierarchy).",
  "- *B³*: extended B³ on single v2 and rare conversations (one-offs included: a one-off without a theme is correct). *Incorrect*: focused conversations (v2 focused, composite focused, rare) given a wrong theme while every subject of theirs has a theme. *Forced*: a wrong theme while a subject has none (a missing candidate, not a misassignment).",
  "- *Multi*: all subjects found (absolute: a subject without a theme counts as missed) in composite sequential and digression, D3c simultaneous and rare + existing conversations. *Fragmented*: composite focused conversations with more than one theme.",
  "- *Unassigned*: sections in no theme (and the share of those that are one-offs). Sizes as shares of sections.",
  "",
  "| Hierarchy | Coverage | Small | Rare (topic) | Recall | Topic | B³ P | B³ R | B³ F1 | Incorrect | Forced | Missing candidate | Multi | Fragmented | Themes | Largest | Top two | Unassigned (one-off) | No theme | ms |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
];
for (const st of settings) {
  const s = S[st.key]!;
  lines.push(`| ${st.key} | ${pct(s.coverage)} | ${pct(s.smallCoverage)} | ${pct(s.rareCoverage)} (${pct(s.rareTopicCoverage)}) | ${pct(s.subjectRecall)} | ${pct(s.topicCoverage)} | ${f3(s.b3P)} | ${f3(s.b3R)} | ${f3(s.b3F)} | ${pct(s.focused.incorrect)} | ${pct(s.focused.forced)} | ${pct(s.focused.missingCandidate)} | ${pct(s.multi.allFound)} | ${pct(s.fragmentation)} | ${f2(s.themes)} | ${pct(s.largest)} | ${pct(s.topTwo)} | ${pct(s.unassigned)} (${pct(s.unassignedOneoff)}) | ${pct(s.noAssociation)} | ${f2(s.ms)} |`);
}
if (grid) {
  lines.push("", "**Chosen on dev** (unassigned sections and conversations without a theme ≤ 10%, focused incorrect ≤ D2 + 2, fragmentation ≤ D2 + 5, B³ F1 ≥ D2 − 0.01; then highest coverage, B³ F1, fewer unassigned):", "");
  for (const f of ["adaptive", "topic"] as const) {
    const pick = choose(f);
    lines.push(`- ${f}: ${pick ? `${pick.key} (coverage ${pct(S[pick.key]!.coverage)}, B³ F1 ${f3(S[pick.key]!.b3F)})` : "none meets the guards"}`);
  }
}
if (!grid) {
  lines.push("", "**By slice** (all subjects found / any incorrect or forced wrong theme / more than one theme):", "");
  lines.push(`| Slice | n | ${settings.map((s) => s.key).join(" | ")} |`, `| --- | --- | ${settings.map(() => "---").join(" | ")} |`);
  for (const sl of Object.keys(d2.bySlice)) {
    const n = d2.bySlice[sl]!.n;
    lines.push(`| ${sl} | ${n} | ${settings.map((s) => { const m = S[s.key]!.bySlice[sl]!; return `${pct(m.allFound)} / ${pct(m.incorrect + m.forced)} / ${pct(m.multiTheme)}`; }).join(" | ")} |`);
  }
  // Per subject: where D2 loses it, and whether each hierarchy covers it.
  lines.push("", "**Per subject** (runs covered of " + SEEDS.length + "; kNN: share of the 5 nearest labelling sections with the same label; best node: the highest F1 of any node of D2's tree; *cause* of D2's misses: *cut* when a node with F1 ≥ 0.67 exists, *clustering* when kNN ≥ 0.5 but no such node, *representation* otherwise):", "");
  lines.push(`| Subject | Kind | Sections | kNN | Best node | Topic | ${settings.map((s) => s.key).join(" | ")} | Cause of D2's misses |`, `| --- | --- | --- | --- | --- | --- | ${settings.map(() => "---").join(" | ")} | --- |`);
  const subjects = [...new Set(pooled.d2!.flatMap((r) => r.subjects.map((s) => s.subject)))].sort((a, b) => Number(RARE.includes(a)) - Number(RARE.includes(b)) || (a < b ? -1 : 1));
  const causes = new Map<string, number>();
  for (const l of subjects) {
    const rows = pooled.d2!.flatMap((r) => r.subjects.filter((s) => s.subject === l));
    const cover = (key: string) => pooled[key]!.flatMap((r) => r.subjects.filter((s) => s.subject === l)).filter((s) => s.recall >= 0.5).length;
    const misses = rows.filter((s) => s.recall < 0.5);
    const cause = misses.map((s) => (s.bestNode >= 0.67 ? "cut" : s.knn >= 0.5 ? "clustering" : "representation"));
    for (const c of cause) causes.set(`${RARE.includes(l) ? "rare" : "v2"} ${c}`, (causes.get(`${RARE.includes(l) ? "rare" : "v2"} ${c}`) ?? 0) + 1);
    lines.push(`| ${l} | ${[...new Set(rows.map((s) => s.kind))].join("/")} | ${f2(mean(rows.map((s) => s.sections)))} | ${f2(mean(rows.map((s) => s.knn)))} | ${f2(mean(rows.map((s) => s.bestNode)))} | ${rows.filter((s) => s.topic).length} | ${settings.map((s) => cover(s.key)).join(" | ")} | ${[...new Set(cause)].join(", ") || "–"} |`);
  }
  lines.push("", `D2's misses by cause (subject-runs): ${[...causes].sort().map(([k, v]) => `${k} ${v}`).join(", ")}.`);
  // Controlled experiment: the frozen chunk votes on each hierarchy.
  lines.push("", `**Chunk votes on each hierarchy** (D3c's frozen σ = ${FROZEN_PARAMS.chunks}; the votes only add secondaries to the hierarchy's own themes):`, "");
  lines.push("| Hierarchy | Multi, all found (without → with votes) | D3c simultaneous | Rare + existing | Focused incorrect | Focused forced | Focused, more than one theme |", "| --- | --- | --- | --- | --- | --- | --- |");
  for (const st of settings) {
    const s = S[st.key]!;
    const c = s.chunks!;
    lines.push(`| ${st.key} | ${pct(s.multi.allFound)} → ${pct(c.multi.allFound)} | ${pct(s.bySlice["simultaneous (D3c)"]!.allFound)} → ${pct(c.d3cSim.allFound)} | ${pct(s.bySlice["rare + existing"]!.allFound)} → ${pct(c.rareSim.allFound)} | ${pct(s.focused.incorrect)} → ${pct(c.focused.incorrect)} | ${pct(s.focused.forced)} → ${pct(c.focused.forced)} | ${pct(s.focused.multiTheme)} → ${pct(c.focused.multiTheme)} |`);
  }
}
// Acceptance (dev with the frozen choice, and held-out): each candidate against D2 on the same runs.
const crit = frozen?.criteria;
if (crit && !grid) {
  const count = S.count!;
  const checks = (s: Summary): [string, boolean][] => [
    [`coverage ≥ D2 + ${crit.coverageGain}`, s.coverage >= d2.coverage + crit.coverageGain! - 1e-9],
    [`coverage ≥ theme-count control + ${crit.overCountGain}`, s.coverage >= count.coverage + crit.overCountGain! - 1e-9],
    [`subject recall ≥ D2 + ${crit.recallGain}`, s.subjectRecall >= d2.subjectRecall + crit.recallGain! - 1e-9],
    [`small-subject coverage ≥ D2`, s.smallCoverage >= d2.smallCoverage - 1e-9],
    [`B³ F1 ≥ D2 − ${crit.b3Drop}`, s.b3F >= d2.b3F - crit.b3Drop! - 1e-9],
    [`focused incorrect ≤ D2 + ${crit.incorrectRise}`, s.focused.incorrect <= d2.focused.incorrect + crit.incorrectRise! + 1e-9],
    [`fragmentation ≤ D2 + ${crit.fragmentationRise}`, s.fragmentation <= d2.fragmentation + crit.fragmentationRise! + 1e-9],
    [`multi all found ≥ D2 − ${crit.multiDrop}`, s.multi.allFound >= d2.multi.allFound - crit.multiDrop! - 1e-9],
    [`unassigned ≤ ${crit.unassignedMax}, no theme ≤ ${crit.unassignedMax}`, s.unassigned <= crit.unassignedMax! + 1e-9 && s.noAssociation <= crit.unassignedMax! + 1e-9],
    [`largest theme ≤ D2 + ${crit.largestRise}`, s.largest <= d2.largest + crit.largestRise! + 1e-9],
    [`themes ≤ 15`, s.themes <= 15 + 1e-9],
    [`ms ≤ ${crit.msShare} × D2's pipeline`, s.ms <= crit.msShare! * d2Ms],
  ];
  const cands = settings.filter((s) => s.family === "adaptive" || s.family === "topic");
  const names = checks(d2).map(([n]) => n);
  const all = cands.map((c) => checks(S[c.key]!));
  lines.push("", "**Acceptance criteria** (frozen in `frozen.json` before the held-out run; a hierarchy passes if it meets all):", "", `| Criterion | ${cands.map((c) => c.key).join(" | ")} |`, `| --- | ${cands.map(() => "---").join(" | ")} |`);
  names.forEach((nm, i) => lines.push(`| ${nm} | ${all.map((c) => (c[i]![1] ? "pass" : "**fail**")).join(" | ")} |`));
  lines.push(`| **all** | ${all.map((c) => (c.every(([, ok]) => ok) ? "**pass**" : "fail")).join(" | ")} |`);
  // Chunk-vote experiment: votes on the candidate against votes on D2.
  const cc = frozen!.chunkCriteria;
  const d2c = d2.chunks!;
  lines.push("", "**Chunk votes, candidate hierarchy against D2** (criteria frozen with the others):", "", `| Criterion | ${cands.map((c) => c.key).join(" | ")} |`, `| --- | ${cands.map(() => "---").join(" | ")} |`);
  const cchecks = (s: Summary): [string, boolean][] => [
    [`multi all found with votes ≥ D2 with votes + ${cc.multiGain}`, s.chunks!.multi.allFound >= d2c.multi.allFound + cc.multiGain! - 1e-9],
    [`focused incorrect with votes ≤ D2 with votes + ${cc.incorrectRise}`, s.chunks!.focused.incorrect <= d2c.focused.incorrect + cc.incorrectRise! + 1e-9],
  ];
  const call = cands.map((c) => cchecks(S[c.key]!));
  cchecks(d2).forEach(([nm], i) => lines.push(`| ${nm} | ${call.map((c) => (c[i]![1] ? "pass" : "**fail**")).join(" | ")} |`));
}
lines.push("", `Total ${Math.round(totalMs / 1000)} s for ${SEEDS.length} runs; D2's pipeline, sections and tree ${Math.round(d2Ms)} ms per run (hierarchy columns: the cut and associations only). Peak RSS ${Math.round((process.resourceUsage().maxRSS * 1024) / 1e6)} MB.`, "");
fs.writeFileSync(outFile!, lines.join("\n") + "\n");
fs.writeFileSync(outFile!.replace(/\.md$/, ".json"), JSON.stringify({ set, grid, seeds: SEEDS, first, settings, summaries: S, d2Ms }, (_, v) => (typeof v === "number" ? Math.round(v * 10000) / 10000 : v), 1) + "\n");
console.log(lines.join("\n"));
