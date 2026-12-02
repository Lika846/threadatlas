/**
 * The atlas's preparation when its worker fails, can't start, or reads a changing index
 * (D4.1c, D4.1c.1). The worker dispatch (`prepareInWorker`) is wrapped so a test can make it
 * fail, report that it couldn't load, or mark its result stale; otherwise the real worker runs
 * on the real import, indexer (fake vectors) and database. Synthetic data only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importText } from "../../../../tests/helpers/import";
import { conversationWithTexts, indexWith } from "../../../../tests/helpers/semantic-index";
import { BASE_TIME, exportText } from "../../../../tests/helpers/synthetic-export";
import { createTestDb, type TestDb } from "../../../../tests/helpers/test-db";
import { dropCorrectedVectors } from "../conversation-vectors";
import { dropVectorCache } from "../search/vector-cache";

const control = vi.hoisted(() => ({
  fail: new Set<string>(),
  couldNotLoad: false,
  stale: false,
  calls: [] as string[],
  active: 0,
  maxActive: 0,
  /** When set, a finished preparation waits for it before returning (to hold one "running"). */
  hold: null as Promise<void> | null,
  finished: 0,
}));
vi.mock("./atlas-host", async (importOriginal) => {
  const real = await importOriginal<typeof import("./atlas-host")>();
  const { TreeUnavailableError } = await import("./hierarchy-host");
  return {
    ...real,
    prepareInWorker: vi.fn(async (...args: Parameters<typeof real.prepareInWorker>) => {
      const [request] = args;
      control.calls.push(request.method);
      control.active++;
      control.maxActive = Math.max(control.maxActive, control.active);
      try {
        if (control.fail.has(request.method)) throw new TreeUnavailableError("worker-failed");
        if (control.couldNotLoad) return { ok: false, couldNotLoad: true } as const;
        const out = await real.prepareInWorker(...args);
        control.finished++;
        if (control.hold) await control.hold;
        return control.stale && out.ok ? { ok: true, value: { ...out.value, stale: true } } : out;
      } finally {
        control.active--;
      }
    }),
  };
});
const { buildAtlas, dropAtlasCache, FAILURE_COOLDOWN_MS } = await import("./atlas");
const { lastPreparation } = await import("./atlas-host");
const { TreeUnavailableError } = await import("./hierarchy-host");

const LONG = "with enough words in it to count as a full chunk for the index";
const subject = (name: string, turns: number) => Array.from({ length: turns }, () => [`The ${name} question ${LONG}.`, `The ${name} answer ${LONG}.`]).flat();
const archive = () => ["alpha", "beta"].flatMap((name, k) => Array.from({ length: 3 }, (_, i) => conversationWithTexts(`${name}-${i}`, [`Opening ${name}-${i} ${LONG}.`, ...subject(name, 5).slice(1)], BASE_TIME + 10 * k + i)));
const count = (method: string) => control.calls.filter((m) => m === method).length;

let t: TestDb;
beforeEach(async () => {
  dropVectorCache();
  dropCorrectedVectors();
  dropAtlasCache();
  Object.assign(control, { fail: new Set(), couldNotLoad: false, stale: false, calls: [], active: 0, maxActive: 0, hold: null, finished: 0 });
  t = createTestDb();
  expect((await importText(exportText(archive()), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
});
afterEach(async () => {
  vi.useRealTimers();
  await t.cleanup();
});
const addConversation = async (id: string) => {
  expect((await importText(exportText([conversationWithTexts(id, subject("gamma", 5), BASE_TIME + 40)]), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
};

describe("when the preparation fails", { timeout: 60_000 }, () => {
  it("the section map falls back to the conversation map and says why; it is not retried on every request", async () => {
    control.fail.add("sections");
    const a = await buildAtlas(t.db, { method: "sections" });
    expect(a).toMatchObject({ method: "topics", requested: "sections", fallback: { reason: "section-map-failed" }, indexed: true });
    expect(a.themes.length).toBeGreaterThan(0);
    expect(a.sections).toBeUndefined();
    for (let i = 0; i < 3; i++) expect(await buildAtlas(t.db, { method: "sections" })).toBe(a);
    expect(count("sections")).toBe(1);
  });

  it("after the cool-down the section map is tried again, and shown once it works", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    control.fail.add("sections");
    await buildAtlas(t.db, { method: "sections" });
    vi.setSystemTime(Date.now() + FAILURE_COOLDOWN_MS - 1000);
    expect((await buildAtlas(t.db, { method: "sections" })).fallback).toEqual({ reason: "section-map-failed" });
    expect(count("sections")).toBe(1);
    control.fail.clear();
    vi.setSystemTime(Date.now() + 2000);
    const b = await buildAtlas(t.db, { method: "sections" });
    expect(b).toMatchObject({ method: "sections", requested: "sections" });
    expect(b.fallback).toBeUndefined();
    expect(count("sections")).toBe(2);
  });

  it("a change to the index tries again at once (a new state)", async () => {
    control.fail.add("sections");
    await buildAtlas(t.db, { method: "sections" });
    control.fail.clear();
    await addConversation("gamma-0");
    expect((await buildAtlas(t.db, { method: "sections" })).method).toBe("sections");
    expect(count("sections")).toBe(2);
  });

  it("the conversation map: the error is reported, remembered for the cool-down, then retried", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    control.fail.add("topics");
    await expect(buildAtlas(t.db)).rejects.toBeInstanceOf(TreeUnavailableError);
    await expect(buildAtlas(t.db)).rejects.toBeInstanceOf(TreeUnavailableError);
    expect(count("topics")).toBe(1);
    control.fail.clear();
    vi.setSystemTime(Date.now() + FAILURE_COOLDOWN_MS + 1000);
    expect((await buildAtlas(t.db)).method).toBe("topics");
    expect(count("topics")).toBe(2);
  });

  it("other methods are unaffected by a section failure", async () => {
    control.fail.add("sections");
    await buildAtlas(t.db, { method: "sections" });
    const topics = await buildAtlas(t.db, { method: "topics" });
    expect(topics.method).toBe("topics");
    expect(topics.fallback).toBeUndefined();
    expect(topics.requested).toBeUndefined();
  });
});

describe("when the worker can't start (D4.1c.1)", { timeout: 60_000 }, () => {
  it("a small index is prepared on the server thread, with the same result", async () => {
    const inWorker = await buildAtlas(t.db, { method: "sections" });
    dropAtlasCache();
    control.couldNotLoad = true;
    const inline = await buildAtlas(t.db, { method: "sections" });
    expect(lastPreparation.mode).toBe("inline");
    expect(inline).toEqual(inWorker);
  });

  it("above the inline bound it is refused, never computed on the server thread", async () => {
    control.couldNotLoad = true;
    await expect(buildAtlas(t.db, { inlineChunkLimit: 1 })).rejects.toMatchObject({ reason: "worker-unavailable" });
    expect(lastPreparation.mode).toBe("failed");
    // The section map says so instead (its fallback, the small conversation map, may be inline).
    dropAtlasCache();
    expect((await buildAtlas(t.db, { method: "sections", inlineChunkLimit: 1 })).fallback).toEqual({ reason: "section-map-failed" });
  });
});

describe("states and sharing (D4.1c.1)", { timeout: 60_000 }, () => {
  it("a result read from a changing index is returned but not cached as current", async () => {
    control.stale = true;
    expect((await buildAtlas(t.db, { method: "sections" })).method).toBe("sections");
    expect((await buildAtlas(t.db, { method: "sections" })).method).toBe("sections");
    expect(count("sections")).toBe(2);
    control.stale = false;
    await buildAtlas(t.db, { method: "sections" });
    await buildAtlas(t.db, { method: "sections" });
    expect(count("sections")).toBe(3);
  });

  it("concurrent requests for one state share one preparation", async () => {
    const all = await Promise.all([1, 2, 3].map(() => buildAtlas(t.db, { method: "sections" })));
    expect(new Set(all).size).toBe(1);
    expect(count("sections")).toBe(1);
  });

  it("one preparation per method at a time: a request for a newer state waits for the running one", async () => {
    let release!: () => void;
    control.hold = new Promise((r) => (release = r));
    const first = buildAtlas(t.db, { method: "sections" });
    await vi.waitFor(() => expect(control.finished).toBe(1), { timeout: 30_000 });
    // The first preparation has read the old state; the index changes while it is still running.
    await addConversation("gamma-1");
    const second = buildAtlas(t.db, { method: "sections" });
    await new Promise((r) => setTimeout(r, 200));
    expect(count("sections")).toBe(1); // waiting, not running alongside
    control.hold = null;
    release();
    expect((await first).total).toBe(6);
    expect((await second).total).toBe(7);
    expect(count("sections")).toBe(2);
    expect(control.maxActive).toBe(1);
  });
});
