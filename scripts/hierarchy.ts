/**
 * `npm run diagnose:hierarchy [-- options]` — D3d hierarchy and subject coverage (`docs/spikes/d3d-hierarchy/`).
 *
 * Reads the ThreadAtlas database read-only and prints, as JSON, D2's sections, tree and topics
 * (unchanged) cut into themes four ways with frozen parameters (D2, the theme-count control, the
 * adaptive cut, topic-first): theme sizes, sections and conversations left without a theme, fit,
 * agreement with D2, D2 themes split or merged, and what D3c's frozen chunk votes would add on
 * each. No message text is read. Numbers only: no text, titles, identifiers or paths. No network,
 * nothing stored, the production grouping unchanged. There is no review output.
 *
 * Options: --full (above the 8,000-section guard), --min-chunks N, --min-turns N, --block N,
 * --min-depth X, --min-secondary-weight X (D2's section options; defaults as D2).
 *
 * Uses the same database as the app (`DATABASE_URL`, or `data/threadatlas.db`). Run it in a
 * separate terminal with the app stopped, never from a shell that starts Claude Code
 * (`docs/spikes/d2-sections/README.md`, "Running it on a real archive").
 */
import path from "node:path";
import { assertDatabaseIsolation, resolveDatabasePath } from "../src/lib/db/path.ts";
import { errorCode, openReadOnly } from "../src/lib/diagnostics/diagnose.ts";
import { HierarchyReport, runHierarchy } from "../src/lib/diagnostics/hierarchy-run.ts";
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
const USAGE = "Usage: npm run diagnose:hierarchy [-- --full] [--min-chunks N] [--min-turns N] [--block N] [--min-depth X] [--min-secondary-weight X]\n";

function parse(argv: string[]) {
  const out: { full: boolean; sections: Partial<SectionOptions> } = { full: false, sections: {} };
  const num = (v: string | undefined, int: boolean, min: number, max: number) => {
    const x = Number(v);
    if (v === undefined || !Number.isFinite(x) || x < min || x > max || (int && !Number.isInteger(x))) throw new Error("usage");
    return x;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--full") out.full = true;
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
  const dbPath = resolveDatabasePath({ env: process.env, root });
  assertDatabaseIsolation({ env: process.env, root, dbPath }); // under a test runner: temporary databases only
  db = openReadOnly(dbPath);
  const report = HierarchyReport.parse(await runHierarchy(db, { full: args.full, sections: args.sections, warn: (m) => process.stderr.write(`Warning: ${m}\n`) }));
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} catch (e) {
  const code = errorCode(e);
  process.stderr.write(`diagnose:hierarchy failed: ${code}. ${HINTS[code] ?? HINTS.DB_ERROR}\n`);
  process.exitCode = 1;
} finally {
  await db?.$disconnect().catch(() => undefined);
}
