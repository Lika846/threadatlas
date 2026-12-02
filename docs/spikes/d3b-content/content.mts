// D3b step 3: content-weighted section vectors against D2, on the D3a benchmark (shared harness
// `../d3a-intent/harness.mts`) with D3b's scenarios added. Synthetic data only; no database.
//
// Only the section vectors change: D2's sections, tree and cut rules are as they are. Each
// chunk's prose share comes from `classifyText` on its whole message (`content.ts`), never from
// the labels.
//
// Sets (each run separately):
// - dev: v2 dev half; D3a's dev scenarios and D3b's dev scenarios; seeds 1–3. With `--grid`, also
//   the guard threshold grid used to choose GUARD_COSINE (objective in the README).
// - heldout: v2 held-out half; held-out scenarios; seeds 11–13.
// - final: v2 held-out half as the background; D3b's fresh final scenarios (technical, commands,
//   codecentric, structured); seeds 21–23. Run once, after the method was frozen.
//
// Usage: fnm exec --using=24 -- node docs/spikes/d3b-content/content.mts <v2.json> <d3a-scenarios.json>
//   <d3a-embedded.json> <d3b-fixtures.json> <d3b-embedded.json> <out.md> <dev|heldout|final> [--grid] [--truth]
//
// Diagnostic upper bounds (not candidate methods): `--truth` takes the prose shares of D3b's
// scenario conversations from their true line labels instead of the classifier; passing the
// structure-aware embedding (`embed-aware.mts`) as <d3b-embedded.json> removes mixed chunks.
import fs from "node:fs";
import { adjustedRand } from "../../../src/lib/diagnostics/intent.ts";
import { classifyText, composition, CONTENT_VARIANTS, contentVector, GUARD_COSINE, proseAgreement, type ContentChoice, type ContentType, type ContentVariant } from "../../../src/lib/diagnostics/content.ts";
import { avgRows, benchmark, f2, groupMap, groupVectors, loadScenarios, mean, pct, pipeline, score, sectionsOf, TECH, v2Halves, type Conv, type Grouped, type Half, type Row } from "../d3a-intent/harness.mts";

const ROOT = process.cwd();
const args = process.argv.slice(2).filter((a) => a !== "--grid" && a !== "--truth");
const grid = process.argv.includes("--grid");
const truth = process.argv.includes("--truth");
const [v2File, d3aMeta, d3aEmbedded, d3bMeta, d3bEmbedded, outFile, set] = args;
if (!v2File || !d3aMeta || !d3aEmbedded || !d3bMeta || !d3bEmbedded || !outFile || !["dev", "heldout", "final"].includes(set ?? "")) throw new Error("usage: content.mts <v2.json> <d3a-scenarios.json> <d3a-embedded.json> <d3b-fixtures.json> <d3b-embedded.json> <out.md> <dev|heldout|final> [--grid]");

const SEEDS: Record<string, number[]> = { dev: [1, 2, 3], heldout: [11, 12, 13], final: [21, 22, 23] };
const BACKGROUND: Record<string, Half> = { dev: "dev", heldout: "heldout", final: "heldout" };
const SCENARIOS: Record<string, string[]> = {
  dev: ["technical", "commands", "codecentric", "structured", "verbose", "followup", "multilingual", "aside"],
  heldout: ["technical", "commands", "codecentric", "structured", "verbose", "followup", "multilingual", "aside"],
  final: ["technical", "commands", "codecentric", "structured"],
};
const GRID = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7];
const scenarios = SCENARIOS[set!]!;
const LONG_SINGLE_SUBJECT = new Set(["focused", "related", ...scenarios]);

const halves = v2Halves(v2File, ROOT);
const scenarioItems = [...loadScenarios(d3aMeta, d3aEmbedded), ...loadScenarios(d3bMeta, d3bEmbedded)];
const trueSpans = new Map(loadScenarios(d3bMeta, d3bEmbedded).map((s) => [s.item.id, s.messages.map((m) => (m.spans ?? []).map(([start, end, type]) => ({ start, end, type: type as ContentType })))]));

/** Per conversation and chunk: the prose share from the message-context classifier. */
function proseShares(c: Conv): number[] {
  const spans = (truth && trueSpans.get(c.id)) || c.item.messages.map((m) => classifyText(m));
  const from = c.item.messages.map(() => 0);
  return c.item.chunks.map((k) => {
    const text = c.item.messages[k.msg]!;
    const at = text.indexOf(k.text!, from[k.msg]);
    if (at < 0) throw new Error(`chunk not found in its message: ${c.id}`);
    from[k.msg] = at + 1;
    return composition(spans[k.msg]!, at, at + k.text!.length).prose;
  });
}

type Method = "map" | ContentVariant | `guard${number}`;
function run(convs: Conv[], methods: Method[]) {
  const t0 = performance.now();
  const shares = convs.map(proseShares);
  const { centred, turns } = pipeline(convs);
  const { sections, owner, ranges, sectionLabel } = sectionsOf(turns);
  const tPipe = performance.now() - t0;
  const parts = ranges.map((range, s) => ({
    chunks: range.flatMap((t) => t.vectors),
    prose: range.flatMap((t) => t.pos.map((p) => shares[owner[s]!]![p]!)),
  }));
  const out: Record<string, { overall: Row; byKind: Record<string, Row>; theme: Int32Array | null; choices: Row }> = {};
  for (const method of methods) {
    const t1 = performance.now();
    let g: Grouped;
    const choices: ContentChoice[] = [];
    if (method === "map") g = groupMap(convs, centred);
    else if (method === "d2") g = groupVectors(convs, sections, owner, sectionLabel);
    else {
      const [variant, tau] = method.startsWith("guard") && method !== "guarded" ? (["guarded", Number(method.slice(5)) / 100] as const) : ([method as ContentVariant, GUARD_COSINE] as const);
      const vs = sections.map((s, k) => {
        const r = contentVector(parts[k]!.chunks, parts[k]!.prose, variant, tau);
        choices.push(r.choice);
        return { ...s, vector: r.vector };
      });
      g = groupVectors(convs, vs, owner, sectionLabel);
    }
    const choiceRow = Object.fromEntries(["plain", "weighted", "fallback", "guard"].map((c) => [c, choices.length ? choices.filter((x) => x === c).length / choices.length : NaN]));
    out[method] = { ...score(convs, g, performance.now() - t1, LONG_SINGLE_SUBJECT), theme: g.theme, choices: choiceRow };
  }
  for (const m of methods) if (m !== "map") out[m]!.overall.ariWithD2 = adjustedRand(out[m]!.theme!, out.d2!.theme!);
  // Section content: mean non-prose share, and the prose/non-prose agreement of sections with both.
  const nonProse = parts.map((p) => 1 - mean(p.prose));
  const agreement = parts.map((p) => proseAgreement(p.chunks, p.prose)).filter((x): x is number => x !== null);
  const kindOf = owner.map((ci) => convs[ci]!.kind);
  const agreeBy = (pred: (s: number) => boolean) => mean(parts.flatMap((p, s) => { const a = pred(s) ? proseAgreement(p.chunks, p.prose) : null; return a === null ? [] : [a]; }));
  return {
    out,
    sections: sections.length,
    conversations: convs.length,
    pipelineMs: tPipe,
    content: {
      nonProseShare: mean(nonProse),
      sectionsWithNonProse: nonProse.filter((x) => x > 0.05).length / nonProse.length,
      agreement: mean(agreement),
      agreementCodeSingles: agreeBy((s) => kindOf[s] === "single" && convs[owner[s]!]!.truth.some((l) => TECH.has(l))),
      agreementCodecentric: agreeBy((s) => kindOf[s] === "codecentric"),
      agreementTechnical: agreeBy((s) => kindOf[s] === "technical"),
      agreementCommands: agreeBy((s) => kindOf[s] === "commands"),
    },
  };
}

// ---- Run
const methods: Method[] = ["map", ...CONTENT_VARIANTS, ...(grid ? GRID.map((t) => `guard${Math.round(t * 100)}` as Method) : [])];
const seeds = SEEDS[set!]!;
const bg = BACKGROUND[set!]!;
const base = seeds.map((seed) => run(benchmark(halves, scenarioItems, bg, seed, null, set), methods));
const perScenario = Object.fromEntries(scenarios.map((sc) => [sc, seeds.map((seed) => run(benchmark(halves, scenarioItems, bg, seed, sc, set), methods))]));

const label: Record<string, string> = { map: "map (conversation)", d2: "D2 (plain mean)", prose: "prose only", down25: "non-prose at 25%", guarded: `guarded (τ ${GUARD_COSINE})` };
const KINDS = ["single", "codeSingles", ...scenarios, "focused", "related", "mixed", "gradual", "digression"];
const OTHER = ["verbose", "followup", "multilingual", "aside"].filter((k) => scenarios.includes(k));
const byKindOf = (m: Method) => Object.fromEntries(KINDS.map((k) => [k, avgRows((scenarios.includes(k) ? perScenario[k]! : base).map((r) => r.out[m]!.byKind[k]!).filter(Boolean))]));
const summary = (m: Method) => {
  const byKind = byKindOf(m);
  const o = avgRows(base.map((r) => r.out[m]!.overall));
  return {
    o,
    byKind,
    technical: byKind.technical!.primary!,
    technicalFalse: byKind.technical!.tech!,
    commands: byKind.commands!.primary!,
    commandsFalse: byKind.commands!.tech!,
    codecentric: byKind.codecentric!.primary!,
    codeSingles: byKind.codeSingles!.primary!,
    structured: byKind.structured!.primary!,
    other: OTHER.length ? mean(OTHER.map((k) => byKind[k]!.primary!)) : NaN,
    fragmentation: mean(scenarios.concat(set === "final" ? [] : ["focused", "related"]).map((k) => 1 - byKind[k]!.exactlyOne!)),
    choices: avgRows([...base, ...Object.values(perScenario).flat()].map((r) => r.out[m]!.choices)),
  };
};
const r0 = base[0]!;
const lines: string[] = [
  `# D3b: content-weighted section vectors, synthetic (${set === "dev" ? "development" : set === "heldout" ? "held-out" : "final validation"} set${truth ? "; DIAGNOSTIC: true labels for D3b scenarios" : ""})`,
  "",
  `Generated by \`content.mts\`. Background archive: the v2 ${bg === "dev" ? "development" : "held-out"} half and its composites (${r0.conversations} conversations, ${r0.sections} sections); each scenario is added in its own run, one conversation per subject (two for code-centric). Seeds ${seeds.join(", ")}; means of three runs. Theme level; a theme's label is the majority label of the single v2 conversations in it.`,
  "",
  "- *Technical* and *Commands*: main theme correct for the non-programming subject; *false* = associated with a code or tech theme.",
  "- *Code-centric* and *v2 code*: main theme correct where code is the subject (the safeguard).",
  "- *Structured*: main theme correct for prose that looks like lists and tables.",
  ...(OTHER.length ? ["- *Other D3a*: mean main-theme correctness over verbose, follow-up, multilingual and aside."] : []),
  "- B³ F, cohesion, negative margins and agreement come from the background archive.",
  "",
  `| Method | B³ F | Technical | Technical false | Commands | Commands false | Code-centric | v2 code | Structured | ${OTHER.length ? "Other D3a | " : ""}Secondary P | Secondary R | Fragmentation | Cohesion | Negative margins | ARI with D2 |`,
  `| --- | --- | --- | --- | --- | --- | --- | --- | --- | ${OTHER.length ? "--- | " : ""}--- | --- | --- | --- | --- | --- |`,
];
const json: Record<string, unknown> = { set, conversations: r0.conversations, sections: r0.sections, methods: {} };
for (const m of methods) {
  const s = summary(m);
  (json.methods as Record<string, unknown>)[m] = s;
  lines.push(`| ${label[m] ?? `guarded τ ${Number(m.slice(5)) / 100}`} | ${f2(s.o.b3F)} | ${pct(s.technical)} | ${pct(s.technicalFalse)} | ${pct(s.commands)} | ${pct(s.commandsFalse)} | ${pct(s.codecentric)} | ${pct(s.codeSingles)} | ${pct(s.structured)} | ${OTHER.length ? `${pct(s.other)} | ` : ""}${pct(s.o.secondaryPrecision)} | ${pct(s.o.multiSecondaryRecall)} | ${pct(s.fragmentation)} | ${f2(s.o.cohesion)} | ${pct(s.o.negative)} | ${m === "map" ? "–" : f2(s.o.ariWithD2)} |`);
}
const content = avgRows([...base, ...Object.values(perScenario).flat()].map((r) => r.content));
json.content = content;
lines.push("", `**Sections** (all runs): mean non-prose share ${pct(content.nonProseShare)}; sections with more than 5% non-prose ${pct(content.sectionsWithNonProse)}. Prose/non-prose cosine of a section's two parts: all ${f2(content.agreement)}, v2 code ${f2(content.agreementCodeSingles)}, code-centric ${f2(content.agreementCodecentric)}, technical ${f2(content.agreementTechnical)}, commands ${f2(content.agreementCommands)}.`, "");
lines.push("**Which rule decided each section** (weighted = content weights applied; plain = no non-prose; fallback = too little prose, D2's mean; guard = prose and non-prose agree, D2's mean):", "", "| Method | weighted | plain | fallback | guard |", "| --- | --- | --- | --- | --- |");
for (const m of methods.filter((x) => x !== "map" && x !== "d2")) {
  const c = summary(m).choices;
  lines.push(`| ${label[m] ?? `guarded τ ${Number(m.slice(5)) / 100}`} | ${pct(c.weighted)} | ${pct(c.plain)} | ${pct(c.fallback)} | ${pct(c.guard)} |`);
}
lines.push("", `Pipeline (classification, vectors, sections) ${Math.round(mean(base.map((r) => r.pipelineMs)))} ms per run; grouping ${KINDS.length ? Math.round(mean(base.map((r) => r.out.d2!.overall.ms!))) : 0} ms per method. Peak RSS ${Math.round((process.resourceUsage().maxRSS * 1024) / 1e6)} MB.`, "");
fs.writeFileSync(outFile, lines.join("\n") + "\n");
fs.writeFileSync(outFile.replace(/\.md$/, ".json"), JSON.stringify(json, null, 1) + "\n");
console.log(lines.join("\n"));
