/**
 * `npm run diagnose:grouping [-- --full]` — D1 grouping comparison (`docs/spikes/d1-grouping/`).
 *
 * Reads the ThreadAtlas database read-only and prints, as JSON, how four theme rules cut the
 * map's own tree: the current rule (at most 15 themes), at most 20, at most 30, and one
 * coherence-aware alternative. For each: theme sizes, coverage, within-theme similarity,
 * negative-margin members and weak fits, and how the two largest current themes split. Then the
 * same measures by conversation length, and whether one vector per conversation misplaces long
 * conversations that move between subjects (a window probe, for measurement only). It prints
 * no conversation text, titles, identifiers or paths, writes no file and uses no network. The
 * production grouping is not changed. Review the output before sharing it.
 *
 * Uses the same database as the app (`DATABASE_URL`, or `data/threadatlas.db`). Best run with
 * the app stopped. Above 8,000 indexed conversations it stops unless `--full` is given.
 *
 * Run by Node 24 directly (type stripping): relative `.ts` imports, erasable syntax only.
 */
import path from "node:path";
import { assertDatabaseIsolation, resolveDatabasePath } from "../src/lib/db/path.ts";
import { errorCode, openReadOnly } from "../src/lib/diagnostics/diagnose.ts";
import { D1Report, runGroupingDiagnostics } from "../src/lib/diagnostics/grouping-run.ts";
import type { DbClient } from "../src/lib/db/client";

const HINTS: Record<string, string> = {
  DB_MISSING: "No ThreadAtlas database found. Run `npm run db:deploy` and import an export first.",
  DB_CONFIG: "DATABASE_URL is not a valid absolute `file:` path.",
  DB_ISOLATION: "Under a test runner only temporary databases can be read.",
  DB_BUSY: "The database is busy (an import or indexing run?). Stop the app or wait, then rerun.",
  DB_NEEDS_RECOVERY: "The database needs recovery after an interrupted write. Start ThreadAtlas once, then rerun.",
  DB_NOT_MIGRATED: "The database is not set up. Run `npm run db:deploy`.",
  NO_CONVERSATIONS: "Nothing has been imported yet.",
  INDEX_EMPTY: "Nothing has been indexed yet. Start indexing on the Import page first.",
  INDEX_INCOMPATIBLE: "The index was built by another version. Rebuild it on the Import page first.",
  TOO_FEW: "Fewer than three conversations are indexed; there is nothing to compare.",
  TOO_LARGE: "The archive is above the size guard; rerun with --full to compute it anyway.",
  DB_ERROR: "The database could not be read.",
};

const args = process.argv.slice(2);
if (args.some((a) => a !== "--full")) {
  process.stderr.write("Usage: npm run diagnose:grouping [-- --full]\n");
  process.exit(64);
}

const root = path.resolve(import.meta.dirname, "..");
let db: DbClient | null = null;
try {
  const dbPath = resolveDatabasePath({ env: process.env, root });
  assertDatabaseIsolation({ env: process.env, root, dbPath }); // under a test runner: temporary databases only
  db = openReadOnly(dbPath);
  const report = D1Report.parse(await runGroupingDiagnostics(db, { full: args.includes("--full"), warn: (m) => process.stderr.write(`Warning: ${m}\n`) }));
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} catch (e) {
  const code = errorCode(e);
  process.stderr.write(`diagnose:grouping failed: ${code}. ${HINTS[code] ?? HINTS.DB_ERROR}\n`);
  process.exitCode = 1;
} finally {
  await db?.$disconnect().catch(() => undefined);
}
