/**
 * The atlas prepared in its worker thread (D4.1c.1) on temporary databases: the real import,
 * indexer (fake, deterministic vectors) and worker. Synthetic data only.
 *
 * - The worker's atlas equals the same preparation run in this thread, for every method.
 * - A preparation that reads a changing archive says so (`stale`).
 * - The worker opens the database read-only and never creates one.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { importText } from "../../../../tests/helpers/import";
import { conversationWithTexts, indexWith } from "../../../../tests/helpers/semantic-index";
import { BASE_TIME, exportText } from "../../../../tests/helpers/synthetic-export";
import { createTestDb, type TestDb } from "../../../../tests/helpers/test-db";
import { dropCorrectedVectors } from "../conversation-vectors";
import { buildSectionTrees } from "../sections/tree";
import { dropVectorCache } from "../search/vector-cache";
import { buildAtlas, dropAtlasCache, prepareAtlas, type AtlasMethod, type Trees } from "./atlas";
import { lastPreparation, prepareInWorker } from "./atlas-host";
import { TreeUnavailableError } from "./hierarchy-host";
import { buildHierarchy } from "./themes";

const LONG = "with enough words in it to count as a full chunk for the index";
const subject = (name: string, turns: number) => Array.from({ length: turns }, () => [`The ${name} question ${LONG}.`, `The ${name} answer ${LONG}.`]).flat();
const family = (name: string, members: number, offset: number) => Array.from({ length: members }, (_, i) => conversationWithTexts(`${name}-${i}`, [`Opening of ${name}-${i} ${LONG}.`, ...subject(name, 6).slice(1)], BASE_TIME + offset + i));
const archive = () => [...family("alpha", 4, 0), ...family("beta", 4, 10), ...family("gamma", 3, 20), conversationWithTexts("mixed", [...subject("alpha", 7), ...subject("beta", 5)], BASE_TIME + 50)];
const inline: Trees = { hierarchy: async (c) => buildHierarchy(c), sectionTrees: async (c, cuts) => buildSectionTrees(c, cuts) };

let t: TestDb;
beforeEach(async () => {
  dropVectorCache();
  dropCorrectedVectors();
  dropAtlasCache();
  t = createTestDb();
  expect((await importText(exportText(archive()), { writer: t.writer })).complete).toBe(true);
  expect((await indexWith(t)).status).toBe("finished");
});
afterEach(() => t.cleanup());

describe("the atlas prepared in its worker thread", { timeout: 60_000 }, () => {
  it("equals the same preparation in this thread, for every method", async () => {
    for (const method of ["topics", "kmeans", "sections"] as AtlasMethod[]) {
      // As `buildAtlas` prepares it in production (D4.1e): the section map in configuration C, with the improved labels.
      const here = await prepareAtlas(t.db, { method, trees: inline, labels: true, configs: ["adaptive-votes"] });
      expect(here.stale).toBe(false);
      dropAtlasCache();
      const there = await buildAtlas(t.db, { method });
      expect(lastPreparation.mode).toBe("worker");
      expect(there).toEqual(here.atlas);
    }
    // The section map has a mixed conversation in two themes, so the comparison covers associations.
    const sections = await buildAtlas(t.db, { method: "sections" });
    expect(sections.sections!.associations.some((a) => a.themes.length > 1)).toBe(true);
  });

  it("a preparation that reads a changing archive is marked stale (and isn't cached as current)", async () => {
    let changed = false;
    const changing: Trees = {
      ...inline,
      // Mid-preparation (between its reads), another conversation is imported.
      sectionTrees: async (c, cuts) => {
        if (!changed) {
          changed = true;
          expect((await importText(exportText([conversationWithTexts("late", subject("delta", 3), BASE_TIME + 90)]), { writer: t.writer })).complete).toBe(true);
        }
        return buildSectionTrees(c, cuts);
      },
    };
    expect((await prepareAtlas(t.db, { method: "sections", trees: changing })).stale).toBe(true);
    expect((await prepareAtlas(t.db, { method: "sections", trees: inline })).stale).toBe(false);
  });

  it("opens the database read-only and never creates one", async () => {
    const missing = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "threadatlas-no-db-")), "none.db");
    await expect(prepareInWorker({ dbPath: missing, method: "topics" })).rejects.toBeInstanceOf(TreeUnavailableError);
    expect(fs.existsSync(missing)).toBe(false);
    fs.rmSync(path.dirname(missing), { recursive: true, force: true });
  });
});
