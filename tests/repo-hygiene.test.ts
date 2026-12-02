/**
 * Publication backstops: private notes and real-data outputs can't enter the repository by
 * accident.
 * - The ignore rules are checked on synthetic path names; nothing is created.
 * - No tracked, staged or committable file has a private-output name. This also catches a
 *   forced `git add -f`, which `.gitignore` alone would let through.
 * Skipped outside a Git checkout.
 */
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const git = (args: string[], input?: string) => spawnSync("git", args, { encoding: "utf8", input });
const inRepo = git(["rev-parse", "--is-inside-work-tree"]).stdout.trim() === "true";

/** What `git check-ignore` says about each path (no file needs to exist). */
function ignored(paths: string[]): Set<string> {
  const r = git(["check-ignore", "--no-index", "--stdin"], paths.join("\n") + "\n");
  return new Set(r.stdout.split("\n").filter(Boolean));
}

const MUST_IGNORE = [
  "docs/internal/PROGRESS.md",
  "docs/internal/d4.0-review.md",
  "d2-report.json",
  "hierarchy-report-2.json",
  "docs/spikes/d3d-hierarchy/d3d-report.json",
  "d2-review.txt",
  "notes/section-review.txt",
  "notes.private.md",
  "private/summary.json",
  "reports/hierarchy.json",
  "threadatlas.db",
  "data/threadatlas.db",
  "conversations.json",
  "export.zip",
  ".env",
  ".claude/settings.local.json",
];

// Public files with nearby names: they must stay committable.
const MUST_STAY_PUBLIC = [
  "docs/spikes/d3d-hierarchy/results/heldout.json",
  "docs/spikes/d3d-hierarchy/fixtures/scenarios.json",
  "docs/adr/0003-section-based-grouping.md",
  "docs/d4.1-implementation-plan.md",
  "docs/PROGRESS.md",
  "docs/ui-review/2026-11-18/README.md",
  "src/lib/import/report.ts",
  ".env.example",
];

/** Names that only private outputs have. */
const PRIVATE_NAME = [
  /^docs\/internal\//,
  /^(private|reports)\//,
  /-report[^/]*\.json$/,
  /review[^/]*\.txt$/,
  /\.private\./,
  /\.(db|db-journal|db-wal|db-shm|sqlite3?)$/,
];

describe.skipIf(!inRepo)("repository hygiene", () => {
  it("ignores private notes, reports, review files and databases", () => {
    const hit = ignored(MUST_IGNORE);
    expect(MUST_IGNORE.filter((p) => !hit.has(p))).toEqual([]);
  });

  it("keeps the public documents and spike results committable", () => {
    expect([...ignored(MUST_STAY_PUBLIC)]).toEqual([]);
  });

  it("has no tracked, staged or committable file with a private-output name", () => {
    const files = [
      ...git(["ls-files", "--cached"]).stdout.split("\n"),
      ...git(["ls-files", "--others", "--exclude-standard"]).stdout.split("\n"),
    ].filter(Boolean);
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((f) => PRIVATE_NAME.some((re) => re.test(f)))).toEqual([]);
  });
});
