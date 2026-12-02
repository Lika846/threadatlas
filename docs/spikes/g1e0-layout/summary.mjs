// G1e.0: Markdown tables from the run's JSON lines. Usage: node summary.mjs <results dir> > results/summary.md
import fs from "node:fs";
import path from "node:path";

const dir = process.argv[2];
const lines = (f) => fs.readFileSync(path.join(dir, f), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
const runs = lines("runs.jsonl"), metrics = lines("metrics.jsonl"), stability = lines("stability.jsonl"), edges = lines("edges.jsonl");
const SETS = ["labelled453", "sub1000", "large2953", "aug10000"], METHODS = ["pca", "umap", "umap-pca", "umap-pca-md05", "fa2"];
for (const r of runs) if (r.minDist === 0.5) r.method = `${r.method}-md05`;
const s = (ms) => (ms === undefined ? "–" : (ms / 1000).toFixed(ms < 10000 ? 2 : 1));
const out = [];
const table = (head, rows) => {
  out.push(`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.join(" | ")} |`), "");
};

out.push("## Edge equivalence with production related lists", "");
table(["Dataset", "Conversations", "Identical lists", "Different", "Max score difference"], edges.map((e) => [e.dataset, e.conversations, e.identicalLists, e.differentLists, e.maxScoreDifference.toExponential(1)]));

out.push("## Semantic edges (union of directed top-5 lists at ≥ 0.35)", "");
table(["Dataset", "Edges", "Reciprocal", "Mean degree", "Max degree", "Nodes with > 5", "Isolated"], SETS.map((d) => { const m = metrics.find((x) => x.dataset === d && x.method === "pca"); return m ? [d, m.edges, `${m.reciprocalEdges} (${Math.round((100 * m.reciprocalEdges) / m.edges)}%)`, m.meanDegree, m.maxDegree, m.degreeOver5, m.isolated.n] : [d, "–"]; }));

out.push("## Time and memory (seed 1, first run; one process per layout)", "");
table(["Dataset", "Method", "kNN s", "PCA s", "Layout s (incl. PCA)", "Peak RSS after load MB", "after kNN MB", "end MB"],
  SETS.flatMap((d) => METHODS.map((m) => { const r = runs.find((x) => x.dataset === d && x.method === m && x.seed === 1 && !x.warmStart); return r ? [d, m, s(r.knnMs), s(r.pcaMs), s(r.layoutMs), r.afterLoadMaxRssMB, r.afterKnnMaxRssMB, r.endMaxRssMB] : [d, m, "–"]; })));

out.push("## Neighbourhoods and false neighbours", "");
table(["Dataset", "Method", "NP@5", "NP@15", "Edges drawn short (2-d top 15)", "False 2-d neighbours (top 5)", "2-d top 5 below 0.35 (high-dim top 5)"],
  SETS.flatMap((d) => METHODS.map((m) => { const x = metrics.find((y) => y.dataset === d && y.method === m); return x ? [d, m, x.np5, x.np15, x.edgeRecall15, x.falseNeighbours5, `${x.belowFloor5} (${x.belowFloor5HighDim})`] : [d, m, "–"]; })));

out.push("## Coherence of the 10 nearest (layout / high-dim / chance)", "");
const c = (o) => `${o.layout} / ${o.highDim} / ${o.chance}`;
table(["Dataset", "Method", "Production theme", "Labelled subject", "Labelled topic (short only)"],
  SETS.flatMap((d) => METHODS.map((m) => { const x = metrics.find((y) => y.dataset === d && y.method === m); return x ? [d, m, c(x.themeCoherence10), c(x.labelCoherence10), c(x.topicCoherence10)] : [d, m, "–"]; })));

out.push("## Cross-subject links, multi-subject and isolated conversations", "");
table(["Dataset", "Method", "Cross-subject edges", "drawn short: cross / within", "Multi-subject: 2-d top 15 covers ≥ 2 subjects (high-dim)", "Isolated: nearest-neighbour distance ÷ others'"],
  SETS.flatMap((d) => METHODS.map((m) => { const x = metrics.find((y) => y.dataset === d && y.method === m); return x ? [d, m, x.crossSubjectEdges, `${x.crossEdgeRecall15} / ${x.withinEdgeRecall15}`, `${x.multiSubject.layout} (${x.multiSubject.highDim}; n = ${x.multiSubject.n})`, x.isolated.nnDistanceRatio] : [d, m, "–"]; })));

out.push("## Reproducibility and displacement (relative to the layout's RMS radius, after Procrustes)", "");
table(["Comparison", "Dataset", "Shared", "Identical", "Median", "p90", "Max"], stability.map((x) => [x.label, x.b, x.shared, x.identical ? "yes" : "no", x.medianDisplacement, x.p90Displacement, x.maxDisplacement]));

out.push("## Warm-started layouts: quality and cost", "");
table(["Layout", "Dataset", "NP@15", "Edges drawn short", "Production theme coherence"], metrics.filter((x) => x.method.includes("warm")).map((x) => [x.method, x.dataset, x.np15, x.edgeRecall15, x.themeCoherence10.layout]));
table(["Dataset", "Method", "Started from", "New rows (placed at their neighbours' mean)", "Epochs / iterations", "Layout s"], runs.filter((x) => x.warmStart).map((x) => [x.dataset, x.method, x.warmStart.from, x.warmStart.newRows, x.epochs ?? x.iterations, s(x.layoutMs)]));

process.stdout.write(out.join("\n"));
