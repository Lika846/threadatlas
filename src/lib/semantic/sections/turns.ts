/**
 * Turns and sections of every indexed conversation, from the semantic index and the visible
 * path. Server-only. Reads message order and roles (`Message.pathIndex`, `Message.role`,
 * `Message.sourceNodeId`), never message text.
 *
 * - **Turns:** chunks ordered by path position, then offset; a turn starts at each user message
 *   (or at the first chunk). A turn's chunks are the *used* ones (`chunkSelection` in
 *   `conversation-vectors.ts`), language-corrected exactly as for the map's vectors.
 * - **Sections** (`segment.ts`), per conversation, in the order of `cv.ids`.
 * - **Identity:** each turn records the export ids (`sourceNodeId`) of its first and last message
 *   with chunks, so a section can be named by its conversation and first message
 *   (`sectionKey`). The same index and options give the same keys; a change to either may not.
 *
 * Every input is archive-wide (language means and chunk selection depend on all conversations),
 * so sections are recomputed for the whole archive whenever the index changes.
 */
import type { DbClient } from "../../db/client";
import { chunkVector, correctChunk, type CorrectedVectors } from "../conversation-vectors.ts";
import type { VectorCache } from "../search/vector-cache.ts";
import { segment, type Section, type SectionOptions, type Turn } from "./segment.ts";

const BATCH = 200;
const SEP = "\u0000";

/** Per conversation: its turns and where each turn and used chunk comes from. */
export type Layout = {
  /** Per turn: path positions of its first and last message. */
  turnPath: [number, number][];
  /** Per turn: export ids (`sourceNodeId`) of its first and last message. */
  turnNodes: [string, string][];
  /** Per used chunk, in order: its vector-cache index. */
  used: number[];
  /** Per used chunk: whether a user message holds it (D3a). */
  usedUser: boolean[];
  /** Short user chunks left out of the vector ("continue", "yes"): turn and vector-cache index (D3a). */
  context: [number, number][];
};

export type SectionsOfArchive = {
  sections: Section[];
  /** Per section: the conversation (index into `cv.ids`). */
  owner: number[];
  layouts: Layout[];
  turnCounts: number[];
  candidateDepths: number[];
  acceptedDepths: number[];
};

/** A section's key: its conversation and its first message. Deterministic, not permanent (ADR 0003). */
export function sectionKey(conversationId: string, firstSourceNodeId: string): string {
  return `${conversationId}:${firstSourceNodeId}`;
}

/** Sections of every conversation, in the map's order, without keeping chunk vectors around. */
export async function sectionsOf(db: DbClient, cache: VectorCache, cv: CorrectedVectors, opts: SectionOptions): Promise<SectionsOfArchive> {
  const n = cv.ids.length;
  const messages = new Map<string, { pathIndex: number; user: boolean }>();
  for (let b = 0; b < n; b += BATCH) {
    const rows = await db.message.findMany({ where: { conversationId: { in: cv.ids.slice(b, b + BATCH) as string[] }, pathIndex: { not: null } }, select: { conversationId: true, sourceNodeId: true, pathIndex: true, role: true } });
    for (const r of rows) messages.set(r.conversationId + SEP + r.sourceNodeId, { pathIndex: r.pathIndex!, user: r.role === "user" });
  }
  const sections: Section[] = [];
  const owner: number[] = [];
  const layouts: Layout[] = [];
  const turnCounts: number[] = [];
  const candidateDepths: number[] = [];
  const acceptedDepths: number[] = [];
  cv.chunks.forEach((cs, ci) => {
    const key = (c: number) => cache.conversationIds[cache.conversation[c]!]! + SEP + cache.sourceNodeIds[c]!;
    const ordered = cs.map((c) => ({ ...c, m: messages.get(key(c.index)) })).filter((c) => c.m !== undefined);
    ordered.sort((a, b) => a.m!.pathIndex - b.m!.pathIndex || cache.starts[a.index]! - cache.starts[b.index]! || a.index - b.index);
    const turns: Turn[] = [];
    const turnPath: [number, number][] = [];
    const turnNodes: [string, string][] = [];
    const used: number[] = [];
    const usedUser: boolean[] = [];
    const context: [number, number][] = [];
    let lastPath = -1;
    for (const c of ordered) {
      const node = cache.sourceNodeIds[c.index]!;
      if (c.m!.pathIndex !== lastPath && (c.m!.user || turns.length === 0)) {
        turns.push({ vectors: [] });
        turnPath.push([c.m!.pathIndex, c.m!.pathIndex]);
        turnNodes.push([node, node]);
      }
      lastPath = c.m!.pathIndex;
      turnPath.at(-1)![1] = c.m!.pathIndex;
      turnNodes.at(-1)![1] = node;
      if (!c.used) {
        if (c.m!.user && cache.short[c.index] === 1) context.push([turns.length - 1, c.index]);
        continue;
      }
      (turns.at(-1)!.vectors as Float64Array[]).push(correctChunk(chunkVector(cache, c.index), cv.means.get(cv.chunkLang[c.index]!)!));
      used.push(c.index);
      usedUser.push(c.m!.user);
    }
    const seg = segment(turns, opts);
    for (const s of seg.sections) {
      sections.push(s);
      owner.push(ci);
    }
    candidateDepths.push(...seg.candidateDepths);
    acceptedDepths.push(...seg.acceptedDepths);
    layouts.push({ turnPath, turnNodes, used, usedUser, context });
    turnCounts.push(turns.length);
  });
  return { sections, owner, layouts, turnCounts, candidateDepths, acceptedDepths };
}
