// D3b step 4 (diagnostic upper bound): embed the D3b fixtures with STRUCTURE-AWARE chunks. Each
// message is cut wherever prose and non-prose lines meet (the fixture's true labels), and each
// region is chunked by the production chunker on its own, so no chunk mixes prose and
// non-prose. Same output format as `../d3a-intent/embed.mts`. Synthetic data only; no database,
// no network.
// Usage: fnm exec --using=24 -- node docs/spikes/d3b-content/embed-aware.mts <fixtures.json> <out.json>
import fs from "node:fs";
import { chunkSpans } from "../../../src/lib/semantic/chunker.ts";
import { InferenceProcess, productionChildEntry } from "../../../src/lib/semantic/inference-process.ts";
import { E5_SMALL_SPEC } from "../../../src/lib/semantic/model-manifest.ts";
import { resolveModelDir } from "../../../src/lib/semantic/model-files.ts";
import { loadHfTokenizer } from "../../../src/lib/semantic/tokenizer.ts";

const ROOT = process.cwd();
const [input, out] = process.argv.slice(2);
if (!input || !out) throw new Error("usage: embed-aware.mts <fixtures.json> <out.json>");
type Conv = { id: string; messages: { role: string; text: string; spans: [number, number, string][] }[] };
const convs = JSON.parse(fs.readFileSync(input, "utf8")) as Conv[];
const modelDir = resolveModelDir({ env: process.env, root: ROOT });
const tok = await loadHfTokenizer(modelDir, E5_SMALL_SPEC);
const p = await InferenceProcess.start({ entry: productionChildEntry(ROOT), modelDir });
const result = [];
try {
  for (const c of convs) {
    const chunks: { msg: number; role: string; tokenCount: number; start: number; end: number; text: string }[] = [];
    c.messages.forEach((m, msg) => {
      const regions: [number, number, boolean][] = [];
      for (const [start, end, type] of m.spans) {
        const prose = type === "prose";
        if (regions.length && regions.at(-1)![2] === prose) regions.at(-1)![1] = end;
        else regions.push([start, end, prose]);
      }
      for (const [a, b] of regions) {
        for (const s of chunkSpans(m.text.slice(a, b), { countTokens: tok.countTokens })) {
          const text = m.text.slice(a + s.start, a + s.end);
          chunks.push({ msg, role: m.role, tokenCount: tok.countTokens(text), start: a + s.start, end: a + s.end, text });
        }
      }
    });
    const vecs = await p.embedPassages(chunks.map((k) => k.text));
    result.push({ id: c.id, title: null, chunks: chunks.map((k, i) => ({ ...k, v: Array.from(vecs[i]!) })), titleV: null });
  }
} finally {
  await p.close();
}
fs.writeFileSync(out, JSON.stringify(result));
console.log(`${result.length} conversations, ${result.reduce((n, c) => n + c.chunks.length, 0)} structure-aware chunks → ${out}`);
