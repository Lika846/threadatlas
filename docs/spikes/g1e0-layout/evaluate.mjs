// G1e.0: metrics of one layout against the high-dimensional space (definitions in README.md).
// Usage: node evaluate.mjs <data dir> <dataset> <positions.f64>   → one JSON line
import fs from "node:fs";
import path from "node:path";
import { K_LAYOUT, RELATED_FLOOR, knn, knn2d, loadDataset, mean, r3, readPositions, semanticEdges } from "./lib.mjs";

const [dir, name, file] = process.argv.slice(2);
const ds = loadDataset(path.join(dir, name));
const { n, dims, conversations } = ds.meta;
const Y = readPositions(file);

/** High-dimensional kNN, cached per dataset (evaluation only). */
function highDim() {
  const f = path.join(dir, name, "knn15.json");
  if (fs.existsSync(f)) {
    const j = JSON.parse(fs.readFileSync(f, "utf8"));
    return { idx: Int32Array.from(j.idx), sim: Float64Array.from(j.sim), k: K_LAYOUT };
  }
  const nn = knn(ds.centred, n, dims, K_LAYOUT);
  fs.writeFileSync(f, JSON.stringify({ idx: [...nn.idx], sim: [...nn.sim] }));
  return nn;
}
const H = highDim();
const L = knn2d(Y, n, K_LAYOUT);
const edges = semanticEdges(H, n);
const linked = new Set(edges.map((e) => e.a * n + e.b));
const isEdge = (i, j) => linked.has(Math.min(i, j) * n + Math.max(i, j));
const cos = (i, j) => {
  let s = 0;
  for (let d = 0; d < dims; d++) s += ds.centred[i * dims + d] * ds.centred[j * dims + d];
  return s;
};
const row = (nn, i, k) => [...nn.idx.subarray(i * nn.k, i * nn.k + k)].filter((j) => j >= 0);

const out = { dataset: name, n, edges: edges.length, reciprocalEdges: edges.filter((e) => e.reciprocal).length };
const degree = new Int32Array(n);
for (const e of edges) { degree[e.a]++; degree[e.b]++; }
out.meanDegree = r3(mean([...degree]));
out.maxDegree = Math.max(...degree);
out.degreeOver5 = [...degree].filter((d) => d > 5).length;

// 1. Neighbourhood preservation.
for (const k of [5, 15]) out[`np${k}`] = r3(mean([...Array(n).keys()].map((i) => { const h = new Set(row(H, i, k)); return row(L, i, k).filter((j) => h.has(j)).length / k; })));
// 2. Semantic edges drawn short: the other end among the 15 nearest in 2-d (either side).
const near15 = (a, b) => row(L, a, 15).includes(b) || row(L, b, 15).includes(a);
out.edgeRecall15 = r3(edges.filter((e) => near15(e.a, e.b)).length / Math.max(1, edges.length));
// 3. False spatial neighbours: 2-d top 5 that are neither a semantic edge nor in the high-dim top 15; and below the floor.
{
  let pairs = 0, pairsH = 0, falseN = 0, belowL = 0, belowH = 0;
  for (let i = 0; i < n; i++) {
    const h15 = new Set(row(H, i, 15));
    for (const j of row(L, i, 5)) {
      pairs++;
      if (!isEdge(i, j) && !h15.has(j)) falseN++;
      if (cos(i, j) < RELATED_FLOOR) belowL++;
    }
    for (const j of row(H, i, 5)) {
      pairsH++;
      if (cos(i, j) < RELATED_FLOOR) belowH++;
    }
  }
  out.falseNeighbours5 = r3(falseN / pairs);
  out.belowFloor5 = r3(belowL / pairs);
  out.belowFloor5HighDim = r3(belowH / pairsH);
}
// 4. Coherence of the 10 nearest: production theme and fixture label, separately; with the high-dim and chance references.
function coherence(key) {
  const vals = conversations.map(key);
  const share = (nn) => {
    let same = 0, all = 0;
    for (let i = 0; i < n; i++) {
      if (vals[i] == null) continue;
      for (const j of row(nn, i, 10)) {
        if (vals[j] == null) continue;
        all++;
        if (vals[j] === vals[i]) same++;
      }
    }
    return all ? same / all : NaN;
  };
  const counts = new Map();
  let total = 0;
  for (const v of vals) if (v != null) { counts.set(v, (counts.get(v) ?? 0) + 1); total++; }
  const chance = [...counts.values()].reduce((s, c) => s + (c / total) ** 2, 0);
  return { layout: r3(share(L)), highDim: r3(share(H)), chance: r3(chance) };
}
out.themeCoherence10 = coherence((c) => c.theme);
out.labelCoherence10 = coherence((c) => c.label?.themes[0] ?? null);
out.topicCoherence10 = coherence((c) => (c.label?.kind === "short" ? c.label.topics[0] : null));
// 5. Cross-subject links: semantic edges whose ends share no labelled subject.
const labs = conversations.map((c) => new Set(c.label?.themes ?? []));
const cross = edges.filter((e) => labs[e.a].size > 0 && labs[e.b].size > 0 && ![...labs[e.a]].some((t) => labs[e.b].has(t)));
const crossSet = new Set(cross);
const within = edges.filter((e) => !crossSet.has(e));
out.crossSubjectEdges = cross.length;
out.crossEdgeRecall15 = r3(cross.filter((e) => near15(e.a, e.b)).length / Math.max(1, cross.length));
out.withinEdgeRecall15 = r3(within.filter((e) => near15(e.a, e.b)).length / Math.max(1, within.length));
// 6. Multi-subject conversations: 15 nearest cover at least two of their labelled subjects.
{
  const multi = [...Array(n).keys()].filter((i) => labs[i].size >= 2);
  const covers = (nn, i) => [...labs[i]].filter((t) => row(nn, i, 15).some((j) => labs[j].has(t))).length >= 2;
  out.multiSubject = { n: multi.length, layout: r3(multi.filter((i) => covers(L, i)).length / Math.max(1, multi.length)), highDim: r3(multi.filter((i) => covers(H, i)).length / Math.max(1, multi.length)) };
}
// 7. Isolated conversations (no semantic edge): do they stand apart?
{
  const iso = [...Array(n).keys()].filter((i) => degree[i] === 0);
  const nnDist = (i) => Math.sqrt(L.dist[i * L.k]);
  const others = [...Array(n).keys()].filter((i) => degree[i] > 0);
  out.isolated = { n: iso.length, nnDistanceRatio: r3(mean(iso.map(nnDist)) / mean(others.map(nnDist))) };
}
process.stdout.write(JSON.stringify(out) + "\n");
