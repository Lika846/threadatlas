// G1e.0 layout spike: shared code (synthetic data only; see README.md).
// Runs in a scratch environment that has umap-js, graphology and graphology-layout-forceatlas2
// installed; nothing here is imported by the app.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

export const K_LAYOUT = 15; // layout neighbours (never drawn)
export const RELATED_LIMIT = 5; // production, unchanged
export const RELATED_FLOOR = 0.35; // production, unchanged

// ---------- data ----------
export function loadDataset(dir) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8"));
  const read = (f) => {
    const b = fs.readFileSync(path.join(dir, f));
    return new Float64Array(b.buffer, b.byteOffset, b.byteLength / 8);
  };
  return { meta, vectors: read("vectors.f64"), centred: read("centred.f64") };
}
/** A positions file (n × 2 Float64). Copies at the buffer's own offset: small reads can share Node's pool. */
export function readPositions(file) {
  const b = fs.readFileSync(file);
  return new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}
export function writeDataset(dir, meta, vectors, centred) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "vectors.f64"), Buffer.from(vectors.buffer, vectors.byteOffset, vectors.byteLength));
  fs.writeFileSync(path.join(dir, "centred.f64"), Buffer.from(centred.buffer, centred.byteOffset, centred.byteLength));
  fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(meta));
}

/** mulberry32, as the mind-map spikes. */
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

/** Production centring (`centre` in conversation-vectors.ts, without text keys): subtract the mean of distinct vectors, normalise. */
export function centre(vectors, n, dims) {
  const seen = new Map();
  for (let i = 0; i < n; i++) {
    const v = vectors.subarray(i * dims, (i + 1) * dims);
    seen.set(Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64"), i);
  }
  const mean = new Float64Array(dims);
  for (const i of seen.values()) for (let d = 0; d < dims; d++) mean[d] += vectors[i * dims + d] / seen.size;
  const out = new Float64Array(n * dims);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let d = 0; d < dims; d++) {
      const x = vectors[i * dims + d] - mean[d];
      out[i * dims + d] = x;
      s += x * x;
    }
    s = Math.sqrt(s);
    if (s > 0) for (let d = 0; d < dims; d++) out[i * dims + d] /= s;
  }
  return out;
}

// ---------- kNN (exact, Float64, production tie rule: higher similarity first, then lower index) ----------
export function knn(M, n, dims, k = K_LAYOUT, block = 256) {
  const idx = new Int32Array(n * k).fill(-1);
  const sim = new Float64Array(n * k).fill(-Infinity);
  const push = (f, i, s) => {
    const o = f * k;
    if (s <= sim[o + k - 1]) return; // a tie with the last kept loses: candidates arrive in increasing index order
    let p = k - 1;
    while (p > 0 && sim[o + p - 1] < s) {
      sim[o + p] = sim[o + p - 1];
      idx[o + p] = idx[o + p - 1];
      p--;
    }
    sim[o + p] = s;
    idx[o + p] = i;
  };
  for (let A = 0; A < n; A += block)
    for (let B = A; B < n; B += block) {
      const aEnd = Math.min(A + block, n), bEnd = Math.min(B + block, n);
      for (let a = A; a < aEnd; a++) {
        const oa = a * dims;
        for (let b = B === A ? a + 1 : B; b < bEnd; b++) {
          const ob = b * dims;
          // One accumulator in index order, exactly as production's `dot` (similarity.ts): a
          // different summation order changes the last bits and so the order of near-ties.
          let s = 0;
          for (let d = 0; d < dims; d++) s += M[oa + d] * M[ob + d];
          push(a, b, s);
          push(b, a, s);
        }
      }
    }
  return { idx, sim, k };
}

/** Semantic edges: the union of every directed related list (top 5 at ≥ 0.35), with provenance. */
export function semanticEdges(nn, n) {
  const { idx, sim, k } = nn;
  const directed = new Set();
  for (let i = 0; i < n; i++)
    for (let r = 0; r < RELATED_LIMIT; r++) {
      const j = idx[i * k + r];
      if (j < 0 || sim[i * k + r] < RELATED_FLOOR) break;
      directed.add(i * n + j);
    }
  const edges = new Map(); // key min*n+max → { a, b, s, fromA, fromB }
  for (const key of directed) {
    const i = Math.floor(key / n), j = key % n;
    const a = Math.min(i, j), b = Math.max(i, j);
    const e = edges.get(a * n + b) ?? { a, b, s: 0, fromA: false, fromB: false };
    if (i === a) e.fromA = true;
    else e.fromB = true;
    edges.set(a * n + b, e);
  }
  for (const e of edges.values()) {
    const r = idx.subarray(e.a * k, e.a * k + k).indexOf(e.b);
    e.s = r >= 0 ? sim[e.a * k + r] : sim[e.b * k + idx.subarray(e.b * k, e.b * k + k).indexOf(e.a)];
    e.reciprocal = e.fromA && e.fromB;
  }
  return [...edges.values()];
}

// ---------- PCA (2 components, deterministic power iteration) ----------
export function pca2(M, n, dims, iterations = 100) {
  const mean = new Float64Array(dims);
  for (let i = 0; i < n; i++) for (let d = 0; d < dims; d++) mean[d] += M[i * dims + d] / n;
  const r = random(7);
  const comps = [];
  for (let c = 0; c < 2; c++) {
    let v = Float64Array.from({ length: dims }, () => gauss(r));
    for (let it = 0; it < iterations; it++) {
      const w = new Float64Array(dims);
      for (let i = 0; i < n; i++) {
        let p = 0;
        for (let d = 0; d < dims; d++) p += (M[i * dims + d] - mean[d]) * v[d];
        for (let d = 0; d < dims; d++) w[d] += p * (M[i * dims + d] - mean[d]);
      }
      for (const u of comps) {
        let p = 0;
        for (let d = 0; d < dims; d++) p += w[d] * u[d];
        for (let d = 0; d < dims; d++) w[d] -= p * u[d];
      }
      let s = 0;
      for (let d = 0; d < dims; d++) s += w[d] * w[d];
      s = Math.sqrt(s);
      for (let d = 0; d < dims; d++) w[d] /= s;
      v = w;
    }
    // Sign convention: the largest loading is positive.
    let m = 0;
    for (let d = 0; d < dims; d++) if (Math.abs(v[d]) > Math.abs(v[m])) m = d;
    if (v[m] < 0) for (let d = 0; d < dims; d++) v[d] = -v[d];
    comps.push(v);
  }
  const Y = new Float64Array(n * 2);
  let total = 0;
  const explained = [0, 0];
  for (let i = 0; i < n; i++)
    for (let d = 0; d < dims; d++) total += (M[i * dims + d] - mean[d]) ** 2;
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 2; c++) {
      let p = 0;
      for (let d = 0; d < dims; d++) p += (M[i * dims + d] - mean[d]) * comps[c][d];
      Y[i * 2 + c] = p;
      explained[c] += p * p;
    }
  return { Y, explained: explained.map((e) => e / total) };
}

/** Scale a layout into [-10, 10] (UMAP's initial range). */
export function scaleTo10(Y, n) {
  let m = 0;
  for (let i = 0; i < n * 2; i++) m = Math.max(m, Math.abs(Y[i]));
  return Float64Array.from(Y, (x) => (m > 0 ? (x / m) * 10 : 0));
}

// ---------- Procrustes (rotation, reflection, uniform scale) ----------
/** Aligns `Y` to `T` on the rows in `pairs` ([iY, iT]); returns aligned Y (all rows) and displacements of the pairs, relative to T's RMS radius. */
export function procrustes(Y, T, pairs) {
  const m = pairs.length;
  let my = [0, 0], mt = [0, 0];
  for (const [a, b] of pairs) {
    my[0] += Y[a * 2] / m; my[1] += Y[a * 2 + 1] / m;
    mt[0] += T[b * 2] / m; mt[1] += T[b * 2 + 1] / m;
  }
  // Best rotation without and with a reflection (flip the second axis first), closed form in 2-d.
  const fit = (flip) => {
    let c = 0, s = 0, ny = 0, nt = 0;
    for (const [a, b] of pairs) {
      const y0 = Y[a * 2] - my[0], y1 = flip * (Y[a * 2 + 1] - my[1]);
      const t0 = T[b * 2] - mt[0], t1 = T[b * 2 + 1] - mt[1];
      c += y0 * t0 + y1 * t1;
      s += y0 * t1 - y1 * t0;
      ny += y0 * y0 + y1 * y1;
      nt += t0 * t0 + t1 * t1;
    }
    return { flip, th: Math.atan2(s, c), score: Math.hypot(c, s), ny, nt };
  };
  const f1 = fit(1), f2 = fit(-1);
  const f = f2.score > f1.score ? f2 : f1;
  const scale = f.score / f.ny;
  const c = Math.cos(f.th), s = Math.sin(f.th);
  const n = Y.length / 2;
  const out = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    const y0 = Y[i * 2] - my[0], y1 = f.flip * (Y[i * 2 + 1] - my[1]);
    out[i * 2] = scale * (c * y0 - s * y1) + mt[0];
    out[i * 2 + 1] = scale * (s * y0 + c * y1) + mt[1];
  }
  const nt = f.nt;
  const rms = Math.sqrt(nt / m);
  const disp = pairs.map(([a, b]) => Math.hypot(out[a * 2] - T[b * 2], out[a * 2 + 1] - T[b * 2 + 1]) / rms);
  return { aligned: out, disp };
}

// ---------- 2-d neighbours ----------
export function knn2d(Y, n, k) {
  // Grid-free exact search; n ≤ 10,000 so O(n²) in 2-d is acceptable for evaluation.
  const idx = new Int32Array(n * k).fill(-1);
  const dist = new Float64Array(n * k).fill(Infinity);
  for (let i = 0; i < n; i++) {
    const xi = Y[i * 2], yi = Y[i * 2 + 1], o = i * k;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const dx = Y[j * 2] - xi, dy = Y[j * 2 + 1] - yi, d = dx * dx + dy * dy;
      if (d >= dist[o + k - 1]) continue;
      let p = k - 1;
      while (p > 0 && dist[o + p - 1] > d) {
        dist[o + p] = dist[o + p - 1];
        idx[o + p] = idx[o + p - 1];
        p--;
      }
      dist[o + p] = d;
      idx[o + p] = j;
    }
  }
  return { idx, dist, k };
}

export const quantile = (xs, q) => {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
export const mean = (xs) => (xs.length === 0 ? NaN : xs.reduce((a, b) => a + b, 0) / xs.length);
export const r3 = (x) => Math.round(x * 1000) / 1000;

// ---------- PNG ----------
const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
export class Canvas {
  constructor(w, h, bg = [255, 255, 255]) {
    this.w = w; this.h = h;
    this.px = new Float32Array(w * h * 3);
    for (let i = 0; i < w * h; i++) this.px.set(bg, i * 3);
  }
  blend(x, y, rgb, a) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
    const o = (y * this.w + x) * 3;
    for (let c = 0; c < 3; c++) this.px[o + c] = this.px[o + c] * (1 - a) + rgb[c] * a;
  }
  disc(cx, cy, r, rgb, a, ring = false) {
    for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++)
      for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        const cover = ring ? Math.max(0, 1 - Math.abs(d - r) / 0.9) : Math.min(1, Math.max(0, r + 0.5 - d));
        this.blend(x, y, rgb, cover * a);
      }
  }
  line(x0, y0, x1, y1, rgb, a) {
    const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
    if (!(steps <= 4 * (this.w + this.h))) return; // off-panel or invalid: not drawn
    for (let s = 0; s <= steps; s++) {
      const t = steps === 0 ? 0 : s / steps;
      this.blend(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), rgb, a);
    }
  }
  rect(x0, y0, w, h, rgb) {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) this.blend(x, y, rgb, 1);
  }
  paste(src, ox, oy) {
    for (let y = 0; y < src.h; y++)
      for (let x = 0; x < src.w; x++) {
        const s = (y * src.w + x) * 3, d = ((y + oy) * this.w + (x + ox)) * 3;
        this.px[d] = src.px[s]; this.px[d + 1] = src.px[s + 1]; this.px[d + 2] = src.px[s + 2];
      }
  }
  png(file) {
    const raw = Buffer.alloc((this.w * 3 + 1) * this.h);
    for (let y = 0; y < this.h; y++) {
      raw[y * (this.w * 3 + 1)] = 0;
      for (let x = 0; x < this.w * 3; x++) raw[y * (this.w * 3 + 1) + 1 + x] = Math.round(this.px[y * this.w * 3 + x]);
    }
    const chunk = (type, data) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length);
      const td = Buffer.concat([Buffer.from(type), data]);
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE(crc32(td));
      return Buffer.concat([len, td, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.w, 0); ihdr.writeUInt32BE(this.h, 4);
    ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
    fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]));
  }
}
export const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
