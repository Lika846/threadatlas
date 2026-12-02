/**
 * The related conversations' worker (G1c.1) on temporary databases: the real import, indexer
 * (fake, deterministic vectors), vector reader and worker thread. Synthetic data only.
 *
 * The worker must give exactly what the computation gives on the calling thread (scores,
 * order, passages), once per conversation and index state, in one worker however many
 * conversations are asked for, and fail gracefully.
 */
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { importText } from "../../../../tests/helpers/import";
import { conversationId, conversationWithTexts, indexWith } from "../../../../tests/helpers/semantic-index";
import { BASE_TIME, exportText } from "../../../../tests/helpers/synthetic-export";
import { createTestDb, type TestDb } from "../../../../tests/helpers/test-db";
import { dropCorrectedVectors } from "../conversation-vectors";
import { exploreGraph } from "../graph/neighbourhood";
import { dropVectorCache } from "../search/vector-cache";
import { dropAtlasCache } from "../topics/atlas";
import { currentSnapshot, findRelated, relatedIn } from "./related";
import { dropRelatedHost, relatedBatch, relatedHostStats, RelatedUnavailableError } from "./related-host";

let dbs: TestDb[] = [];
const db = () => {
  const t = createTestDb();
  dbs.push(t);
  return t;
};
beforeEach(async () => {
  dropVectorCache();
  dropCorrectedVectors();
  dropAtlasCache();
  await dropRelatedHost();
});
afterEach(async () => {
  await dropRelatedHost();
  for (const t of dbs) await t.cleanup();
  dbs = [];
});

const LONG = "with enough words in it to count as a full passage for the semantic index";
const BOILERPLATE = `I hope this helps! If you have any other questions, feel free to ask, ${LONG}.`;
const member = (family: string, i: number, boilerplate: boolean, time: number) =>
  conversationWithTexts(
    `${family}-${i}`,
    [`The first shared question about ${family} ${LONG}.`, `The shared answer about ${family} ${LONG}.`, `A private follow-up ${i} about ${family} ${LONG}.`, ...(boilerplate ? [BOILERPLATE] : [])],
    time,
  );
const loner = (name: string, boilerplate: boolean, time: number) => conversationWithTexts(name, [`Only ${name} asks this ${LONG}.`, `Only ${name} hears this ${LONG}.`, ...(boilerplate ? [BOILERPLATE] : [])], time);
const archive = () => [
  ...[0, 1, 2, 3].map((i) => member("alpha", i, i < 2, BASE_TIME + i)),
  ...[0, 1, 2].map((i) => member("beta", i, i < 2, BASE_TIME + 10 + i)),
  loner("solo-quiet", false, BASE_TIME + 20),
  loner("solo-polite", true, BASE_TIME + 21),
  ...Array.from({ length: 16 }, (_, i) => loner(`other-${i}`, i % 3 === 0, BASE_TIME + 40 + i)),
];
async function indexed(list: unknown[] = archive()): Promise<TestDb> {
  const t = db();
  expect((await importText(exportText(list), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
  return t;
}
const helper = (name: string) => path.resolve(process.cwd(), "tests", "helpers", name);
const ids = async (t: TestDb) => (await t.db.conversation.findMany({ select: { id: true }, orderBy: { sourceId: "asc" } })).map((c) => c.id);

describe("related conversations in their worker", { timeout: 120_000 }, () => {
  it("gives exactly what the calling thread computes, for every conversation: scores, order and passages", async () => {
    const t = await indexed();
    const all = await ids(t);
    const snapshot = (await currentSnapshot(t.db))!;
    for (const id of all) expect(await findRelated(t.db, id)).toEqual(await relatedIn(t.db, snapshot, id));
    // Some links have passages, and the boilerplate one is never chosen.
    const alpha = await findRelated(t.db, await conversationId(t.db, "alpha-0"));
    expect(alpha.status === "ok" && alpha.related.some((r) => r.evidence !== null)).toBe(true);
    expect(JSON.stringify(alpha)).not.toContain("I hope this helps");
    const stats = relatedHostStats();
    expect(stats).toMatchObject({ workersStarted: 1, inline: 0, running: true });
  });

  it("computes each conversation once per index state: concurrent requests share one, repeats come from the cache", async () => {
    const t = await indexed();
    const focus = await conversationId(t.db, "alpha-0");
    const answers = await Promise.all(Array.from({ length: 5 }, () => findRelated(t.db, focus)));
    for (const a of answers) expect(a).toEqual(answers[0]);
    expect(relatedHostStats().workerRequests).toBe(1);
    await findRelated(t.db, focus);
    expect(relatedHostStats().workerRequests).toBe(1);
    // A batch asks only for what isn't known yet, in one request.
    const all = await ids(t);
    const b = await relatedBatch(t.db, all);
    expect(b.status).toBe("ok");
    expect(relatedHostStats().workerRequests).toBe(2);
  });

  it("one worker for a whole graph, expansions included", async () => {
    const t = await indexed();
    const focus = await conversationId(t.db, "alpha-0");
    const first = await exploreGraph(t.db, { focus, open: [] });
    if (first.status !== "ok") throw new Error(first.status);
    const open = first.graph.conversations.slice(1).map((c) => c.id);
    const grown = await exploreGraph(t.db, { focus, open });
    expect(grown.status).toBe("ok");
    expect(relatedHostStats().workersStarted).toBe(1);
  });

  it("follows the index: after a change, answers come from the new state, never mixed with the old", async () => {
    const t = await indexed();
    const focus = await conversationId(t.db, "beta-0");
    const before = await relatedBatch(t.db, [focus]);
    if (before.status !== "ok") throw new Error(before.status);
    expect((await relatedBatch(t.db, [focus], { expectState: before.state })).status).toBe("ok");

    expect((await importText(exportText([member("beta", 3, false, BASE_TIME + 99)]), { writer: t.writer })).complete).toBe(true);
    expect((await indexWith(t)).status).toBe("finished");
    expect(await relatedBatch(t.db, [focus], { expectState: before.state })).toEqual({ status: "state-changed" });
    const after = await findRelated(t.db, focus);
    expect(after.status === "ok" && after.related.map((r) => r.title)).toContain("Synthetic beta-3");
    dropVectorCache();
    dropCorrectedVectors();
    expect(after).toEqual(await relatedIn(t.db, (await currentSnapshot(t.db))!, focus));
  });

  it("states: no index, a conversation not in the index", async () => {
    const t = db();
    expect((await importText(exportText(archive()), { writer: t.writer })).complete).toBe(true);
    const focus = await conversationId(t.db, "alpha-0");
    expect(await findRelated(t.db, focus)).toEqual({ status: "no-index" });
    expect(relatedHostStats().workersStarted).toBe(0); // nothing to compute: no worker
    expect((await indexWith(t)).status).toBe("finished");
    expect(await findRelated(t.db, "no-such-conversation")).toEqual({ status: "not-indexed" });
  });

  it("fails gracefully: a worker that fails or hangs is stopped, and the next request starts a new one", async () => {
    const t = await indexed();
    const focus = await conversationId(t.db, "alpha-0");
    await expect(relatedBatch(t.db, [focus], { entry: helper("tree-worker-fails.mts") })).rejects.toBeInstanceOf(RelatedUnavailableError);
    await dropRelatedHost();
    await expect(relatedBatch(t.db, [focus], { entry: helper("tree-worker-hangs.mts"), timeLimitMs: 300 })).rejects.toMatchObject({ reason: "time-limit" });
    expect(relatedHostStats().running).toBe(false);
    const ok = await relatedBatch(t.db, [focus]);
    expect(ok.status).toBe("ok");
  });

  it("when the worker's code can't be loaded: computed on the calling thread for a small index", async () => {
    const t = await indexed();
    const focus = await conversationId(t.db, "alpha-0");
    const b = await relatedBatch(t.db, [focus], { entry: helper("no-such-worker.mts") });
    expect(b.status).toBe("ok");
    expect(relatedHostStats()).toMatchObject({ inline: 1, workersStarted: 0 });
    if (b.status === "ok") expect(b.results.get(focus)!.status).toBe("ok");
  });
});
