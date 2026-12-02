// D3b step 1–2: can the existing chunks be classified by content type? Synthetic data only; no
// database is opened.
//
// For every production chunk of the D3b fixtures (`scenarios.mjs`, embedded by
// `../d3a-intent/embed.mts`), its true composition (characters per type, from the fixture's line
// labels) is compared with two classifiers from `src/lib/diagnostics/content.ts`:
// - chunk only: `classifyText` on the chunk's own text (what the chunk alone allows);
// - message context: `classifyText` on the whole message, projected onto the chunk.
// It also measures how many chunks mix types, under the production chunker and under a
// structure-aware variant that starts a new chunk wherever prose and non-prose meet.
//
// Usage: fnm exec --using=24 -- node docs/spikes/d3b-content/classify.mts <fixtures.json> <embedded.json> <out.md> [sets]
// (sets: comma-separated, default dev,heldout,final; the classifier was developed on dev alone.)
import fs from "node:fs";
import { classifyText, composition, CONTENT_TYPES, dominant, isMixed, type Composition, type ContentType, type TypedSpan } from "../../../src/lib/diagnostics/content.ts";
import { chunkSpans } from "../../../src/lib/semantic/chunker.ts";
import { E5_SMALL_SPEC } from "../../../src/lib/semantic/model-manifest.ts";
import { resolveModelDir } from "../../../src/lib/semantic/model-files.ts";
import { loadHfTokenizer } from "../../../src/lib/semantic/tokenizer.ts";

const [fixtureFile, embeddedFile, outFile, setList] = process.argv.slice(2);
if (!fixtureFile || !embeddedFile || !outFile) throw new Error("usage: classify.mts <fixtures.json> <embedded.json> <out.md>");
type Fixture = { id: string; set: string; scenario: string; messages: { role: string; text: string; spans: [number, number, ContentType][] }[] };
type Embedded = { id: string; chunks: { msg: number; start: number; end: number; text: string }[] };
const SETS = (setList ?? "dev,heldout,final").split(",");
const fixtures = (JSON.parse(fs.readFileSync(fixtureFile, "utf8")) as Fixture[]).filter((f) => SETS.includes(f.set));
const embedded = new Map((JSON.parse(fs.readFileSync(embeddedFile, "utf8")) as Embedded[]).map((e) => [e.id, e]));
const tok = await loadHfTokenizer(resolveModelDir({ env: process.env, root: process.cwd() }), E5_SMALL_SPEC);

const truthSpans = (m: Fixture["messages"][number]): TypedSpan[] => m.spans.map(([start, end, type]) => ({ start, end, type }));
const isProse = (t: ContentType) => t === "prose";
const nonProse = (c: Composition) => 1 - c.prose;

type ChunkRow = { set: string; scenario: string; truth: Composition; context: Composition; alone: Composition };
const rows: ChunkRow[] = [];
/** Character-level confusion (truth → predicted), message context. */
const charConfusion: Record<string, Record<ContentType, Record<ContentType, number>>> = {};
for (const f of fixtures) {
  const e = embedded.get(f.id);
  if (!e) throw new Error(`not embedded: ${f.id}`);
  const predicted = f.messages.map((m) => classifyText(m.text));
  for (const k of e.chunks) {
    const m = f.messages[k.msg]!;
    if (m.text.slice(k.start, k.end) !== k.text) throw new Error(`offsets do not match: ${f.id}`);
    rows.push({ set: f.set, scenario: f.scenario, truth: composition(truthSpans(m), k.start, k.end), context: composition(predicted[k.msg]!, k.start, k.end), alone: composition(classifyText(k.text), 0, k.text.length) });
  }
  const conf = (charConfusion[f.set] ??= Object.fromEntries(CONTENT_TYPES.map((t) => [t, Object.fromEntries(CONTENT_TYPES.map((p) => [p, 0]))])) as never);
  f.messages.forEach((m, i) => {
    for (const s of truthSpans(m)) {
      for (const p of predicted[i]!) {
        const n = Math.min(s.end, p.end) - Math.max(s.start, p.start);
        if (n > 0) conf[s.type][p.type] += n;
      }
    }
  });
}

// ---- Structure-aware chunking: a new chunk wherever prose and non-prose lines meet.
function structureAware(m: Fixture["messages"][number]) {
  const spans = truthSpans(m);
  const regions: [number, number][] = [];
  spans.forEach((s, i) => {
    if (i === 0 || isProse(s.type) !== isProse(spans[i - 1]!.type)) regions.push([s.start, s.end]);
    else regions.at(-1)![1] = s.end;
  });
  return regions.flatMap(([a, b]) => chunkSpans(m.text.slice(a, b), { countTokens: tok.countTokens }).map((c) => ({ start: a + c.start, end: a + c.end })));
}
const chunking: Record<string, { production: number; aware: number; mixedProduction: number; mixedAware: number; proseMixProduction: number; proseMixAware: number }> = {};
for (const f of fixtures) {
  const c = (chunking[f.set] ??= { production: 0, aware: 0, mixedProduction: 0, mixedAware: 0, proseMixProduction: 0, proseMixAware: 0 });
  const proseMix = (x: Composition) => x.prose >= 0.2 && nonProse(x) >= 0.2;
  for (const k of embedded.get(f.id)!.chunks) {
    const t = composition(truthSpans(f.messages[k.msg]!), k.start, k.end);
    c.production++;
    if (isMixed(t)) c.mixedProduction++;
    if (proseMix(t)) c.proseMixProduction++;
  }
  for (const m of f.messages) {
    for (const k of structureAware(m)) {
      const t = composition(truthSpans(m), k.start, k.end);
      c.aware++;
      if (isMixed(t)) c.mixedAware++;
      if (proseMix(t)) c.proseMixAware++;
    }
  }
}

// ---- Metrics
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pct = (x: number) => (Number.isNaN(x) ? "–" : `${(x * 100).toFixed(0)}%`);
function metrics(rs: ChunkRow[], pick: (r: ChunkRow) => Composition) {
  const typeAcc = mean(rs.map((r) => (dominant(r.truth) === dominant(pick(r)) ? 1 : 0)));
  const f1 = CONTENT_TYPES.map((t) => {
    const tp = rs.filter((r) => dominant(r.truth) === t && dominant(pick(r)) === t).length;
    const fp = rs.filter((r) => dominant(r.truth) !== t && dominant(pick(r)) === t).length;
    const fn = rs.filter((r) => dominant(r.truth) === t && dominant(pick(r)) !== t).length;
    return tp + fp + fn === 0 ? NaN : (2 * tp) / (2 * tp + fp + fn);
  });
  const binary = mean(rs.map((r) => (isProse(dominant(r.truth)) === isProse(dominant(pick(r))) ? 1 : 0)));
  const mae = mean(rs.map((r) => Math.abs(r.truth.prose - pick(r).prose)));
  // Non-prose characters found (recall) and prose characters kept (specificity), chunk-weighted by share.
  const npTruth = rs.reduce((a, r) => a + nonProse(r.truth), 0);
  const npFound = rs.reduce((a, r) => a + Math.min(nonProse(r.truth), nonProse(pick(r))), 0);
  const prTruth = rs.reduce((a, r) => a + r.truth.prose, 0);
  const prKept = rs.reduce((a, r) => a + Math.min(r.truth.prose, pick(r).prose), 0);
  return { chunks: rs.length, typeAcc, macroF1: mean(f1.filter((x) => !Number.isNaN(x))), f1, binary, mae, nonProseRecall: npFound / (npTruth || 1), proseKept: prKept / (prTruth || 1) };
}

const lines: string[] = [
  "# D3b: content-type classification of existing chunks, synthetic",
  "",
  "Generated by `classify.mts` on the D3b fixtures (production chunker, 64 tokens). Every number is per chunk unless stated. *Type accuracy*: the chunk's largest type is right (5 types). *Prose/non-prose*: the largest type is right on that split. *Prose share error*: mean absolute error of the chunk's prose share, which is what the weighting uses. *Non-prose found* and *prose kept*: shares of the true non-prose and prose characters, summed over chunks.",
  "",
  "| Set | Classifier | Chunks | Type accuracy | Macro F1 | Prose/non-prose | Prose share error | Non-prose found | Prose kept |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
];
const json: Record<string, unknown> = {};
for (const set of SETS) {
  const rs = rows.filter((r) => r.set === set);
  const m = { alone: metrics(rs, (r) => r.alone), context: metrics(rs, (r) => r.context) };
  json[set] = { ...m, chunking: chunking[set], charConfusion: charConfusion[set] };
  for (const [name, x] of [["chunk only", m.alone], ["message context", m.context]] as const) {
    lines.push(`| ${set} | ${name} | ${x.chunks} | ${pct(x.typeAcc)} | ${x.macroF1.toFixed(2)} | ${pct(x.binary)} | ${x.mae.toFixed(3)} | ${pct(x.nonProseRecall)} | ${pct(x.proseKept)} |`);
  }
}
lines.push("", "**F1 per type** (message context, largest type per chunk):", "", `| Set | ${CONTENT_TYPES.join(" | ")} |`, `| --- | ${CONTENT_TYPES.map(() => "---").join(" | ")} |`);
for (const set of SETS) lines.push(`| ${set} | ${(json[set] as { context: { f1: number[] } }).context.f1.map((x) => (Number.isNaN(x) ? "–" : x.toFixed(2))).join(" | ")} |`);
lines.push("", "**Character confusion** (message context; rows truth, columns predicted, share of the row):", "");
for (const set of SETS) {
  lines.push(`${set}:`, "", `| truth \\ predicted | ${CONTENT_TYPES.join(" | ")} |`, `| --- | ${CONTENT_TYPES.map(() => "---").join(" | ")} |`);
  for (const t of CONTENT_TYPES) {
    const row = charConfusion[set]![t];
    const total = CONTENT_TYPES.reduce((a, p) => a + row[p], 0);
    lines.push(`| ${t} | ${CONTENT_TYPES.map((p) => (total ? pct(row[p] / total) : "–")).join(" | ")} |`);
  }
  lines.push("");
}
lines.push("**Mixed chunks** (true composition): *mixed* = two or more types each at least 20% of the characters; *prose + non-prose* = at least 20% of each. Structure-aware chunking starts a new chunk wherever prose and non-prose lines meet (true boundaries; an upper bound).", "");
lines.push("| Set | Chunks (production) | Mixed | Prose + non-prose | Chunks (structure-aware) | Mixed | Prose + non-prose |", "| --- | --- | --- | --- | --- | --- | --- |");
for (const set of SETS) {
  const c = chunking[set]!;
  lines.push(`| ${set} | ${c.production} | ${pct(c.mixedProduction / c.production)} | ${pct(c.proseMixProduction / c.production)} | ${c.aware} | ${pct(c.mixedAware / c.aware)} | ${pct(c.proseMixAware / c.aware)} |`);
}
lines.push("");
fs.writeFileSync(outFile, lines.join("\n") + "\n");
fs.writeFileSync(outFile.replace(/\.md$/, ".json"), JSON.stringify(json, null, 1) + "\n");
console.log(lines.join("\n"));
