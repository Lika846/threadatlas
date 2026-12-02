/**
 * D4.1d naming audit (opt-in): how themes are named, separated from how they are grouped.
 * Synthetic data only (`docs/spikes/d4.1d-naming/fixtures.json`), a temporary database, the real
 * model and indexer. Nothing in production changes.
 *
 *   THREADATLAS_NAMING_AUDIT=1 THREADATLAS_NAMING_REPORT=<dir> npm run test:model -- naming-audit
 *
 * Skipped otherwise. Two parts:
 * 1. **Fixed memberships.** The fixture's clusters are named as they are, so grouping plays no
 *    part. The production rule (`nameThemes`: raw summed chunk vectors against the vocabulary's
 *    query vectors, five nearest names per theme, each name used once) is compared with
 *    diagnostic variants that are not in production:
 *    - `nearest`: the nearest name, without the one-name-per-theme rule;
 *    - `centred`: both sides centred (theme: mean chunk minus the archive's mean chunk;
 *      names: minus the vocabulary's mean), then the production rule;
 *    - `corrected`: language-corrected conversation vectors (`cv.vectors`, each conversation
 *      weighted once), against centred names, then the production rule;
 *    - `candidate`: the candidate rule below.
 *    Per cluster: the name's rank among the cluster's own nearest names (rank > 1: displaced by
 *    another theme), its similarity and the spread of all names, how many member conversations
 *    would choose the same name on their own (coverage), the nearest topic-level name and its
 *    own nearest broad name (parent-child consistency), and for the multilingual cluster each
 *    language on its own.
 * 2. **Map configurations.** The conversation map and the section map in configurations A, B and
 *    C, built by `buildAtlas` on the same index: every theme's production name, the clusters of
 *    its conversations, and what the candidate rule would call it.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importText } from "../../../../tests/helpers/import";
import { migrateTestDatabase } from "../../../../tests/helpers/migrate";
import { conversationWithTexts } from "../../../../tests/helpers/semantic-index";
import { BASE_TIME, exportText } from "../../../../tests/helpers/synthetic-export";
import { testEnv } from "../../../../tests/helpers/test-db";
import { createPrismaClient, type DbClient } from "../../db/client";
import { chunkVector, correctedVectors, type CorrectedVectors } from "../conversation-vectors";
import { Embedder } from "../embedder";
import { CODE_INDEX_CONFIG } from "../index/config";
import { runIndexer } from "../index/indexer";
import { resolveModelDir } from "../model-files";
import { currentVectors, type VectorCache } from "../search/vector-cache";
import { buildAtlas, conversationLangs, dropAtlasCache, type Atlas } from "./atlas";
import { CANDIDATES, conceptVectors, nameThemes, type ConceptVector } from "./concept-names";
import { createNamer, displayName, typicalTitles } from "./naming";
import type { SectionConfig } from "./section-config";

/**
 * A candidate rule, for evaluation only (not in production): each theme takes its nearest broad
 * name in consistently centred space, duplicates allowed, with its nearest topic-level name as a
 * qualifier; below a confidence floor it takes the production fallback (title words, then a
 * title) instead of a forced vocabulary name. The floor is exploratory, read off the fixed
 * clusters of this run, not a validated threshold.
 */
const FLOOR = { similarity: 0.2, margin: 0.05 } as const;

const RUN = process.env.THREADATLAS_NAMING_AUDIT === "1";
const root = process.cwd();
type Fixture = { id: string; cluster: string; lang: string; title: string; messages: string[] };
type Fixtures = { clusters: Record<string, { probe: string; accepted: string[] }>; conversations: Fixture[] };
const fixtures = JSON.parse(fs.readFileSync(path.join(root, "docs/spikes/d4.1d-naming/fixtures.json"), "utf8")) as Fixtures;
const CLUSTERS = Object.keys(fixtures.clusters);

const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;
const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
};
const cosine = (a: ArrayLike<number>, b: ArrayLike<number>) => dot(a, b) / (Math.sqrt(dot(a, a) * dot(b, b)) || 1);
const sumOf = (vs: readonly Float64Array[]) => {
  const s = new Float64Array(vs[0]!.length);
  for (const v of vs) for (let d = 0; d < s.length; d++) s[d]! += v[d]!;
  return s;
};
/** Names by similarity to a vector, best first. */
const ranked = (v: ArrayLike<number>, names: readonly ConceptVector[]) => names.map((c) => ({ name: c.name, s: cosine(c.vector, v) })).sort((a, b) => b.s - a.s);
/** The vocabulary with every vector minus the mean of its level (consistent centring of the names). */
function centredVocabulary(vocab: readonly ConceptVector[]): ConceptVector[] {
  const out: ConceptVector[] = [];
  for (const broad of [true, false]) {
    const level = vocab.filter((c) => c.broad === broad);
    const mean = sumOf(level.map((c) => Float64Array.from(c.vector))).map((x) => x / level.length);
    for (const c of level) out.push({ ...c, vector: Float32Array.from(c.vector, (x, d) => x - mean[d]!) });
  }
  return out;
}

let dir: string;
let db: DbClient;
let cache: VectorCache;
let cv: CorrectedVectors;
const report: Record<string, unknown> = {};

/** Everything both parts share, computed once after indexing. */
type Context = {
  vocab: ConceptVector[];
  centredVocab: ConceptVector[];
  /** Per conversation (cv order): its fixture, its raw used-chunk sum and used-chunk count. */
  fx: Fixture[];
  raw: Float64Array[];
  used: number[];
  rowIndex: Map<string, number>;
  chunkMean: Float64Array;
  namer: ReturnType<typeof createNamer>;
};
let ctx: Context;

beforeAll(async () => {
  if (!RUN) return;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "threadatlas-naming-"));
  const file = path.join(dir, "naming.db");
  migrateTestDatabase(file);
  const env = testEnv(file);
  db = createPrismaClient({ env, root });
  const list = fixtures.conversations.map((c, i) => ({ ...conversationWithTexts(c.id, c.messages, BASE_TIME + i * 60), title: c.title }));
  expect((await importText(exportText(list), { writer: { db, dbPath: file } })).complete).toBe(true);
  const reader = createPrismaClient({ env, root });
  const r = await runIndexer({ writer: { db, dbPath: file }, reader, openEmbedder: () => Embedder.start({ modelDir: resolveModelDir({ env: process.env, root }) }) });
  await reader.$disconnect();
  expect(r.status).toBe("finished");
  const v = await currentVectors(db, { embeddingVersion: CODE_INDEX_CONFIG.embeddingVersion, chunkerVersion: CODE_INDEX_CONFIG.chunkerVersion });
  if (!v.ok) throw new Error("no vectors");
  cache = v.cache;
  cv = await correctedVectors(db, cache);

  const vocab = conceptVectors();
  if (!vocab) throw new Error("the vocabulary's vectors don't match the model");
  const rows = await db.conversation.findMany({ select: { id: true, sourceId: true, title: true } });
  const byRow = new Map(rows.map((r) => [r.id, r]));
  const fixtureOf = new Map(fixtures.conversations.map((f) => [f.id, f]));
  const fx = cv.ids.map((id) => fixtureOf.get(byRow.get(id)!.sourceId)!);
  const raw = cv.ids.map((_, i) => {
    const sum = new Float64Array(cache.dims);
    for (const c of cv.chunks[i]!)
      if (c.used) {
        const x = chunkVector(cache, c.index);
        for (let d = 0; d < cache.dims; d++) sum[d]! += x[d]!;
      }
    return sum;
  });
  const used = cv.chunks.map((cs) => cs.filter((c) => c.used).length);
  const chunkMean = sumOf(raw).map((x) => x / used.reduce((a, b) => a + b, 0));
  const langs = conversationLangs(cv);
  // As the atlas names a theme without a vocabulary name: titles only (`text: ""`).
  const namer = createNamer(cv.ids.map((id, i) => ({ title: byRow.get(id)!.title, text: "", lang: langs[i] })));
  ctx = { vocab, centredVocab: centredVocabulary(vocab), fx, raw, used, rowIndex: new Map(cv.ids.map((id, i) => [id, i])), chunkMean, namer };
}, 600_000);

afterAll(async () => {
  if (!RUN) return;
  const out = process.env.THREADATLAS_NAMING_REPORT;
  if (out) {
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, "naming.json"), `${JSON.stringify(report, null, 2)}\n`);
  }
  await db.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

/** A group's raw chunk sum, and its mean chunk centred with the archive's mean chunk. */
function groupVectors(members: readonly number[]): { raw: Float64Array; centred: Float64Array } {
  const raw = sumOf(members.map((i) => ctx.raw[i]!));
  const n = members.reduce((a, i) => a + ctx.used[i]!, 0);
  return { raw, centred: raw.map((x, d) => x / n - ctx.chunkMean[d]!) };
}

/** The candidate rule for one group (see `FLOOR`). */
function candidate(members: readonly number[], titles: readonly (string | null)[]) {
  const { centred } = groupVectors(members);
  const broad = ranked(centred, ctx.centredVocab.filter((c) => c.broad));
  const specific = ranked(centred, ctx.centredVocab.filter((c) => !c.broad))[0]!;
  const margin = broad[0]!.s - broad[1]!.s;
  const confident = broad[0]!.s >= FLOOR.similarity && margin >= FLOOR.margin;
  const fallback = displayName(ctx.namer.name(members).words, typicalTitles(titles, 1));
  return { broad: broad[0]!.name, qualifier: specific.name, similarity: round(broad[0]!.s), margin: round(margin), confident, name: confident ? `${broad[0]!.name}: ${specific.name}` : fallback, vocabulary: confident ? broad[0]!.name : null };
}

describe.skipIf(!RUN)("naming audit (D4.1d)", { timeout: 600_000 }, () => {
  it("names fixed clusters: production rule and diagnostic variants", () => {
    const { vocab, centredVocab, fx, raw } = ctx;
    const broad = vocab.filter((c) => c.broad);
    const specific = vocab.filter((c) => !c.broad);
    const centredBroad = centredVocab.filter((c) => c.broad);
    const members = CLUSTERS.map((k) => fx.flatMap((f, i) => (f.cluster === k ? [i] : [])));
    const groups = members.map(groupVectors);
    const corrected = members.map((m) => sumOf(m.map((i) => cv.vectors[i]!)));
    const candidates = members.map((m) => candidate(m, m.map((i) => fx[i]!.title)));

    const production = nameThemes(
      groups.map((g) => g.raw),
      vocab,
    );
    const variants: Record<string, (string | null)[]> = {
      production,
      nearest: groups.map((g) => ranked(g.raw, broad)[0]!.name),
      centred: nameThemes(
        groups.map((g) => g.centred),
        centredVocab,
      ),
      corrected: nameThemes(corrected, centredVocab),
      candidate: candidates.map((c) => c.vocabulary),
    };
    const perCluster = CLUSTERS.map((k, ci) => {
      const order = ranked(groups[ci]!.raw, broad);
      const name = production[ci] ?? null;
      const rank = name === null ? null : order.findIndex((o) => o.name === name) + 1;
      const own = members[ci]!.map((i) => ranked(raw[i]!, broad)[0]!.name);
      const plurality = [...new Set(own)].map((n) => ({ name: n, share: own.filter((x) => x === n).length / own.length })).sort((a, b) => b.share - a.share)[0]!;
      const topSpecific = ranked(groups[ci]!.raw, specific)[0]!;
      const accepted = fixtures.clusters[k]!.accepted;
      const ok = (n: string | null) => (accepted.length === 0 ? n === null : n !== null && accepted.includes(n));
      return {
        cluster: k,
        probe: fixtures.clusters[k]!.probe,
        accepted,
        names: Object.fromEntries(Object.entries(variants).map(([v, names]) => [v, { name: names[ci] ?? null, fits: ok(names[ci] ?? null) }])),
        production: {
          rank,
          similarity: rank === null ? null : round(order[rank - 1]!.s),
          best: { name: order[0]!.name, similarity: round(order[0]!.s) },
          second: { name: order[1]!.name, similarity: round(order[1]!.s) },
          spread: round(order[0]!.s - order.at(-1)!.s),
          withinCandidates: rank !== null && rank <= CANDIDATES,
        },
        centredTop3: ranked(groups[ci]!.centred, centredBroad)
          .slice(0, 3)
          .map((o) => ({ name: o.name, similarity: round(o.s) })),
        coverage: { sameAsTheme: round(own.filter((n) => n === name).length / own.length, 2), plurality: { name: plurality.name, share: round(plurality.share, 2) } },
        parentChild: { topic: topSpecific.name, parentOfTopic: ranked(specific.find((c) => c.name === topSpecific.name)!.vector, broad)[0]!.name },
        candidate: candidates[ci],
      };
    });
    // The multilingual cluster, language by language (fixed memberships again).
    const bread = CLUSTERS.indexOf("bread");
    const byLang = ["en", "no", "ru"].map((lang) => {
      const m = members[bread]!.filter((i) => fx[i]!.lang === lang);
      const g = groupVectors(m);
      const top = (v: ArrayLike<number>, names: readonly ConceptVector[]) =>
        ranked(v, names)
          .slice(0, 2)
          .map((o) => `${o.name} (${round(o.s)})`);
      return { lang, raw: top(g.raw, broad), centred: top(g.centred, centredBroad), corrected: top(sumOf(m.map((i) => cv.vectors[i]!)), centredBroad) };
    });
    report.fixed = {
      clusters: perCluster,
      multilingual: byLang,
      fits: Object.fromEntries(Object.keys(variants).map((v) => [v, perCluster.filter((c) => (c.names as Record<string, { fits: boolean }>)[v]!.fits).length])),
    };
    expect(perCluster).toHaveLength(CLUSTERS.length);
  });

  it("names the themes of every map configuration on the same index", async () => {
    const describeAtlas = (a: Atlas) =>
      a.themes.map((t) => {
        // One section per conversation in this set, so a theme's sections are its conversations' chunks.
        const ms = t.typical.map((c) => ctx.rowIndex.get(c.id)!);
        const ks = ms.map((i) => ctx.fx[i]!.cluster);
        const counts = [...new Set(ks)].map((k) => ({ k, n: ks.filter((x) => x === k).length })).sort((x, y) => y.n - x.n);
        const majority = counts[0]!;
        const accepted = fixtures.clusters[majority.k]!.accepted;
        const c = candidate(
          ms,
          t.typical.map((x) => x.title),
        );
        return {
          name: t.name,
          nameSource: t.nameSource,
          size: ks.length,
          clusters: Object.fromEntries(counts.map((x) => [x.k, x.n])),
          majority: majority.k,
          purity: round(majority.n / ks.length, 2),
          fits: t.nameSource === "vocabulary" && accepted.includes(t.name),
          candidate: { name: c.name, confident: c.confident, fits: c.vocabulary === null ? accepted.length === 0 : accepted.includes(c.vocabulary) },
        };
      });
    const maps: Record<string, unknown> = {};
    dropAtlasCache();
    maps.conversations = describeAtlas(await buildAtlas(db, { method: "topics" }));
    for (const config of ["baseline", "adaptive", "adaptive-votes"] as SectionConfig[]) maps[`sections-${config}`] = describeAtlas(await buildAtlas(db, { method: "sections", config, experiments: true }));
    report.maps = maps;
    expect(Object.keys(maps)).toHaveLength(4);
  });
});
