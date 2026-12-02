/**
 * `npm run diagnose [-- --full]` — D0 real-archive diagnostics (`docs/spikes/d0-diagnostics/`).
 *
 * Reads the ThreadAtlas database read-only and prints aggregate numbers as JSON: archive size,
 * conversations per year, language shares, similarity distributions, related links per
 * conversation, map sizes and where links cross topics and themes, and time and memory. It
 * prints no conversation text, titles, identifiers or paths, writes no file and uses no network.
 * Review the output before sharing it.
 *
 * Uses the same database as the app (`DATABASE_URL`, or `data/threadatlas.db`). Best run with
 * the app stopped; a running import or indexing run can make it wait (DB_BUSY). `--full`
 * computes the map above 8,000 indexed conversations, after printing its estimate (the distance
 * matrix only, not the process's total memory). Above 2,000 it warns that the related lists,
 * which compare every pair, take time growing with n².
 *
 * Run by Node 24 directly (type stripping): relative `.ts` imports, erasable syntax only.
 */
import path from "node:path";
import { assertDatabaseIsolation, resolveDatabasePath } from "../src/lib/db/path.ts";
import { DiagnosticsReport, diagnose, errorCode, openReadOnly } from "../src/lib/diagnostics/diagnose.ts";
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
  DB_ERROR: "The database could not be read.",
};

const args = process.argv.slice(2);
if (args.some((a) => a !== "--full")) {
  process.stderr.write("Usage: npm run diagnose [-- --full]\n");
  process.exit(64);
}

const root = path.resolve(import.meta.dirname, "..");
let db: DbClient | null = null;
try {
  const dbPath = resolveDatabasePath({ env: process.env, root });
  assertDatabaseIsolation({ env: process.env, root, dbPath }); // under a test runner: temporary databases only
  db = openReadOnly(dbPath);
  const report = DiagnosticsReport.parse(await diagnose(db, { full: args.includes("--full"), warn: (m) => process.stderr.write(`Warning: ${m}\n`) }));
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} catch (e) {
  const code = errorCode(e);
  process.stderr.write(`diagnose failed: ${code}. ${HINTS[code] ?? HINTS.DB_ERROR}\n`);
  process.exitCode = 1;
} finally {
  await db?.$disconnect().catch(() => undefined);
}
