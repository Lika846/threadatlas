/**
 * G1f (opt-in): builds the synthetic archives the landscape's browser benchmark and screenshots
 * use (`e2e/landscape-bench.spec.ts`). Synthetic data only (`tests/helpers/landscape-archive.ts`),
 * indexed with the fake embedder's bag-of-words vectors (no model).
 *
 *   THREADATLAS_BENCH=1 THREADATLAS_LANDSCAPE_ARCHIVES=1000,3000,10000 npm run test:model -- landscape-archive
 *
 * Kept as `threadatlas-bench-keep/landscape-<n>.db` in the system temp directory; an archive
 * already complete (its `.done` marker) is left as it is. The browser benchmark runs a production server on a copy.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { importText } from "../../../../tests/helpers/import";
import { landscapeArchive } from "../../../../tests/helpers/landscape-archive";
import { migrateTestDatabase } from "../../../../tests/helpers/migrate";
import { fakeIndexEmbedder } from "../../../../tests/helpers/semantic-index";
import { exportText } from "../../../../tests/helpers/synthetic-export";
import { testEnv } from "../../../../tests/helpers/test-db";
import { createPrismaClient } from "../../db/client";
import { runIndexer } from "../index/indexer";

const root = process.cwd();
const KEEP = path.join(os.tmpdir(), "threadatlas-bench-keep");
const SIZES = (process.env.THREADATLAS_LANDSCAPE_ARCHIVES ?? "")
  .split(",")
  .map(Number)
  .filter((n) => Number.isInteger(n) && n > 0);
const RUN = process.env.THREADATLAS_BENCH === "1" && SIZES.length > 0;

describe.skipIf(!RUN)("landscape archives (G1f, synthetic)", { timeout: 60 * 60_000 }, () => {
  for (const n of SIZES)
    it(`landscape-${n}.db`, async () => {
      const file = path.join(KEEP, `landscape-${n}.db`);
      // Complete only once the marker exists; a partial build is started again.
      if (fs.existsSync(`${file}.done`)) return;
      fs.mkdirSync(KEEP, { recursive: true });
      for (const f of [file, `${file}-wal`, `${file}-shm`]) fs.rmSync(f, { force: true });
      migrateTestDatabase(file);
      const env = testEnv(file);
      const db = createPrismaClient({ env, root });
      const list = landscapeArchive(n);
      for (let i = 0; i < list.length; i += 2_000) expect((await importText(exportText(list.slice(i, i + 2_000)), { writer: { db, dbPath: file } })).complete).toBe(true);
      const reader = createPrismaClient({ env, root });
      const r = await runIndexer({ writer: { db, dbPath: file }, reader, openEmbedder: fakeIndexEmbedder({ vectors: "words" }) });
      await reader.$disconnect();
      await db.$disconnect();
      expect(r.status).toBe("finished");
      fs.writeFileSync(`${file}.done`, "");
    });
});
