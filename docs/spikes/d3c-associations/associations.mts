// D3c: overlapping semantic associations on the shared section benchmark
// (`../d3a-intent/harness.mts`). Synthetic data only; no database.
//
// D2's sections, section vectors and theme tree are computed once per run and never changed.
// Each method (`src/lib/diagnostics/associations.ts`) may only add secondary associations to
// existing themes; the primary is D2's. A theme's label is the majority label of the single v2
// conversations in it, as in D2, D3a and D3b.
//
// Runs (per seed): the background archive alone (v2 half and its composites), then each scenario
// added in its own run: D3c's six (all of a scenario's conversations at once; they share no
// text), D3a's technical conversations (relabelled: subject and code) and D3b's code-centric ones.
//
// Sets:
// - dev: v2 dev half, dev scenarios, seeds 1–3. `--grid` scores every parameter value; the
//   chosen values and the acceptance criteria are then written to `frozen.json` by hand.
// - heldout: v2 held-out half, held-out scenarios, seeds 11–13. Needs `frozen.json`; run once.
//
// Usage: fnm exec --using=24 -- node docs/spikes/d3c-associations/associations.mts <v2.json>
//   <d3a-scenarios.json> <d3a-embedded.json> <d3b-fixtures.json> <d3b-embedded.json>
//   <d3c-fixtures.json> <d3c-embedded.json> <out.md> <dev|heldout> [--grid]
import fs from "node:fs";
import path from "node:path";
import { ASSOCIATION_METHODS, centringMean, partVector, propose, themeCentroids, withProposals, type AssociationMethod, type SectionInput } from "../../../src/lib/diagnostics/associations.ts";
import { classifyText, composition } from "../../../src/lib/diagnostics/content.ts";
import { groupSections, SECTION_DEFAULTS, type Association } from "../../../src/lib/diagnostics/sections.ts";
import { benchmark, loadScenarios, majority, mean, pct, pipeline, sectionsOf, v2Halves, type Conv as HConv, type Half, type ScenarioItem } from "../d3a-intent/harness.mts";

const ROOT = process.cwd();
const HERE = path.dirname(new URL(import.meta.url).pathname);
const grid = process.argv.includes("--grid");
// `--params section=0.06,chunks=0.2,…` (dev only): score chosen values by slice before freezing them.
const paramsAt = process.argv.indexOf("--params");
const tried = paramsAt > 0 ? Object.fromEntries(process.argv[paramsAt + 1]!.split(",").map((kv) => [kv.split("=")[0]!, Number(kv.split("=")[1])])) : null;
const args = process.argv.slice(2).filter((a, i, all) => a !== "--grid" && a !== "--params" && all[i - 1] !== "--params");
const [v2File, d3aMeta, d3aEmb, d3bMeta, d3bEmb, d3cMeta, d3cEmb, outFile, set] = args;
if (!outFile || !["dev", "heldout"].includes(set ?? "")) throw new Error("usage: associations.mts <v2> <d3a-meta> <d3a-emb> <d3b-meta> <d3b-emb> <d3c-meta> <d3c-emb> <out.md> <dev|heldout> [--grid]");
const half = set as Half;
const SEEDS = set === "dev" ? [1, 2, 3] : [11, 12, 13];

/** Parameters: the grid (dev) and the frozen choice (written after the dev run). */
const GRID: Record<Exclude<AssociationMethod, "d2">, number[]> = {
  section: [0.02, 0.04, 0.06, 0.08, 0.1, 0.15],
  chunks: [0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5],
  roles: [0, 0.02, 0.05, 0.1, 0.15, 0.2],
  content: [0, 0.02, 0.05, 0.1, 0.15, 0.2],
};
const FROZEN_FILE = path.join(HERE, "frozen.json");
type Frozen = { params: Record<string, number>; criteria: Record<string, unknown> };
const frozen: Frozen | null = fs.existsSync(FROZEN_FILE) ? JSON.parse(fs.readFileSync(FROZEN_FILE, "utf8")) : null;
if (set === "heldout" && !frozen) throw new Error("held-out needs frozen.json (parameters and acceptance criteria chosen on dev)");
if (set === "heldout" && (grid || tried)) throw new Error("no grid or tried parameters on held-out");

/** A setting: a method and its parameter. */
type Setting = { key: string; method: AssociationMethod; param: number };
const settings: Setting[] = [{ key: "d2", method: "d2", param: 0 }];
for (const m of ASSOCIATION_METHODS.filter((x) => x !== "d2")) {
  const values = grid ? GRID[m] : tried ? [tried[m]!] : frozen ? [frozen.params[m]!] : [];
  for (const p of values) settings.push({ key: grid ? `${m}@${p}` : m, method: m, param: p });
}

// ---- Benchmark conversations with D3c labels.
type Conv = HConv & { slice: string; primary: string[]; minor: string[]; incidental: string[] };
type D3cMeta = { id: string; scenario: string; subjects: string[]; primary: string[]; minor: string[]; incidental: string[] };
const d3cMetaById = new Map((JSON.parse(fs.readFileSync(d3cMeta!, "utf8")) as D3cMeta[]).map((m) => [m.id, m]));
const d3c = loadScenarios(d3cMeta!, d3cEmb!).filter((s) => s.set === set);
const others: ScenarioItem[] = [...loadScenarios(d3aMeta!, d3aEmb!), ...loadScenarios(d3bMeta!, d3bEmb!)];
const halves = v2Halves(v2File!, ROOT);

/** Background conversations, labelled by slice. */
function background(seed: number, scenario: string | null): Conv[] {
  return benchmark(halves, others, half, seed, scenario).map((c): Conv => {
    const base = { ...c, primary: c.truth, minor: [] as string[], incidental: [] as string[] };
    if (c.kind === "single") return { ...base, slice: c.item.oneoff ? "oneoff" : c.truth.length >= 2 ? "v2 two themes" : "v2 focused", primary: c.item.oneoff ? [] : c.truth };
    if (c.kind === "focused" || c.kind === "related") return { ...base, slice: "composite focused" };
    if (c.kind === "mixed" || c.kind === "gradual") return { ...base, slice: "composite sequential" };
    if (c.kind === "digression") return { ...base, slice: "composite digression", primary: [c.truth[0]!], minor: c.truth.slice(1) };
    // D3a technical: a non-programming subject done with code (both subjects); D3b code-centric: code.
    if (c.kind === "technical") return { ...base, slice: "technical (D3a)", truth: [...c.truth, "code"], primary: [...c.truth, "code"] };
    if (c.kind === "codecentric") return { ...base, slice: "code-centric (D3b)" };
    return { ...base, slice: c.kind };
  });
}
function withD3c(seed: number, scenario: string): Conv[] {
  const added = d3c
    .filter((s) => s.scenario === scenario)
    .map((s): Conv => {
      const m = d3cMetaById.get(s.item.id)!;
      return { id: s.item.id, kind: scenario, item: s.item, truth: m.subjects, chunkLabel: s.item.chunks.map(() => m.primary[0]!), slice: scenario === "absent" ? (m.subjects.length > 1 ? "absent + code" : "absent only") : scenario, primary: m.primary, minor: m.minor, incidental: m.incidental };
    });
  return [...background(seed, null), ...added];
}

/** Per chunk of a conversation: its prose share from the message-context classifier (D3b). */
function proseShares(c: Conv): number[] {
  const spans = c.item.messages.map((m) => classifyText(m));
  const from = c.item.messages.map(() => 0);
  return c.item.chunks.map((k) => {
    const text = c.item.messages[k.msg]!;
    const at = text.indexOf(k.text!, from[k.msg]);
    if (at < 0) return 1;
    from[k.msg] = at + 1;
    return composition(spans[k.msg]!, at, at + k.text!.length).prose;
  });
}

// ---- One run: D2 once, then every setting adds its proposals.
type Scored = { id: string; slice: string; labels: string[]; truth: string[]; covered: string[]; primary: string[]; minor: string[]; incidental: string[]; themes: number };
function run(convs: Conv[], scoreSlices: (c: Conv) => boolean) {
  const t0 = performance.now();
  const shares = convs.map(proseShares);
  const { turns } = pipeline(convs);
  const { sections, owner, ranges, sectionLabel } = sectionsOf(turns);
  const g = groupSections(sections, owner, convs.length, SECTION_DEFAULTS);
  const d2Ms = performance.now() - t0;
  const per = new Map<number, string[]>();
  g.theme.forEach((t, s) => t >= 0 && convs[owner[s]!]!.kind === "single" && per.set(t, [...(per.get(t) ?? []), sectionLabel[s]!]));
  const clusterLabel = new Map([...per].map(([t, l]) => [t, majority(l)]));
  const coveredLabels = new Set(clusterLabel.values());
  // Shared space: the centring mean, checked against D2's own centred vectors.
  const mean0 = centringMean(sections.map((s) => s.vector));
  const check = partVector([sections[0]!.vector], [1], mean0)!;
  const diff = Math.max(...Array.from(check, (x, d) => Math.abs(x - g.centred[0]![d]!)));
  if (diff > 1e-9) throw new Error(`centring mismatch ${diff}`);
  const centroids = themeCentroids(g.centred, g.theme, g.themes);
  const inputs: SectionInput[][] = convs.map(() => []);
  ranges.forEach((range, s) => {
    const ci = owner[s]!;
    inputs[ci]!.push({ centred: g.centred[s]!, chunks: range.flatMap((t) => t.vectors), user: range.flatMap((t) => t.user), prose: range.flatMap((t) => t.pos.map((p) => shares[ci]![p]!)) });
  });
  const out: Record<string, { scored: Scored[]; ms: number }> = {};
  for (const st of settings) {
    const t1 = performance.now();
    const assoc: Association[][] = convs.map((_, ci) => withProposals(g.themeAssociations[ci]!, propose(st.method, inputs[ci]!, g.themeAssociations[ci]!, centroids, mean0, st.param)));
    const ms = performance.now() - t1 + (st.method === "d2" ? d2Ms : 0);
    const scored: Scored[] = [];
    convs.forEach((c, ci) => {
      if (!scoreSlices(c)) return;
      const labels = [...new Set(assoc[ci]!.map((a) => clusterLabel.get(a.cluster) ?? "?"))];
      scored.push({ id: c.id, slice: c.slice, labels, truth: c.truth, covered: c.truth.filter((l) => coveredLabels.has(l)), primary: c.primary, minor: c.minor, incidental: c.incidental, themes: assoc[ci]!.length });
    });
    out[st.key] = { scored, ms };
  }
  return { out, conversations: convs.length, sections: sections.length, themes: g.themes, d2Ms, covered: [...coveredLabels].sort() };
}

// ---- Metrics over a list of scored conversations.
const nan = (x: number) => (Number.isFinite(x) ? x : NaN);
function metrics(xs: Scored[]) {
  let tp = 0, fp = 0, fn = 0;
  const v = (f: (s: Scored) => number) => mean(xs.map(f).filter((x) => !Number.isNaN(x)));
  for (const s of xs) {
    // A primary forced onto a conversation whose main subject has no theme is a coverage failure, not a false association.
    const forced = !s.primary.some((l) => s.covered.includes(l));
    tp += s.labels.filter((l) => s.covered.includes(l)).length;
    fp += s.labels.filter((l, k) => !s.truth.includes(l) && !(k === 0 && forced)).length;
    fn += s.covered.filter((l) => !s.labels.includes(l)).length;
  }
  const P = tp / (tp + fp);
  const R = tp / (tp + fn);
  return {
    n: xs.length,
    primary: v((s) => (s.primary.some((l) => s.covered.includes(l)) ? (s.labels[0] !== undefined && s.primary.includes(s.labels[0]) ? 1 : 0) : NaN)),
    precision: nan(P),
    recall: nan(R),
    // Precision and recall both 0 (nothing right) is an F1 of 0, not undefined.
    f1: Number.isNaN(P) || Number.isNaN(R) ? NaN : P + R === 0 ? 0 : (2 * P * R) / (P + R),
    falseSecondary: v((s) => (s.labels.slice(1).some((l) => !s.truth.includes(l)) ? 1 : 0)),
    subjects: v((s) => s.labels.length),
    themes: v((s) => s.themes),
    allFound: v((s) => (s.covered.length >= 2 ? (s.covered.every((l) => s.labels.includes(l)) ? 1 : 0) : NaN)),
    minorFound: v((s) => (s.minor.some((l) => s.covered.includes(l)) ? (s.minor.some((l) => s.labels.includes(l)) ? 1 : 0) : NaN)),
    incidentalHit: v((s) => (s.incidental.length ? (s.incidental.some((l) => s.labels.includes(l)) ? 1 : 0) : NaN)),
    coverageFailures: xs.reduce((a, s) => a + (s.truth.length - s.covered.length), 0) / (xs.length || 1),
    uncovered: v((s) => (s.covered.length < s.truth.length ? 1 : 0)),
    unassociated: v((s) => (s.labels.length === 0 ? 1 : 0)),
  };
}
type M = ReturnType<typeof metrics>;

// ---- Run everything.
const SCENARIOS = ["focused", "minor", "sequential", "incidental", "simultaneous", "absent"];
const t0 = performance.now();
const pooled: Record<string, Scored[]> = Object.fromEntries(settings.map((s) => [s.key, []]));
const timing: Record<string, number[]> = Object.fromEntries(settings.map((s) => [s.key, []]));
let shape = { conversations: 0, sections: 0, themes: 0 };
const coverage = new Map<string, number>();
for (const seed of SEEDS) {
  const runs: [Conv[], (c: Conv) => boolean][] = [
    [background(seed, null), (c) => c.slice !== "oneoff"],
    ...SCENARIOS.map((sc): [Conv[], (c: Conv) => boolean] => [withD3c(seed, sc), (c) => c.kind === sc]),
    [background(seed, "technical"), (c) => c.kind === "technical"],
    [background(seed, "codecentric"), (c) => c.kind === "codecentric"],
  ];
  for (const [convs, pick] of runs) {
    const r = run(convs, pick);
    if (shape.conversations === 0) shape = { conversations: r.conversations, sections: r.sections, themes: r.themes };
    for (const l of r.covered) coverage.set(l, (coverage.get(l) ?? 0) + 1);
    for (const st of settings) {
      pooled[st.key]!.push(...r.out[st.key]!.scored);
      timing[st.key]!.push(r.out[st.key]!.ms);
    }
  }
}
const totalMs = performance.now() - t0;

const SLICES = ["v2 focused", "composite focused", "focused", "code-centric (D3b)", "incidental", "minor", "composite digression", "simultaneous", "technical (D3a)", "v2 two themes", "sequential", "composite sequential", "absent + code", "absent only"];
/** Slices whose subjects the hierarchy covers, for the macro F1 (absent-only has nothing to find). */
const F1_SLICES = SLICES.filter((s) => s !== "absent only");
const FOCUSED = ["v2 focused", "composite focused", "focused", "code-centric (D3b)"];
const SIMULTANEOUS = ["simultaneous", "technical (D3a)", "v2 two themes"];
// The mean over slices where a value is defined (a slice without any association has no precision).
const defined = (xs: number[]) => mean(xs.filter((x) => !Number.isNaN(x)));
const of = (key: string, slices: string[]) => pooled[key]!.filter((s) => slices.includes(s.slice));
function summary(key: string) {
  const bySlice = Object.fromEntries(SLICES.map((s) => [s, metrics(of(key, [s]))])) as Record<string, M>;
  return {
    bySlice,
    macroF1: defined(F1_SLICES.map((s) => bySlice[s]!.f1)),
    macroP: defined(F1_SLICES.map((s) => bySlice[s]!.precision)),
    macroR: defined(F1_SLICES.map((s) => bySlice[s]!.recall)),
    primary: metrics(pooled[key]!.filter((s) => s.slice !== "absent only")).primary,
    focused: metrics(of(key, FOCUSED)),
    simultaneous: metrics(of(key, SIMULTANEOUS)),
    d3cSimultaneous: bySlice.simultaneous!.allFound,
    /** Designed cases only (D3c simultaneous and D3a technical); v2's two-theme labels are reported apart. */
    designedSimultaneous: metrics(of(key, ["simultaneous", "technical (D3a)"])).allFound,
    incidental: bySlice.incidental!.incidentalHit,
    minor: metrics(of(key, ["minor", "composite digression"])).minorFound,
    d3cMinor: bySlice.minor!.minorFound,
    shortSequential: bySlice.sequential!.allFound,
    existingSequential: bySlice["composite sequential"]!.allFound,
    /** Absent-only conversations given a secondary (their primary is a coverage failure). */
    absentOnlyFalse: bySlice["absent only"]!.falseSecondary,
    absentCodeFound: bySlice["absent + code"]!.recall,
    ms: mean(timing[key]!),
  };
}
/** Within-section recovery: the mean of designed simultaneous, D3c minor and D3c short sequential. */
const recovery = (s: { designedSimultaneous: number; d3cMinor: number; shortSequential: number }) => mean([s.designedSimultaneous, s.d3cMinor, s.shortSequential]);
type Summary = ReturnType<typeof summary>;
const S: Record<string, Summary> = Object.fromEntries(settings.map((s) => [s.key, summary(s.key)]));
const d2 = S.d2!;

// ---- Report.
const f2 = (x: number) => (Number.isNaN(x) ? "–" : x.toFixed(2));
const lines: string[] = [
  `# D3c: overlapping associations, synthetic (${set === "dev" ? "development" : "held-out"} set${grid ? ", parameter grid" : ""})`,
  "",
  `Generated by \`associations.mts\`. Background: the v2 ${set === "dev" ? "development" : "held-out"} half and its composites (${shape.conversations} conversations, ${shape.sections} sections, ${shape.themes} themes in the first run). Seeds ${SEEDS.join(", ")}; every scenario in its own run; results pooled over the three seeds. D2's sections and themes are the same for every method; methods only add secondary associations, so the primary is D2's.`,
  "",
  "- *F1*: multi-label subject F1, the mean over slices (each slice pooled), on subjects the hierarchy covers.",
  "- *Focused false*: share of focused conversations (v2 single-theme, composite focused and related, D3c focused, D3b code-centric) with a wrong secondary subject. *Subjects/focused*: distinct subjects associated per focused conversation.",
  "- *Simultaneous*: both covered subjects found, pooled over D3c simultaneous, D3a technical (relabelled as subject + code) and v2 two-theme conversations.",
  "- *Minor*: minor subject found (D3c minor and composite digressions); *Incidental*: the subject mentioned in passing was associated (lower is better).",
  "- *Short seq.*: both subjects of a short sequential D3c conversation found; *Long seq.*: the same for composite mixed and gradual (existing sequential recovery).",
  "- *Recovery*: the mean of *designed sim.* (both subjects found in D3c simultaneous and D3a technical), *D3c minor* and *short seq.*.",
  "- *Absent false*: conversations whose only subject is missing from the hierarchy that were given a secondary. Their forced primary is a coverage failure and is never counted as false.",
  "",
  "| Setting | F1 | P | R | Primary | Focused false | Subjects/focused | Recovery | Simultaneous | Designed sim. | D3c minor | Minor | Incidental | Short seq. | Long seq. | Absent false | ms/run |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
];
for (const st of settings) {
  const s = S[st.key]!;
  lines.push(`| ${st.key} | ${f2(s.macroF1)} | ${pct(s.macroP)} | ${pct(s.macroR)} | ${pct(s.primary)} | ${pct(s.focused.falseSecondary)} | ${f2(s.focused.subjects)} | ${pct(recovery(s))} | ${pct(s.simultaneous.allFound)} | ${pct(s.designedSimultaneous)} | ${pct(s.d3cMinor)} | ${pct(s.minor)} | ${pct(s.incidental)} | ${pct(s.shortSequential)} | ${pct(s.existingSequential)} | ${pct(s.absentOnlyFalse)} | ${Math.round(s.ms)} |`);
}
if (!grid) {
  lines.push("", "**By slice** (conversations pooled over seeds; precision / recall on covered subjects / share with a wrong secondary):", "");
  lines.push(`| Slice | n | ${settings.map((s) => `${s.key} P / R / false`).join(" | ")} |`, `| --- | --- | ${settings.map(() => "---").join(" | ")} |`);
  for (const sl of SLICES) {
    const n = S.d2!.bySlice[sl]!.n;
    lines.push(`| ${sl} | ${n} | ${settings.map((s) => { const m = S[s.key]!.bySlice[sl]!; return `${pct(m.precision)} / ${pct(m.recall)} / ${pct(m.falseSecondary)}`; }).join(" | ")} |`);
  }
  lines.push("", "**Coverage failures** (a subject with no theme in that run's hierarchy; the same for every method, and never counted as a false association):", "");
  lines.push(`- Conversations with an uncovered subject: ${SLICES.map((sl) => `${sl} ${pct(d2.bySlice[sl]!.uncovered)}`).join(", ")}.`);
  lines.push(`- Runs whose hierarchy has a theme labelled: ${[...coverage].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([l, n]) => `${l} ${n}/${SEEDS.length * 9}`).join(", ")}.`);
}
// Parameter choice (dev grid), declared before the held-out run: per method, the highest macro F1
// among values whose focused false rate is at most D2's + 5 points; values within 0.002 of that F1
// count as tied and the most conservative (fewest subjects per focused conversation) wins.
if (grid) {
  lines.push("", "**Chosen on dev** (highest F1 with focused false ≤ D2 + 5 points; near ties to the most conservative value):", "");
  for (const m of ASSOCIATION_METHODS.filter((x) => x !== "d2")) {
    const ok = settings.filter((st) => st.method === m && S[st.key]!.focused.falseSecondary <= d2.focused.falseSecondary + 0.05 + 1e-9);
    const best = Math.max(...ok.map((st) => S[st.key]!.macroF1));
    const tied = ok.filter((st) => S[st.key]!.macroF1 >= best - 0.002);
    const pick = tied.sort((a, b) => S[a.key]!.focused.subjects - S[b.key]!.focused.subjects)[0];
    lines.push(`- ${m}: ${pick ? `${pick.param} (F1 ${S[pick.key]!.macroF1.toFixed(3)})` : "none meets the false-rate limit"}`);
  }
}
// Acceptance (held-out, or dev with frozen settings): each criterion against D2.
const criteria = frozen?.criteria as Record<string, number> | undefined;
if (criteria && !grid && !tried) {
  const c = criteria;
  const checks = (s: Summary): [string, boolean][] => [
    [`recovery ≥ D2 + ${c.recoveryGain}`, recovery(s) >= recovery(d2) + c.recoveryGain! - 1e-9],
    [`F1 ≥ D2 + ${c.f1Gain}`, s.macroF1 >= d2.macroF1 + c.f1Gain! - 1e-9],
    [`precision ≥ D2 − ${c.precisionDrop}`, s.macroP >= d2.macroP - c.precisionDrop! - 1e-9],
    [`focused false ≤ ${c.focusedFalseMax} and ≤ D2 + ${c.focusedFalseRise}`, s.focused.falseSecondary <= c.focusedFalseMax! + 1e-9 && s.focused.falseSecondary <= d2.focused.falseSecondary + c.focusedFalseRise! + 1e-9],
    [`subjects/focused ≤ ${c.focusedSubjectsMax}`, s.focused.subjects <= c.focusedSubjectsMax! + 1e-9],
    [`incidental ≤ D2 + ${c.incidentalRise}`, s.incidental <= d2.incidental + c.incidentalRise! + 1e-9],
    [`long sequential ≥ D2 − ${c.sequentialDrop}`, s.existingSequential >= d2.existingSequential - c.sequentialDrop! - 1e-9],
    [`primary ≥ D2 − ${c.primaryDrop}`, s.primary >= d2.primary - c.primaryDrop! - 1e-9],
    [`added ms/run ≤ ${c.msShare} × D2's`, s.ms <= c.msShare! * d2.ms],
  ];
  const methods = settings.filter((s) => s.method !== "d2");
  const names = checks(d2).map(([n]) => n);
  lines.push("", "**Acceptance criteria** (frozen in `frozen.json` before the held-out run; a method passes if it meets all):", "", `| Criterion | ${methods.map((m) => m.key).join(" | ")} |`, `| --- | ${methods.map(() => "---").join(" | ")} |`);
  const all = methods.map((m) => checks(S[m.key]!));
  names.forEach((n, i) => lines.push(`| ${n} | ${all.map((c) => (c[i]![1] ? "pass" : "**fail**")).join(" | ")} |`));
  lines.push(`| **all** | ${all.map((c) => (c.every(([, ok]) => ok) ? "**pass**" : "fail")).join(" | ")} |`);
}
lines.push("", `Total ${Math.round(totalMs / 1000)} s for ${SEEDS.length * 9} runs; D2's pipeline and grouping ${Math.round(d2.ms)} ms per run. Peak RSS ${Math.round((process.resourceUsage().maxRSS * 1024) / 1e6)} MB.`, "");
fs.writeFileSync(outFile!, lines.join("\n") + "\n");
fs.writeFileSync(outFile!.replace(/\.md$/, ".json"), JSON.stringify({ set, grid, shape, settings, summaries: S, scenarioLabels: grid ? undefined : scenarioLabels() }, (_, v) => (typeof v === "number" ? Math.round(v * 10000) / 10000 : v), 1) + "\n");
console.log(lines.join("\n"));

// Per scenario conversation (synthetic ids and labels only, every seed): the subjects each setting associated.
function scenarioLabels() {
  const rows = pooled.d2!.map((s, i) => ({ id: s.id, slice: s.slice, truth: s.truth, covered: s.covered, ...Object.fromEntries(settings.map((st) => [st.key, pooled[st.key]![i]!.labels.join(" + ")])) }));
  return rows.filter((r) => !r.slice.startsWith("v2") && !r.slice.startsWith("composite"));
}
