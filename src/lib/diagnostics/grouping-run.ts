/**
 * The D1 run on a database (`npm run diagnose:grouping`): the grouping comparison
 * (`grouping.ts`) and the length and single-vector sections (`representation.ts`) on the map's
 * own vectors. Read-only (use `openReadOnly`), numbers only.
 *
 * Reading order: a conversation's used chunks are put in the order of their messages on the
 * visible path (`Message.pathIndex`, read without text) and their offsets within a message. Each
 * chunk is corrected exactly as for the map (its language's mean subtracted, normalised). Windows
 * are centred by the plain mean of the conversation vectors; the map's `centre` counts duplicate
 * conversations once, which only matters for archives with many copies.
 */
import { z } from "zod";
import type { DbClient } from "../db/client";
import { correctChunk, chunkVector, correctedVectors, type CorrectedVectors } from "../semantic/conversation-vectors.ts";
import { CODE_INDEX_CONFIG } from "../semantic/index/config.ts";
import { currentVectors, type VectorCache } from "../semantic/search/vector-cache.ts";
import { DiagnoseError, MAP_LIMIT } from "./diagnose.ts";
import { compareGrouping, GroupingReport, round } from "./grouping.ts";
import { lengthReport, LengthReport, shapeOf, type Shape } from "./representation.ts";

/** The whole output: numbers and fixed keys only. */
export const D1Report = GroupingReport.extend(LengthReport.shape).strict();
export type D1Report = z.infer<typeof D1Report>;

export type RunOptions = { full?: boolean; limit?: number; warn?: (message: string) => void };

const BATCH = 200;
const SEP = "\u0000";

/**
 * Each conversation's shape (`shapeOf`): its used chunks in reading order, corrected as for the
 * map. Also the mean the windows are centred by.
 */
export async function conversationShapes(db: DbClient, cache: VectorCache, cv: CorrectedVectors): Promise<{ shapes: Shape[]; mean: Float64Array }> {
  const n = cv.ids.length;
  // Reading order of each message on the visible path (no text read).
  const pathIndex = new Map<string, number>();
  for (let b = 0; b < n; b += BATCH) {
    const rows = await db.message.findMany({ where: { conversationId: { in: cv.ids.slice(b, b + BATCH) as string[] }, pathIndex: { not: null } }, select: { conversationId: true, sourceNodeId: true, pathIndex: true } });
    for (const r of rows) pathIndex.set(r.conversationId + SEP + r.sourceNodeId, r.pathIndex!);
  }
  const at = (chunk: number) => pathIndex.get(cache.conversationIds[cache.conversation[chunk]!]! + SEP + cache.sourceNodeIds[chunk]!) ?? Number.MAX_SAFE_INTEGER;
  const mean = new Float64Array(cache.dims);
  for (const vec of cv.vectors) for (let d = 0; d < cache.dims; d++) mean[d]! += vec[d]! / n;
  const shapes = cv.chunks.map((cs) => {
    const used = cs.filter((c) => c.used).map((c) => c.index);
    used.sort((a, b) => at(a) - at(b) || cache.starts[a]! - cache.starts[b]! || a - b);
    return shapeOf(used.length, (k) => correctChunk(chunkVector(cache, used[k]!), cv.means.get(cv.chunkLang[used[k]!]!)!), mean);
  });
  return { shapes, mean };
}

/** The D1 report for the database behind `db`. */
export async function runGroupingDiagnostics(db: DbClient, opts: RunOptions = {}): Promise<D1Report> {
  const t0 = performance.now();
  if ((await db.conversation.count()) === 0) throw new DiagnoseError("NO_CONVERSATIONS");
  const v = await currentVectors(db, { embeddingVersion: CODE_INDEX_CONFIG.embeddingVersion, chunkerVersion: CODE_INDEX_CONFIG.chunkerVersion });
  if (!v.ok) throw new DiagnoseError(v.code);
  const cache = v.cache;
  const cv = await correctedVectors(db, cache);
  const n = cv.ids.length;
  const matrixMB = round((2 * 4 * n * n) / 1e6, 1); // the tree's distances and the similarities
  const note = `for the two n × n matrices alone (distances and similarities); the whole process needs considerably more`;
  if (n > (opts.limit ?? MAP_LIMIT) && !opts.full) {
    opts.warn?.(`Stopping: ${n} indexed conversations would need about ${matrixMB} MB ${note}. Rerun with --full to compute it anyway.`);
    throw new DiagnoseError("TOO_LARGE");
  }
  if (n > (opts.limit ?? MAP_LIMIT)) opts.warn?.(`Comparing groupings for ${n} indexed conversations: about ${matrixMB} MB ${note}.`);

  const { shapes, mean } = await conversationShapes(db, cache, cv);
  const cmp = compareGrouping(cv.centred);
  const lengths = lengthReport(cmp, cv.vectors, cv.centred, shapes, mean);
  return { ...cmp.report, ...lengths, cost: { ms: Math.round(performance.now() - t0), similarityMatrixMB: matrixMB, peakRssMB: round((process.resourceUsage().maxRSS * 1024) / 1e6, 1) } };
}
