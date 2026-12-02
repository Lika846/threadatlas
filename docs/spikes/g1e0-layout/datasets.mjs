// G1e.0: derived synthetic datasets (see README.md). Usage: node datasets.mjs <absolute data dir>
// - sub1000: 1,000 conversations drawn (seeded) from large2953, re-centred.
// - aug10000: large2953 plus 7,047 resampled conversations (structure-preserving, NOT real
//   embeddings): v = normalise(a·v_i + (1−a)·v_j + noise), i drawn at random, j one of i's 15
//   nearest, a ∈ [0.5, 1), noise of norm 0.15; theme and labels inherited from i. Re-centred.
// - <set>-base90 / -base99: the set with 10% / 1% of conversations removed (seeded), re-centred,
//   for displacement after adding conversations.
import path from "node:path";
import { centre, gauss, knn, loadDataset, random, writeDataset } from "./lib.mjs";

const dir = process.argv[2];
const large = loadDataset(path.join(dir, "large2953"));
const D = large.meta.dims;

function subset(src, keep, name) {
  const vectors = new Float64Array(keep.length * D);
  keep.forEach((i, r) => vectors.set(src.vectors.subarray(i * D, (i + 1) * D), r * D));
  const meta = { ...src.meta, name, n: keep.length, derivedFrom: src.meta.name, rows: keep, conversations: keep.map((i) => src.meta.conversations[i]) };
  writeDataset(path.join(dir, name), meta, vectors, centre(vectors, keep.length, D));
}
const choose = (n, k, seed) => {
  const r = random(seed), all = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all.slice(0, k).sort((a, b) => a - b);
};

subset(large, choose(large.meta.n, 1000, 11), "sub1000");

{
  const n0 = large.meta.n, extra = 10000 - n0, r = random(23);
  const nn = knn(large.centred, n0, D, 15);
  const vectors = new Float64Array(10000 * D);
  vectors.set(large.vectors);
  const conversations = [...large.meta.conversations];
  const sigma = 0.15 / Math.sqrt(D);
  for (let e = 0; e < extra; e++) {
    const i = Math.floor(r() * n0), j = nn.idx[i * 15 + Math.floor(r() * 15)], a = 0.5 + 0.5 * r();
    const o = (n0 + e) * D;
    let s = 0;
    for (let d = 0; d < D; d++) {
      const x = a * large.vectors[i * D + d] + (1 - a) * large.vectors[j * D + d] + sigma * gauss(r);
      vectors[o + d] = x;
      s += x * x;
    }
    s = Math.sqrt(s);
    for (let d = 0; d < D; d++) vectors[o + d] /= s;
    conversations.push({ ...large.meta.conversations[i], key: `aug-${e}`, augmentedFrom: i });
  }
  writeDataset(path.join(dir, "aug10000"), { ...large.meta, name: "aug10000", n: 10000, augmented: extra, conversations }, vectors, centre(vectors, 10000, D));
}

for (const name of ["labelled453", "large2953"]) {
  const src = loadDataset(path.join(dir, name));
  subset(src, choose(src.meta.n, Math.round(src.meta.n * 0.9), 31), `${name}-base90`);
  subset(src, choose(src.meta.n, Math.round(src.meta.n * 0.99), 37), `${name}-base99`);
}
