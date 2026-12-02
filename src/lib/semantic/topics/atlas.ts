/**
 * The atlas: the map's data, themes → topics → conversations. Server-only.
 *
 * One structure feeds both the map and the outline, so they can never disagree.
 *
 * - **`method: "sections"` (the map page's default since D4.1e, ADR 0003):** the conversation
 *   map's tree and cuts over the topical sections of conversations (`section-atlas.ts`), in the
 *   production configuration C (adaptive themes, chunk-vote secondaries; `section-config.ts`);
 *   a conversation can be associated with several themes. Above the provisional size safeguard,
 *   or when its tree can't be computed, it shows the `topics` map instead, with
 *   `requested: "sections"` and `fallback` saying why, never silently.
 * - **`method: "topics"` (whole conversations, the user's alternative; `buildAtlas`'s default):**
 *   language-corrected conversation vectors (`../conversation-vectors.ts`) in one
 *   average-linkage tree, cut twice (`themes.ts`).
 *   - **Topics** are named by their two most typical titles.
 *   - Chosen in spike v3 (`docs/spikes/mindmap/v3/`).
 * - **Theme names, both maps.** Every theme carries two names from the same preparation, and the
 *   page shows one (`withNaming`); groups never depend on them:
 *   - the improved label (`theme-labels.ts`, `AtlasTheme.improved`, D4.1d.1), shown in
 *     production (D4.1e);
 *   - the original name (`name`): the vocabulary (`concept-names.ts`), each name used once, else
 *     title words (`naming.ts`), then the most typical title; shown only for evaluation, with
 *     map experiments.
 * - **`method: "kmeans"`:** the earlier k-means map (`topics.ts`), kept as a baseline for
 *   comparison. Its groups are themes without topics, with their original names only.
 *
 * **Off the server's main thread (phase 2; D4.1c.1).** The whole preparation (reading the index
 * and the conversations, the corrected vectors, segmentation, the tree, associations, naming:
 * `prepareAtlas`) runs in a worker thread with its own read-only connection (`atlas-host.ts`,
 * `atlas-worker.ts`). The main thread reads only the conversation list and the index's state, to
 * find the cached atlas; nothing large crosses between threads except the finished atlas.
 * Concurrent requests share one preparation, one method prepares at a time, and `warmAtlas`
 * starts it when an indexing run ends.
 *
 * **Cache.** The result is kept in memory, one per method, under a key made of:
 * - the index's state (epoch, change counter, dimensions), which changes with every index
 *   commit, invalidation, delete-all and rebuild;
 * - `ATLAS_VERSION` and `CONCEPTS_VERSION`, the grouping and naming configuration;
 * - for sections, `SEGMENTER_VERSION`, the segmentation settings, the size safeguard, and the
 *   configuration with its frozen parameters (D4.1d);
 * - except for k-means, the improved labels' rule version and thresholds (D4.1d.1);
 * - a fingerprint of every conversation's id, title and update time, read on each request.
 *
 * Invalidation is archive-wide: sections depend on every conversation (language means, chunk
 * selection), so any change to the index rebuilds the whole atlas, never one conversation's part.
 *
 * So a stale atlas is never shown: re-importing a changed title changes the key, and so does
 * indexing. A preparation is cached under the state it read, and not at all if that state
 * changed while it read (`Prepared.stale`). Nothing is stored in the database. Message text is read only to detect languages
 * (`conversation-vectors.ts`), never logged or kept. Ids of themes and topics come from their
 * most typical conversation, so they stay the same while a group keeps its centre (URL state).
 */
import type { DbClient } from "../../db/client";
import { chunkVector, correctedVectors, type CorrectedVectors } from "../conversation-vectors.ts";
import { CODE_INDEX_CONFIG } from "../index/config.ts";
import { SECTION_DEFAULTS } from "../sections/segment.ts";
import { currentVectors, type VectorCache } from "../search/vector-cache.ts";
import { conceptVectors, nameThemes } from "./concept-names.ts";
import { CONCEPTS_VERSION } from "./concepts.ts";
import type { Lang } from "./lang.ts";
import { createNamer, displayName, typicalTitles } from "./naming.ts";
import { readIndexRow } from "../index/store.ts";
import { ADAPTIVE, BUDGET } from "../sections/cuts.ts";
import type { SectionCut, SectionTrees } from "../sections/tree.ts";
import { CHUNK_VOTE_SHARE, MIN_VOTES } from "../sections/votes.ts";
import { lastPreparation, prepareInWorker } from "./atlas-host.ts";
import { computeHierarchy, computeSectionTrees, TreeUnavailableError } from "./hierarchy-host.ts";
import { hash, stableIds } from "./ids.ts";
import { SECTION_LIMIT, sectionsAtlas, SEGMENTER_VERSION, type AtlasSections } from "./section-atlas.ts";
import { mapExperimentsEnabled, PRODUCTION_SECTION_CONFIG, SECTION_CONFIG_PARTS, SECTION_CONFIGS, type SectionConfig } from "./section-config.ts";
import { chunkSpace, distinguishLabels, LABEL_RULE, LABEL_RULE_VERSION, labelThemes, labelVocabulary, type ContentName, type ThemeLabel } from "./theme-labels.ts";
import { THEME_CUT, type Hierarchy } from "./themes.ts";
import { TOPIC_CUT } from "./hierarchy.ts";
import { buildTopicGroups, byRecency, type TopicConversation } from "./topics.ts";

/** Bump with any change to grouping or naming that isn't in `CONCEPTS_VERSION`. */
export const ATLAS_VERSION = 1;

export type AtlasMethod = "topics" | "kmeans" | "sections";

/**
 * Why the atlas shows another method than the one requested: over the size safeguard, or the
 * section tree could not be computed (`TreeUnavailableError`; tried again after
 * `FAILURE_COOLDOWN_MS`).
 */
export type AtlasFallback = { reason: "too-many-sections"; sections: number; limit: number } | { reason: "section-map-failed" };

/** A failed computation is not retried for the same state within this time (D4.1c). */
export const FAILURE_COOLDOWN_MS = 5 * 60_000;

export type AtlasTopic = {
  id: string;
  /** Up to two distinct titles of its most typical conversations. */
  titles: string[];
  /** Most recently updated first. */
  conversations: TopicConversation[];
};

export type AtlasTheme = {
  id: string;
  name: string;
  /** Where the name comes from: the vocabulary, the theme's title words, or one title. */
  nameSource: "vocabulary" | "words" | "title";
  /** Every conversation of the theme, most typical first. */
  typical: TopicConversation[];
  /** Largest first. Empty for the k-means baseline. */
  topics: AtlasTopic[];
  /** In the theme but in no topic; most recently updated first. */
  loose: TopicConversation[];
  /** Method "sections": conversations with a kept secondary association here, strongest first. */
  secondary?: TopicConversation[];
  /**
   * The improved rule's label (D4.1d.1, `theme-labels.ts`), prepared for both maps (not k-means);
   * the page shows it instead of `name` (production, D4.1e), unless the original names are
   * chosen for evaluation.
   */
  improved?: ThemeLabel;
};

export type Atlas = {
  method: AtlasMethod;
  total: number;
  /** False when there is no usable semantic index: everything is "not grouped yet". */
  indexed: boolean;
  /** Distances the tree was cut at (method "topics"); null otherwise or when nothing was grouped. */
  cuts: { topic: number; theme: number } | null;
  /** Largest first. */
  themes: AtlasTheme[];
  /** Indexed, but close to no other conversation. Most recently updated first. */
  other: TopicConversation[];
  /** Not indexed yet. Most recently updated first. */
  ungrouped: TopicConversation[];
  /** Set when "sections" was requested: what was asked for (`method` is what is shown). */
  requested?: AtlasMethod;
  /** Set when the requested method could not be used and `method` was shown instead. */
  fallback?: AtlasFallback;
  /** Method "sections": every section and each conversation's kept associations. */
  sections?: AtlasSections;
};

type Row = TopicConversation & { source: string; sourceId: string };
/** What to prepare: a method and, for the section map, its configuration (D4.1d; `baseline` otherwise). */
export type AtlasRequest = { method: AtlasMethod; config: SectionConfig };
/** One cache entry per method, and per configuration of the section map. */
const slotOf = (r: AtlasRequest) => (r.method === "sections" && r.config !== "baseline" ? `sections:${r.config}` : r.method);
/** A computed atlas, or a failure; `until`: when to compute again for the same key (failures only). */
type Cached = ({ key: string; atlas: Atlas; until?: number } | { key: string; error: unknown; until: number }) & { request: AtlasRequest };
const holder = globalThis as unknown as {
  __threadatlasAtlas?: Map<string, Cached>;
  __threadatlasAtlasPending?: Map<string, Promise<Atlas>>;
  /** The preparation running for each method (at most one). */
  __threadatlasAtlasRunning?: Map<AtlasMethod, Promise<Prepared>>;
};

/** Drops the cached atlases (tests; never needed for correctness). */
export function dropAtlasCache(): void {
  holder.__threadatlasAtlas = new Map();
  holder.__threadatlasAtlasPending = new Map();
  holder.__threadatlasAtlasRunning = new Map();
}

/** The fingerprint of what the atlas shows besides the index: ids, titles and update times. */
export function rowsFingerprint(rows: readonly TopicConversation[]): string {
  return hash(rows.map((r) => `${r.id}\u0000${r.title ?? "\u0001"}\u0000${r.updatedAtSec ?? ""}`).join("\u0002"));
}

/** Main language of each conversation (by chunk), for naming words (and the D0 diagnostics). */
export function conversationLangs(cv: CorrectedVectors): Lang[] {
  return cv.chunks.map((cs) => {
    const count = new Map<Lang, number>();
    for (const c of cs) count.set(cv.chunkLang[c.index]!, (count.get(cv.chunkLang[c.index]!) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "other";
  });
}

/** The mean of the chunks that make each group's conversations (the model's own space). */
function groupCentroid(cache: VectorCache, cv: CorrectedVectors, members: readonly number[]): Float64Array {
  const sum = new Float64Array(cache.dims);
  for (const i of members)
    for (const c of cv.chunks[i]!) {
      if (!c.used) continue;
      const v = chunkVector(cache, c.index);
      for (let d = 0; d < cache.dims; d++) sum[d]! += v[d]!;
    }
  return sum;
}

async function topicsAtlas(rows: readonly TopicConversation[], cache: VectorCache, cv: CorrectedVectors, trees: Trees, labels: boolean): Promise<Pick<Atlas, "cuts" | "themes" | "other">> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const conv = (i: number) => byId.get(cv.ids[i]!);
  const present = (is: readonly number[]) => is.map(conv).filter((c): c is TopicConversation => c !== undefined);
  const h = await trees.hierarchy(cv.centred); // O(n²): inline in the atlas's worker, or in the tree's worker
  const vocabulary = nameThemes(
    h.themes.map((t) => groupCentroid(cache, cv, t.members)),
    conceptVectors(),
  );
  const langs = conversationLangs(cv);
  let namer: ReturnType<typeof createNamer> | null = null;
  const contentOf = (members: readonly number[]): ContentName => {
    namer ??= createNamer(cv.ids.map((id, i) => ({ title: byId.get(id)?.title ?? null, text: "", lang: langs[i] })));
    return { words: namer.name(members).words, title: typicalTitles(present(members).map((c) => c.title), 1)[0] ?? null };
  };
  // D4.1d.1 (production names since D4.1e): the improved labels, from the same conversations' chunks.
  const improved = labels
    ? labelThemes(
        h.themes.map((t) => t.members),
        chunkSpace(
          cache.dims,
          cv.ids.length,
          (i) => cv.chunks[i]!.filter((c) => c.used).map((c) => c.index),
          (c) => chunkVector(cache, c),
        ),
        labelVocabulary(),
        (ti) => contentOf(h.themes[ti]!.members),
      )
    : null;
  const themeIds = stableIds("th-", h.themes.map((t) => cv.ids[t.members[0]!]!));
  const themes: AtlasTheme[] = h.themes.map((t, ti) => {
    const typical = present(t.members);
    let name = vocabulary[ti] ?? null;
    let nameSource: AtlasTheme["nameSource"] = "vocabulary";
    if (name === null) {
      const { words, title } = contentOf(t.members);
      name = displayName(words, title ? [title] : []);
      nameSource = words.length > 0 ? "words" : "title";
    }
    const topicIds = stableIds(`${themeIds[ti]}.tp-`, t.topics.map((m) => cv.ids[m[0]!]!));
    return {
      id: themeIds[ti]!,
      name,
      nameSource,
      typical,
      topics: t.topics.map((m, k) => {
        const members = present(m);
        return { id: topicIds[k]!, titles: typicalTitles(members.map((c) => c.title), 2), conversations: [...members].sort(byRecency) };
      }),
      loose: present(t.loose).sort(byRecency),
      ...(improved ? { improved: improved[ti]! } : {}),
    };
  });
  const listed = themes.flatMap((t, ti) => (t.typical.length > 0 ? [ti] : []));
  if (improved) {
    const distinct = distinguishLabels(
      listed.map((ti) => improved[ti]!),
      (k) => contentOf(h.themes[listed[k]!]!.members),
    );
    listed.forEach((ti, k) => (themes[ti]!.improved = distinct[k]!));
  }
  return {
    cuts: h.topicCut !== null && h.themeCut !== null ? { topic: h.topicCut, theme: h.themeCut } : null,
    themes: listed.map((ti) => themes[ti]!),
    other: present(h.other).sort(byRecency),
  };
}

function kmeansAtlas(rows: readonly TopicConversation[], cache: VectorCache): Pick<Atlas, "cuts" | "themes" | "other"> {
  const groups = buildTopicGroups(rows, cache);
  const ids = stableIds("km-", groups.map((g) => g.typicalId));
  return {
    cuts: null,
    themes: groups.map((g, i) => ({
      id: ids[i]!,
      name: g.label,
      nameSource: g.words.length > 0 ? "words" : "title",
      typical: g.typical,
      topics: [],
      loose: [...g.typical].sort(byRecency),
    })),
    other: [],
  };
}

/** The trees a preparation uses: inline inside the atlas's worker, their own worker threads otherwise. */
export type Trees = { hierarchy: (centred: readonly Float64Array[]) => Promise<Hierarchy>; sectionTrees: (centred: readonly Float64Array[], cuts: readonly SectionCut[]) => Promise<SectionTrees> };
const TREE_WORKERS: Trees = { hierarchy: (c) => computeHierarchy(c), sectionTrees: (c, cuts) => computeSectionTrees(c, cuts) };

/**
 * What one preparation computed and for which state (`key`). `stale`: the index or the
 * conversations changed while it was reading, so it is not cached as current (D4.1c.1).
 * `variants`: the section map's other configurations prepared with it (D4.1d), each with its key.
 */
export type Prepared = { atlas: Atlas; key: string; stale: boolean; variants?: { config: SectionConfig; atlas: Atlas; key: string }[] };

/** Ordered by the ChatGPT id (stable across imports of the same export), so the groups are too. */
function readRows(db: DbClient): Promise<Row[]> {
  return db.conversation.findMany({ select: { id: true, title: true, updatedAtSec: true, source: true, sourceId: true }, orderBy: [{ source: "asc" }, { sourceId: "asc" }] });
}

/** The index's state, as the vector cache keys it: changes with every commit, invalidation, delete-all and rebuild. */
async function indexState(db: DbClient): Promise<string> {
  const { row } = await readIndexRow(db);
  return row ? `${row.epoch}:${row.changeCounter}:${row.dimensions}` : "none";
}

/** The settings a configuration of the section map depends on (D4.1d): its frozen parameters. */
function configPart(config: SectionConfig): unknown[] {
  const parts = SECTION_CONFIG_PARTS[config];
  return [config, ...(parts.cut === "adaptive" ? [ADAPTIVE.minShare, ADAPTIVE.shed, BUDGET.maxThemes, BUDGET.from, BUDGET.ceiling] : []), ...(parts.votes ? [CHUNK_VOTE_SHARE, MIN_VOTES] : [])];
}

/** With the improved labels (D4.1d.1): their rule and thresholds, which the atlas then carries. */
const labelPart = (labels: boolean): unknown[] => (labels ? ["labels", LABEL_RULE_VERSION, JSON.stringify(LABEL_RULE)] : []);

function atlasKey(request: AtlasRequest, state: string, rows: readonly TopicConversation[], sectionLimit: number | undefined, labels: boolean): string {
  const sectionPart = request.method === "sections" ? [SEGMENTER_VERSION, JSON.stringify(SECTION_DEFAULTS), sectionLimit ?? SECTION_LIMIT, ...configPart(request.config)] : [];
  return [state, ATLAS_VERSION, CONCEPTS_VERSION, TOPIC_CUT.min, TOPIC_CUT.max, THEME_CUT.maxThemes, ...sectionPart, ...labelPart(labels), rowsFingerprint(rows)].join("|");
}

const plain = (r: Row): TopicConversation => ({ id: r.id, title: r.title, updatedAtSec: r.updatedAtSec });
const emptyBase = (method: AtlasMethod, total: number) => ({ method, total, cuts: null, themes: [], other: [], ...(method === "sections" ? { requested: method } : {}) });

/**
 * The atlas of the given rows from the current index. `vectorsKey`: the state of the vectors it read.
 * For the section map, `configs` lists the configurations to assemble from one segmentation and
 * one tree (the first is `atlas`; the others are `variants`).
 */
async function computeAtlas(db: DbClient, rows: readonly Row[], method: AtlasMethod, opts: { sectionLimit?: number; trees: Trees; configs: readonly SectionConfig[]; labels: boolean }): Promise<{ atlas: Atlas; variants: Map<SectionConfig, Atlas>; vectorsKey: string | null }> {
  const base = emptyBase(method, rows.length);
  const variants = new Map<SectionConfig, Atlas>();
  const same = (atlas: Atlas) => {
    if (method === "sections") for (const c of opts.configs.slice(1)) variants.set(c, atlas);
    return atlas;
  };
  if (rows.length === 0) return { atlas: same({ ...base, indexed: false, ungrouped: [] }), variants, vectorsKey: null };
  const v = await currentVectors(db, { embeddingVersion: CODE_INDEX_CONFIG.embeddingVersion, chunkerVersion: CODE_INDEX_CONFIG.chunkerVersion });
  if (!v.ok) return { atlas: same({ ...base, indexed: false, ungrouped: rows.map(plain).sort(byRecency) }), variants, vectorsKey: null };
  const inIndex = new Set(v.cache.conversationIds);
  const conversations = rows.map(plain);
  const ungrouped = conversations.filter((c) => !inIndex.has(c.id)).sort(byRecency);
  let atlas: Atlas | undefined;
  if (method === "kmeans") atlas = { method, total: rows.length, indexed: true, ...kmeansAtlas(conversations, v.cache), ungrouped };
  else {
    const cv = await correctedVectors(db, v.cache);
    let fallback: AtlasFallback | null = null;
    if (method === "sections") {
      try {
        const sections = await sectionsAtlas(db, conversations, v.cache, cv, () => conversationLangs(cv), { limit: opts.sectionLimit, trees: opts.trees.sectionTrees, configs: opts.configs, labels: opts.labels });
        if (sections.ok) {
          const of = (g: NonNullable<(typeof sections.variants)[SectionConfig]>): Atlas => ({ method, requested: method, total: rows.length, indexed: true, ...g, ungrouped });
          atlas = of(sections.grouped);
          for (const c of opts.configs.slice(1)) variants.set(c, of(sections.variants[c]!));
        } else fallback = { reason: sections.reason, sections: sections.sections, limit: sections.limit };
      } catch (e) {
        if (!(e instanceof TreeUnavailableError)) throw e;
        fallback = { reason: "section-map-failed" };
      }
    }
    // The conversation map; when the section map was refused or failed, say so (`requested`, `fallback`).
    atlas ??= same({ method: "topics", total: rows.length, indexed: true, ...(await topicsAtlas(conversations, v.cache, cv, opts.trees, opts.labels)), ungrouped, ...(fallback ? { requested: method, fallback } : {}) });
  }
  return { atlas, variants, vectorsKey: v.cache.key };
}

/**
 * The whole preparation on one connection: conversations, index state, vectors, grouping and
 * naming. Runs in the atlas's worker thread (`atlas-worker.ts`, read-only connection, trees
 * inline), or on the server thread when that worker can't start and the index is small.
 *
 * The index state and the conversations are read before and after: if either changed in
 * between (an import or an indexing commit), the result mixes states and is marked `stale`.
 */
export async function prepareAtlas(
  db: DbClient,
  opts: {
    method: AtlasMethod;
    sectionLimit?: number;
    trees: Trees;
    /** Section map: configurations to prepare, the requested one first (default: the baseline). */ configs?: readonly SectionConfig[];
    /** Also label every theme by the improved rule (`AtlasTheme.improved`, D4.1d.1); `buildAtlas` always does, except for k-means. */ labels?: boolean;
  },
): Promise<Prepared> {
  const configs: readonly SectionConfig[] = opts.method === "sections" && opts.configs && opts.configs.length > 0 ? opts.configs : ["baseline"];
  const labels = opts.method !== "kmeans" && opts.labels === true;
  const rows = await readRows(db);
  const state = await indexState(db);
  const keyOf = (config: SectionConfig) => atlasKey({ method: opts.method, config }, state, rows, opts.sectionLimit, labels);
  const { atlas, variants, vectorsKey } = await computeAtlas(db, rows, opts.method, { ...opts, configs, labels });
  const stale = (vectorsKey !== null && vectorsKey !== state) || (await indexState(db)) !== state || rowsFingerprint(await readRows(db)) !== rowsFingerprint(rows);
  return { atlas, key: keyOf(configs[0]!), stale, ...(variants.size > 0 ? { variants: [...variants].map(([config, a]) => ({ config, atlas: a, key: keyOf(config) })) } : {}) };
}

/**
 * Most indexed chunks prepared on the server thread when the atlas's worker can't start
 * (reading, vectors and segmentation: about 1 s at 5,000 chunks; the trees keep their own
 * inline limit, `INLINE_LIMIT`). Above it the map reports a failure instead (D4.1c.1).
 */
export const INLINE_CHUNK_LIMIT = 5000;

/** The database file a client reads, from SQLite itself (so the worker opens the same one), or null in memory. */
async function databaseFile(db: DbClient): Promise<string | null> {
  const rows = await db.$queryRawUnsafe<{ name: string; file: string }[]>("PRAGMA database_list");
  const file = rows.find((r) => r.name === "main")?.file ?? "";
  return file === "" ? null : file;
}

/** One preparation: in the atlas's worker; inline only if it can't start and the index is small. */
async function prepare(db: DbClient, method: AtlasMethod, configs: readonly SectionConfig[], labels: boolean, sectionLimit: number | undefined, inlineChunkLimit = INLINE_CHUNK_LIMIT): Promise<Prepared> {
  const dbPath = await databaseFile(db);
  try {
    const outcome = dbPath ? await prepareInWorker({ dbPath, method, sectionLimit, configs: [...configs], labels }) : ({ ok: false, couldNotLoad: true } as const);
    if (outcome.ok) {
      lastPreparation.mode = "worker";
      return outcome.value;
    }
  } catch (e) {
    lastPreparation.mode = "failed";
    throw e;
  }
  const rows = await db.$queryRawUnsafe<{ n: number | bigint }[]>(`SELECT COUNT(*) AS n FROM "EmbeddingChunk"`);
  if (Number(rows[0]?.n ?? 0) > inlineChunkLimit) {
    lastPreparation.mode = "failed";
    throw new TreeUnavailableError("worker-unavailable");
  }
  lastPreparation.mode = "inline";
  return prepareAtlas(db, { method, sectionLimit, trees: TREE_WORKERS, configs, labels });
}

/**
 * The atlas of all imported conversations (D4.1c.1). On the server thread this reads only the
 * conversation list and the index's state, to find the cached atlas for the current state;
 * everything else runs in the atlas's worker (`prepare`).
 *
 * - **One preparation per state:** concurrent requests (and the warm-up) share it.
 * - **One preparation per method at a time:** a request for a newer state waits for the running
 *   one (whose result may already be its own), so two large preparations of one method never
 *   hold memory at once.
 * - **Never published as current when outdated:** a result is cached under the state it read
 *   (`Prepared.key`), and not at all when that state changed while it read (`stale`); the
 *   request that started it still receives it.
 * - **Failures** (`TreeUnavailableError`) are remembered for `FAILURE_COOLDOWN_MS` per state; the
 *   section map then shows the conversation map with `fallback: "section-map-failed"`.
 * - **Production (D4.1e):** the section map is configuration C (`PRODUCTION_SECTION_CONFIG`), and
 *   both maps carry the improved labels (`labels`), which the page shows. Only C is prepared:
 *   `config` is ignored, and neither A nor B is computed.
 * - **Evaluation configurations (D4.1d):** with map experiments enabled (`experiments`, by
 *   default `THREADATLAS_MAP_EXPERIMENTS=1`), the section map's `config` is honoured, and one
 *   preparation assembles all three configurations from one segmentation and one tree, caching
 *   each under its own key, so switching between them during an evaluation computes nothing
 *   again. C's key is the same with and without experiments: it is the same atlas. All
 *   configurations are one method, so they never prepare at the same time.
 */
export async function buildAtlas(db: DbClient, opts: { method?: AtlasMethod; /** Section map, with map experiments only (D4.1d). */ config?: SectionConfig; /** Default: `mapExperimentsEnabled()`. */ experiments?: boolean; /** Tests: another size safeguard. */ sectionLimit?: number; /** Tests: another inline bound. */ inlineChunkLimit?: number } = {}): Promise<Atlas> {
  const method = opts.method ?? "topics";
  // Map experiments add only the section map's evaluation configurations (D4.1d). The original
  // names need nothing extra: every theme keeps them beside the improved label.
  const configured = method === "sections" && (opts.experiments ?? mapExperimentsEnabled());
  const labels = method !== "kmeans";
  const request: AtlasRequest = { method, config: method !== "sections" ? "baseline" : configured ? (opts.config ?? PRODUCTION_SECTION_CONFIG) : PRODUCTION_SECTION_CONFIG };
  const slot = slotOf(request);
  const rows = await readRows(db);
  if (rows.length === 0) return { ...emptyBase(method, 0), indexed: false, ungrouped: [] };
  const state = await indexState(db);
  if (state === "none") return { ...emptyBase(method, rows.length), indexed: false, ungrouped: rows.map(plain).sort(byRecency) };
  const key = atlasKey(request, state, rows, opts.sectionLimit, labels);
  holder.__threadatlasAtlas ??= new Map();
  holder.__threadatlasAtlasPending ??= new Map();
  holder.__threadatlasAtlasRunning ??= new Map();
  const cache = holder.__threadatlasAtlas;
  const running = holder.__threadatlasAtlasRunning;
  const current = (): Cached | null => {
    const c = cache.get(slot);
    return c?.key === key && (c.until === undefined || Date.now() < c.until) ? c : null;
  };
  const fromCache = (c: Cached): Atlas => {
    if ("error" in c) throw c.error;
    return c.atlas;
  };
  const hit = current();
  if (hit) return fromCache(hit);

  const pendingKey = `${slot}|${key}`;
  const pending = holder.__threadatlasAtlasPending.get(pendingKey);
  if (pending) return pending;
  const work = (async (): Promise<Atlas> => {
    try {
      // Wait while this method prepares (another state, or another configuration that may prepare this one too).
      for (let before = running.get(method); before; before = running.get(method)) {
        await before.catch(() => undefined);
        const now = current();
        if (now) return fromCache(now);
      }
      const configs = configured ? [request.config, ...SECTION_CONFIGS.filter((c) => c !== request.config)] : [request.config];
      const run = prepare(db, method, configs, labels, opts.sectionLimit, opts.inlineChunkLimit);
      running.set(method, run);
      let prepared: Prepared;
      try {
        prepared = await run;
      } finally {
        if (running.get(method) === run) running.delete(method);
      }
      const { atlas } = prepared;
      // After a failure the fallback is kept only for the cool-down; then the section map is tried again.
      const entry = (k: string, a: Atlas, r: AtlasRequest): Cached => ({ key: k, atlas: a, request: r, ...(a.fallback?.reason === "section-map-failed" ? { until: Date.now() + FAILURE_COOLDOWN_MS } : {}) });
      if (!prepared.stale) {
        cache.set(slot, entry(prepared.key, atlas, request));
        for (const v of prepared.variants ?? []) cache.set(slotOf({ method, config: v.config }), entry(v.key, v.atlas, { method, config: v.config }));
      }
      return atlas;
    } catch (error) {
      if (!(error instanceof TreeUnavailableError)) throw error;
      if (method === "sections") {
        // The section map couldn't be prepared: the conversation map, saying so, until the cool-down ends.
        const topics = await buildAtlas(db, { method: "topics" });
        const atlas: Atlas = { ...topics, requested: "sections", fallback: { reason: "section-map-failed" } };
        cache.set(slot, { key, atlas, request, until: Date.now() + FAILURE_COOLDOWN_MS });
        return atlas;
      }
      // Not retried on every request: remembered for the cool-down.
      cache.set(slot, { key, error, request, until: Date.now() + FAILURE_COOLDOWN_MS });
      throw error;
    }
  })();
  holder.__threadatlasAtlasPending.set(pendingKey, work);
  try {
    return await work;
  } finally {
    holder.__threadatlasAtlasPending.delete(pendingKey);
  }
}

/** The production section map if it is ready for the current state (`state`: the index's), or why not. */
export type CachedAtlas = { status: "ready"; atlas: Atlas; state: string } | { status: "preparing" } | { status: "absent" };

/**
 * The production section map (D4.1e) **only if it is already cached** for the current index state
 * and conversations, for views that must never start its preparation (the knowledge graph, G1).
 * Otherwise `preparing` (a section-map preparation is running) or `absent` (not prepared since the
 * last change or restart, or failed). Reads the conversation list and the index's state, as
 * `buildAtlas` does to find its cache entry; computes nothing.
 */
export async function cachedProductionAtlas(db: DbClient): Promise<CachedAtlas> {
  const request: AtlasRequest = { method: "sections", config: PRODUCTION_SECTION_CONFIG };
  const rows = await readRows(db);
  if (rows.length === 0) return { status: "absent" };
  const state = await indexState(db);
  if (state === "none") return { status: "absent" };
  const key = atlasKey(request, state, rows, undefined, true);
  const c = holder.__threadatlasAtlas?.get(slotOf(request));
  if (c && c.key === key && "atlas" in c && (c.until === undefined || Date.now() < c.until)) return { status: "ready", atlas: c.atlas, state };
  return holder.__threadatlasAtlasRunning?.get("sections") ? { status: "preparing" } : { status: "absent" };
}

/**
 * Computes the default atlas (the section map, D4.1e) in the background after an indexing run,
 * so the first visit to the map finds it ready, then any other method (and, with map
 * experiments, section-map configuration) already in use, one at a time (two trees never hold
 * memory at once). The conversation map is prepared only if it has been viewed. Never rejects; a
 * failure only means the map computes it on demand. Callers don't wait for it; the promise (and
 * `methods`) are for tests and benchmarks.
 */
export function warmAtlas(db: DbClient, opts: { methods?: AtlasMethod[] } = {}): Promise<void> {
  const first: AtlasRequest = { method: "sections", config: PRODUCTION_SECTION_CONFIG };
  const inUse = [...(holder.__threadatlasAtlas?.values() ?? [])].map((c) => c.request).filter((r) => slotOf(r) !== slotOf(first));
  const requests: AtlasRequest[] = opts.methods ? opts.methods.map((method) => ({ method, config: method === "sections" ? PRODUCTION_SECTION_CONFIG : "baseline" })) : [first, ...inUse];
  return (async () => {
    for (const r of requests) await buildAtlas(db, { method: r.method, config: r.config }).catch(() => undefined);
  })();
}
