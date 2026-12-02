/**
 * The D2 run on a database (`npm run diagnose:sections`): the current conversation-level grouping
 * against section-based grouping (`sections.ts`), on the map's own chunk vectors. Read-only (use
 * `openReadOnly`); the report is numbers only.
 *
 * Turns come from the visible path (`Message.pathIndex`, `Message.role`): a turn starts at each
 * user message. Chunks are ordered by message, then offset, and corrected exactly as for the map.
 *
 * **Review file** (`writeReview`), only on request: the titles, section ranges and a short excerpt
 * of a small sample, written to a new file outside the repository (mode 600, never overwritten).
 * Nothing private goes to standard output or standard error.
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { DbClient } from "../db/client";
import { correctedVectors, type CorrectedVectors } from "../semantic/conversation-vectors.ts";
import { sectionsOf, type Layout } from "../semantic/sections/turns.ts";
import { CODE_INDEX_CONFIG } from "../semantic/index/config.ts";
import { currentVectors, type VectorCache } from "../semantic/search/vector-cache.ts";
import { DiagnoseError, MAP_LIMIT, quantiles } from "./diagnose.ts";
import { compareGrouping, round } from "./grouping.ts";
import { binOf, LENGTH_BINS, type LengthBin } from "./representation.ts";
import { groupSections, SECTION_DEFAULTS, type Section, type SectionGrouping, type SectionOptions } from "./sections.ts";

const Count = z.number().int().nonnegative();
const Share = z.number().min(0).max(1);
const Quantiles = z.strictObject({ p10: z.number(), p50: z.number(), p90: z.number(), p99: z.number(), max: z.number() });
const Tree = z.strictObject({ themes: Count, topics: Count, themeCut: z.number(), topicCut: z.number(), largestTwoShare: Share, outsideShare: Share });
const ByLength = z.strictObject({ conversations: Count, sectionsP50: z.number(), sectionsP90: z.number(), splitShare: Share, multiThemeShare: Share, themesMean: z.number() });

/** The whole output: numbers and fixed keys only. */
export const SectionsReport = z.strictObject({
  version: z.literal(1),
  options: z.strictObject({ minChunks: Count, minTurns: Count, block: Count, minDepth: z.number(), minSecondaryWeight: Share }),
  conversations: Count,
  chunks: Count,
  turnsPerConversation: Quantiles,
  sections: z.strictObject({ total: Count, perConversation: Quantiles, chunks: Quantiles, turns: Quantiles, splitShare: Share }),
  boundaries: z.strictObject({ candidates: Count, accepted: Count, candidateDepth: Quantiles, acceptedDepth: Quantiles }),
  /** Shares of conversations (baseline) and of chunks (sections). */
  baseline: Tree,
  sectionTree: Tree,
  associations: z.strictObject({
    themesPerConversation: Quantiles,
    multiThemeShare: Share,
    multiThemeShareAtWeight: z.strictObject({ "0.2": Share, "0.3": Share }),
    secondaryWeight: Quantiles,
    rejectedSecondaryShare: Share,
    topicsPerConversation: Quantiles,
    multiTopicShare: Share,
    primaryMatchesBaseline: Share,
    secondaryElsewhereInBaseline: Share,
    unmatchedSectionThemes: Count,
  }),
  byLength: z.strictObject(Object.fromEntries(LENGTH_BINS.map((b) => [b.key, ByLength])) as Record<LengthBin, typeof ByLength>),
  drift: z.strictObject({ adjacentSections: Quantiles, distantSections: Quantiles }),
  cost: z.strictObject({ ms: z.strictObject({ vectors: z.number(), baseline: z.number(), sections: z.number(), total: z.number() }), sectionMatrixMB: z.number(), peakRssMB: z.number() }),
});
export type SectionsReport = z.infer<typeof SectionsReport>;

export { sectionsOf, type Layout };

export type RunOptions = { full?: boolean; limit?: number; warn?: (message: string) => void; sections?: Partial<SectionOptions> };

/** Everything the report and the review file need. */
export type SectionsRun = {
  report: SectionsReport;
  cv: CorrectedVectors;
  cache: VectorCache;
  sections: Section[];
  owner: number[];
  layouts: Layout[];
  grouping: SectionGrouping;
  baselineTheme: Int32Array;
  baselineCentred: readonly Float64Array[];
};

/** The D2 comparison for the database behind `db`. */
export async function runSections(db: DbClient, opts: RunOptions = {}): Promise<SectionsRun> {
  const t0 = performance.now();
  const options: SectionOptions = { ...SECTION_DEFAULTS, ...opts.sections };
  if ((await db.conversation.count()) === 0) throw new DiagnoseError("NO_CONVERSATIONS");
  const v = await currentVectors(db, { embeddingVersion: CODE_INDEX_CONFIG.embeddingVersion, chunkerVersion: CODE_INDEX_CONFIG.chunkerVersion });
  if (!v.ok) throw new DiagnoseError(v.code);
  const cache = v.cache;
  const cv = await correctedVectors(db, cache);
  const n = cv.ids.length;
  if (n < 3) throw new DiagnoseError("TOO_FEW");
  const tVectors = performance.now();

  const cmp = compareGrouping(cv.centred);
  const current = cmp.placements[0]!;
  const tBaseline = performance.now();

  const run = await sectionsOf(db, cache, cv, options);
  const S = run.sections.length;
  const limit = opts.limit ?? MAP_LIMIT;
  const matrixMB = round((2 * 4 * S * S) / 1e6, 1);
  const note = `for the section tree's two S × S matrices alone; the whole process needs considerably more`;
  if (S > limit && !opts.full) {
    opts.warn?.(`Stopping: ${S} sections would need about ${matrixMB} MB ${note}. Rerun with --full to compute it anyway.`);
    throw new DiagnoseError("TOO_LARGE");
  }
  if (S > limit) opts.warn?.(`Grouping ${S} sections: about ${matrixMB} MB ${note}.`);
  const g = groupSections(run.sections, run.owner, n, options);
  const tSections = performance.now();

  // Section themes → the baseline theme most of their chunks' conversations are in (≥ half, or none).
  const match = new Int32Array(g.themes).fill(-1);
  {
    const overlap = Array.from({ length: g.themes }, () => new Map<number, number>());
    const total = new Float64Array(g.themes);
    g.theme.forEach((t, s) => {
      if (t < 0) return;
      const w = run.sections[s]!.chunks;
      total[t]! += w;
      const b = current.theme[run.owner[s]!]!;
      if (b >= 0) overlap[t]!.set(b, (overlap[t]!.get(b) ?? 0) + w);
    });
    overlap.forEach((m, t) => {
      const best = [...m].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
      if (best && best[1] >= total[t]! / 2) match[t] = best[0];
    });
  }

  const kept = g.themeAssociations.map((a) => a.filter((x) => x.kept));
  const secondaries = g.themeAssociations.flatMap((a) => a.filter((x) => !x.primary));
  const keptSecondary = kept.flatMap((a, ci) => a.filter((x) => !x.primary).map((x) => ({ x, ci })));
  const atWeight = (w: number) => round(kept.filter((a) => a.filter((x) => x.primary || x.weight >= w).length >= 2).length / n);
  const perConv = Array.from({ length: n }, () => 0);
  for (const o of run.owner) perConv[o]!++;
  const used = run.layouts.map((l) => l.used.length);
  const totalChunks = used.reduce((a, b) => a + b, 0) || 1;
  const chunkShare = (pred: (s: number) => boolean) => round(run.sections.reduce((a, s, i) => a + (pred(i) ? s.chunks : 0), 0) / totalChunks);
  const byLength = Object.fromEntries(
    LENGTH_BINS.map((b) => {
      const of = used.flatMap((u, i) => (binOf(u) === b.key ? [i] : []));
      const q = quantiles(of.map((i) => perConv[i]!));
      return [b.key, { conversations: of.length, sectionsP50: q.p50, sectionsP90: q.p90, splitShare: round(of.filter((i) => perConv[i]! >= 2).length / (of.length || 1)), multiThemeShare: round(of.filter((i) => kept[i]!.length >= 2).length / (of.length || 1)), themesMean: round(of.reduce((a, i) => a + kept[i]!.length, 0) / (of.length || 1), 3) }];
    }),
  ) as SectionsReport["byLength"];
  // Drift: similarity of a conversation's sections, neighbours against those further apart.
  const adjacent: number[] = [];
  const distant: number[] = [];
  {
    let s0 = 0;
    for (let ci = 0; ci < n; ci++) {
      const k = perConv[ci]!;
      for (let a = 0; a < k; a++)
        for (let b = a + 1; b < k; b++) {
          const x = g.centred[s0 + a]!;
          const y = g.centred[s0 + b]!;
          let d = 0;
          for (let i = 0; i < x.length; i++) d += x[i]! * y[i]!;
          (b === a + 1 ? adjacent : distant).push(d);
        }
      s0 += k;
    }
  }
  const sectionThemeSizes = new Map<number, number>();
  g.theme.forEach((t, s) => t >= 0 && sectionThemeSizes.set(t, (sectionThemeSizes.get(t) ?? 0) + run.sections[s]!.chunks));
  const twoLargest = [...sectionThemeSizes.values()].sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0);
  const base = cmp.report.variants.current;
  const withBaseline = kept.flatMap((a, ci) => (a.length > 0 && current.theme[ci]! >= 0 ? [ci] : []));

  const report: SectionsReport = {
    version: 1,
    options,
    conversations: n,
    chunks: used.reduce((a, b) => a + b, 0),
    turnsPerConversation: quantiles(run.turnCounts),
    sections: { total: S, perConversation: quantiles(perConv), chunks: quantiles(run.sections.map((s) => s.chunks)), turns: quantiles(run.sections.map((s) => s.turns)), splitShare: round(perConv.filter((k) => k >= 2).length / n) },
    boundaries: { candidates: run.candidateDepths.length, accepted: run.acceptedDepths.length, candidateDepth: quantiles(run.candidateDepths), acceptedDepth: quantiles(run.acceptedDepths) },
    baseline: { themes: base.themes, topics: base.topics, themeCut: base.themeCut, topicCut: cmp.report.topicCut, largestTwoShare: base.largestTwoShare, outsideShare: round(base.coverage.alone + base.coverage.smallGroups + base.coverage.unsorted) },
    sectionTree: { themes: g.themes, topics: g.topics, themeCut: g.themeCut, topicCut: g.topicCut, largestTwoShare: round(twoLargest / totalChunks), outsideShare: chunkShare((s) => g.theme[s]! < 0) },
    associations: {
      themesPerConversation: quantiles(kept.map((a) => a.length)),
      multiThemeShare: round(kept.filter((a) => a.length >= 2).length / n),
      multiThemeShareAtWeight: { "0.2": atWeight(0.2), "0.3": atWeight(0.3) },
      secondaryWeight: quantiles(keptSecondary.map(({ x }) => x.weight)),
      rejectedSecondaryShare: round(secondaries.filter((x) => !x.kept).length / (secondaries.length || 1)),
      topicsPerConversation: quantiles(g.topicAssociations.map((a) => a.length)),
      multiTopicShare: round(g.topicAssociations.filter((a) => a.length >= 2).length / n),
      primaryMatchesBaseline: round(withBaseline.filter((ci) => match[kept[ci]![0]!.cluster] === current.theme[ci]).length / (withBaseline.length || 1)),
      secondaryElsewhereInBaseline: round(keptSecondary.filter(({ x, ci }) => match[x.cluster] !== current.theme[ci]).length / (keptSecondary.length || 1)),
      unmatchedSectionThemes: [...match].filter((m) => m < 0).length,
    },
    byLength,
    drift: { adjacentSections: quantiles(adjacent), distantSections: quantiles(distant) },
    cost: { ms: { vectors: Math.round(tVectors - t0), baseline: Math.round(tBaseline - tVectors), sections: Math.round(tSections - tBaseline), total: Math.round(performance.now() - t0) }, sectionMatrixMB: matrixMB, peakRssMB: round((process.resourceUsage().maxRSS * 1024) / 1e6, 1) },
  };
  return { report, cv, cache, sections: run.sections, owner: run.owner, layouts: run.layouts, grouping: g, baselineTheme: current.theme, baselineCentred: cv.centred };
}

// ------------------------------------------------------------------------------------- review

/** Thrown for a review path that isn't allowed; the message names no path. */
export class ReviewPathError extends Error {}

/**
 * The review file's path, checked: absolute, in an existing directory outside `root` (the
 * repository), and not there yet.
 */
export function checkReviewPath(file: string, root: string): string {
  if (!path.isAbsolute(file)) throw new ReviewPathError("The review file needs an absolute path.");
  let dir: string;
  let realRoot: string;
  try {
    dir = fs.realpathSync(path.dirname(file));
    realRoot = fs.realpathSync(root);
  } catch {
    throw new ReviewPathError("The review file's folder doesn't exist.");
  }
  const rel = path.relative(realRoot, dir);
  if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) throw new ReviewPathError("The review file must be outside the repository.");
  const target = path.join(dir, path.basename(file));
  if (fs.existsSync(target)) throw new ReviewPathError("The review file already exists; choose a new name.");
  return target;
}

const CONTROL = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]+", "g");

/** One line of untrusted text: control characters and runs of whitespace become one space, cut at `max`. */
export function plain(text: string | null | undefined, max: number): string {
  const s = (text ?? "").replace(CONTROL, " ").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Deterministic pseudo-random numbers (mulberry32). */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Writes the review sample: up to two thirds conversations with several theme associations, the
 * rest split conversations with at most one (a control). Plain text, mode 600, never overwriting.
 * Returns how many conversations it holds.
 */
export async function writeReview(db: DbClient, r: SectionsRun, file: string, size: number): Promise<number> {
  const { cv, cache, sections, owner, layouts, grouping: g } = r;
  const n = cv.ids.length;
  const first = new Int32Array(n).fill(-1);
  const count = new Int32Array(n);
  owner.forEach((c, s) => {
    if (first[c] === -1) first[c] = s;
    count[c]!++;
  });
  const kept = g.themeAssociations.map((a) => a.filter((x) => x.kept));
  const rnd = random(20261124);
  const shuffle = (xs: number[]) => {
    for (let k = xs.length - 1; k > 0; k--) {
      const j = Math.floor(rnd() * (k + 1));
      [xs[k], xs[j]] = [xs[j]!, xs[k]!];
    }
    return xs;
  };
  const multi = shuffle(Array.from({ length: n }, (_, i) => i).filter((i) => kept[i]!.length >= 2));
  const control = shuffle(Array.from({ length: n }, (_, i) => i).filter((i) => kept[i]!.length <= 1 && count[i]! >= 2));
  const nMulti = Math.min(multi.length, Math.ceil((size * 2) / 3));
  const chosen = [...multi.slice(0, nMulti).map((i) => ({ i, multi: true })), ...control.slice(0, size - nMulti).map((i) => ({ i, multi: false }))];

  const titles = new Map((await db.conversation.findMany({ where: { id: { in: cv.ids as string[] } }, select: { id: true, title: true } })).map((c) => [c.id, c.title]));
  const titleOf = (ci: number) => plain(titles.get(cv.ids[ci]!) ?? "(untitled)", 120);
  const dot = (a: Float64Array, b: Float64Array) => a.reduce((s, x, d) => s + x * b[d]!, 0);
  // A cluster's most typical sections' conversations (distinct titles), for a label a reader can judge.
  const typicalTitles = (members: number[], vectors: readonly Float64Array[], ownerOf: (m: number) => number, skip: number, k = 3) => {
    const dims = vectors[0]!.length;
    const c = new Float64Array(dims);
    for (const m of members) for (let d = 0; d < dims; d++) c[d]! += vectors[m]![d]!;
    const out: string[] = [];
    for (const m of [...members].sort((a, b) => dot(vectors[b]!, c) - dot(vectors[a]!, c))) {
      const t = titleOf(ownerOf(m));
      if (ownerOf(m) !== skip && !out.includes(t)) out.push(t);
      if (out.length === k) break;
    }
    return out;
  };
  const sectionThemeMembers = (t: number) => Array.from(g.theme).flatMap((x, s) => (x === t ? [s] : []));
  const sectionTopicMembers = (t: number) => Array.from(g.topic).flatMap((x, s) => (x === t ? [s] : []));
  const baselineMembers = (t: number) => Array.from(r.baselineTheme).flatMap((x, c) => (x === t ? [c] : []));
  const excerpt = async (cacheIndex: number) => {
    const m = await db.message.findFirst({ where: { conversationId: cache.conversationIds[cache.conversation[cacheIndex]!]!, sourceNodeId: cache.sourceNodeIds[cacheIndex]! }, select: { contentText: true } });
    return plain(m?.contentText.slice(cache.starts[cacheIndex]!, cache.ends[cacheIndex]!), 240);
  };

  const lines: string[] = [
    "ThreadAtlas D2 section review — PRIVATE: contains titles and excerpts from your archive. Do not share or commit.",
    `Settings: minChunks ${r.report.options.minChunks}, minTurns ${r.report.options.minTurns}, block ${r.report.options.block}, minDepth ${r.report.options.minDepth}, minSecondaryWeight ${r.report.options.minSecondaryWeight}.`,
    "Message ranges are positions on the conversation's path as stored (the root is 0, so the first message is usually 1; hidden messages also count).",
    "Themes S… and topics S… belong to the experimental section tree; T… is today's map theme.",
    "",
  ];
  for (const [k, { i, multi: isMulti }] of chosen.entries()) {
    const l = layouts[i]!;
    lines.push(`=== ${k + 1} of ${chosen.length}: ${isMulti ? "several themes" : "split, at most one theme (control)"} ===`, `Title: ${titleOf(i)}`);
    const bt = r.baselineTheme[i]!;
    lines.push(`Size: ${l.used.length} chunks, ${l.turnPath.length} turns, ${count[i]} sections. Today: ${bt >= 0 ? `theme T${bt + 1} (typical: ${typicalTitles(baselineMembers(bt), r.baselineCentred, (c) => c, i).join(" | ")})` : "outside themes"}.`);
    for (let s = first[i]!; s < first[i]! + count[i]!; s++) {
      const sec = sections[s]!;
      const t = g.theme[s]!;
      const assoc = g.themeAssociations[i]!.find((a) => a.sections.includes(s));
      const role = !assoc ? "no theme" : assoc.primary ? `primary, ${Math.round(assoc.weight * 100)}%` : assoc.kept ? `secondary, ${Math.round(assoc.weight * 100)}%` : `secondary rejected, ${Math.round(assoc.weight * 100)}%`;
      const tp = g.topic[s]!;
      const [from, to] = [l.turnPath[sec.firstTurn]![0], l.turnPath[sec.lastTurn]![1]];
      lines.push(`  Section ${s - first[i]! + 1}: messages ${from}–${to} (turns ${sec.firstTurn + 1}–${sec.lastTurn + 1}, ${sec.chunks} chunks): ${t >= 0 ? `theme S${t + 1}` : "outside themes"} [${role}; margin ${Number.isFinite(g.margin[s]!) ? g.margin[s]!.toFixed(2) : "–"}]${tp >= 0 ? `, topic S${t + 1}.${tp + 1}` : ""}`);
      if (t >= 0) lines.push(`    Theme S${t + 1} typical: ${typicalTitles(sectionThemeMembers(t), g.centred, (m) => owner[m]!, i).join(" | ")}`);
      if (tp >= 0) lines.push(`    Topic typical: ${typicalTitles(sectionTopicMembers(tp), g.centred, (m) => owner[m]!, i).join(" | ")}`);
      lines.push(`    Excerpt: "${await excerpt(l.used[sec.typicalChunk]!)}"`);
    }
    lines.push("");
  }
  fs.writeFileSync(file, lines.join("\n") + "\n", { flag: "wx", mode: 0o600 });
  return chosen.length;
}
