# ThreadAtlas — Progress

A summary of where ThreadAtlas stands, the main design decisions and the known issues.
Plans: `PROJECT_PLAN.md` (original roadmap) and `docs/IMPLEMENTATION_PLAN.md` (detailed plan).
Design records: `docs/adr/`. Experiments and evaluation reports: `docs/spikes/`.

The task-by-task development log is kept privately. Older documents refer to its entries:
tasks (M1.4, M5.1b-2…), amendments and decisions (A…, D…), questions (Q…) and
reconstructed rules (R…). The decisions that shaped the product are summarised below, and
the sections that other documents cite (*M1 exit audit*, *M2.0 spike*, *M2 exit check*,
*Prisma verification*, *Migrating an existing database*) are kept here in short form.

_Last updated: 2026-12-06_

## Status

| Milestone | Status |
| --- | --- |
| M0 — Architecture and scaffold | ✅ Done (2026-11-03). ADR 0001 |
| M1 — Import and browse | ✅ Done (2026-11-07). See *M1 exit audit* |
| M2 — Keyword search (SQLite FTS5) | ✅ Done (2026-11-09). See *M2 exit check* |
| M3 — Theme grouping | ⚪ Not started (after M5) |
| M4 — Interactive map | 🟡 Map-first layout: themes and topics in a synchronized outline, map and panel, state in the URL, keyboard-accessible, list-first on phones (2026-11-19). Experimental: settings chosen on synthetic data. Since D4.1e (ADR 0003 decision 8, awaiting review): the map groups topical sections by default, so a conversation can belong to several themes (adaptive themes, chunk-vote associations), with improved theme names; whole conversations are one switch away. The D0–D5 research phase is concluded; rediscovery gains are not shown |
| M5 — Semantic retrieval | 🟡 Search by meaning done (2026-11-12); related conversations (2026-11-18). Open: a larger model for cross-language search, independent relevance judgements |
| G1 — Knowledge graph and global semantic landscape | ✅ Done (2026-12-02). Ego graph (G1a–G1c.1), global graph server model (G1e) and the Graph page's landscape (G1f), approved after a positive but subjective exploratory evaluation on the owner's archive; not a controlled demonstration of better rediscovery. ADR 0004 |
| G1g — Layout stability across imports | ⏸ Deferred: optional future improvement |
| G2 — Rediscover | ⚪ Next major phase; not started (proposal first) |
| G3 — Timeline | ⚪ Planned, after G2 |
| M6 — Assistant over your archive | ⚪ Not started |
| M7 — Portfolio release | ✅ 0.1.0 published (2026-11-20). The section map, research phase and graph published as a public update (2026-12-02); CodeQL test fix (2026-12-03). See *Public update, CodeQL and maintenance* |

## What works

- **Import** a ChatGPT `conversations.json` export through the browser: version-tolerant
  parsing with clear errors, branching threads reconstructed with a documented visible
  path, idempotent re-imports (unchanged conversations are skipped, changed ones updated),
  upload size limits. Details: `docs/import-format.md`.
- **Getting started:** the home page guides a first run (get the export, import, index, explore),
  checking itself off from the archive's state, with model installation guidance when needed.
- **Browse** conversations and messages in order, with branch markers and provenance. Assistant
  messages are rendered from their Markdown by a small, safe renderer: no HTML, links only to
  http(s)/mailto, images never loaded. Related conversations sit beside the conversation on wide
  screens and after it on phones.
- **Search by keyword** (SQLite FTS5): titles and message text, accent folding,
  conversation-level results with snippets that open the matching message.
- **Search by meaning:** a local multilingual model (`multilingual-e5-small`, run with ONNX
  Runtime in a separate process) indexes the conversations on request. Results combine
  exact-word and meaning matches. Nothing leaves the machine.
- **Map** (experimental): conversations grouped into themes and, within them, topics; by
  default their topical sections are grouped, so a conversation that covers several subjects
  is found under each, and whole conversations are one switch away (D4.1e). Wide
  screens show an outline, a React Flow map and the selection's conversations side by side,
  from the same data; the selection is in the URL (Back and reload keep it). Small screens and
  200% zoom show the list first. The grouping corrects
  for language, so conversations on one subject in English, Norwegian and Russian can group
  together. The earlier k-means map stays available as a baseline (`/map?method=kmeans`).
- **Related conversations** (experimental) on each conversation page, with a passage from
  each side that explains the link.
- **Connections (knowledge graph, G1; the landscape's focus mode):** from a conversation (or the map's
  selected conversation), its similar conversations and their themes as a list and a drawing;
  expand a conversation to follow links further, collapse, or make another the focus. Every
  link shows why it exists (score and passages; theme membership with links to the parts). A
  derived read model with nothing stored (ADR 0004); the map stays the main interface.
  **Revised direction (2026-11-30; done 2026-12-02):**
  - a global semantic graph of all conversations becomes the primary graph view, with its own
    navigation item; the ego graph becomes its focus mode (ADR 0004 decision 10,
    `docs/g1-global-graph-proposal.md`);
  - the G1e.0 layout spike (synthetic data; `docs/spikes/g1e0-layout/`) compared PCA, UMAP and
    ForceAtlas2; after the owner's visual review the layout is UMAP with a PCA start, a fixed
    seed, 15 neighbours and `minDist` 0.5;
  - G1e (approved 2026-12-01) prepares the graph in a background worker from the
    related conversations' vectors: its edges are exactly the related lists, its layout
    reproducible per index state, evidence computed when a link is inspected; read-only
    `/api/graph` endpoints (`docs/spikes/g1-graph/g1e/`);
  - G1f (approved and committed 2026-12-02): **Graph** in the navigation (and **Open the
    graph** on the home page, beside **Open the map**) opens the
    semantic landscape: every indexed conversation at its prepared position (Sigma.js and
    Graphology, WebGL), theme colours with a filter, titles as you zoom in, lines only for the
    conversation pointed at or selected, a panel with each link's score, provenance and
    on-request evidence, primary and secondary themes with their parts, title search, the ego
    graph as focus mode, and a list as the accessible equivalent and no-WebGL fallback
    (`docs/spikes/g1-graph/g1f/`). The owner's exploratory use on a real archive was positive
    (one person, subjective); G1g, layout stability across imports, is deferred.
- **Delete all imported data** with confirmation, including the search and semantic
  indexes.

## Main decisions

- **Local-first and private by design** (ADR 0001): Next.js bound to `127.0.0.1`, a strict
  Content Security Policy (`'self'`), telemetry off for Next.js and Prisma, no outbound
  requests at run time (the browser talks only to the local server over HTTP, the server to
  its inference process over IPC; the model is downloaded once, by `npm run model:fetch`), a
  Host-header check against DNS rebinding. The test suites check this by
  observation (a browser request guard, connection sampling), which can't prove zero
  traffic.
- **Storage:** one SQLite file through Prisma 7 with the better-sqlite3 adapter. The app
  never creates or migrates the database by itself; `npm run db:deploy` does. Tests run
  only on temporary databases, and a path guard refuses the real one under any test runner.
- **Keyword search:** FTS5 with external content and triggers (see *M2.0 spike*), the
  `unicode61` tokenizer with diacritic folding. Every word must match; no stemming.
- **Semantic retrieval** (ADR 0002): `multilingual-e5-small` at a pinned, checksummed
  revision, downloaded only by `npm run model:fetch`. Inference runs in a child process, so a
  native crash can't take the server down. Vectors are stored as int8 in SQLite and searched
  in memory; no vector database.
- **Grouping:** language is the strongest signal in these vectors, so the map removes each
  language's average before comparing conversations (`docs/spikes/mindmap/`). Average-linkage
  hierarchical clustering beat k-means on held-out synthetic data (B³ F 0.53 against 0.16). One
  tree is cut twice: topics at the existing rule, themes at the finest cut that leaves at most
  15 (spike v3). Themes are named from a fixed vocabulary of everyday subjects matched by the
  local model (precomputed vectors, checked against the model version); topics by their two most
  typical titles. The result is cached in memory per index state and titles; nothing is stored.
- **Section-based grouping** (ADR 0003, research phase D0–D5, concluded 2026-11-28): long
  conversations are not one subject, so the map's default groups their topical sections (D2),
  with the adaptive theme cut (D3d) and chunk-vote secondary associations (D3c), and names
  themes by the improved rule (D4.1d.1): duplicates allowed, qualifiers only with member
  agreement, "Mixed" only from a two-part split, otherwise a content name. Chosen in the owner's
  single-user exploratory evaluation (D5) on top of synthetic evaluations; not shown to be more
  accurate or to improve rediscovery. Evidence by kind: `docs/evaluation.md`.
- **Search ranking (experimental until checked on real data):** each passage's score is reduced
  by half its mean similarity to those everyday subjects, so generic passages don't crowd out
  real matches (`docs/spikes/search-v3/`). Applied only when search runs the production model, a
  deterministic check of the configured inference.
- **Map computation off the request path:** the O(n²) tree runs in a worker thread, concurrent
  requests share one computation, and an indexing run prepares the map in the background.
  Nothing new is stored and no dependency is added.
- **Related conversations:** cosine similarity of language-corrected, centred conversation
  vectors, top 5 at ≥ 0.35, no forced matches. Repeated boilerplate is recognised by its text
  and doesn't count toward meaning (`docs/spikes/graph/`).
- **Tests:** synthetic fixtures only, never real exports (`tests/fixture-policy.test.ts`).

## Verification records

### M1 exit audit (2026-11-07)

Read-only audit against the M1 acceptance criteria: security, privacy, import correctness,
browsing, deletion, tests and documentation. **No functional blocker.** Re-importing a
file twice creates no duplicates; messages browse in path order; branches and missing
metadata are handled; invalid files are rejected with nothing written; no network
transmission was observed (`lsof` sampling of the test processes every 0.1 s; an
observation, not a proof). `npm run check`: 912 passed; e2e: 47 passed.

Accepted limitations (user-facing ones are in README *Limitations*): delete-all storage
cleanup is best effort; text replaced by a re-import stays in free pages until reused;
busy waits of up to 5 s when another program holds a read transaction; about 0.7 GiB of
server memory for a 50 MiB upload; the write lock is reliable on local filesystems only;
the CSP allows `'unsafe-inline'` scripts (App Router hydration).

### M2.0 spike (2026-11-07)

Keyword-search research on synthetic data (2,000 conversations, 52,200 nodes, 20.6 MB of
text) in temporary databases.

- **Chosen:** FTS5 with external content and triggers. First import +23%, unchanged
  re-import +4%, replacing every conversation +36%. Index size 0.51× the text. End-to-end
  latency at most 124 ms median, 161 ms worst.
- **Rejected:** a separate text copy (1.66× the text; replace +290%), contentless tables
  (event-loop pauses of 600–680 ms), FTS5 `secure-delete` (replace +526%), trigram (3.05× the
  text; can't match 1–2 character terms).
- **Consistency:** every variant survived add, re-import, replace, rollback, failed COMMIT
  and SIGKILL; app-managed sync broke on cascaded deletes, triggers didn't.
- **Deletion:** triggers alone left words in the file after delete-all; an explicit FTS5
  `delete-all` leaves nothing.
- **Hostile input:** 3,059 queries, no errors; snippet markers can't be forged.

### M2 exit check (2026-11-09)

Acceptance check with isolated synthetic data. **No functional blocker.** A temporary
end-to-end walk-through (three runs, each on a fresh database) covered import, re-import,
search with accents, Norwegian and Russian words, phrases, prefixes and FTS operator
characters, opening a result, Back, a changed re-import and delete-all. `npm run check`:
1,140 passed; e2e: 65 passed. Not pursued: role and date filters.

### Prisma verification (2026-11-04)

Prisma 7.10.1's network behaviour, read in its source and then measured with a logging
proxy and `lsof` sampling:

- **Install:** the npm registry; `binaries.prisma.sh` for the schema engine (used by
  migrations); GitHub releases for the better-sqlite3 prebuilt binary.
- **Runtime:** the Prisma Client and the SQLite adapter contain no network code.
- **CLI:** telemetry and the update check (`checkpoint.prisma.io`) are skipped when
  `CHECKPOINT_DISABLE` is set. A survey, an "install agent skills" offer and an error-report
  prompt appear only in an interactive terminal; the npm scripts give the CLI a
  non-interactive stdin. Through the scripts, `validate`, `generate`, `migrate diff` and
  `migrate deploy` made no network attempt.
- **Next.js 16.4:** `next build` and `next dev` queried `registry.npmjs.org` for upgrade
  advisories (`experimental.agentUpgrade`). It's turned off in `next.config.ts`, and
  `tests/next-config.test.ts` keeps it off. `next dev`'s own "outdated version" check remains
  ([privacy.md](privacy.md), *Known outbound requests*).

### Migrating an existing database

Each migration that touched an existing database followed the same procedure, rehearsed
first on synthetic databases in a guarded temporary directory: stop the server and confirm
nothing holds the database or its lock; back it up with SQLite's online backup API into
`data/backups/` (git-ignored, mode 0600) and verify the backup (integrity, row fingerprint,
migration history); run `npm run db:deploy`; verify the result (integrity, the expected
tables, indexes and triggers, unchanged data, `migrate status`, `npm run db:check-migrations`).

### Map data and search quality (2026-11-19)

- **Themes → topics** (`docs/spikes/mindmap/v3/`), on a held-out set of 453 synthetic
  conversations:
  - 15 themes and 94 topics;
  - theme-level B³ F 0.53, stability 0.75, 14–15 themes at every archive size;
  - names that match the label for 9 of 9 clear themes and 58% of topics.
- **Search** (`docs/spikes/search-v3/`), real-model test, before → after:
  - nDCG@10 0.840 → 0.852 and 0.828 → 0.866 on the research sets;
  - 0.556 → 0.596 on natural-language queries over the 453 conversations;
  - the chatter-archive regression queries still find their conversation first.
- **3,000 synthetic conversations:** import 17–20 s; indexing 2.5–3.5 min.
  - **Before the worker:** first map after indexing 3.9 s, then about 30 ms.
  - **With the worker and warm-up:** the first map right after indexing takes about 3 s, and
    other pages answer within 62 ms meanwhile.
  - **After a server restart:** about 6 s, and other pages wait up to 1.5 s.

### Release review (2026-11-19)

- **Markdown renderer:** a crafted 100,000-character message took 20–40 s to parse (scans per
  bracket or unmatched emphasis marker, and backtracking regular expressions), which would have
  stalled the server on page load. Parsing is now linear, under 30 ms for the worst inputs found,
  and the tests time them. Also fixed: `***x***` and italic around bold, links inside link text
  (invalid HTML), and a table directly after a paragraph line. Supported syntax:
  [guide.md](guide.md#markdown-support).
- **Export instructions** follow OpenAI's wording and link to its help article.
- **Documentation:** the README is now an overview; the reference sections moved to
  `docs/guide.md`, `docs/development.md`, `docs/privacy.md` and `docs/limitations.md`, and
  `docs/evaluation.md` collects the evaluation results.
- **Clean installs** from the exported files: `npm ci`, migrations, the model download and its
  checksums, then the check, build, model tests and a full first run through the UI with outbound
  network denied, and the e2e suite.

### GitHub release preparation (2026-11-18)

- **History audit:** no databases, exports, model files, keys or tokens, and no personal
  paths, in any commit.
- **Added:** MIT licence; npm install-script approvals; Next.js 16.4.6 (security fixes); `.gitignore` rules for logs, model
  files and personal tool settings; GitHub Actions CI (`npm run check` and the e2e suite on
  Ubuntu); Claude Code quality hooks (`.claude/`).
- **Fresh clone:** install, `npm run check` and the e2e suite pass on macOS with Node 24.
  Not yet run on Linux.

### Public update, CodeQL and maintenance (2026-12-02 to 2026-12-04)

- **G1 public update (2026-12-02):** the section map, the research phase and the knowledge
  graph with the Graph page's landscape were published as one consolidated commit on the public
  repository. Before publishing, the exact public tree was tested in a clean repository holding
  only the public history and that commit (`npm ci`, `npm run check`, the e2e suite); CI and
  CodeQL passed on GitHub.
- **CodeQL (2026-12-03):** two `js/incomplete-sanitization` alerts in end-to-end tests
  (`e2e/graph.spec.ts`, `e2e/landscape.spec.ts`: a regular expression built from a link's
  address, escaping only `?`). The tests now compare the full URL, resolved against the base
  URL, for equality: stricter than the old suffix match, with nothing to escape. Test code
  only. Published after the same clean-repository verification (check 2,133 passed, 15
  skipped; e2e 121 passed, 1 opt-in benchmark skipped); CI and CodeQL passed and GitHub marks
  both alerts fixed. No code-scanning alerts are open (two earlier test-only `js/bad-tag-filter`
  alerts were dismissed as test code on 2026-11-23).
- **Import privacy test isolation (2026-12-04, test only):** the test that proves no raw
  export is stored ran the import inside the test worker and watched the shared system temp
  directory, so a parallel worker's SQLite temp file could fail it (seen once under heavy
  load; reproduced on demand by creating `etilqs_*` files during the test). The import now
  runs in a child process whose temp directory (`TMPDIR`, `SQLITE_TMPDIR`) and database are
  in a directory of its own. The check itself is unchanged (no canary in the database file,
  the stored text present, no file besides the empty write lock), and a negative control
  makes the child leave the raw export in its temp directory and requires the check to
  report it, which also proves the redirect takes effect. Under the same temp-file noise
  the old test failed and the new one passed 3 of 3 runs.
- **Dependency maintenance (2026-12-04):** see `minimatch` under *Known issues* (deferred).

### Design guidelines and UX audit (2026-12-05 to 2026-12-06)

- **Design documents:** a product brief (`docs/design/PRODUCT.md`: users, views, terminology,
  voice) and design guidelines (`docs/design/DESIGN.md`: principles, evidence, colour, dates,
  accessibility, with references to the visualisation and cognitive-ergonomics literature).
  Parts of the guidance and of the audit method are adapted from Impeccable by Paul Bakaus
  (Apache-2.0), used as reference text only; see the README's *Acknowledgements* and
  `docs/design/impeccable/`. ThreadAtlas is not affiliated with Impeccable or endorsed by it.
- **Baseline UX audit** on synthetic data (`docs/ui-review/2026-12-05/`): 22 findings, with the
  decisions taken on them. Fixed on 2026-12-06 (see the audit's *Follow-up*): the Last import
  panel tells a running import from one that stopped and refreshes itself (F1); search by meaning
  says "closest in meaning" rather than "matching", with no thresholds or percentages added
  (F2; showing a match's strength is roadmap R4); one set of terms across the interface and
  documentation (F5); the three related-conversation counts are labelled with what each counts
  (F6); the main navigation wraps at 390 px (F16); dark-mode readability of the mind map
  outline's current item (F21). Checked with the full unit and e2e suites (2,158 and 121
  passed) and a visual check on a temporary synthetic database. Then: passages in search
  results and under *Why related?* shown without unambiguous Markdown syntax, with code,
  identifiers, maths and search highlighting kept (F17); dates that never break across lines,
  still in UTC (F18); indexing controls that clear finished notices and hide Start when there
  is nothing to index (F20). Last, the mind map keeps its shape when a theme opens, closes or
  changes, and the view moves only as far as needed to show the selected branch, never below
  the readable zoom (F9).
- **Empty mind map drawing on phones fixed (B1, 2026-12-06).** At 390 px and at 200% zoom,
  choosing **Mind map** on a page that opened in the list view showed an empty drawing: React
  Flow kept the nodes it had measured in the hidden canvas hidden. It is now mounted only while
  the canvas has a size, and on a narrow canvas the selected theme itself is brought fully into
  view (a branch wider than a phone was centred, cutting the theme off). A regression test switches between the list and the map repeatedly and
  checks that the drawing is actually visible (it fails on the previous version).
- **Pre-G2 UX phase closed (2026-12-06).** The remaining findings are kept as a backlog in the
  audit, most assigned to G2 or roadmap R4 (roadmap 5.2).

## Accessibility backlog

- **A1: Start indexing drops keyboard focus.** The button is disabled while a run starts, so a
  keyboard user who pressed it loses focus to the page; the status line still announces the
  progress. Found while fixing F20; it isn't a regression. Not fixed yet.

## Known issues


- **Intermittent e2e failure: `e2e/semantic-lifecycle.spec.ts:148`** ("a normal shutdown
  during indexing refunds the attempt…"): "the server did not exit", seen once in about seven
  full runs. The spec sends SIGTERM to its own server during indexing; under the full suite's
  load the exit took longer than the spec waits. Playwright retries once on CI. If it
  recurs, measure the shutdown time before raising the timeout, since a slow graceful
  shutdown is what the spec guards against.
- **Fixed 2026-11-18:** `e2e/search.spec.ts` (a race after Back),
  `src/lib/semantic/inference-process.int.test.ts` (timer margin under load) and
  `src/lib/semantic/index/indexer.crash.int.test.ts` (the probe race now waits for the other
  process's signal instead of fixed delays). All test-only.
- **Search before hydration:** until the page hydrates, the Search button is disabled and
  Enter does nothing. A brief, safe state.
- **Grouping, names and related conversations** are tuned on synthetic conversations only; the
  thresholds and the subject vocabulary may need adjusting on a real or much larger archive
  ([limitations.md](limitations.md)). With at most 15 themes, some are broad (career, study and family
  together on one test set). Theme names are English.
- **Misleading theme names** (found in a usability session, 2026-11-26; reproduced on synthetic
  data; audit in `docs/spikes/d4.1d-naming/`). The original rule used each vocabulary name once
  and always gave one. The improved rule (`docs/spikes/d4.1d1-naming/`), the default since
  D4.1e, roughly halves misleading names on an independent synthetic set and was preferred in
  the owner's evaluation, but heterogeneous or residual themes can still get a name that fits
  part of them, a title-based fallback can describe only one topic, and specialised subjects
  are missing from the vocabulary.
- **Heterogeneous themes** (D5): some themes hold apparently unrelated conversations, and some
  "also touching on" associations are minor or wrong. Confidence-aware handling is backlog
  (`docs/d4.1-implementation-plan.md`).
- **First map after indexing or a server restart** takes time on a large archive: the default
  section map about 36 s for 2,953 long synthetic conversations (7,103 sections), whole
  conversations about 12 s. The whole preparation runs in a worker thread (D4.1c.1), so other
  pages stay responsive; after indexing, the section map is prepared in the background.
- **Search close matches:** for vague queries in an archive full of near-identical template
  conversations, the close-match tier grows (4 → 15 on one test query).
- **npm audit** (2026-12-02, after updating `cross-spawn` 7.0.6 → 7.1.2 in the lockfile,
  which fixed GHSA-ghv9-86vm-4v8m): 11 advisories remain in 3 packages (npm counts 12 affected
  packages including their dependents: 5 high, 7 moderate, none critical), each checked against
  its dependency path; unchanged when rechecked on 2026-12-04. None is in code the app runs
  while serving:
  - **`adm-zip` 0.5.18** (high; GHSA-xcpc-8h2w-3j85, GHSA-vwc7-r8mq-g2x9, GHSA-7q85-xj36-vmfc,
    GHSA-rcw4-f5rp-g42v, GHSA-j5f4-cc29-5x44, GHSA-p634-w6r4-rjp2, GHSA-c6fg-446q-cg94,
    GHSA-8238-w5pm-2374; all ≤ 0.6.0). Path: `onnxruntime-node` 1.23.2 → `adm-zip`. Used only by
    onnxruntime-node's install script (`script/install-utils.js`) to unpack CUDA packages it
    downloads from NuGet on Linux x64; nothing on macOS, and nothing at all with
    `ONNXRUNTIME_NODE_INSTALL=skip`. The fix needs onnxruntime-node ≥ 1.31, which has no Intel
    macOS binary.
  - **`effect` 3.20.0** (high; GHSA-7589-6fvf-x4pw, ReDoS in `Schema.TemplateLiteral`, ≤ 3.22.0).
    Path: `prisma` 7.10.1 → `@prisma/config` → `effect`. Loaded only by the Prisma CLI
    (`npm run db:*`) to read this repository's `prisma.config.ts`; `@prisma/config` doesn't use
    `Schema.TemplateLiteral`, and the app's Prisma Client doesn't load it. npm's only offered
    fix is a downgrade to Prisma 6.
  - **`minimatch` 10.2.6** (moderate; GHSA-g3hv-75wg-m249, fixed in 11.0.1, and
    GHSA-c859-jr93-m5j4, fixed in 11.0.8). Path: `eslint-config-next` 16.4.6 →
    `typescript-eslint` 8.72.1 → `@typescript-eslint/typescript-estree`, which requires
    `minimatch ^10.2.2`; the `minimatch` 3.1.5 used by ESLint itself is outside both ranges.
    Lint tooling only: typescript-estree matches this repository's file paths against its own
    configured patterns (`allowDefaultProject`). **Deferred (checked 2026-12-04):** no patched
    10.x exists, so a lockfile update of `minimatch` alone cannot fix it, and forcing 11.x
    under 8.72.1 would break its declared range. The fix is `typescript-eslint` ≥ 8.73.0
    (which requires `minimatch ^11.0.1`, and is allowed by eslint-config-next's `^8.56.0`):
    a minor update of the whole typescript-eslint package family, so of the linter itself,
    which is broader than this maintenance round and is left for a separate, reviewed update.
- **Not yet done:** an automated accessibility audit (the tests check landmarks, the skip
  link, keyboard order, focus and colour contrast by hand or by measurement); a real screen
  reader, Safari, Firefox and touch devices.
- **Markdown:** a common subset only (no footnotes, reference links, maths or raw HTML, which
  stay as text), and only for assistant messages; your own messages are shown as typed.
- **ChatGPT's export menu** can change; the first-run steps link to OpenAI's instructions.
- **Interface review:** a baseline UI/UX review on synthetic data is in
  `docs/ui-review/2026-11-18/` (findings, screenshots, a proposed direction). Its main points:
  the map's topic names and keyboard navigation, map state lost on Back, related
  conversations placed before the messages, and the first-run path. Done: the map's data and
  names; the map-first layout with URL state, keyboard access and a list-first phone layout; the
  guided first run; the reading layout with safe Markdown; shared styles with measured contrast
  (all 2026-11-19).
