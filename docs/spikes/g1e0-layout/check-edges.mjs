// G1e.0: the spike's semantic edges equal the production related lists. For every conversation,
// production `nearestConversations` (imported unchanged from the repository) against the blocked
// kNN's top 5 at ≥ 0.35. Usage: node check-edges.mjs <repo root> <data dir> <dataset>...
import path from "node:path";
import { K_LAYOUT, RELATED_FLOOR, RELATED_LIMIT, knn, loadDataset } from "./lib.mjs";

const [repo, dir, ...names] = process.argv.slice(2);
const { nearestConversations } = await import(path.join(repo, "src/lib/semantic/related/similarity.ts"));
for (const name of names) {
  const ds = loadDataset(path.join(dir, name));
  const { n, dims } = ds.meta;
  const rows = Array.from({ length: n }, (_, i) => ds.centred.subarray(i * dims, (i + 1) * dims));
  const nn = knn(ds.centred, n, dims, K_LAYOUT);
  let same = 0, differ = 0, scoreDiff = 0;
  for (let i = 0; i < n; i++) {
    const prod = nearestConversations(rows, i);
    const mine = [];
    for (let r = 0; r < RELATED_LIMIT; r++) {
      const j = nn.idx[i * K_LAYOUT + r], s = nn.sim[i * K_LAYOUT + r];
      if (j < 0 || s < RELATED_FLOOR) break;
      mine.push({ index: j, similarity: s });
    }
    const ok = prod.length === mine.length && prod.every((p, r) => p.index === mine[r].index);
    if (ok) same++;
    else differ++;
    for (let r = 0; r < Math.min(prod.length, mine.length); r++) scoreDiff = Math.max(scoreDiff, Math.abs(prod[r].similarity - mine[r].similarity));
  }
  process.stdout.write(JSON.stringify({ dataset: name, conversations: n, identicalLists: same, differentLists: differ, maxScoreDifference: scoreDiff }) + "\n");
}
