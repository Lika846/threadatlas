/**
 * Links to a message of a conversation, for the section map's "Go to the part on this theme"
 * (D4.1c). Server-only. The link is the one search results use (`../../search/link.ts`):
 * `/conversations/<id>[?page=N]#m-<number>`, where the number is the message's position among
 * the messages the conversation page shows by default. A part of a conversation is linked by
 * its first message, so no section key reaches a URL.
 *
 * Reads only message positions (`pathIndex`, `isStructural`, `isHidden`), never text.
 */
import type { DbClient } from "../../db/client";
import { linkFor, searchLinkHref } from "../../search/link.ts";
import type { MessageTarget } from "./atlas-view.ts";

const BATCH = 200;
const SEP = "\u0000";
const VISIBLE = (a: string) => `${a}."pathIndex" IS NOT NULL AND ${a}."isStructural" = 0 AND ${a}."isHidden" = 0`;
const numberSql = (n: number) => `
WITH target(cid, node) AS (VALUES ${Array.from({ length: n }, () => "(?, ?)").join(", ")})
SELECT t.cid AS cid, t.node AS node,
  (SELECT COUNT(*) FROM "Message" x WHERE x."conversationId" = t.cid AND x."pathIndex" <= m."pathIndex" AND ${VISIBLE("x")}) AS messageNumber
FROM target t JOIN "Message" m ON m."conversationId" = t.cid AND m."sourceNodeId" = t.node AND ${VISIBLE("m")}`;

export const targetKey = (t: MessageTarget) => t.conversationId + SEP + t.sourceNodeId;

/**
 * The link of each target, by `targetKey`. A message the conversation page doesn't show (hidden,
 * structural, deleted since the atlas was built) has no link; callers then offer none.
 */
export async function messageHrefs(db: DbClient, targets: readonly MessageTarget[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Map(targets.map((t) => [targetKey(t), t])).values()];
  for (let b = 0; b < unique.length; b += BATCH) {
    const batch = unique.slice(b, b + BATCH);
    const rows = await db.$queryRawUnsafe<{ cid: string; node: string; messageNumber: number | bigint }[]>(numberSql(batch.length), ...batch.flatMap((t) => [t.conversationId, t.sourceNodeId]));
    for (const r of rows) {
      const n = Number(r.messageNumber);
      if (n > 0) out.set(r.cid + SEP + r.node, searchLinkHref(linkFor(r.cid, n)));
    }
  }
  return out;
}
