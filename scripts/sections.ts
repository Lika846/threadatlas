/**
 * `npm run diagnose:sections [-- options]` — D2 section-based grouping experiment
 * (`docs/spikes/d2-sections/`).
 *
 * Reads the ThreadAtlas database read-only and prints, as JSON, the current conversation-level
 * grouping next to an experimental grouping of contiguous sections (turn-aligned similarity
 * dips in the existing chunk vectors). Numbers only: no text, titles, identifiers or paths. No
 * network, nothing stored, the production grouping unchanged.
 *
 * Options:
 *   --full                         compute above the size guard (8,000 sections)
 *   --min-chunks N  --min-turns N  --block N  --min-depth X  --min-secondary-weight X
 *   --review /absolute/file.txt    ALSO write a private review sample (titles, ranges, excerpts)
 *                                  to a new file outside the repository; never printed
 *   --review-size N                conversations in the review (default 20, at most 100)
 *
 * Uses the same database as the app (`DATABASE_URL`, or `data/threadatlas.db`). Best run with
 * the app stopped. Run by Node 24 directly (type stripping).
 */
import path from "node:path";
import { assertDatabaseIsolation, resolveDatabasePath } from "../src/lib/db/path.ts";
import { errorCode, openReadOnly } from "../src/lib/diagnostics/diagnose.ts";
import { checkReviewPath, ReviewPathError, runSections, SectionsReport, writeReview } from "../src/lib/diagnostics/sections-run.ts";
import type { SectionOptions } from "../src/lib/diagnostics/sections.ts";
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
  TOO_LARGE: "Too many sections for the size guard; rerun with --full to compute it anyway.",
  DB_ERROR: "The database could not be read.",
};
const USAGE = "Usage: npm run diagnose:sections [-- --full] [--min-chunks N] [--min-turns N] [--block N] [--min-depth X] [--min-secondary-weight X] [--review /absolute/path.txt [--review-size N]]\n";

function parse(argv: string[]) {
  const out: { full: boolean; review: string | null; reviewSize: number; sections: Partial<SectionOptions> } = { full: false, review: null, reviewSize: 20, sections: {} };
  const num = (v: string | undefined, int: boolean, min: number, max: number) => {
    const x = Number(v);
    if (v === undefined || !Number.isFinite(x) || x < min || x > max || (int && !Number.isInteger(x))) throw new Error("usage");
    return x;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--full") out.full = true;
    else if (a === "--review") out.review = argv[++i] ?? "";
    else if (a === "--review-size") out.reviewSize = num(argv[++i], true, 1, 100);
    else if (a === "--min-chunks") out.sections.minChunks = num(argv[++i], true, 1, 1000);
    else if (a === "--min-turns") out.sections.minTurns = num(argv[++i], true, 1, 100);
    else if (a === "--block") out.sections.block = num(argv[++i], true, 1, 100);
    else if (a === "--min-depth") out.sections.minDepth = num(argv[++i], false, 0, 4);
    else if (a === "--min-secondary-weight") out.sections.minSecondaryWeight = num(argv[++i], false, 0, 1);
    else throw new Error("usage");
  }
  return out;
}

let args: ReturnType<typeof parse>;
try {
  args = parse(process.argv.slice(2));
} catch {
  process.stderr.write(USAGE);
  process.exit(64);
}

const root = path.resolve(import.meta.dirname, "..");
let db: DbClient | null = null;
try {
  const reviewFile = args.review === null ? null : checkReviewPath(args.review, root); // before any work
  const dbPath = resolveDatabasePath({ env: process.env, root });
  assertDatabaseIsolation({ env: process.env, root, dbPath }); // under a test runner: temporary databases only
  db = openReadOnly(dbPath);
  const run = await runSections(db, { full: args.full, sections: args.sections, warn: (m) => process.stderr.write(`Warning: ${m}\n`) });
  const report = SectionsReport.parse(run.report);
  if (reviewFile) {
    const k = await writeReview(db, run, reviewFile, args.reviewSize);
    process.stderr.write(`Review file written: ${k} conversations. It holds private text; don't share or commit it.\n`);
  }
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} catch (e) {
  if (e instanceof ReviewPathError) {
    process.stderr.write(`diagnose:sections failed: REVIEW_PATH. ${e.message}\n`);
  } else {
    const code = errorCode(e);
    process.stderr.write(`diagnose:sections failed: ${code}. ${HINTS[code] ?? HINTS.DB_ERROR}\n`);
  }
  process.exitCode = 1;
} finally {
  await db?.$disconnect().catch(() => undefined);
}
