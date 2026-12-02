# G1 — Knowledge graph: architectural proposal

Status: **approved 2026-11-28; G1a–G1c committed (0fdc9d6); G1c.1 responsiveness correction approved and committed; G1d blocked: entry-point correction committed; awaiting the owner's repeated private smoke test** (ADR 0004). The owner's
decisions and what was built are at the end (*Approved decisions and implementation*), with
the instructions for G1d. Follows the conclusion of the D0–D5 semantic
discovery research ([evaluation.md](evaluation.md), ADR 0003 decision 8). Roadmap entry:
[ThreadAtlas_Discovery_Roadmap.md](ThreadAtlas_Discovery_Roadmap.md), *G1*.

**In one sentence:** a focus conversation, the conversations most similar to it, and the
themes it belongs to, explored one hop at a time. Everything is built from relationship data
ThreadAtlas already computes, drawn with the React Flow it already ships, and kept in the URL.

**What it adds to the mind map.** The mind map answers *where does this belong?*: a hierarchy of
themes and topics. The graph answers *what else is this connected to?*. Its links are
non-hierarchical: they cross themes, languages and topics. The graph is entered from a
conversation and has no archive overview or tree of its own, so it doesn't duplicate the map.

## 1. What exists and is reused

| Component | What it gives G1 | Cost today |
|---|---|---|
| `conversation-vectors.ts` | Conversation vectors, language-corrected and centred, cached per vector-cache key | Computed once per index state |
| `related/related.ts` (`findRelated`) | Up to 5 nearest conversations with similarity ≥ 0.35, each with an evidence passage from both sides and boilerplate filtered out | Milliseconds per conversation (graph spike: 1.7 ms for the top 5 at 3,000 conversations, before reading passages) |
| `related/similarity.ts` | Frozen parameters `RELATED_LIMIT`, `RELATED_FLOOR`, `EVIDENCE_MIN` and the boilerplate rule | None |
| `topics/atlas.ts` (production section map, configuration C) | Themes with improved names; for each conversation its primary and secondary associations, with weight, the supporting section keys, and `via: "votes"` | About 36 s cold on the large synthetic archive, prepared in a worker after indexing; then cached in memory |
| `topics/message-links.ts` | Links to the message where a section starts (the "go to the part" links) | One query per batch |
| `vector-cache.ts` key `epoch:changeCounter:dimensions` and the atlas key | Invalidation for everything above | None |
| `@xyflow/react` 12.12.0 and `src/app/map/topic-map.tsx` | The renderer and its accessibility patterns: links as the only focus stops, custom announcements, reduced motion, dark mode | Already a dependency |

G1 computes **no new semantics**: no new similarity measure, clustering, model, threshold, store
or table.

## 2. Graph model

### Nodes

| Node | Identity | Lifetime | v1 |
|---|---|---|---|
| **Conversation** | `Conversation.id` (internal cuid). A re-import keeps it, because the upsert is keyed on `source` + `sourceId`; it changes only after "Delete everything" and a fresh import | Permanent while the conversation exists | Yes: the focus, its neighbours and expanded neighbours |
| **Theme** | Atlas theme id: a hash of its most typical member | Ephemeral: valid only for one atlas key, and changes after reindexing or a configuration change | Yes, as context nodes linking to the map |
| **Section** | `<conversationId>:<first sourceNodeId>`: deterministic, but changes when segmentation changes | Ephemeral | **No.** Shown as the evidence on a theme edge ("the part on this theme"), which links to a message |
| **Topic** | Atlas topic id | Ephemeral | **No.** The hierarchy belongs to the mind map |

### Edges

| Edge | Between | Provenance | Supporting evidence | Drawn as |
|---|---|---|---|---|
| **Similar** | Conversation ↔ conversation | Computed: `findRelated`, with `RELATED_FLOOR` and `RELATED_LIMIT`. Records which side's top 5 it came from (top-k is not symmetric) | Similarity score; one passage from each side, or "no informative passage" | Dashed, labelled with the score |
| **In theme** | Conversation → theme | Computed: the production atlas, primary or secondary association, and whether it came from sections or votes (configuration C) | Weight (share of the conversation's chunks); links to the supporting sections' first messages | Thin and dotted; the primary association emphasised |
| **Explicit** | — | Stated, not computed (a user's link, a typed relation from R3) | A quote or a user action | Solid. **None exist in v1**; the visual language reserves solid lines for them |

**Semantic similarity versus explicit relationships.** Every v1 edge is derived, and the
interface says so: "similar in meaning (0.42)", never "related to" or "about". A similarity edge
is a reason to look, not a claim. Explicit relationships would need a stored table, and so a
migration and its own decision. They are out of scope until there is a demonstrated need.

**Every edge carries its provenance in the response:**
`{ kind, source: "related" | "atlas", atlasKey?, score | weight, evidence[] }`. The page can
always say why an edge exists, and tests can assert it.

## 3. Local neighbourhoods, not the whole archive

- **v1 shows ego graphs only.** A focus conversation, its similar conversations (up to 5), and
  its themes (primary and secondary).
- **Expanding a neighbour** adds that neighbour's similar conversations and themes. Expansions
  are capped (proposed: 6 open conversations, at most about 40 nodes in view). The page then
  asks you to re-centre instead of growing further.
- **No whole-archive graph.**
  - All pairs is quadratic: 9.9 s at 3,000 conversations, unoptimised (graph spike).
  - A graph of thousands of nodes is unreadable.
  - The archive overview is already the mind map's job, and a landscape view is R1's.
- The graph spike's second hop gave about 6 more conversations, 89% related, but only 8% in a
  theme the first hop hadn't reached. Expansion therefore stays **on request**, never automatic.

## 4. Expansion, filtering and navigation

- **URL:** `/graph?focus=<conversationId>&open=<id>,<id>`. Back and reload restore the graph,
  as on the map.
  - The URL contains no theme ids, titles or search terms.
  - Ids that are unknown or no longer indexed are dropped, with a note.
- **Actions on a conversation node:**
  - *Open* goes to the reader; from an evidence passage, to that message.
  - *Expand* or *Collapse* changes `open`.
  - *Make this the focus* starts a new graph centred on that conversation.
- **Actions on a theme node:** *Show on the map* opens `/map?theme=<id>`, valid for the current
  atlas.
- **Filters (v1, from data already in the response):**
  - show or hide the theme nodes;
  - mark the similar links that leave the focus's primary theme ("across themes").

  The across-themes marker only highlights; it hides nothing until the evaluation shows it helps.
- **Side panel (also the phone view):** the same nodes and edges as a structured list:
  - the focus;
  - each neighbour with its score and the passages that explain the link;
  - each theme with its "part on this theme" links.

  This list is the accessible equivalent of the drawing, not an afterthought. The drawing is an
  enhancement on top of it.

## 5. Integration

- **Reader:** the "Related conversations" column gets an *Explore connections* link to
  `/graph?focus=<id>`. The related list stays as it is.
- **Map:** the graph's theme nodes link to the map, which already links to conversations. A
  per-conversation graph link in the map panel waits for the evaluation (it would add a control
  to every row).
- **Navigation bar:** no entry in v1, since the graph needs a focus. `/graph` without one
  explains this and links to Search and the Map.
- **Grouping method:** theme nodes always come from the production section map. If the section
  map fell back to whole conversations, theme edges are primary-only, and the panel says so in
  the fallback note's words.

## 6. Layout and visualisation library

| Option | Performance at ego-graph size (≤ 50 nodes) | Accessibility | Maintenance |
|---|---|---|---|
| **React Flow (in use) with a hand-placed radial layout** | DOM nodes, more than enough | Proven in `topic-map.tsx`: links as focus stops, announcements, reduced motion, 200% zoom | No new dependency; the layout is a small, pure, unit-tested function |
| React Flow plus `d3-force` | Fine | A moving or unstable layout hurts orientation and reduced motion; needs fixed seeding | New dependency (small, ISC licence) |
| elkjs or dagre | Fine | As React Flow | Layered layouts suit hierarchies, which is the wrong shape here; elkjs is large |
| Cytoscape.js | Canvas, thousands of nodes | Canvas has no DOM focus stops; keyboard access and announcements would have to be rebuilt | A second graph library, against the roadmap's "no second graph library" |
| Sigma.js with graphology (WebGL) | Tens of thousands of nodes | Poor | Built for whole-graph views (R1-style), not ego graphs |
| Hand-written SVG | Fine | Full control | Re-implements pan, zoom and fitting, which React Flow already provides |

**Recommendation:** React Flow with a deterministic radial layout:
- the focus in the centre;
- similar conversations on an inner ring, ordered by score;
- themes on an outer arc;
- an expanded neighbour's own neighbours fanned out behind it.

The same input always gives the same picture, which can be tested without a browser. Force layout
is reconsidered only if the evaluation finds the radial layout confusing.

## 7. Caches and invalidation

- **Similar edges:** computed on request with `findRelated` from the vector cache and the
  corrected vectors. Each expansion is one call, and nothing is stored, so they are always
  current with the index.
- **Theme edges:**
  - **Source:** read from the production atlas cache only. The graph never asks for another
    configuration or method, and never prepares the atlas on the request path.
  - **Index:** a `conversationId → associations` lookup, built once per atlas object (in a
    `WeakMap` keyed by it) and discarded with it.
  - **While the atlas is being prepared** (cold start after indexing, about 36 s on the large
    synthetic archive), the graph shows the similar edges at once, plus "Themes are still being
    prepared". It doesn't wait.
- **Invalidation:**
  - The vector-cache key (`epoch:changeCounter:dimensions`) and the atlas key already change
    whenever the index changes.
  - Theme ids are generated per response, never stored, so a stale theme id can't be followed
    from the graph.
  - Section evidence links point to messages by `sourceNodeId`, which a re-import keeps.
- **Persistence:** none in v1. If something must be stored later (pins, explicit links):
  - conversations by `source` + `sourceId`, which survives deleting everything and importing
    again;
  - sections by conversation plus message `sourceNodeId` range, re-anchored on read;
  - never section keys or theme ids.

## 8. Privacy and resource safeguards

- **Unchanged guarantees:**
  - server-only computation, no outbound requests, CSP `'self'`, binding to `127.0.0.1`;
  - no new outbound request;
  - titles and passages rendered as plain text (they are untrusted).
- **Kept out of URLs and logs:** no titles, passages or search terms in URLs or logs; the URL
  carries conversation ids only, as the reader's URLs already do.
- **Bounded work per request:**
  - at most 1 + 6 `findRelated` calls and one message-link query;
  - no all-pairs computation;
  - atlas preparation stays in its worker with its existing safeguards (section limit, cooldown,
    fallback).
- **Tests:** synthetic fixtures on temporary databases only. Real-archive checks are commands
  the owner runs, and they print numbers only.

## 9. Slices and acceptance criteria

| Slice | Content | Acceptance |
|---|---|---|
| **G1a: neighbourhood model (server)** | `src/lib/semantic/graph/neighbourhood.ts`: focus plus `open` set → `{ nodes, edges }` with provenance, from `findRelated` and the production atlas; graceful states (no index, not indexed, atlas preparing, fallback, unknown ids, cap reached) | Unit and integration tests on synthetic data: deterministic output; similar edges deduplicated, with the finding side recorded; theme edges equal the atlas's associations; **no extra atlas preparation** (cache-entry count unchanged, as in `section-configs.int.test.ts`); a request with 6 expansions measured on the large synthetic archive, the number reported |
| **G1b: `/graph` as a list** | Server page, panel and phone view: focus, neighbours with evidence, themes with part links, Expand, Collapse and Make focus through the URL; *Explore connections* link in the reader | e2e: entry from the reader; Back and reload restore the graph; keyboard only; phone width; 200% zoom; no console errors or non-local requests; no titles in URLs |
| **G1c: the drawing** | React Flow view beside the list; pure radial layout function; legend for the dashed (similar), dotted (theme) and reserved solid (explicit) lines; across-themes marker | Unit tests of the layout (deterministic, no overlaps at the cap); e2e: the focus order matches the list, reduced motion, dark mode, 3:1 line contrast; `web-interface-review` with no unresolved findings |
| **G1d: owner evaluation** | Rediscovery tasks run by the owner against the baselines (related list, search); numbers only | Metrics as in the roadmap: task success and time; share of hops that reach a new theme; how often expansion is used. This decides on filters, a map-panel entry and anything beyond v1 |

Each slice can be released on its own. G1a and G1b already give the second hop and the theme
context without any drawing.

## 10. Not in v1

- Explicit or typed relations (R3).
- Stored edges, a graph database, new models or LLMs.
- A whole-archive graph.
- Topic or section nodes.
- Force layout.
- A "strong link" tier: the spike's 0.45 was a finding, not a decision.

Any of these needs a demonstrated requirement from G1d first.

## Decisions for the owner (decided 2026-11-28)

1. **Entry points:** from the reader, and from the selected conversation in the map panel; no
   control on every map row.
2. **Expansion cap:** up to 5 related conversations each, 6 expansions, about 40 nodes, as
   internal adjustable constants (`GRAPH_LIMITS`).
3. **Theme nodes:** optional nodes with a show/hide control.

G1a–G1c were approved as one implementation phase.

## Approved decisions and implementation (G1a–G1c, 2026-11-28)

**Built as proposed**, with these specifics:
- **Server model:**
  - `src/lib/semantic/graph/assemble.ts` (pure): nodes and edges with provenance,
    deduplication, expansion in URL order, the limits, collapse;
  - `neighbourhood.ts` (server): one index snapshot, `relatedIn` per conversation, themes only
    from a cached section map of the same state;
  - `graph-params.ts`: URL state;
  - `layout.ts`: deterministic radial layout, placed conversations never move, new ones take
    the first free spot;
  - `drawing.ts`: positioned nodes in the list's order.
- **Reused, unchanged:**
  - related conversations, refactored only so that several share one snapshot (`relatedIn`,
    `currentSnapshot`);
  - the production atlas, read through the new `cachedProductionAtlas`, which never prepares;
  - `messageHrefs` for the links to parts;
  - React Flow and the map's accessibility patterns (`viewportFor` gained an optional size table).
- **Page** (`src/app/graph/`):
  - a server-rendered list (the accessible equivalent and the phone view) and a React Flow
    drawing whose nodes link to their list entries;
  - "Hide themes", "Collapse all", notes for themes preparing, absent, unavailable or fallback,
    refused and dropped expansions, and the not-indexed states;
  - "Back to the conversation" and "Show on the map".
- **Map entry point:** the map has no conversation selection, and the decision rules out a
  control on every row. So `/map?conversation=<id>` now selects one: it is set by "Show on the
  map" on the conversation page and in the graph, and by the graph's theme links. Without
  `theme`, its main theme is selected. The panel shows a "Selected conversation" card (its
  themes, **Explore connections**, Clear) and marks its row (when the row is among those listed:
  the panel shows the first 50 unless "Show all").
- **The drawing is mounted only while visible:** React Flow left nodes unmeasured and
  invisible when mounted in the hidden phone view (found by e2e at 640 px).
- **Rejected or left out:** a per-conversation graph link on every map row; force layout; a
  "strong link" tier; any stored edge.

**Verification** (synthetic only):
- **`npm run check`:** passed (counts in the progress log).
- **Unit tests:** assembly (deduplication, expansion, limits, drops, refusals, themes,
  fallback, determinism), layout (no overlaps at 40 nodes, stability, determinism), URL state,
  list and drawing rendering (every link once, evidence, escaping, no "related to" wording, Tab
  order), map selection.
- **Integration tests** on temporary databases: links equal `findRelated`; a chain discovered
  by expansion; no map preparation; themes equal the section map's associations; links to
  parts; a reindex is never combined with the old map; expansions dropped.
- **e2e:** reader → graph, evidence → message, expand, collapse, Back and reload, change focus,
  keyboard, drawing ↔ list, themes toggle, graph → map → graph, reader → map, phone and 200%
  zoom, without JavaScript, states.
- **`web-interface-review`:** three findings fixed (Tab order, counts in the drawing's
  description, line clamp) plus tabular numerals; two minor ones left as consistent with the
  other pages (heading balance, `toFixed`).

**Performance** (`graph.bench.model.test.ts`, the large synthetic archive kept by the D4.1e
benchmark: 2,953 conversations; `docs/spikes/g1-graph/bench-large.json`):

| Request | Median | Max (of 20) |
| --- | --- | --- |
| First graph after a restart (reads the index, corrected vectors) | 7.9 s (once) | |
| First visit, focus alone | 0.7–1.2 s | 2.8–3.5 s |
| First visit, a URL with six expansions loaded at once | 2.8–3.9 s | 7.7–9.7 s |
| Repeat visit, focus alone | 24 ms | 30 ms |
| Repeat visit, six expansions | 91 ms | 163 ms |

- **What dominates first visits:** the related conversations' boilerplate check
  (`hasNearCopies`). It scans every chunk for each candidate passage and is remembered per
  chunk until the index changes. Themes don't add measurably.
- **In use**, each Expand click adds one conversation's first visit (about the "focus alone"
  figure). The six-expansion figure is the worst case of a whole URL loaded cold.
- **The work runs on the server thread** and database reads are synchronous, so the longest
  block equals the longest request (9.7 s). The section map is never prepared by the graph.
- **Risk:** the main open risk. The related column on the conversation page already had the
  single-conversation cost. A follow-up could move `relatedIn` into a worker thread, as was
  done for the atlas; not done here, as performance work was out of scope.
- **The synthetic archive is long-conversation heavy;** G1d should note how long first visits
  take on the real archive.

## G1c.1 — responsiveness correction (2026-11-28, approved and committed)

G1 was committed (`0fdc9d6`). Its measurement showed the server thread blocked for up to 9.7 s
by a cold graph request, so related conversations were moved off it before G1d (ADR 0004
decision 9).

**Investigation (the related-conversations pipeline):**

| Work | Scope | Cached | Blocked the server thread |
| --- | --- | --- | --- |
| Vector cache: every chunk's int8 vector and offsets | Archive, per index state | `globalThis`, key `epoch:changeCounter:dimensions` | Yes: synchronous SQLite reads and packing |
| Corrected vectors: every message's text read for language detection, language means, chunk selection, centring | Archive, per index state | `globalThis`, per vector cache | Yes: the bulk of the 7.4–7.9 s cold load |
| Boilerplate check (`hasNearCopies`): one scan of every chunk per candidate passage | Per chunk, per index state | Remembered per chunk inside the corrected vectors | Yes: about 0.5–3.5 s per conversation's first visit |
| Nearest conversations | Per focus | No (about 2 ms) | Negligible |
| Passages and titles | Per focus | No | Small synchronous reads |

- **Nothing was recomputed unnecessarily:** the archive-wide parts and each chunk's check were
  already kept per index state. But that was in the server thread's memory, with no
  deduplication of concurrent requests, and finished lists weren't kept: each graph request
  recomputed the lists (cheaply, from the remembered checks).
- **No archive-wide shortcut exists for the boilerplate check** that keeps the evidence rules
  exactly (it is a per-chunk count of near-copies in unrelated conversations), so the
  correction moves the work rather than reducing it.

**Architecture:**
- `related-compute.ts` holds the unchanged computation, loadable in a worker; a passage carries
  its conversation and message number.
- `related-worker.ts` is the long-lived worker. It has its own read-only connection and keeps
  the index state's results, handling requests one at a time.
- `related-host.ts` is the service:
  - one worker per server process, closed after 10 minutes idle;
  - in-flight deduplication, and finished results kept per database and index state (up to 500);
  - every reply names its state (`expectState` / `state-changed`);
  - a 120 s limit, at most 32 waiting requests, and graceful errors;
  - a small-archive server-thread fallback only when the worker can't load.
- **Callers:**
  - `related.ts` (`findRelated`, the conversation page) builds the links;
  - `neighbourhood.ts` (the graph) asks for each list in the focus's state and rebuilds once
    if the index changed.
- **Pages wait at most 2 s** (`wait.ts`), then show "Finding related conversations…" or
  "Finding connections…" (`pending-refresh.tsx`: a polite status, refreshing itself after each
  refresh completes; "Check again" without JavaScript).

**Measurements** (`graph.bench.model.test.ts`, same kept archive and conditions as G1:
2,953 long conversations, 20 focuses per run, 30 ms between requests;
`docs/spikes/g1-graph/bench-large-g1c1.json`, G1's in `bench-large.json`):

| | Before (G1, server thread) | After (G1c.1, worker) |
| --- | --- | --- |
| Longest server-thread block | 7.7–9.7 s per run (the longest request) | 20–72 ms per run |
| Unrelated query every 50 ms, p95 / max | 3.8 s / 7.4 s (server-thread computation, same run) | about 2 ms / 78 ms |
| First graph after a restart | 7.9 s, blocking | 9.4 s in the worker (the page answers within 2 s) |
| First visit, focus alone: median / max | 0.7–1.2 s / 3.5 s | 0.7–1.2 s / 3.4 s |
| First visit, six expansions at once: median / max | 2.8–3.9 s / 9.7 s | 2.8–4.0 s / 8.6 s |
| One Expand (median / p95 / max) | not measured | 0.52 s / 2.2 s / 3.1 s |
| Repeat graph, alone / six expansions (median) | 24 ms / 91 ms | 9.5 ms / 11 ms |
| Conversation page, first visit median / max | (as focus alone) | 0.59 s / 2.5 s; repeat 0.9 ms; after a restart 10.9 s |
| Peak process memory, worker included | not measured | 0.94–1.52 GB; the worker's cold load raised it by 0.6–1.0 GB |
| Same answers as before | | 20 of 20 identical (and every conversation in the tests) |

**Smoke test** (production build on a copy of that archive):
- a cold graph page answered in 2.0 s with "Finding connections…";
- while it computed, an unrelated page took a median 13 ms (max 92 ms);
- in a browser, the graph replaced the status by itself after 3.5 s, with no request off the
  machine and no console error.

**Remaining limits and risks:**
- **Total time is unchanged:** first visits still take seconds of worker time, about 10 s
  after a restart.
- **One worker serialises requests:** many tabs or users queue, and more than 32 waiting are
  refused.
- **Memory:** the worker keeps its memory (about 0.6–1.0 GB here) until 10 minutes idle. The
  map's worker builds its own copy while preparing; a concurrent peak wasn't measured.
- **Search by meaning still loads its vector cache on the server thread** (not part of this
  correction).
- **The "Finding…" path isn't covered by e2e:** the synthetic e2e archive answers within 2 s.
  It is covered by unit tests and the smoke test.

## G1d blocked: no entry point visible (2026-11-29; correction approved and committed)

The owner's first G1d session showed no *Explore connections* anywhere.

**In short:** a weakness in when the links are shown is **confirmed** (in the code and by tests)
and corrected. That it **caused** what the owner saw is **not confirmed**: the problem didn't
reproduce with synthetic data, and the real archive can't be examined from here. The owner's
repeated private smoke test decides it. Until then, nothing further is implemented, optimised
or investigated.

**Checked:**
- **The build and the route:** the build made after `a2cd9b6` contains `/graph`, the reader's
  and the map's links and the G1c.1 status texts. Nothing gates them: no feature flag, no
  setting, no test-only path. `THREADATLAS_MAP_EXPERIMENTS` affects only the map's switches.
- **A synthetic reproduction:** a fresh production build (`npm run build`, `npm run start`) on a
  copy of the large synthetic archive (2,953 conversations), with experiments off, in a browser
  at 1440, 1280 and 390 px wide:
  - after a restart, the conversation page first said "Finding related conversations…";
  - the related list and both links appeared by themselves after 7.9 s, then within 70 ms on
    other conversations;
  - Explore connections opened `/graph?focus=<id>`, and Show on the map → Selected conversation
    → Explore connections opened it too;
  - no requests off the machine, no console errors.

  So the problem did **not** reproduce with synthetic data.
- **E2E differences:** the shared e2e server sets `THREADATLAS_TEST=1`,
  `THREADATLAS_MAP_EXPERIMENTS=1` and a fake inference child. The graph doesn't depend on any of
  these, but until now no e2e test clicked through to the graph on the experiments-off server.

**Confirmed, and corrected: a conditional-rendering weakness.** Every graph entry point was shown only once
the conversation's related list had loaded successfully:
- the reader's links appeared only with status `ok`;
- the map's link only on a conversation selected through the reader's *Show on the map*.

While the list was still being found (seconds after a restart; for good without JavaScript), or
when it couldn't be loaded, the graph was unreachable from the whole app, and the page looked
as it did before G1. The reader now shows *Explore connections* and *Show on the map* in those
states too; the graph page has its own waiting and retry. They are left out only for a
conversation that isn't indexed, or with no index, where the graph has nothing to show.

**Regression tests:**
- a unit test of the links in every state (it fails on `a2cd9b6`);
- an e2e test on the experiments-off production server that clicks from a conversation, and from
  the map's selected conversation, through to the graph.

**Unconfirmed: the cause of the real-world issue.** It isn't known which state the owner's
server was in, so it isn't known whether the weakness above explains what the owner saw. Two
causes fit "looks unchanged", and neither can be checked from here without the private data:
- **An older server still answering** on the port. The pre-flight check in the instructions
  below tells this apart: `/graph` returns 404.
- **The related list failing or not ready on the real archive.** The column would then say
  "could not be loaded", "isn't in the semantic index", or "Finding related conversations…",
  all of which existed before G1 except the last. The correction makes the graph reachable in
  the first and last cases. If the list *fails*, the graph will fail the same way, so that is
  worth reporting with which message appeared.

If the repeated smoke test still shows no entry point, or shows "could not be loaded", the cause
lies elsewhere, and the two checks in the set-up steps below say where to look next.

## G1d — instructions for the owner's evaluation

**Goal:** find out whether connections help you rediscover relevant conversations better than
the related list or search alone (roadmap G1). This needs your real archive, so you run it
yourself, locally. The results stay with you and are recorded as numbers and generalised
notes only.

1. **Set up:**
   - **stop any ThreadAtlas server that is still running** (Ctrl+C in its terminal). A server
     started before the build keeps serving the old version; a second `npm run start` then fails
     with "address already in use", which is easy to miss;
   - `npm run build`, then `npm run start` with `DATABASE_URL` set to your private database as
     usual; leave `THREADATLAS_MAP_EXPERIMENTS` unset;
   - **check that the new version is the one serving** (prints a status code only):
     `curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/graph`.
     `200` means it is; `404` means an older server is still answering on that port;
   - make sure indexing is complete;
   - open the Map once and wait for it, so the graph has themes.

   **Where the graph is** (there is deliberately no menu item; the route is
   `/graph?focus=<conversation id>`):
   - **From a conversation:** Conversations → open any indexed conversation → in the
     *Related conversations* column (beside the conversation on wide windows, below it on narrow
     ones; the "N related conversations" link near the top jumps there) → **Explore connections**.
     Since this correction the link is there even while the related list is still being found;
     it is missing only when the conversation isn't indexed (the column then says so).
   - **From the map:** on a conversation page, **Show on the map** → the *Selected conversation*
     box at the top of the panel → **Explore connections**.
   - `/graph` with no conversation shows how to get there.
   - If the column says "Related conversations could not be loaded", or the graph says it
     couldn't be prepared, note it (it is the case this correction can't diagnose remotely) and
     try once more after a minute.
2. **Write 8–10 tasks first, before exploring.** Each one is something you know is in the
   archive but haven't looked at recently, ideally spread across themes or languages. For
   example: "the conversation where I compared two approaches to X", or "everything I asked
   about Y over time".
3. **For each task**, start from a conversation you can find quickly. Use one method per task,
   alternating so each method gets a similar mix:
   - **A:** the related list on the conversation page, and search;
   - **B:** connections (Explore connections; expand, change focus, themes).
4. **Note for each task** (numbers and short words only, no titles or content):
   - found: yes, partly or no;
   - time in minutes;
   - number of expansions or focus changes (B);
   - whether a found conversation was in a different theme from the starting one (B: the
     "mainly about a different theme" marker);
   - anything surprising.
5. **Also note:**
   - **speed:** how long first visits felt, and any visibly slow request;
   - **link quality:** links that were wrong or meaningless;
   - **themes:** whether they helped or distracted, and whether you hid them;
   - **the drawing:** whether it added anything over the list.
6. **Summarise:**
   - success and median time per method;
   - the share of B's hops that reached a new theme (8% in the synthetic spike);
   - how often expansion was used.

   Then decide what comes next: per-row map entry points, filters, moving `relatedIn` off the
   server thread, or nothing more.

Keep the notes in your private folder; share only the summary numbers and generalised findings.
