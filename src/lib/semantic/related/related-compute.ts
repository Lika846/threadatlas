/**
 * Related conversations: the computation (see `related.ts` for the method). Server-only.
 *
 * Runs in the related-conversations worker thread (`related-worker.ts`, G1c.1), and on the
 * server thread only as the small-archive fallback (`related-host.ts`). So it imports only
 * modules Node can load directly in a worker (relative `.ts` imports, erasable syntax), and
 * returns plain data: a passage carries its conversation and message number, and the server
 * thread builds the link (`related.ts`), exactly as before.
 *
 * Per index state, archive-wide: the vector cache and the corrected vectors (`currentSnapshot`,
 * cached in the thread that computes them until the index changes), with the remembered
 * boilerplate checks (`hasNearCopies`, per chunk). Per conversation: its nearest conversations
 * and the evidence passages.
 */
import type { DbClient } from "../../db/client";
import { chunkVector, correctChunk, correctedVectors, hasNearCopies, type CorrectedVectors } from "../conversation-vectors.ts";
import { CODE_INDEX_CONFIG } from "../index/config.ts";
import { currentVectors, type VectorCache } from "../search/vector-cache.ts";
import { BOILERPLATE_CONVERSATIONS, BOILERPLATE_SIMILARITY, evidencePassage, nearestConversations, PASSAGE_CHARS, RELATED_FLOOR } from "./similarity.ts";

/** A passage as computed: its conversation and message number; the link is built from them. */
export type ComputedPassage = { conversationId: string; text: string; messageNumber: number };
export type ComputedRelated = {
  id: string;
  title: string | null;
  updatedAtSec: number | null;
  similarity: number;
  evidence: { focus: ComputedPassage; other: ComputedPassage } | null;
};
/** One conversation's related conversations in one index state; `no-index` is decided per request. */
export type ComputedResult = { status: "ok"; related: ComputedRelated[] } | { status: "not-indexed" };

const VISIBLE = (a: string) => `${a}."pathIndex" IS NOT NULL AND ${a}."isStructural" = 0 AND ${a}."isHidden" = 0`;
/** Each passage's message text and its position among the displayed messages (as search by meaning). */
const passageSql = (n: number) => `
WITH target(cid, node) AS (VALUES ${Array.from({ length: n }, () => "(?, ?)").join(", ")})
SELECT t.cid AS cid, t.node AS node, m."contentText" AS text,
  (SELECT COUNT(*) FROM "Message" x WHERE x."conversationId" = t.cid AND x."pathIndex" <= m."pathIndex" AND ${VISIBLE("x")}) AS messageNumber
FROM target t JOIN "Message" m ON m."conversationId" = t.cid AND m."sourceNodeId" = t.node AND ${VISIBLE("m")}`;

const KEY_SEP = "\u0000";

function shorten(text: string, start: number, end: number): string | null {
  if (!(start < end && end <= text.length)) return null;
  let passage = text.slice(start, end).replace(/\s+/g, " ").trim();
  if (passage === "") return null;
  let cut = false;
  if (passage.length > PASSAGE_CHARS) {
    passage = passage.slice(0, PASSAGE_CHARS - 1).replace(/\s+\S*$/, "");
    cut = true;
  }
  return `${start > 0 ? "… " : ""}${passage}${cut || end < text.length ? " …" : ""}`;
}

/** The chosen chunk of each side for every link; null when a side has no informative passage. */
function chooseEvidence(cache: VectorCache, cv: CorrectedVectors, focus: number, others: readonly number[]): Map<number, [number, number] | null> {
  const corrected = (conversation: number) =>
    cv.chunks[conversation]!.filter((c) => c.used).map((c) => ({ index: c.index, v: correctChunk(chunkVector(cache, c.index), cv.means.get(cv.chunkLang[c.index]!)!) }));
  const boilerplate = (chunks: readonly { index: number }[]) => (i: number) =>
    hasNearCopies(cache, cv, chunks[i]!.index, BOILERPLATE_SIMILARITY, BOILERPLATE_CONVERSATIONS, RELATED_FLOOR);
  const focusChunks = corrected(focus);
  const out = new Map<number, [number, number] | null>();
  for (const o of others) {
    const otherChunks = corrected(o);
    const a = evidencePassage(focusChunks.map((c) => c.v), cv.vectors[focus]!, cv.vectors[o]!, boilerplate(focusChunks));
    const b = evidencePassage(otherChunks.map((c) => c.v), cv.vectors[o]!, cv.vectors[focus]!, boilerplate(otherChunks));
    out.set(o, a && b ? [focusChunks[a.index]!.index, otherChunks[b.index]!.index] : null);
  }
  return out;
}

/** One state of the semantic index: its vectors and the corrected conversation vectors built from them. */
export type SemanticSnapshot = { cache: VectorCache; cv: CorrectedVectors };

/** The current snapshot, or null without a usable index. Cached: the same objects until the index changes. */
export async function currentSnapshot(db: DbClient): Promise<SemanticSnapshot | null> {
  const v = await currentVectors(db, { embeddingVersion: CODE_INDEX_CONFIG.embeddingVersion, chunkerVersion: CODE_INDEX_CONFIG.chunkerVersion });
  if (!v.ok) return null;
  return { cache: v.cache, cv: await correctedVectors(db, v.cache) };
}

/**
 * The passages of the given vector-cache chunks, read from their messages in one query: per
 * chunk its shortened text and message number, or null when the conversation page doesn't show
 * that message or the passage is empty.
 */
async function readPassages(db: DbClient, cache: VectorCache, chunks: readonly number[]): Promise<(i: number) => ComputedPassage | null> {
  const chunkKeys = chunks.map((i) => ({ cid: cache.conversationIds[cache.conversation[i]!]!, node: cache.sourceNodeIds[i]!, i }));
  const messages = new Map<string, { text: string; messageNumber: number }>();
  if (chunkKeys.length > 0) {
    const rows = await db.$queryRawUnsafe<{ cid: string; node: string; text: string; messageNumber: number | bigint }[]>(
      passageSql(chunkKeys.length),
      ...chunkKeys.flatMap((k) => [k.cid, k.node]),
    );
    for (const r of rows) messages.set(r.cid + KEY_SEP + r.node, { text: r.text, messageNumber: Number(r.messageNumber) });
  }
  return (i: number): ComputedPassage | null => {
    const cid = cache.conversationIds[cache.conversation[i]!]!;
    const m = messages.get(cid + KEY_SEP + cache.sourceNodeIds[i]!);
    if (!m || m.messageNumber < 1) return null; // not shown on the conversation page
    const text = shorten(m.text, cache.starts[i]!, cache.ends[i]!);
    return text === null ? null : { conversationId: cid, text, messageNumber: m.messageNumber };
  };
}

/** The passages explaining one relationship, from `a`'s side (`focus`) and `b`'s (`other`), or null. */
export type ComputedPair = { status: "ok"; evidence: { focus: ComputedPassage; other: ComputedPassage } | null } | { status: "not-indexed" };

/**
 * The evidence of one pair (the global graph's lazy evidence, G1e): exactly what `a`'s related
 * list would show for `b` (`chooseEvidence`, the boilerplate check, the same passages), computed
 * for that pair only. Symmetric up to the sides: `(b, a)` gives the same passages swapped. It
 * doesn't decide whether the two are related; the caller only asks for the graph's edges.
 */
export async function computePairEvidence(db: DbClient, snapshot: SemanticSnapshot, a: string, b: string): Promise<ComputedPair> {
  const { cv, cache } = snapshot;
  const focus = cv.position.get(a);
  const other = cv.position.get(b);
  if (focus === undefined || other === undefined || focus === other) return { status: "not-indexed" };
  const pair = chooseEvidence(cache, cv, focus, [other]).get(other) ?? null;
  if (!pair) return { status: "ok", evidence: null };
  const passage = await readPassages(db, cache, pair);
  const focusPassage = passage(pair[0]);
  const otherPassage = passage(pair[1]);
  return { status: "ok", evidence: focusPassage && otherPassage ? { focus: focusPassage, other: otherPassage } : null };
}

/** The centred conversation vectors of a snapshot, packed (`n × dims`, in `ids` order): the global graph's input (G1e). */
export type PackedVectors = { ids: string[]; n: number; dims: number; vectors: Float64Array };

/** A packed copy of the snapshot's centred vectors (the snapshot keeps its own). */
export function packCentred(snapshot: SemanticSnapshot): PackedVectors {
  const { cv } = snapshot;
  const n = cv.centred.length;
  const dims = n > 0 ? cv.centred[0]!.length : snapshot.cache.dims;
  const vectors = new Float64Array(n * dims);
  cv.centred.forEach((v, i) => vectors.set(v, i * dims));
  return { ids: [...cv.ids], n, dims, vectors };
}

/** Related conversations of one conversation in a given snapshot. */
export async function computeRelated(db: DbClient, snapshot: SemanticSnapshot, conversationId: string): Promise<ComputedResult> {
  const { cv } = snapshot;
  const focus = cv.position.get(conversationId);
  if (focus === undefined) return { status: "not-indexed" };
  const near = nearestConversations(cv.centred, focus);
  if (near.length === 0) return { status: "ok", related: [] };

  const cache = snapshot.cache;
  const evidence = chooseEvidence(cache, cv, focus, near.map((x) => x.index));
  const passage = await readPassages(db, cache, [...evidence.values()].flatMap((p) => (p ? p : [])));

  const ids = near.map((x) => cv.ids[x.index]!);
  const rows = await db.conversation.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, updatedAtSec: true } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const related: ComputedRelated[] = [];
  for (const x of near) {
    const c = byId.get(cv.ids[x.index]!);
    if (!c) continue; // deleted since the vectors were loaded
    const pair = evidence.get(x.index) ?? null;
    const focusPassage = pair ? passage(pair[0]) : null;
    const otherPassage = pair ? passage(pair[1]) : null;
    related.push({
      id: c.id,
      title: c.title,
      updatedAtSec: c.updatedAtSec,
      similarity: x.similarity,
      evidence: focusPassage && otherPassage ? { focus: focusPassage, other: otherPassage } : null,
    });
  }
  return { status: "ok", related };
}
