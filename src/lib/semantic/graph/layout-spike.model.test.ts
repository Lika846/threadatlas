/**
 * G1e.0 layout spike: exporter (opt-in). Writes, for each synthetic archive, what the layout
 * evaluation needs and nothing else: conversation ids, the production conversation vectors
 * (language-corrected; before and after centring), the production section map's theme
 * associations (configuration C), and the fixtures' own labels. No titles, message text or
 * passages are written. The layouts, metrics and images run outside the repository
 * (`docs/spikes/g1e0-layout/README.md`).
 *
 *   THREADATLAS_LAYOUT_SPIKE=1 THREADATLAS_LAYOUT_OUT=<absolute scratch dir> \
 *     npm run test:model -- layout-spike
 *
 * Archives (synthetic only, kept in the system temp directory as the benchmarks keep theirs):
 * - `labelled453`: the 453 hand-labelled mind-map v2 conversations alone, imported and indexed
 *   with the real model here on the first run (`threadatlas-bench-keep/labelled453.db`);
 * - `large2953`: the large archive kept by the section-map benchmark (`longLarge.db`: v2 plus
 *   2,500 long composites, `section-atlas.bench.model.test.ts`); skipped when absent. Composite
 *   labels are regenerated with the same deterministic builder.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeComposites } from "../../../../docs/spikes/d2-sections/composites.mts";
import type { Item } from "../../../../docs/spikes/mindmap/v3/shared-v3.mts";
import { importText } from "../../../../tests/helpers/import";
import { migrateTestDatabase } from "../../../../tests/helpers/migrate";
import { conversationWithTexts } from "../../../../tests/helpers/semantic-index";
import { BASE_TIME, exportText } from "../../../../tests/helpers/synthetic-export";
import { testEnv } from "../../../../tests/helpers/test-db";
import { createPrismaClient, type DbClient } from "../../db/client";
import { Embedder } from "../embedder";
import { runIndexer } from "../index/indexer";
import { resolveModelDir } from "../model-files";
import { currentSnapshot } from "../related/related-compute";
import { buildAtlas } from "../topics/atlas";

const root = process.cwd();
const OUT = process.env.THREADATLAS_LAYOUT_OUT ?? "";
const RUN = process.env.THREADATLAS_LAYOUT_SPIKE === "1" && path.isAbsolute(OUT);
const KEEP = path.join(os.tmpdir(), "threadatlas-bench-keep");

type V2 = { id: string; title: string; messages: { role: string; text: string }[] }[];
type Label = { theme: string; topic: string; theme2: string | null; topic2: string | null; oneoff: boolean };
const v2 = JSON.parse(fs.readFileSync(path.join(root, "docs/spikes/mindmap/v2/conversations.json"), "utf8")) as V2;
const labels = JSON.parse(fs.readFileSync(path.join(root, "docs/spikes/mindmap/v2/labels.json"), "utf8")) as Record<string, Label>;

/** As the section-map benchmark builds its v2 archive. */
const v2Archive = () => v2.map((c, i) => ({ ...conversationWithTexts(c.id, c.messages.map((m) => m.text), BASE_TIME + i), title: c.title }));

/** Fixture labels: themes and topics (first = main), kind ("short" for v2), one-off. */
type FixtureLabel = { kind: string; themes: string[]; topics: string[]; oneoff: boolean };
function fixtureLabels(): Map<string, FixtureLabel> {
  const out = new Map<string, FixtureLabel>();
  for (const [id, l] of Object.entries(labels))
    out.set(id, { kind: "short", themes: [l.theme, ...(l.theme2 ? [l.theme2] : [])], topics: [l.topic, ...(l.topic2 ? [l.topic2] : [])], oneoff: l.oneoff });
  // The benchmark's composites ({ count: 2500 }), regenerated deterministically.
  const base = v2.map((c) => {
    const l = labels[c.id]!;
    return { id: c.id, title: c.title, messages: c.messages.map((m) => m.text), chunks: c.messages.map((m, msg) => ({ msg, role: m.role })), themes: [l.theme, ...(l.theme2 ? [l.theme2] : [])], topics: [l.topic, ...(l.topic2 ? [l.topic2] : [])], oneoff: l.oneoff } as unknown as Item;
  });
  let n = 0;
  for (let seed = 1; n < 2500; seed++)
    for (const conv of makeComposites(base, seed)) {
      if (n >= 2500) break;
      out.set(`long-${conv.item.id}`, { kind: conv.kind, themes: conv.target.length > 0 ? [...conv.target, ...(conv.digression ? [conv.digression] : [])] : conv.item.themes, topics: conv.item.topics, oneoff: false });
      n++;
    }
  return out;
}

async function labelledDb(): Promise<DbClient> {
  const file = path.join(KEEP, "labelled453.db");
  if (fs.existsSync(file)) return createPrismaClient({ env: testEnv(file), root });
  fs.mkdirSync(KEEP, { recursive: true });
  migrateTestDatabase(file);
  const env = testEnv(file);
  const db = createPrismaClient({ env, root });
  expect((await importText(exportText(v2Archive()), { writer: { db, dbPath: file } })).complete).toBe(true);
  const reader = createPrismaClient({ env, root });
  const modelDir = resolveModelDir({ env: process.env, root });
  const r = await runIndexer({ writer: { db, dbPath: file }, reader, openEmbedder: () => Embedder.start({ modelDir }) });
  await reader.$disconnect();
  expect(r.status).toBe("finished");
  return db;
}

async function exportArchive(name: string, db: DbClient, fixture: Map<string, FixtureLabel>) {
  const snapshot = await currentSnapshot(db);
  expect(snapshot).not.toBeNull();
  const { cv } = snapshot!;
  const rows = await db.conversation.findMany({ select: { id: true, sourceId: true } });
  const sourceId = new Map(rows.map((r) => [r.id, r.sourceId]));
  const atlas = await buildAtlas(db, { method: "sections", experiments: false });
  const themeIndex = new Map(atlas.themes.map((t, i) => [t.id, i]));
  const assoc = new Map<string, { primary: number | null; secondary: number[] }>();
  if (atlas.sections) {
    for (const a of atlas.sections.associations) {
      const p = a.themes.find((t) => t.primary);
      assoc.set(a.conversationId, { primary: p ? (themeIndex.get(p.theme) ?? null) : null, secondary: a.themes.filter((t) => !t.primary).map((t) => themeIndex.get(t.theme)).filter((x): x is number => x !== undefined) });
    }
  } else {
    atlas.themes.forEach((t, i) => t.typical.forEach((c) => assoc.set(c.id, { primary: i, secondary: [] })));
  }
  const n = cv.ids.length;
  const dims = cv.vectors[0]!.length;
  const pack = (vs: readonly Float64Array[]) => {
    const b = new Float64Array(n * dims);
    vs.forEach((v, i) => b.set(v, i * dims));
    return Buffer.from(b.buffer);
  };
  const dir = path.join(OUT, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "vectors.f64"), pack(cv.vectors));
  fs.writeFileSync(path.join(dir, "centred.f64"), pack(cv.centred));
  const conversations = cv.ids.map((id) => {
    const sid = sourceId.get(id)!;
    const f = fixture.get(sid) ?? null;
    const a = assoc.get(id) ?? { primary: null, secondary: [] };
    return { key: sid, theme: a.primary, secondary: a.secondary, label: f };
  });
  const meta = { name, n, dims, stateKey: snapshot!.cache.key, method: atlas.method, config: atlas.sections?.config ?? null, fallback: atlas.fallback ?? null, themes: atlas.themes.length, conversations };
  fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(meta));
  return { n, themes: atlas.themes.length, labelled: conversations.filter((c) => c.label).length, method: atlas.method };
}

describe.runIf(RUN)("G1e.0 layout spike export", () => {
  const fixture = fixtureLabels();
  it("labelled453", { timeout: 1_800_000 }, async () => {
    const db = await labelledDb();
    expect((await exportArchive("labelled453", db, fixture)).labelled).toBe(453);
    await db.$disconnect();
  });
  it.runIf(fs.existsSync(path.join(KEEP, "longLarge.db")))("large2953", { timeout: 1_800_000 }, async () => {
    const db = createPrismaClient({ env: testEnv(path.join(KEEP, "longLarge.db")), root });
    expect((await exportArchive("large2953", db, fixture)).labelled).toBeGreaterThan(2900);
    await db.$disconnect();
  });
});
