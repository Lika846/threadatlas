/**
 * Related conversations (knowledge-graph MVP, step 1). Server-only.
 *
 * For one conversation, the indexed conversations closest to it in meaning, from the graph
 * spike (`docs/spikes/graph/README.md`, synthetic data):
 * - **Similarity:** cosine of the language-corrected, centred conversation vectors
 *   (`../conversation-vectors.ts`). Best-passage similarity was rejected: identical
 *   boilerplate ("I hope this helps!…") scores 1.00 and links anything.
 * - **Which:** its own top `RELATED_LIMIT` with similarity ≥ `RELATED_FLOOR` (experimental),
 *   most similar first. No forced matches: a conversation close to no other gets none.
 * - **Why:** per side, the passage that is close both to the other conversation's average and
 *   to its own (the smaller of the two similarities), skipping boilerplate: a passage with
 *   near-copies in 3 or more *unrelated* conversations ("I hope this helps! Let me know
 *   if…"); a prompt reused across related conversations still counts as evidence. A
 *   pair is shown only when both passages reach `EVIDENCE_MIN`; otherwise the link is listed
 *   without passages. (Synthetic data: 68 of 2,550 chosen passages were boilerplate without
 *   the near-copy check; every boilerplate passage, and no other, has near-copies.)
 *
 * **Where it runs (G1c.1).** The computation (`related-compute.ts`) runs in the related
 * conversations' worker thread (`related-host.ts`), which keeps the index state's archive-wide
 * results; this module only asks for them and builds the passages' links. Nothing is stored.
 * Passages are read from their messages by the stored offsets, only from messages the
 * conversation page shows (on the path, not hidden or structural), and returned as plain text.
 */
import { linkFor, searchLinkHref } from "../../search/link";
import type { DbClient } from "../../db/client";
import { computeRelated, type ComputedPassage, type ComputedResult, type SemanticSnapshot } from "./related-compute.ts";
import { relatedBatch, RelatedUnavailableError } from "./related-host.ts";

export { currentSnapshot, type SemanticSnapshot } from "./related-compute.ts";
export { RelatedUnavailableError } from "./related-host.ts";

export type RelatedPassage = { text: string; messageNumber: number; href: string };
export type RelatedConversation = {
  id: string;
  title: string | null;
  updatedAtSec: number | null;
  similarity: number;
  /** A passage from each conversation that explains the link, or null when none is informative. */
  evidence: { focus: RelatedPassage; other: RelatedPassage } | null;
};
export type RelatedResult =
  | { status: "ok"; related: RelatedConversation[] }
  /** No usable semantic index at all. */
  | { status: "no-index" }
  /** The index exists, but this conversation isn't in it (not indexed yet, or no text). */
  | { status: "not-indexed" };

/** A computed passage with its link (the conversation page's own message link). */
export const linked = (p: ComputedPassage): RelatedPassage => ({ text: p.text, messageNumber: p.messageNumber, href: searchLinkHref(linkFor(p.conversationId, p.messageNumber)) });

/** A computed result with the passages' links (the conversation page's own message links). */
export function withLinks(r: ComputedResult): Exclude<RelatedResult, { status: "no-index" }> {
  if (r.status !== "ok") return r;
  return { status: "ok", related: r.related.map((x) => ({ ...x, evidence: x.evidence ? { focus: linked(x.evidence.focus), other: linked(x.evidence.other) } : null })) };
}

/**
 * Related conversations of one conversation, computed in the related conversations' worker.
 * Rejects with `RelatedUnavailableError` when that fails (callers show "couldn't be loaded").
 */
export async function findRelated(db: DbClient, conversationId: string): Promise<RelatedResult> {
  // Once more if the index changed while asking: the answer always comes from one state.
  for (let attempt = 0; attempt < 2; attempt++) {
    const b = await relatedBatch(db, [conversationId]);
    if (b.status === "no-index") return { status: "no-index" };
    if (b.status === "ok") return withLinks(b.results.get(conversationId)!);
  }
  throw new RelatedUnavailableError("index-changed");
}

/**
 * The same, computed on the calling thread in a given snapshot (tests and measurements compare
 * the worker's answers with it; the app always uses `findRelated` or `relatedBatch`).
 */
export async function relatedIn(db: DbClient, snapshot: SemanticSnapshot, conversationId: string): Promise<Exclude<RelatedResult, { status: "no-index" }>> {
  return withLinks(await computeRelated(db, snapshot, conversationId));
}
