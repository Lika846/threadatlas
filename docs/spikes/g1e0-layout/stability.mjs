// G1e.0: how far conversations move between two layouts, matched by conversation key, after
// Procrustes alignment (rotation, reflection, uniform scale); relative to the target's RMS radius.
// Usage: node stability.mjs <data dir> <datasetA> <a.f64> <datasetB> <b.f64> <label>   → one JSON line
import path from "node:path";
import { loadDataset, procrustes, quantile, r3, readPositions } from "./lib.mjs";

const [dir, nameA, fileA, nameB, fileB, label] = process.argv.slice(2);
const A = readPositions(fileA), B = readPositions(fileB);
const keysA = loadDataset(path.join(dir, nameA)).meta.conversations.map((c) => c.key);
const atB = new Map(loadDataset(path.join(dir, nameB)).meta.conversations.map((c, i) => [c.key, i]));
const pairs = keysA.map((k, i) => [i, atB.get(k)]).filter(([, j]) => j !== undefined);
const identical = A.length === B.length && A.every((x, i) => x === B[i]);
const { disp } = procrustes(A, B, pairs);
process.stdout.write(JSON.stringify({ label, a: nameA, b: nameB, shared: pairs.length, identical, medianDisplacement: r3(quantile(disp, 0.5)), p90Displacement: r3(quantile(disp, 0.9)), maxDisplacement: r3(Math.max(...disp)) }) + "\n");
