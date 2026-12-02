// G1e.0: one layout run in its own process (stands in for the proposed graph worker: it gets the
// centred vectors and nothing else). Usage:
//   node layout.mjs <data dir> <dataset> <method> <seed> <out.f64> [--init <positions.f64> --map <dataset whose rows the init has>] [--epochs N] [--iterations N]
// [--min-dist X] (UMAP only; default 0.1).
// method: pca | umap (umap-js, its own random start: the supported API) | umap-pca (PCA start
// written into umap-js's embedding after initializeFit: unsupported internals) | fa2
// (graphology ForceAtlas2 on the k = 15 graph, PCA start). Prints one JSON line of timings and
// memory (`process.resourceUsage().maxRSS`, the process's peak so far).
import fs from "node:fs";
import path from "node:path";
import Graph from "graphology";
import forceAtlas2 from "graphology-layout-forceatlas2";
import { UMAP } from "umap-js";
import { K_LAYOUT, knn, loadDataset, pca2, random, readPositions, scaleTo10 } from "./lib.mjs";

const [dir, name, method, seedArg, out, ...rest] = process.argv.slice(2);
const opt = (k) => {
  const i = rest.indexOf(k);
  return i >= 0 ? rest[i + 1] : undefined;
};
const seed = Number(seedArg);
const MB = (kb) => Math.round(kb / 1024);
const rss = () => MB(process.resourceUsage().maxRSS);
const report = { dataset: name, method, seed, startMaxRssMB: rss() };

const ds = loadDataset(path.join(dir, name));
const { n, dims } = ds.meta;
report.n = n;
report.afterLoadMaxRssMB = rss();

let t = performance.now();
const nn = knn(ds.centred, n, dims, K_LAYOUT);
report.knnMs = Math.round(performance.now() - t);
report.afterKnnMaxRssMB = rss();

/** Initial positions: from a previous layout (rows matched by conversation key; new rows at the mean of their placed layout neighbours), else PCA. */
function initial() {
  const file = opt("--init");
  if (!file) return null;
  const prev = readPositions(file);
  const prevMeta = loadDataset(path.join(dir, opt("--map"))).meta;
  const at = new Map(prevMeta.conversations.map((c, i) => [c.key, i]));
  const Y = new Float64Array(n * 2);
  const placed = new Uint8Array(n);
  ds.meta.conversations.forEach((c, i) => {
    const j = at.get(c.key);
    if (j !== undefined) {
      Y[i * 2] = prev[j * 2];
      Y[i * 2 + 1] = prev[j * 2 + 1];
      placed[i] = 1;
    }
  });
  let newRows = 0;
  for (let i = 0; i < n; i++) {
    if (placed[i]) continue;
    newRows++;
    let x = 0, y = 0, m = 0;
    for (let r = 0; r < K_LAYOUT; r++) {
      const j = nn.idx[i * K_LAYOUT + r];
      if (j >= 0 && placed[j]) {
        x += Y[j * 2]; y += Y[j * 2 + 1]; m++;
      }
    }
    Y[i * 2] = m ? x / m : 0;
    Y[i * 2 + 1] = m ? y / m : 0;
  }
  report.warmStart = { from: opt("--map"), newRows };
  return Y;
}

t = performance.now();
let Y;
const pcaNeeded = method === "pca" || ((method === "umap-pca" || method === "fa2") && !opt("--init"));
const pca = pcaNeeded ? pca2(ds.centred, n, dims) : null;
if (pca) {
  report.pcaMs = Math.round(performance.now() - t);
  report.pcaExplained = pca.explained.map((e) => Math.round(e * 1000) / 1000);
}
const start = initial() ?? (pca ? pca.Y : null);

if (method === "pca") Y = pca.Y;
else if (method === "umap" || method === "umap-pca") {
  const knnIndices = [], knnDistances = [];
  for (let i = 0; i < n; i++) {
    const ix = [i], ds2 = [0];
    for (let r = 0; r < K_LAYOUT; r++) {
      ix.push(nn.idx[i * K_LAYOUT + r]);
      ds2.push(Math.sqrt(Math.max(0, 2 - 2 * nn.sim[i * K_LAYOUT + r]))); // Euclidean on the unit sphere
    }
    knnIndices.push(ix);
    knnDistances.push(ds2);
  }
  const epochs = opt("--epochs") ? Number(opt("--epochs")) : undefined;
  const minDist = opt("--min-dist") ? Number(opt("--min-dist")) : undefined; // umap-js default 0.1
  if (minDist !== undefined) report.minDist = minDist;
  const umap = new UMAP({ nComponents: 2, nNeighbors: K_LAYOUT + 1, random: random(seed), ...(epochs ? { nEpochs: epochs } : {}), ...(minDist !== undefined ? { minDist } : {}) });
  umap.setPrecomputedKNN(knnIndices, knnDistances);
  // With a precomputed kNN, umap-js reads only X.length; no vectors are passed (verified in its source, 1.4.0).
  const X = Array.from({ length: n }, () => [0]);
  const nEpochs = umap.initializeFit(X);
  report.epochs = nEpochs;
  if (method === "umap-pca") {
    // UNSUPPORTED: umap-js has no initial-embedding option. getEmbedding() returns the array the
    // optimiser also holds (head and tail embedding), so its rows are overwritten in place.
    const e = umap.getEmbedding();
    const s = opt("--init") ? start : scaleTo10(start, n);
    for (let i = 0; i < n; i++) {
      e[i][0] = s[i * 2];
      e[i][1] = s[i * 2 + 1];
    }
    report.initWritten = umap.getEmbedding()[0][0] === s[0];
  }
  for (let ep = 0; ep < nEpochs; ep++) umap.step();
  const e = umap.getEmbedding();
  Y = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    Y[i * 2] = e[i][0];
    Y[i * 2 + 1] = e[i][1];
  }
} else if (method === "fa2") {
  const g = new Graph({ type: "undirected" });
  const s = opt("--init") ? start : scaleTo10(start, n);
  for (let i = 0; i < n; i++) g.addNode(i, { x: s[i * 2], y: s[i * 2 + 1] });
  for (let i = 0; i < n; i++)
    for (let r = 0; r < K_LAYOUT; r++) {
      const j = nn.idx[i * K_LAYOUT + r];
      if (j >= 0 && !g.hasEdge(i, j)) g.addEdge(i, j, { weight: Math.max(0.01, nn.sim[i * K_LAYOUT + r]) });
    }
  const settings = { ...forceAtlas2.inferSettings(g), barnesHutOptimize: n > 1000 };
  const iterations = Number(opt("--iterations") ?? 300);
  report.iterations = iterations;
  report.settings = settings;
  const pos = forceAtlas2(g, { iterations, settings, getEdgeWeight: "weight" });
  Y = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    Y[i * 2] = pos[i].x;
    Y[i * 2 + 1] = pos[i].y;
  }
} else throw new Error(`unknown method ${method}`);

report.layoutMs = Math.round(performance.now() - t);
report.endMaxRssMB = rss();
fs.writeFileSync(out, Buffer.from(Y.buffer));
process.stdout.write(JSON.stringify(report) + "\n");
