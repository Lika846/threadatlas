/**
 * D0 real-archive diagnostics (`npm run diagnose`, `docs/spikes/d0-diagnostics/`): aggregate
 * numbers about an archive's semantic index, map and related conversations, computed by the
 * app's own functions (`currentVectors`, `correctedVectors`, `buildAtlas`,
 * `nearestConversations`), so they are the numbers the app works with.
 *
 * - **Read-only:** `openReadOnly` opens SQLite with `readonly: true` (the Prisma adapter passes
 *   its options to better-sqlite3, which opens the file with SQLITE_OPEN_READONLY; proven by a
 *   refused write in the tests). Nothing here writes; the app's caches are in memory.
 * - **Numbers only:** `DiagnosticsReport` admits numbers and a closed set of keys (language
 *   codes, years, fixed labels) and refuses anything else, so no text, title, id or path can
 *   reach the output. Message text is read in memory for language detection only, as the map
 *   does. Errors become fixed codes (`errorCode`); their messages can contain the file path.
 * - **Size guard:** the map's grouping holds an n × n Float32 matrix. Above `MAP_LIMIT` indexed
 *   conversations it is skipped (with its estimate) unless `full` is set; either way a warning
 *   with the estimate comes first. The estimate is the matrix only, not the process's memory.
 * - **Time warning:** the related lists compare every pair of conversations (n²). Above
 *   `RELATED_WARN_AT` a warning with a rough estimate comes before that stage.
 *
 * Server and CLI only. Loaded by Node directly (relative `.ts` imports; `db/client.ts` and
 * `db/errors.ts` import the generated client through the `@/` alias, which Node can't resolve).
 */
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { z } from "zod";
import { PrismaClient } from "../../generated/prisma/client.ts";
import type { DbClient } from "../db/client";
import { DatabaseConfigError, DatabaseIsolationError, toDatabaseUrl } from "../db/path.ts";
import { correctedVectors, type CorrectedVectors } from "../semantic/conversation-vectors.ts";
import { CODE_INDEX_CONFIG } from "../semantic/index/config.ts";
import { nearestConversations } from "../semantic/related/similarity.ts";
import { currentVectors } from "../semantic/search/vector-cache.ts";
import { buildAtlas, conversationLangs, type Atlas } from "../semantic/topics/atlas.ts";

/** Above this many indexed conversations the map is skipped unless `full` (owner decision, D0). */
export const MAP_LIMIT = 8_000;
/** Above this many indexed conversations, warn that the related lists (all pairs) take a while. */
export const RELATED_WARN_AT = 2_000;
/** Related-lists time per pair on the development Mac: 3,000 conversations took about 8 s (D0 benchmark). */
const SECONDS_PER_PAIR = 8 / (3_000 * 3_000);
const FLOORS = ["0.30", "0.35", "0.40", "0.45"] as const;
const BOUNDARY_FLOORS = ["0.35", "0.45"] as const;
const PAIR_SAMPLE = 20_000;
const NEAR_DUPLICATE = 0.9;

// The app client's options and busy timeout (`db/client.ts`), restated because Node can't load
// that file; the types (and a unit test) keep them equal.
const CLIENT_OPTIONS: typeof import("../db/client").CLIENT_OPTIONS = { omit: { message: { rawContentJson: true } }, errorFormat: "minimal" };
const BUSY_TIMEOUT_MS: typeof import("../db/client").BUSY_TIMEOUT_MS = 5_000;
export const READ_ONLY_CLIENT = { CLIENT_OPTIONS, BUSY_TIMEOUT_MS };

/** A Prisma client on a read-only SQLite connection to an existing file. */
export function openReadOnly(dbPath: string): DbClient {
  const adapter = new PrismaBetterSqlite3({ url: toDatabaseUrl(dbPath), readonly: true, fileMustExist: true, timeout: BUSY_TIMEOUT_MS });
  return new PrismaClient({ adapter, ...CLIENT_OPTIONS, log: [] });
}

const Count = z.number().int().nonnegative();
const Share = z.number().min(0).max(1);
const Quantiles = z.strictObject({ p10: z.number(), p50: z.number(), p90: z.number(), p99: z.number(), max: z.number() });
const PerLang = z.strictObject({ en: Share, no: Share, ru: Share, other: Share });
const Links = z.strictObject({ mean: z.number().nonnegative(), noneShare: Share, histogram: z.array(Count).length(6) });
const Boundaries = z.strictObject({ links: Count, sameTopic: Share, sameThemeOtherTopic: Share, otherTheme: Share, involvesOther: Share });

/** The whole output: numbers and fixed keys only. */
export const DiagnosticsReport = z.strictObject({
  version: z.literal(1),
  archive: z.strictObject({
    conversations: Count,
    indexed: Count,
    notIndexed: Count,
    chunks: Count,
    chunksPerConversation: Quantiles,
    shortChunkShare: Share,
    chunksLeftOutShare: Share,
  }),
  conversationsPerYear: z.record(z.string().regex(/^(\d{4}|unknown)$/), Count),
  languages: z.strictObject({ conversations: PerLang, chunks: PerLang }),
  similarity: z.strictObject({
    randomPairs: Quantiles,
    nearestNeighbour: Quantiles,
    linksPerConversation: z.strictObject(Object.fromEntries(FLOORS.map((f) => [f, Links])) as Record<(typeof FLOORS)[number], typeof Links>),
    nearDuplicatePairs: Count,
  }),
  map: z.discriminatedUnion("computed", [
    z.strictObject({
      computed: z.literal(true),
      themes: Count,
      topics: Count,
      topicCut: z.number().nullable(),
      themeCut: z.number().nullable(),
      shares: z.strictObject({ inTopics: Share, loose: Share, other: Share, notGrouped: Share }),
      themeSizeShares: z.array(Share),
      topicSize: Quantiles,
      linkBoundaries: z.strictObject(Object.fromEntries(BOUNDARY_FLOORS.map((f) => [f, Boundaries])) as Record<(typeof BOUNDARY_FLOORS)[number], typeof Boundaries>),
    }),
    z.strictObject({ computed: z.literal(false), reason: z.literal("size-guard") }),
  ]),
  cost: z.strictObject({
    ms: z.strictObject({ vectors: z.number(), map: z.number(), related: z.number(), total: z.number() }),
    distanceMatrixMB: z.number(),
    peakRssMB: z.number(),
  }),
});
export type DiagnosticsReport = z.infer<typeof DiagnosticsReport>;

/** A failure with a fixed code (never a message that could contain data or a path). */
export class DiagnoseError extends Error {
  readonly code: "INDEX_EMPTY" | "INDEX_INCOMPATIBLE" | "NO_CONVERSATIONS" | "TOO_FEW" | "TOO_LARGE";
  constructor(code: DiagnoseError["code"]) {
    super(code);
    this.code = code;
  }
}

/** A fixed code for any failure; the error's own message is never shown. */
export function errorCode(e: unknown): string {
  if (e instanceof DiagnoseError) return e.code;
  if (e instanceof DatabaseConfigError) return "DB_CONFIG";
  if (e instanceof DatabaseIsolationError) return "DB_ISOLATION";
  const s = e instanceof Error ? `${(e as { code?: unknown }).code ?? ""} ${e.message}` : "";
  if (/SQLITE_BUSY|database is locked/i.test(s)) return "DB_BUSY";
  if (/SQLITE_CANTOPEN|unable to open|does not exist|ENOENT/i.test(s)) return "DB_MISSING";
  if (/SQLITE_READONLY|readonly database/i.test(s)) return "DB_NEEDS_RECOVERY";
  if (/no such table|no such column/i.test(s)) return "DB_NOT_MIGRATED";
  return "DB_ERROR";
}

const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;
const mb = (bytes: number) => round(bytes / 1e6, 1);

/** Nearest-rank quantiles; zeros for an empty list. */
export function quantiles(values: readonly number[]): z.infer<typeof Quantiles> {
  if (values.length === 0) return { p10: 0, p50: 0, p90: 0, p99: 0, max: 0 };
  const s = [...values].sort((a, b) => a - b);
  const at = (q: number) => round(s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))]!);
  return { p10: at(0.1), p50: at(0.5), p90: at(0.9), p99: at(0.99), max: round(s[s.length - 1]!) };
}

/** Shares of `en`, `no`, `ru`, `other` among the given languages. */
function langShares(langs: readonly string[]): z.infer<typeof PerLang> {
  const n = langs.length || 1;
  const share = (l: string) => round(langs.filter((x) => x === l).length / n);
  return { en: share("en"), no: share("no"), ru: share("ru"), other: share("other") };
}

/** Deterministic pseudo-random numbers (mulberry32), so a rerun samples the same pairs. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const dot = (a: Float64Array, b: Float64Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
};

/** Where each conversation (by its index in `cv`) sits on the map: theme and topic, or -1. */
function placements(atlas: Atlas, cv: CorrectedVectors): { theme: Int32Array; topic: Int32Array } {
  const theme = new Int32Array(cv.ids.length).fill(-1);
  const topic = new Int32Array(cv.ids.length).fill(-1);
  let k = 0;
  atlas.themes.forEach((t, ti) => {
    for (const c of t.typical) {
      const i = cv.position.get(c.id);
      if (i !== undefined) theme[i] = ti;
    }
    for (const tp of t.topics) {
      for (const c of tp.conversations) {
        const i = cv.position.get(c.id);
        if (i !== undefined) topic[i] = k;
      }
      k++;
    }
  });
  return { theme, topic };
}

/** Shares of related links (each conversation's own list) by where their ends sit on the map. */
export function linkBoundaries(lists: readonly (readonly number[])[], at: { theme: Int32Array; topic: Int32Array }): z.infer<typeof Boundaries> {
  let links = 0, sameTopic = 0, sameTheme = 0, otherTheme = 0, other = 0;
  lists.forEach((list, i) => {
    for (const j of list) {
      links++;
      if (at.theme[i] === -1 || at.theme[j] === -1) other++;
      else if (at.theme[i] !== at.theme[j]) otherTheme++;
      else if (at.topic[i] !== -1 && at.topic[i] === at.topic[j]) sameTopic++;
      else sameTheme++;
    }
  });
  const n = links || 1;
  return { links, sameTopic: round(sameTopic / n), sameThemeOtherTopic: round(sameTheme / n), otherTheme: round(otherTheme / n), involvesOther: round(other / n) };
}

export type DiagnoseOptions = {
  /** Compute the map even above `limit` conversations. */
  full?: boolean;
  /** The size guard (tests); default `MAP_LIMIT`. */
  limit?: number;
  /** The related-lists time warning (tests); default `RELATED_WARN_AT`. */
  relatedWarnAt?: number;
  /** Receives fixed warnings (numbers only), before anything large is allocated. */
  warn?: (message: string) => void;
};

/** The D0 report for the database behind `db` (use `openReadOnly`). */
export async function diagnose(db: DbClient, opts: DiagnoseOptions = {}): Promise<DiagnosticsReport> {
  const t0 = performance.now();
  const rows = await db.conversation.findMany({ select: { createdAtSec: true } });
  if (rows.length === 0) throw new DiagnoseError("NO_CONVERSATIONS");
  const years: Record<string, number> = {};
  for (const r of rows) {
    const y = r.createdAtSec === null ? "unknown" : String(new Date(r.createdAtSec * 1000).getUTCFullYear());
    years[y] = (years[y] ?? 0) + 1;
  }

  const v = await currentVectors(db, { embeddingVersion: CODE_INDEX_CONFIG.embeddingVersion, chunkerVersion: CODE_INDEX_CONFIG.chunkerVersion });
  if (!v.ok) throw new DiagnoseError(v.code);
  const cache = v.cache;
  const cv = await correctedVectors(db, cache);
  const n = cv.ids.length;
  const tVectors = performance.now();

  // The map (worker thread, n × n matrix), behind the size guard.
  const limit = opts.limit ?? MAP_LIMIT;
  const matrixMB = mb(4 * n * n);
  let atlas: Atlas | null = null;
  const matrixNote = "for the grouping's distance matrix alone; the whole process needs considerably more (the 3,000-conversation benchmark peaked at about 500 MB with a 36 MB matrix)";
  if (n > limit && !opts.full) {
    opts.warn?.(`Skipping the map: ${n} indexed conversations would need about ${matrixMB} MB ${matrixNote}. Rerun with --full to compute it anyway.`);
  } else {
    if (n > limit) opts.warn?.(`Computing the map for ${n} indexed conversations: about ${matrixMB} MB ${matrixNote}.`);
    atlas = await buildAtlas(db);
  }
  const tMap = performance.now();

  // Related conversations: each conversation's own top 5 above a floor, as the app lists them.
  // Every pair is compared, so the time grows with n².
  if (n > (opts.relatedWarnAt ?? RELATED_WARN_AT)) {
    const seconds = Math.max(1, Math.round(SECONDS_PER_PAIR * n * n));
    opts.warn?.(`Related conversations compare every pair of the ${n} indexed conversations, so their time grows with the square of the archive size. Expect roughly ${seconds} s for this stage, or considerably more on a slower machine or with other work running (3,000 took about 8 s on the development Mac).`);
  }
  const all = cv.ids.map((_, i) => nearestConversations(cv.centred, i, 5, -Infinity));
  const linksAt = (floor: number) => all.map((list) => list.filter((x) => x.similarity >= floor).map((x) => x.index));
  const linksPerConversation = Object.fromEntries(
    FLOORS.map((f) => {
      const counts = linksAt(Number(f)).map((l) => l.length);
      const histogram = [0, 0, 0, 0, 0, 0];
      for (const c of counts) histogram[c]!++;
      return [f, { mean: round(counts.reduce((a, b) => a + b, 0) / (n || 1), 3), noneShare: round(histogram[0]! / (n || 1)), histogram }];
    }),
  ) as DiagnosticsReport["similarity"]["linksPerConversation"];
  const nearDuplicates = new Set<string>();
  all.forEach((list, i) => list.forEach((x) => x.similarity >= NEAR_DUPLICATE && nearDuplicates.add(i < x.index ? `${i} ${x.index}` : `${x.index} ${i}`)));
  const rnd = random(20261123);
  const pairs: number[] = [];
  for (let k = 0; n > 1 && k < PAIR_SAMPLE; k++) {
    const i = Math.floor(rnd() * n);
    const j = (i + 1 + Math.floor(rnd() * (n - 1))) % n;
    pairs.push(dot(cv.centred[i]!, cv.centred[j]!));
  }
  const tRelated = performance.now();

  let map: DiagnosticsReport["map"] = { computed: false, reason: "size-guard" };
  if (atlas) {
    const total = atlas.total || 1;
    const topicSizes = atlas.themes.flatMap((t) => t.topics.map((tp) => tp.conversations.length));
    const at = placements(atlas, cv);
    map = {
      computed: true,
      themes: atlas.themes.length,
      topics: topicSizes.length,
      topicCut: atlas.cuts?.topic ?? null,
      themeCut: atlas.cuts?.theme ?? null,
      shares: {
        inTopics: round(topicSizes.reduce((a, b) => a + b, 0) / total),
        loose: round(atlas.themes.reduce((a, t) => a + t.loose.length, 0) / total),
        other: round(atlas.other.length / total),
        notGrouped: round(atlas.ungrouped.length / total),
      },
      themeSizeShares: atlas.themes.map((t) => round(t.typical.length / total)),
      topicSize: quantiles(topicSizes),
      linkBoundaries: Object.fromEntries(BOUNDARY_FLOORS.map((f) => [f, linkBoundaries(linksAt(Number(f)), at)])) as Extract<DiagnosticsReport["map"], { computed: true }>["linkBoundaries"],
    };
  }

  const chunkCounts = cv.chunks.map((cs) => cs.length);
  const usedChunks = cv.chunks.flat();
  const chunkLangs = Array.from({ length: cache.chunks }, (_, i) => cv.chunkLang[i]!);
  return {
    version: 1,
    archive: {
      conversations: rows.length,
      indexed: n,
      notIndexed: rows.length - n,
      chunks: cache.chunks,
      chunksPerConversation: quantiles(chunkCounts),
      shortChunkShare: round(cache.short.reduce((a, b) => a + b, 0) / (cache.chunks || 1)),
      chunksLeftOutShare: round(usedChunks.filter((c) => !c.used).length / (usedChunks.length || 1)),
    },
    conversationsPerYear: years,
    languages: { conversations: langShares(conversationLangs(cv)), chunks: langShares(chunkLangs) },
    similarity: {
      randomPairs: quantiles(pairs),
      nearestNeighbour: quantiles(all.map((l) => l[0]?.similarity ?? 0)),
      linksPerConversation,
      nearDuplicatePairs: nearDuplicates.size,
    },
    map,
    cost: {
      ms: { vectors: Math.round(tVectors - t0), map: Math.round(tMap - tVectors), related: Math.round(tRelated - tMap), total: Math.round(performance.now() - t0) },
      distanceMatrixMB: matrixMB,
      peakRssMB: mb(process.resourceUsage().maxRSS * 1024),
    },
  };
}

