// D3a: embed a conversations file ({ id, title, messages: [{ role, text }] }[]) with the
// PRODUCTION chunker and local inference child, per conversation, as the indexer does (the same
// output format as mindmap/v2/embed-v2.mts). Synthetic data only; no database, no network.
// Usage: fnm exec --using=24 -- node docs/spikes/d3a-intent/embed.mts <in.json> <out.json>
import fs from "node:fs";
import { InferenceProcess, productionChildEntry } from "../../../src/lib/semantic/inference-process.ts";
import { resolveModelDir } from "../../../src/lib/semantic/model-files.ts";

const ROOT = process.cwd();
const [input, out] = process.argv.slice(2);
if (!input || !out) throw new Error("usage: embed.mts <in.json> <out.json>");
type Conv = { id: string; title: string | null; messages: { role: string; text: string }[] };
const convs = JSON.parse(fs.readFileSync(input, "utf8")) as Conv[];
const p = await InferenceProcess.start({ entry: productionChildEntry(ROOT), modelDir: resolveModelDir({ env: process.env, root: ROOT }) });
const result = [];
const t0 = performance.now();
try {
  for (const c of convs) {
    const chunks = await p.chunk(c.messages.map((m, i) => ({ sourceNodeId: `m${i}`, text: m.text })));
    const vecs: Float32Array[] = [];
    for (let w = 0; w < chunks.length; w += 256) vecs.push(...(await p.embedPassages(chunks.slice(w, w + 256).map((k) => k.text))));
    const rows = chunks.map((k, i) => {
      const msg = Number(k.sourceNodeId.slice(1));
      return { msg, role: c.messages[msg]!.role, tokenCount: k.tokenCount, start: k.start, end: k.end, text: k.text, v: Array.from(vecs[i]!) };
    });
    result.push({ id: c.id, title: c.title, chunks: rows, titleV: null });
  }
} finally {
  await p.close();
}
fs.writeFileSync(out, JSON.stringify(result));
console.log(`${result.length} conversations, ${result.reduce((n, c) => n + c.chunks.length, 0)} chunks, ${Math.round(performance.now() - t0)} ms → ${out}`);
