/**
 * D3c: overlapping semantic associations, an experiment (`npm run diagnose:associations`,
 * `docs/spikes/d3c-associations/`). Read-only; nothing is stored and production is unchanged.
 *
 * D2's sections, section vectors and theme tree stay exactly as they are. A conversation keeps
 * D2's associations (its primary and kept secondaries); each method here may only **add**
 * secondary associations to themes that already exist, by comparing some representation of the
 * conversation with the themes' centroids. Nothing is re-clustered and the primary never changes.
 *
 * **Shared space.** Section vectors are centred across all sections before the tree is built
 * (`centre`). Every other representation (a chunk, a role's or a content type's part of a
 * section) is centred with the same mean and normalised, so all of them are compared with a
 * theme's centroid (the normalised sum of its sections' centred vectors) by a dot product.
 *
 * **Methods** (one parameter each, chosen on the development set):
 * - `section`: whole-section similarity. Each section proposes every theme whose centroid is within
 *   `delta` of its most similar one.
 * - `chunks`: chunk-level evidence. Each used chunk votes for its most similar theme; a theme with
 *   at least `share` of the conversation's chunks (and two chunks) is proposed.
 * - `roles`: each section's user and assistant parts (at least two chunks each) propose their most
 *   similar theme, when it beats the conversation's primary theme by at least `gap`.
 * - `content`: the same for each section's prose and non-prose parts (`content.ts` prose shares,
 *   each part worth at least one chunk).
 */
import { argmax, chunkVotes, partVector, similarities, type Proposal } from "../semantic/sections/votes.ts";
import type { Association } from "./sections.ts";

// Since D4.1a the shared space and chunk votes are the production code (`semantic/sections/votes.ts`).
export { centringMean, MIN_VOTES, partVector, similarities, themeCentroids, type Proposal } from "../semantic/sections/votes.ts";

export const ASSOCIATION_METHODS = ["d2", "section", "chunks", "roles", "content"] as const;
export type AssociationMethod = (typeof ASSOCIATION_METHODS)[number];

/**
 * Each method's parameter as chosen on the development set and frozen before the held-out run
 * (`docs/spikes/d3c-associations/frozen.json`; a test keeps the two equal).
 */
export const FROZEN_PARAMS: Record<Exclude<AssociationMethod, "d2">, number> = { section: 0.02, chunks: 0.2, roles: 0.05, content: 0 };

/** Smallest part (in chunks, or chunk weight for content) that may propose a theme. */
export const MIN_ROLE_CHUNKS = 2;
export const MIN_CONTENT_WEIGHT = 1;

/** One section of a conversation: its centred vector and its used chunks with role and prose share. */
export type SectionInput = {
  centred: Float64Array;
  chunks: readonly Float64Array[];
  user: readonly boolean[];
  prose: readonly number[];
};

/**
 * Themes one method proposes for one conversation, besides those D2 already keeps. Returns
 * nothing for `d2`, for a conversation without a primary, or when there are no themes.
 */
export function propose(method: AssociationMethod, sections: readonly SectionInput[], d2: readonly Association[], centroids: readonly Float64Array[], mean: Float64Array, param: number): Proposal[] {
  const kept = d2.filter((a) => a.kept);
  if (method === "d2" || kept.length === 0 || centroids.length === 0) return [];
  const primary = kept[0]!.cluster;
  const have = new Set(kept.map((a) => a.cluster));
  const best = new Map<number, number>();
  const add = (t: number, score: number) => {
    if (!have.has(t) && score > (best.get(t) ?? -Infinity)) best.set(t, score);
  };
  if (method === "section") {
    for (const s of sections) {
      const sim = similarities(s.centred, centroids);
      const top = sim[argmax(sim)]!;
      sim.forEach((x, t) => x >= top - param && add(t, x));
    }
  } else if (method === "chunks") {
    for (const p of chunkVotes(sections.flatMap((s) => s.chunks), kept, centroids, mean, param)) add(p.cluster, p.score);
  } else {
    for (const s of sections) {
      const parts: [number[], number][] =
        method === "roles"
          ? [
              [s.user.map((u) => (u ? 1 : 0)), MIN_ROLE_CHUNKS],
              [s.user.map((u) => (u ? 0 : 1)), MIN_ROLE_CHUNKS],
            ]
          : [
              [s.prose.map((p) => p), MIN_CONTENT_WEIGHT],
              [s.prose.map((p) => 1 - p), MIN_CONTENT_WEIGHT],
            ];
      for (const [weights, min] of parts) {
        if (weights.reduce((a, w) => a + w, 0) < min) continue;
        const v = partVector(s.chunks, weights, mean);
        if (!v) continue;
        const sim = similarities(v, centroids);
        const t = argmax(sim);
        if (t !== primary && sim[t]! - sim[primary]! >= param) add(t, sim[t]!);
      }
    }
  }
  return [...best].map(([cluster, score]) => ({ cluster, score })).sort((a, b) => b.score - a.score || a.cluster - b.cluster);
}

/** D2's kept associations followed by the proposed ones (as kept secondaries, weight 0). */
export function withProposals(d2: readonly Association[], proposals: readonly Proposal[]): Association[] {
  return [...d2.filter((a) => a.kept), ...proposals.map((p) => ({ cluster: p.cluster, weight: 0, primary: false, kept: true, sections: [] }))];
}
