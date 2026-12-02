// G1e.0: one comparison sheet per dataset (PNG, no text; README.md explains the grid).
// Usage: node render.mjs <data dir> <dataset> <out.png> <positions dir> <method>...
// Columns: the methods in the order given. Rows:
//   1. uncoloured (the layout alone);
//   2. production theme (section map, configuration C), the 8 largest coloured, others grey;
//   3. fixture labelled subject (main label), the 8 most frequent coloured, others grey;
//   4. semantic edges (grey), cross-subject edges (orange), isolated conversations (blue rings).
// Same panel size, dot size, alpha and palette everywhere. Bounds: each layout's 0.5–99.5
// percentile box plus 5%; points outside it are not drawn (counted in the JSON line printed).
import fs from "node:fs";
import path from "node:path";
import { Canvas, K_LAYOUT, hex, knn, loadDataset, readPositions, semanticEdges } from "./lib.mjs";

const [dir, name, outFile, posDir, ...methods] = process.argv.slice(2);
const ds = loadDataset(path.join(dir, name));
const { n, conversations } = ds.meta;
const P = 460, G = 14, R = 1.8, ALPHA = 0.8;
// The dataviz skill's validated categorical palette (light), in fixed order; folded "other" and "none" greys.
const PALETTE = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"].map(hex);
const OTHER = hex("#8c8c8c"), NONE = hex("#cfcfcf"), INK = hex("#3c3c3c"), EDGE = hex("#9a9a9a"), CROSS = hex("#f47230"), ISO = hex("#257de0");

const knnFile = path.join(dir, name, "knn15.json");
const H = fs.existsSync(knnFile)
  ? (() => { const j = JSON.parse(fs.readFileSync(knnFile, "utf8")); return { idx: Int32Array.from(j.idx), sim: Float64Array.from(j.sim), k: K_LAYOUT }; })()
  : knn(ds.centred, n, ds.meta.dims, K_LAYOUT);
const edges = semanticEdges(H, n);
const degree = new Int32Array(n);
for (const e of edges) { degree[e.a]++; degree[e.b]++; }
const labs = conversations.map((c) => new Set(c.label?.themes ?? []));
const isCross = (e) => labs[e.a].size > 0 && labs[e.b].size > 0 && ![...labs[e.a]].some((t) => labs[e.b].has(t));

const rankColour = (vals) => {
  const counts = new Map();
  for (const v of vals) if (v != null) counts.set(v, (counts.get(v) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, 8).map(([v]) => v);
  return vals.map((v) => (v == null ? NONE : top.includes(v) ? PALETTE[top.indexOf(v)] : OTHER));
};
const themeColour = rankColour(conversations.map((c) => c.theme));
const labelColour = rankColour(conversations.map((c) => c.label?.themes[0] ?? null));

const sheet = new Canvas(methods.length * (P + G) + G, 4 * (P + G) + G, [232, 232, 232]);
const clipped = {};
methods.forEach((m, col) => {
  const Y = readPositions(path.join(posDir, `${name}-${m}.f64`));
  const q = (axis, p) => { const s = [...Array(n).keys()].map((i) => Y[i * 2 + axis]).sort((a, b) => a - b); return s[Math.min(n - 1, Math.floor(p * n))]; };
  const box = [0, 1].map((a) => { const lo = q(a, 0.005), hi = q(a, 0.995), pad = (hi - lo) * 0.05; return [lo - pad, hi + pad]; });
  const span = Math.max(box[0][1] - box[0][0], box[1][1] - box[1][0]);
  const cx = (box[0][0] + box[0][1]) / 2, cy = (box[1][0] + box[1][1]) / 2;
  const px = (i) => [(Y[i * 2] - cx) / span * (P - 2 * G) + P / 2, (Y[i * 2 + 1] - cy) / span * (P - 2 * G) + P / 2];
  const inside = (x, y) => x >= 0 && y >= 0 && x < P && y < P;
  clipped[m] = [...Array(n).keys()].filter((i) => !inside(...px(i))).length;
  for (let row = 0; row < 4; row++) {
    const c = new Canvas(P, P);
    if (row === 3) {
      for (const e of edges) { const [x0, y0] = px(e.a), [x1, y1] = px(e.b); c.line(x0, y0, x1, y1, EDGE, 0.18); }
      for (const e of edges) if (isCross(e)) { const [x0, y0] = px(e.a), [x1, y1] = px(e.b); c.line(x0, y0, x1, y1, CROSS, 0.55); }
      for (let i = 0; i < n; i++) { const [x, y] = px(i); if (degree[i] > 0) c.disc(x, y, R * 0.8, INK, 0.5); }
      for (let i = 0; i < n; i++) { const [x, y] = px(i); if (degree[i] === 0) c.disc(x, y, R + 1.2, ISO, 0.9, true); }
    } else {
      const colour = row === 0 ? null : row === 1 ? themeColour : labelColour;
      for (let i = 0; i < n; i++) { const [x, y] = px(i); c.disc(x, y, R, colour ? colour[i] : INK, row === 0 ? 0.55 : ALPHA); }
    }
    sheet.paste(c, G + col * (P + G), G + row * (P + G));
  }
});
sheet.png(outFile);
process.stdout.write(JSON.stringify({ dataset: name, sheet: path.basename(outFile), methods, notDrawnOutsideBox: clipped }) + "\n");
