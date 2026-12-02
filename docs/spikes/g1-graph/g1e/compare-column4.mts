// G1e verification (synthetic data): does the production layout reproduce the G1e.0 spike's
// approved column 4 (UMAP, PCA start, minDist 0.5, seed 1) bit for bit?
// Export a dataset first with the G1e.0 exporter (`layout-spike.model.test.ts`, into a scratch
// directory outside the repository), then:
//   node compare-column4.mts <absolute repo root> <absolute dataset dir>   → one JSON line
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [repo, dir] = process.argv.slice(2) as [string, string];
const spike = await import(pathToFileURL(path.join(repo, "docs/spikes/g1e0-layout/lib.mjs")).href);
const knnMod = await import(pathToFileURL(path.join(repo, "src/lib/semantic/graph/global-knn.ts")).href);
const layoutMod = await import(pathToFileURL(path.join(repo, "src/lib/semantic/graph/global-layout.ts")).href);
const { UMAP } = createRequire(path.join(repo, "package.json"))("umap-js");

const ds = spike.loadDataset(dir);
const { n, dims } = ds.meta;
const M = Float64Array.from(ds.centred);

// The spike's column 4, exactly as layout.mjs ran it.
const nn = spike.knn(M, n, dims, 15);
const start = spike.scaleTo10(spike.pca2(M, n, dims).Y, n);
const ix: number[][] = [];
const dist: number[][] = [];
for (let i = 0; i < n; i++) {
  ix.push([i, ...nn.idx.subarray(i * 15, (i + 1) * 15)]);
  dist.push([0, ...[...nn.sim.subarray(i * 15, (i + 1) * 15)].map((s: number) => Math.sqrt(Math.max(0, 2 - 2 * s)))]);
}
const umap = new UMAP({ nComponents: 2, nNeighbors: 16, random: spike.random(1), minDist: 0.5 });
umap.setPrecomputedKNN(ix, dist);
const epochs = umap.initializeFit(Array.from({ length: n }, () => [0]));
const e = umap.getEmbedding();
for (let i = 0; i < n; i++) {
  e[i][0] = start[i * 2];
  e[i][1] = start[i * 2 + 1];
}
for (let k = 0; k < epochs; k++) umap.step();
const out = umap.getEmbedding();
const Y = new Float64Array(n * 2);
for (let i = 0; i < n; i++) {
  Y[i * 2] = out[i][0];
  Y[i * 2 + 1] = out[i][1];
}

// Production.
const prodNN = knnMod.exactNeighbours(M, n, dims);
const prod = layoutMod.computeLayout(M, n, dims, prodNN, { mode: "umap", maxUmapRows: 12_000 });
const eq = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.prototype.every.call(a, (x: number, i: number) => Object.is(x, b[i]));
const spikeNormalised = layoutMod.normalise(Y);
let maxDiff = 0;
for (let i = 0; i < n * 2; i++) maxDiff = Math.max(maxDiff, Math.abs(spikeNormalised[i] - prod.positions[i]));
console.log(
  JSON.stringify({
    dataset: path.basename(dir),
    n,
    neighboursIdentical: eq(nn.idx, prodNN.index) && eq(nn.sim, prodNN.similarity),
    pcaStartIdentical: eq(start, layoutMod.scaleToStartRange(layoutMod.pca2(M, n, dims).scores)),
    layout: { method: prod.method, init: prod.init, fallback: prod.fallback, epochs: prod.epochs },
    positionsIdenticalToSpikeColumn4: eq(spikeNormalised, prod.positions),
    maxAbsDifference: maxDiff,
  }),
);
