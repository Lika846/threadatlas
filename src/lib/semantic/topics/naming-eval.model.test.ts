/**
 * D4.1d.1 naming evaluation (opt-in): the original and the improved theme names
 * (`concept-names.ts`, `theme-labels.ts`) on fixed memberships and on every map, with the
 * grouping held fixed. Synthetic data only, temporary databases, the real model and indexer.
 *
 *   THREADATLAS_NAMING_EVAL=dev,independent THREADATLAS_NAMING_REPORT=<dir> npm run test:model -- naming-eval
 *
 * Skipped otherwise. Two sets:
 * - **`dev`:** the D4.1d audit's fixture (`docs/spikes/d4.1d-naming/fixtures.json`), on which the
 *   improved rule's thresholds were set (development evidence);
 * - **`independent`:** `docs/spikes/d4.1d1-naming/fixtures.json`, written with its accepted
 *   labels before its first run, after the rule and thresholds were frozen.
 *
 * For each set:
 * 1. **Fixed memberships:** each fixture cluster named as it is, by both rules, with diagnostics
 *    (centred similarities, the members' own names and the parts' similarity).
 * 2. **Maps:** the conversation map and the section map in configurations A, B and C with map
 *    experiments enabled, each theme judged against its majority cluster (by its conversations,
 *    or on the section map by its sections, each section's cluster read from its messages).
 * 3. **Invariance:** with experiments enabled and disabled, and under both namings, every
 *    grouping, topic, association and section is identical; only names differ.
 * 4. **Long conversations:** how many sections each splits into, and how each part's theme is
 *    named.
 *
 * Verdicts (`judge`): a label is *correct* when it fits what the cluster expects (a subject's
 * accepted broad name; "mixed" for a heterogeneous cluster; a content name for a subject the
 * vocabulary lacks), *misleading* when it presents a vocabulary subject (or a mixed pair) that
 * doesn't fit, and a *fallback* otherwise (a content name where a subject was expected: not
 * wrong, not specific). Qualifiers: *appropriate* when listed for the cluster, *forced* when the
 * cluster expects none, *other* otherwise; *omitted* when there is none.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importText } from "../../../../tests/helpers/import";
import { migrateTestDatabase } from "../../../../tests/helpers/migrate";
import { conversationWithTexts } from "../../../../tests/helpers/semantic-index";
import { BASE_TIME, exportText } from "../../../../tests/helpers/synthetic-export";
import { testEnv } from "../../../../tests/helpers/test-db";
import { createPrismaClient, type DbClient } from "../../db/client";
import { chunkVector, correctedVectors, type CorrectedVectors } from "../conversation-vectors";
import { Embedder } from "../embedder";
import { CODE_INDEX_CONFIG } from "../index/config";
import { runIndexer } from "../index/indexer";
import { resolveModelDir } from "../model-files";
import { currentVectors, type VectorCache } from "../search/vector-cache";
import { buildAtlas, conversationLangs, dropAtlasCache, type Atlas } from "./atlas";
import { withNaming } from "./atlas-view";
import { conceptVectors, nameThemes } from "./concept-names";
import { createNamer, typicalTitles } from "./naming";
import type { SectionConfig } from "./section-config";
import { chunkSpace, createLabeler, distinguishLabels, LABEL_RULE, LABEL_RULE_VERSION, labelThemes, labelVocabulary, rankedNames, similarity, type ChunkSpace, type LabelVocabulary, type ThemeLabel } from "./theme-labels";

const SETS = { dev: "docs/spikes/d4.1d-naming/fixtures.json", independent: "docs/spikes/d4.1d1-naming/fixtures.json" } as const;
type SetName = keyof typeof SETS;
const requested = (process.env.THREADATLAS_NAMING_EVAL ?? "").split(",").filter((s): s is SetName => s in SETS);
const root = process.cwd();
const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

type Part = { cluster: string; messages: string[] };
type Fixture = { id: string; cluster?: string; subject?: string; lang: string; title: string; messages?: string[]; parts?: Part[] };
/** `either`: a map theme holding two clusters, where a fitting subject or a fitting mixed label are both fair. */
type Expect = "subject" | "mixed" | "unmatched" | "either";
/** `subjects`: broad names a mixed label may name (default: none beyond the clusters present). */
type Spec = { probe: string; accepted: string[]; qualifiers?: string[]; noQualifier?: boolean; expect?: Expect; subjects?: string[] };
type Fixtures = { clusters: Record<string, Spec>; conversations: Fixture[] };
/** Development diagnostics only: pairs of the audit fixture's clusters merged into one, genuinely mixed by construction. */
const DEV_MERGES = [
  ["bread", "webdev"],
  ["health", "fitness"],
  ["family", "writing"],
  ["radio", "ml"],
  ["fitness", "family"],
  ["ml", "webdev"],
] as const;
const expectOf = (s: Spec): Expect => s.expect ?? (s.accepted.length === 0 ? "unmatched" : "subject");

/** A label as judged: the improved label, or the original name read as one. */
type Judged = { name: string; kind: ThemeLabel["kind"]; broad: string | null; qualifier: string | null; subjects?: string[] };
const original = (name: string, vocabulary: boolean): Judged => ({ name, kind: vocabulary ? "subject" : "unmatched", broad: vocabulary ? name : null, qualifier: null });

type Verdict = { verdict: "correct" | "misleading" | "fallback"; qualifier: "appropriate" | "forced" | "other" | "omitted" | null };
/**
 * - a subject: correct when accepted, else misleading;
 * - mixed: correct when a mixed label is expected and each subject it names is accepted (by a
 *   cluster present, `spec.subjects`), else misleading;
 * - a content name: correct for a subject the vocabulary lacks, a fallback otherwise.
 */
function judge(label: Judged, spec: Spec): Verdict {
  const expected = expectOf(spec);
  let verdict: Verdict["verdict"];
  if (label.kind === "subject") verdict = spec.accepted.includes(label.broad!) ? "correct" : "misleading";
  else if (label.kind === "mixed") verdict = (expected === "mixed" || expected === "either") && (label.subjects ?? []).every((s) => (spec.subjects ?? []).includes(s)) ? "correct" : "misleading";
  else verdict = expected === "unmatched" ? "correct" : "fallback";
  let qualifier: Verdict["qualifier"] = null;
  if (label.kind === "subject" && verdict === "correct") qualifier = label.qualifier === null ? "omitted" : spec.noQualifier ? "forced" : (spec.qualifiers ?? []).includes(label.qualifier) ? "appropriate" : "other";
  return { verdict, qualifier };
}

function summary(verdicts: readonly Verdict[], labels: readonly Judged[]) {
  const n = verdicts.length;
  const count = (v: Verdict["verdict"]) => verdicts.filter((x) => x.verdict === v).length;
  const q = (v: NonNullable<Verdict["qualifier"]>) => verdicts.filter((x) => x.qualifier === v).length;
  return {
    labels: n,
    correct: count("correct"),
    misleading: count("misleading"),
    fallbackVerdicts: count("fallback"),
    /** Labels that are not a vocabulary subject (mixed or content names). */
    nonSubject: labels.filter((l) => l.kind !== "subject").length,
    mixed: labels.filter((l) => l.kind === "mixed").length,
    qualifiers: { appropriate: q("appropriate"), other: q("other"), forced: q("forced"), omitted: q("omitted") },
  };
}

for (const set of Object.keys(SETS) as SetName[]) {
  const run = requested.includes(set);
  const file = path.join(root, SETS[set]);
  const fixtures = run ? (JSON.parse(fs.readFileSync(file, "utf8")) as Fixtures) : { clusters: {}, conversations: [] };
  const report: Record<string, unknown> = { set, rule: { version: LABEL_RULE_VERSION, ...LABEL_RULE } };
  let dir: string;
  let db: DbClient;
  let cache: VectorCache;
  let cv: CorrectedVectors;
  let vocab: LabelVocabulary;
  let space: ChunkSpace;
  /** Per conversation (cv order): its fixture and each message's cluster. */
  let fx: Fixture[];
  let msgCluster: string[][];
  let rowIndex: Map<string, number>;
  let namer: ReturnType<typeof createNamer>;

  const clusterOfMessages = (i: number, from: number, to: number) => {
    const count = new Map<string, number>();
    for (let m = from; m <= to; m++) {
      const k = msgCluster[i]![m];
      if (k) count.set(k, (count.get(k) ?? 0) + 1);
    }
    return [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null;
  };

  describe.skipIf(!run)(`naming evaluation (D4.1d.1): ${set}`, { timeout: 600_000 }, () => {
    beforeAll(async () => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), `threadatlas-naming-${set}-`));
      const dbFile = path.join(dir, "naming.db");
      migrateTestDatabase(dbFile);
      const env = testEnv(dbFile);
      db = createPrismaClient({ env, root });
      const texts = (c: Fixture) => c.messages ?? c.parts!.flatMap((p) => p.messages);
      const list = fixtures.conversations.map((c, i) => ({ ...conversationWithTexts(c.id, texts(c), BASE_TIME + i * 60), title: c.title }));
      expect((await importText(exportText(list), { writer: { db, dbPath: dbFile } })).complete).toBe(true);
      const reader = createPrismaClient({ env, root });
      const r = await runIndexer({ writer: { db, dbPath: dbFile }, reader, openEmbedder: () => Embedder.start({ modelDir: resolveModelDir({ env: process.env, root }) }) });
      await reader.$disconnect();
      expect(r.status).toBe("finished");
      const v = await currentVectors(db, { embeddingVersion: CODE_INDEX_CONFIG.embeddingVersion, chunkerVersion: CODE_INDEX_CONFIG.chunkerVersion });
      if (!v.ok) throw new Error("no vectors");
      cache = v.cache;
      cv = await correctedVectors(db, cache);
      const lv = labelVocabulary();
      if (!lv) throw new Error("the vocabulary's vectors don't match the model");
      vocab = lv;
      const rows = await db.conversation.findMany({ select: { id: true, sourceId: true, title: true } });
      const byRow = new Map(rows.map((x) => [x.id, x]));
      const fixtureOf = new Map(fixtures.conversations.map((f) => [f.id, f]));
      fx = cv.ids.map((id) => fixtureOf.get(byRow.get(id)!.sourceId)!);
      msgCluster = fx.map((f) => (f.parts ? f.parts.flatMap((p) => p.messages.map(() => p.cluster)) : f.messages!.map(() => f.subject ?? f.cluster!)));
      rowIndex = new Map(cv.ids.map((id, i) => [id, i]));
      space = chunkSpace(
        cache.dims,
        cv.ids.length,
        (i) => cv.chunks[i]!.filter((c) => c.used).map((c) => c.index),
        (c) => chunkVector(cache, c),
      );
      const langs = conversationLangs(cv);
      namer = createNamer(cv.ids.map((id, i) => ({ title: byRow.get(id)!.title, text: "", lang: langs[i] })));
      report.conversations = fx.length;
      report.chunks = cv.chunks.reduce((n, cs) => n + cs.filter((c) => c.used).length, 0);
    }, 600_000);

    afterAll(async () => {
      const out = process.env.THREADATLAS_NAMING_REPORT;
      if (out) {
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(path.join(out, `naming-eval-${set}.json`), `${JSON.stringify(report, null, 2)}\n`);
      }
      await db?.$disconnect();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    });

    it("fixed memberships: original and improved names, with diagnostics", () => {
      const own = Object.keys(fixtures.clusters).filter((k) => fx.some((f) => f.cluster === k));
      // Development set only: pairs of its clusters merged into one, as genuinely mixed probes for calibrating the mixed test.
      const merges = set === "dev" ? DEV_MERGES.filter((m) => m.every((k) => own.includes(k))) : [];
      const clusters = [...own, ...merges.map((m) => m.join("+"))];
      const specOf = (k: string): Spec => {
        if (fixtures.clusters[k]) return fixtures.clusters[k];
        // A merge: a broad name both clusters accept is a fair name; otherwise it should read as mixed.
        const [a, b] = k.split("+").map((x) => fixtures.clusters[x]!.accepted);
        const shared = a!.filter((n) => b!.includes(n));
        return { probe: "merged clusters (development diagnostics)", accepted: shared, expect: shared.length > 0 ? "either" : "mixed", subjects: [...a!, ...b!] };
      };
      const members = clusters.map((k) => fx.flatMap((f, i) => (k.split("+").includes(f.cluster ?? "") ? [i] : [])));
      const content = (g: number) => ({ words: namer.name(members[g]!).words, title: typicalTitles(members[g]!.map((i) => fx[i]!.title), 1)[0] ?? null });
      const raw = members.map((m) => {
        const sum = new Float64Array(cache.dims);
        for (const i of m) for (const c of cv.chunks[i]!) if (c.used) chunkVector(cache, c.index).forEach((x, d) => (sum[d]! += x));
        return sum;
      });
      // The original rule over the fixture's clusters together (each name once among them); each merged probe alone.
      const originals = [...nameThemes(raw.slice(0, own.length), conceptVectors()), ...raw.slice(own.length).map((r) => nameThemes([r], conceptVectors())[0] ?? null)];
      // The fixture's own clusters as one map; each merged probe on its own (they overlap the clusters).
      const ownCount = own.length;
      const improved = [
        ...distinguishLabels(
          labelThemes(members.slice(0, ownCount), space, vocab, content),
          content,
        ),
        ...members.slice(ownCount).map((m, j) => labelThemes([m], space, vocab, () => content(ownCount + j))[0]!),
      ];
      const rows = clusters.map((k, g) => {
        const spec = specOf(k);
        const o = originals[g] ?? null;
        const oj = original(o ?? (content(g).words.join(", ") || content(g).title || "Untitled conversations"), o !== null);
        const v = space.meanOf(members[g]!)!;
        const mine = members[g]!.map((i) => {
          const m = space.meanOf([i])!;
          const r = rankedNames(m, vocab.broad);
          return { name: r[0]!.name, similarity: r[0]!.similarity, margin: round(r[0]!.similarity - r[1]!.similarity), specific: rankedNames(m, vocab.specific)[0]!.name };
        });
        // What the mixed test sees: the members by their own nearest broad name, and the two largest parts' similarity.
        const byName = new Map<string, number[]>();
        mine.forEach((m, j) => byName.set(m.name, [...(byName.get(m.name) ?? []), members[g]![j]!]));
        const parts = [...byName].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1));
        const specific = rankedNames(v, vocab.specific).slice(0, 3);
        return {
          cluster: k,
          probe: spec.probe,
          expect: expectOf(spec),
          original: { name: oj.name, ...judge(oj, spec) },
          improved: { ...improved[g]!, ...judge(improved[g]!, spec) },
          diagnostics: {
            broad: rankedNames(v, vocab.broad).slice(0, 3),
            specific,
            specificShare: round(mine.filter((m) => m.specific === specific[0]!.name).length / mine.length, 2),
            members: mine,
            ownBroad: parts.map(([name, us]) => ({ name, members: us.length })),
            split: createLabeler(space, vocab).splitOf(members[g]!),
            // Reference for the mixed test: the similarity of the cluster's two halves (alternate members), one subject when the cluster is coherent.
            halfSimilarity: members[g]!.length >= 4 ? similarity(space.meanOf(members[g]!.filter((_, j) => j % 2 === 0))!, space.meanOf(members[g]!.filter((_, j) => j % 2 === 1))!) : null,
          },
        };
      });
      const judged = (which: "original" | "improved") => rows.map((r) => r[which] as Verdict);
      report.fixed = {
        clusters: rows,
        summary: {
          original: summary(
            judged("original"),
            rows.map((r) => original(r.original.name, originals[clusters.indexOf(r.cluster)] !== null)),
          ),
          improved: summary(judged("improved"), improved),
        },
      };
      expect(rows.length).toBeGreaterThan(0);
    });

    it("maps: every theme of the conversation map and of configurations A, B and C, under both namings", async () => {
      const maps: Record<string, unknown> = {};
      const totals: Record<string, unknown> = {};
      const atlases: Record<string, Atlas> = {};
      dropAtlasCache();
      atlases.conversations = await buildAtlas(db, { method: "topics", experiments: true });
      for (const config of ["baseline", "adaptive", "adaptive-votes"] as SectionConfig[]) atlases[`sections-${config}`] = await buildAtlas(db, { method: "sections", config, experiments: true });
      for (const [map, atlas] of Object.entries(atlases)) {
        const themes = atlas.themes.map((t) => {
          // Units: conversations (each by its main cluster), or the theme's sections (by their messages).
          const units: string[] = atlas.sections
            ? atlas.sections.sections
                .filter((s) => s.theme === t.id)
                .map((s) => clusterOfMessages(rowIndex.get(s.conversationId)!, Number(s.firstSourceNodeId.slice(1)) - 1, Number(s.lastSourceNodeId.slice(1)) - 1)!)
            : t.typical.map((c) => {
                const i = rowIndex.get(c.id)!;
                return clusterOfMessages(i, 0, msgCluster[i]!.length - 1)!;
              });
          const counts = [...new Set(units)].map((k) => ({ k, n: units.filter((x) => x === k).length })).sort((a, b) => b.n - a.n || (a.k < b.k ? -1 : 1));
          const purity = counts.length > 0 ? counts[0]!.n / units.length : 0;
          const majority = counts[0]?.k ?? null;
          // A theme whose second cluster holds at least two units and 20% of them is heterogeneous: a mixed label naming
          // subjects of its clusters is fair, and so is a subject that fits its largest cluster.
          const base: Spec = majority ? fixtures.clusters[majority]! : { probe: "", accepted: [] };
          const heterogeneous = counts.length >= 2 && counts[1]!.n >= 2 && counts[1]!.n >= 0.2 * units.length;
          const present = counts.flatMap((x) => [...fixtures.clusters[x.k]!.accepted, ...(fixtures.clusters[x.k]!.subjects ?? [])]);
          const spec: Spec = heterogeneous ? { probe: "heterogeneous theme", accepted: expectOf(base) === "subject" ? base.accepted : [], expect: "either", subjects: present } : { ...base, subjects: [...(base.subjects ?? []), ...present] };
          const oj = original(t.name, t.nameSource === "vocabulary");
          const ij: Judged = t.improved ?? oj;
          return { original: { name: t.name, ...judge(oj, spec) }, improved: { name: ij.name, kind: ij.kind, ...judge(ij, spec) }, units: units.length, clusters: Object.fromEntries(counts.map((x) => [x.k, x.n])), purity: round(purity, 2), expect: expectOf(spec), oj, ij };
        });
        maps[map] = themes.map((x) => ({ ...x, oj: undefined, ij: undefined }));
        totals[map] = {
          original: summary(
            themes.map((x) => x.original),
            themes.map((x) => x.oj),
          ),
          improved: summary(
            themes.map((x) => x.improved),
            themes.map((x) => x.ij),
          ),
        };
      }
      report.maps = maps;
      report.mapSummary = totals;

      // Long conversations: their sections (configuration A) and each part's theme name per map.
      const long = fx.flatMap((f, i) => (f.parts ? [i] : []));
      report.long = long.map((i) => {
        const id = cv.ids[i]!;
        const perMap = Object.fromEntries(
          Object.entries(atlases)
            .filter(([, a]) => a.sections)
            .map(([map, a]) => {
              const named = new Map(a.themes.map((t) => [t.id, t]));
              return [
                map,
                a.sections!.sections
                  .filter((s) => s.conversationId === id)
                  .map((s) => {
                    const k = clusterOfMessages(i, Number(s.firstSourceNodeId.slice(1)) - 1, Number(s.lastSourceNodeId.slice(1)) - 1)!;
                    const t = s.theme ? named.get(s.theme) : undefined;
                    const spec = fixtures.clusters[k]!;
                    return { cluster: k, messages: [s.firstSourceNodeId, s.lastSourceNodeId], original: t ? { name: t.name, ...judge(original(t.name, t.nameSource === "vocabulary"), spec) } : null, improved: t?.improved ? { name: t.improved.name, ...judge(t.improved, spec) } : null };
                  }),
              ];
            }),
        );
        return { id: fx[i]!.id, parts: fx[i]!.parts!.map((p) => p.cluster), sections: (perMap["sections-baseline"] as unknown[] | undefined)?.length ?? 0, perMap };
      });
      expect(Object.keys(maps)).toHaveLength(4);
    });

    it("invariance: naming never changes a group, a topic, an association or a section", async () => {
      // Everything but names, in a comparable form.
      const shape = (a: Atlas) =>
        JSON.stringify({
          method: a.method,
          themes: a.themes.map((t) => ({ id: t.id, typical: t.typical.map((c) => c.id), topics: t.topics.map((p) => [p.id, p.conversations.map((c) => c.id)]), loose: t.loose.map((c) => c.id), secondary: t.secondary?.map((c) => c.id) })),
          other: a.other.map((c) => c.id),
          sections: a.sections ? { ...a.sections, config: undefined } : null,
        });
      const checks: Record<string, boolean> = {};
      for (const [method, config] of [
        ["topics", "baseline"],
        ["sections", "baseline"],
        ["sections", "adaptive"],
        ["sections", "adaptive-votes"],
      ] as const) {
        dropAtlasCache();
        const on = await buildAtlas(db, { method, config, experiments: true });
        const asOriginal = withNaming(on, "original");
        const asImproved = withNaming(on, "improved");
        checks[`${method}:${config}:namings`] = shape(asOriginal) === shape(asImproved) && asOriginal === on && asImproved.themes.every((t) => t.name === (t.improved?.name ?? t.name));
        // Production (D4.1e): experiments off is the conversation map, or the section map in C, with the same names and labels as with them on.
        if (method === "topics" || config === "adaptive-votes") {
          dropAtlasCache();
          const off = await buildAtlas(db, { method, experiments: false });
          checks[`${method}:experiments-on-off`] = shape(off) === shape(on) && off.themes.every((t, k) => t.name === on.themes[k]!.name && t.improved?.name === on.themes[k]!.improved?.name);
        }
      }
      report.invariance = checks;
      expect(Object.values(checks).every(Boolean)).toBe(true);
    });
  });
}
