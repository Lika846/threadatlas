// G1e.0: does writing a start layout into umap-js's embedding (after initializeFit) reach the
// optimiser? umap-js 1.4.0 has no option for an initial embedding; this relies on internals.
// Usage: node check-init.mjs <data dir> <dataset>   → one JSON line
import path from "node:path";
import { UMAP } from "umap-js";
import { K_LAYOUT, knn, loadDataset, pca2, procrustes, quantile, r3, random, scaleTo10 } from "./lib.mjs";

const [dir, name] = process.argv.slice(2);
const ds = loadDataset(path.join(dir, name));
const { n, dims } = ds.meta;
const nn = knn(ds.centred, n, dims, K_LAYOUT);
const start = scaleTo10(pca2(ds.centred, n, dims).Y, n);

function run(write, epochs) {
  const ix = [], dist = [];
  for (let i = 0; i < n; i++) {
    ix.push([i, ...nn.idx.subarray(i * K_LAYOUT, (i + 1) * K_LAYOUT)]);
    dist.push([0, ...[...nn.sim.subarray(i * K_LAYOUT, (i + 1) * K_LAYOUT)].map((s) => Math.sqrt(Math.max(0, 2 - 2 * s)))]);
  }
  const umap = new UMAP({ nComponents: 2, nNeighbors: K_LAYOUT + 1, random: random(1), nEpochs: epochs });
  umap.setPrecomputedKNN(ix, dist);
  umap.initializeFit(Array.from({ length: n }, () => [0]));
  const e = umap.getEmbedding();
  // Internal fields (TypeScript-private, reachable in JavaScript): the optimiser's arrays.
  const aliased = umap.optimizationState.headEmbedding === e && umap.optimizationState.tailEmbedding === e;
  if (write) for (let i = 0; i < n; i++) { e[i][0] = start[i * 2]; e[i][1] = start[i * 2 + 1]; }
  for (let k = 0; k < epochs; k++) umap.step();
  const out = umap.getEmbedding();
  const Y = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) { Y[i * 2] = out[i][0]; Y[i * 2 + 1] = out[i][1]; }
  const pairs = [...Array(n).keys()].map((i) => [i, i]);
  return { aliased, medianDistanceFromStart: r3(quantile(procrustes(Y, start, pairs).disp, 0.5)) };
}
process.stdout.write(JSON.stringify({ dataset: name, umapVersion: "1.4.0", written: { oneEpoch: run(true, 1), fullRun: run(true, 500) }, notWritten: { oneEpoch: run(false, 1) } }) + "\n");
