# G1 revised: a global semantic graph (proposal)

Status: **approved in principle 2026-11-30** (decisions and clarifications in *Approved decisions*
at the end; ADR 0004 amended). **G1e.0 layout spike done and fully approved**
([spikes/g1e0-layout](spikes/g1e0-layout/README.md)): after the owner's visual review, the layout
is UMAP with a PCA start, `minDist` 0.5, 15 layout neighbours and a fixed seed (column 4 of the
sheets). **G1e server model approved and committed** (2026-12-01; *G1e as built* below):
`umap-js` 1.4.0 installed after a dependency, licence and privacy review. **G1f, the Graph
page's landscape, approved and committed** (2026-12-02; *G1f as built* below): `sigma` 3.0.3
and `graphology` 0.26.0 installed after a dependency, licence and privacy review. The owner's
initial real-world exploratory usability evaluation was positive and the landscape is kept;
that was a subjective judgement, not a controlled demonstration of better rediscovery. **G1g
(layout stability across imports) is deferred** as an optional future improvement; the next
major phase is G2 Rediscover (`ThreadAtlas_Discovery_Roadmap.md`).
Revises ADR 0004 decision 2 ("ego graphs only") and the roadmap's "no second graph library".
Follows the owner's G1d feedback. Builds on
[g1-knowledge-graph-proposal.md](g1-knowledge-graph-proposal.md) (G1a–G1c.1, ADR 0004), the
graph spike ([spikes/graph](spikes/graph/README.md)) and the roadmap's R1 landscape plan.

**In one sentence:** one prepared map of every indexed conversation. Its positions come from a
layout of the existing similarity space, its lines are exactly the existing related-conversation
links, its colours are the section map's themes, and its evidence is computed only when a link
is inspected. The current ego graph stays as a focus mode.

## 1. What the feedback changes, and what it doesn't

| Changes | Stays |
| --- | --- |
| Graph gets a top-level **Graph** navigation item and an overview at `/graph` | The semantic model: centred, language-corrected conversation vectors; `RELATED_LIMIT` 5, `RELATED_FLOOR` 0.35; the production section map (configuration C) |
| A whole-archive view, with spatial context kept while moving between conversations | No new similarity measure, threshold, clustering, model or LLM |
| A layout algorithm and a WebGL renderer (new dependencies, proposed below) | Evidence rules (`evidencePassage`, boilerplate check), unchanged |
| Background preparation of an archive-wide graph | Privacy: local only, ids only in URLs, untrusted text as plain text |
| The radial ego graph becomes the focus mode | List first: an accessible equivalent of everything drawn |

ADR 0004 rejected the whole-archive graph for three reasons. Two no longer hold, one is
answered by design:
- *All pairs is quadratic (9.9 s at 3,000).* Measured again for this proposal, blocked and in
  the background it is acceptable (§5).
- *A graph of thousands of nodes is unreadable.* True of a drawn force graph with all its lines.
  Answered by positions from a projection, lines drawn faintly, and labels and lines revealed by
  zoom and selection (§3).
- *The overview is the map's job.* The map is a hierarchy, and the owner's feedback is that it
  doesn't convey neighbourhoods or cross-topic structure. The global graph is R1's landscape
  made the primary graph experience.

## 2. Graph construction: global sparse kNN

**Semantic edges = the union of every conversation's related list.** For each indexed
conversation: its top 5 by cosine on the centred vectors, kept at similarity ≥ 0.35
(`nearestConversations`, unchanged). Undirected, deduplicated, with the side(s) whose list found
it (top-k isn't symmetric).

- **Why this rule:** it is the one the graph spike chose (8% false among labelled synthetic
  conversations at 0.35; rank-only rules link every one-off), and every line on the graph is then
  a link the reader's related column also shows. One relation, one explanation.
- **Size (G1e.0, measured):**
  - edges per conversation: 1.9 on the 453 short labelled conversations, 4.1 on the 2,953 long
    synthetic archive (12,077 edges), 3.3 on the resampled 10,000;
  - reciprocal: 21–57%;
  - max degree 20–42, and 25–73% of conversations have more than five links.

  Hubs are true to the data and shown, not hidden.
- **Provenance:** a conversation can have more than five links, because others' lists name it.
  Each edge keeps which side's list found it and whether it is reciprocal.
- **Isolated conversations** (no neighbour at 0.35: about 11% of related ones and most one-offs
  in the spike) are still placed by the layout, drawn hollow, and say "no close matches" when
  selected.
- **Layout graph, separate and never drawn:** the layout uses a denser kNN (k ≈ 15, no floor) so
  that every conversation is placed. It comes from the same all-pairs pass at no extra cost.
- **Exactly the related list's arithmetic:** Float64 dot products and its tie rule (lower index
  first), and the drawn edges taken from the k = 15 lists (top 5, ≥ 0.35). A Float32 shortcut
  could reorder pairs near the floor, and lines would then disagree with the related column.

**Spatial proximity versus semantic relationship.** Positions are an approximation of a 384-d
space in 2-d; only lines are measured relationships. The page says so ("Position is approximate:
nearby conversations are usually similar. Lines show measured similarity."), selection highlights
only real neighbours, and the evaluation measures how often 2-d neighbours are not semantic ones
(§9, G1e.0).

**Not adopted:** mutual kNN (no more precise in the spike), CSLS, a relative floor (degree grows
with n), a "strong" tier (0.45 stays a finding; can be a line weight later).

## 3. Layout: dimensionality reduction, not a live force graph

| Option | Neighbourhoods | Clusters and global structure | Stability | Cost at 10k | Dependency |
| --- | --- | --- | --- | --- | --- |
| **PCA** (2 components, power iteration) | Weak: 2 of 384 directions | Overlapping blobs; large-scale axes are honest | Deterministic | 1.4 s (measured, synthetic) | None |
| **UMAP** on the precomputed kNN | Strong (its objective) | Clear clusters; distances between clusters only loosely meaningful | Deterministic with a fixed seed and PCA initialisation; drifts across reindexing unless initialised from the previous layout | Unmeasured; needs the spike | `umap-js` (MIT, pure JS, no native binary; approved for R1 scratch use only) |
| **Force-directed** (ForceAtlas2) on the sparse graph | Reflects drawn edges exactly | Disconnected components and isolated nodes placed arbitrarily; hairball risk at 10k | Iterative; needs seeding and a fixed iteration count | O(n log n) per iteration with Barnes–Hut | `graphology-layout-forceatlas2` |
| t-SNE | Strong | Poor global structure | Seeded | Slower than UMAP | A JS port |

**Recommendation:** UMAP over the layout kNN, fixed seed, computed once per index state in the
background. PCA is the fallback (UMAP fails, times out, or exceeds the size safeguard) and the
spike's baseline. ForceAtlas2 on the same no-floor k = 15 graph goes into the spike as the
challenger: without the floor its arbitrary-placement problem mostly disappears, and it
warm-starts naturally; its global structure is likely weaker. A light overlap-removal pass
follows either.

**G1e.0 result** ([spikes/g1e0-layout](spikes/g1e0-layout/README.md)):
- **UMAP preserves neighbourhoods best** at every size: NP@15 0.34–0.54 against ForceAtlas2's
  0.24–0.41 and PCA's 0.11–0.20, with the most real links drawn short.
- **With `minDist` 0.5 it also gives a readable overview;** the default 0.1 packs conversations
  into tight islands.
- **Identical for an unchanged state,** for every method.
- **Initial embedding (verified):** `umap-js` 1.4.0 has no option for one. A PCA or
  previous-layout start works by writing into `getEmbedding()` after `initializeFit`, because the
  optimiser shares that array. This relies on internals, so it needs:
  - a pinned version;
  - a guard test;
  - a run-time fallback to the supported random start.
- **The random start reshuffles the whole map on any change** (median displacement 0.86 of the
  map radius at +1%); the PCA start keeps the large-scale arrangement (0.22).
- **Warm starts** reduce that to 0.08–0.13 for UMAP and 0.03 for ForceAtlas2.
- **About half of UMAP's 2-d nearest neighbours are not semantic neighbours,** which confirms
  that only lines are claims.

**Decision after G1e.0 (owner, 2026-11-30, final after the visual review):** UMAP, PCA start,
`minDist` 0.5, 15 layout neighbours, fixed seed (column 4), with the safeguards in §12
(decision 11). PCA is the fallback. ForceAtlas2 is kept only as an alternative for G1g's
stability evaluation, not as a second production layout.

**Stable spatial context:**
- **Within a session:** positions are prepared, never recomputed in the browser. Selecting,
  searching, highlighting and focus mode move the camera, never the nodes.
- **Same index state:** deterministic seed and order, so a restart reproduces the same picture.
- **After reindexing (every import changes the state):** the layout starts from the previous
  positions where the conversation still exists, and new conversations at the mean of their
  neighbours; then a Procrustes alignment (rotation, scale, reflection) to the previous layout.
  This **needs the previous positions to be stored**: in memory they are lost on every restart.
  So real stability across imports requires persistence (§4); without it, each new state is a
  new, deterministic but unrelated picture.
- **Themes never move nodes:** colours are an overlay, so they can arrive after the layout.

## 4. Preparation, caching and invalidation

**Where it runs.** The related worker (`related-worker.ts`) already holds the current index
state's centred vectors, the expensive part (a 0.6–1.0 GB, 9–11 s cold load at 2,953
conversations). Loading them a second time in a new worker would double that. But that worker
handles requests one at a time, so a 25 s job there would hold up related lists.

1. **The related worker exports one packed copy** of the centred vectors (a transferable
   `Float64Array`, n × 384: 31 MB at 10,000), tagged with its index state. Not a second index load.
2. **A short-lived graph worker** (as the atlas's worker) computes the blocked kNN, PCA and the
   layout from that buffer alone: no database, no text. It can later split the kNN across 2–4
   threads. Failure or time limit in the layout falls back to PCA.
3. **Assembly on the server thread:** titles (one query), theme overlay from
   `cachedProductionAtlas` (never prepares it, as ADR 0004 decision 5), payload.

**Cache and keys:**
- **Graph key:** vector-cache key (`epoch:changeCounter:dimensions`) + `GRAPH_VERSION` + the
  layout parameters. In memory, one per database, as the atlas.
- **Theme overlay:** applied only when the atlas key's state equals the graph's (ADR 0004
  decision 4). Otherwise grey nodes and "Themes are still being prepared".
- **Warm-up:** started after indexing finishes, alongside the atlas's warm-up, and by the first
  `/graph` visit. Failures get the atlas's cooldown (5 minutes).
- **On index change:** the overview says "Updating the graph" until the new state is ready; it
  never mixes states. The previous layout is kept only as the next layout's starting point.
- **Persistence: none in v1 (approved), deferred to G1g.** v1 is deterministic per state, which
  keeps the picture across restarts but not across imports. G1g compares two ways to keep
  positions across imports:
  - **a versioned local derived-data cache file** beside the database (conversation id → x, y,
    graph version, state key), with no schema change. It must be private like the database,
    covered by delete-all, and discarded on a version mismatch;
  - a `GraphLayout` table: an additive migration.

  Either is an amendment to ADR 0004 decision 1 ("nothing is stored").
- **Theme colours are not promised to persist** across restarts or index changes until such a
  mechanism exists. Within one state they are deterministic (largest theme first).

## 5. Performance and memory

Measured for this proposal on synthetic random unit vectors (384-d, one thread, Node 24,
development Mac); other rows are from earlier measurements or are estimates, as marked.

| | 1,000 | 3,000 | 10,000 |
| --- | --- | --- | --- |
| Centred vectors (already in the worker) | 3 MB | 9 MB | 31 MB |
| Exact all-pairs top-15, blocked (measured) | 0.27 s | 2.4 s | 25 s |
| …the same, production-style per-row loop (measured) | 0.6 s | 6.2 s | not run |
| PCA, 2 components (measured) | 0.2 s | 0.6 s | 1.4 s |
| Exact top-15 in production's summation order (G1e.0, measured, synthetic archives) | 0.3 s | 2.5–5.0 s | 27–29 s (resampled) |
| UMAP, PCA start (G1e.0, measured) | 2.1–2.2 s | 6.4–11.7 s | 12–14 s |
| Graph-work peak memory alone, UMAP (G1e.0, measured) | 168 MB | 350 MB | 714 MB |
| Semantic edges (G1e.0, measured) | 4,012 | 12,077 (2,953) | 33,460 (resampled) |
| Payload to the browser (ids, shortened titles, x, y, theme, edges) | ≈ 0.2 MB | ≈ 0.6 MB | ≈ 2 MB (estimate) |
| Index load in the related worker (existing cost, G1c.1) | | 9–11 s, +0.6–1.0 GB (2,953 long conversations) | unmeasured; likely about 3×, a risk shared with related conversations today |

- **kNN at 10,000 is 25 s on one thread:** acceptable as background work; can be split across
  2–4 worker threads later if it matters. The kNN result also makes every later related-list
  neighbour lookup a read instead of a scan.
- **Rendering:** WebGL handles 10,000 nodes and 20,000 lines comfortably; the DOM does not (§6).
- **Section-level nodes** would multiply n by about 2.4 (7,103 sections for 2,953 conversations):
  kNN ×6 (about 2.5 minutes at 10,000 conversations), and over `SECTION_LIMIT` (8,000) from about
  3,300 conversations.
- **Themes at 10,000 come from the conversation map.** At roughly 2.4 sections per conversation,
  the section map passes its 8,000-section safeguard at about 3,300 conversations and falls
  back to the conversation-level map (`atlas.ts`). Colouring still works there, but with primary
  themes only and no secondary associations. The panel says so in the fallback's words. Raising
  the safeguard is a separate question (the section tree is O(S²)).

## 6. Renderer

| Option | 3k–10k nodes | Accessibility | Fit |
| --- | --- | --- | --- |
| React Flow (in use) | DOM/SVG per node: slow beyond about 1,000 nodes, unusable zoomed out at 10,000 | Best: real focus stops (used in the map and ego graph) | Keep for the ego focus mode and the map |
| **Sigma.js 3 + graphology** | WebGL; built for this size | Canvas: needs the list equivalent and custom keyboard handling | Pan, zoom, label density grid (progressive labels), node and edge reducers (highlighting), hover and click events. Layout stays server-side |
| Cytoscape.js | Canvas; slower at 10,000; WebGL renderer experimental | Canvas | Rich styling and layouts we wouldn't use; heavier |
| Cosmograph / cosmos | GPU, millions of points | Canvas | Licence needs checking (roadmap) |
| deck.gl, regl-scatterplot, Embedding Atlas | Very large point clouds | Canvas | Scatterplot-first; lines and graph interaction weaker; heavier |

**Recommendation:** Sigma.js + graphology for the overview only (both MIT; to be checked with
their transitive dependencies at install). No canvas fallback is attempted without WebGL: the
page shows the list view instead.

Sigma draws labels on canvas, so untrusted titles never become HTML. Hover and panel content must
not use `innerHTML`. It is loaded client-only (no server rendering).

**Visual language** (kept from G1): theme colour fills the node; dashed lines stay "similar in
meaning"; solid lines stay reserved.
- **Lines on demand, to avoid a hairball:** the overview draws no lines by default (optionally
  only the ≥ 0.45 tier); hovering or selecting a conversation draws its lines in full, and
  "Show all links" is a toggle.
- **Colour:** about 8–10 colours are reliably distinguishable (fewer for colour-blind people), so
  15 themes can't rely on colour. A validated categorical palette for the largest themes,
  neutral grey for "no theme", and **theme names drawn at each theme's centroid**. Selecting a
  theme dims the others.
- **Colours across states are not promised:** theme ids change with every index state. Matching a
  new theme to the old one it shares the most conversations with would need the old assignment
  kept, which is G1g's persistence question.
- **Secondary themes** appear on selection, never as mixed colours. Expect off-colour specks
  inside clusters: positions come from whole-conversation vectors and colours from sections, so
  a multi-subject conversation can sit near one subject and be coloured by another.

## 7. Conversation level versus section level

| | Conversation nodes | Section nodes |
| --- | --- | --- |
| Identity | Stable across re-imports | Ephemeral (`conversationId:sourceNodeId`), changes with segmentation |
| Matches | The related list, search, reader | The section map's themes |
| Multi-subject conversations | One point between its subjects | One point per subject (faithful) |
| A conversation selected | One place | Several places: harder to keep spatial context |
| Cost | n | ≈ 2.4 n, over the section safeguard from about 3,300 conversations |

**Recommendation: conversation nodes in v1**, with sections shown where they already are:
- the selected conversation's panel lists its secondary themes, each with its "part on this
  theme" link (as the ego graph does), and draws faint pointers to those themes' labels;
- evidence for a line already picks the passage nearest the other conversation, so a
  multi-subject conversation's line is explained by the relevant part.

Section satellites (small dots for a conversation's other sections, linked to it) are a later
option, only if the evaluation shows multi-subject conversations are misplaced in practice.

## 8. Reuse and lazy evidence

| Existing | Reused for |
| --- | --- |
| `currentSnapshot`, centred vectors, related worker and host (dedup, state check, limits) | kNN job; evidence requests |
| `nearestConversations`, `RELATED_*` | The edge rule, unchanged |
| `chooseEvidence`, `evidencePassage`, `hasNearCopies`, passage SQL | Pair evidence, unchanged rules |
| `cachedProductionAtlas`, associations, improved theme names | Colours, theme labels, secondary themes |
| `messageHrefs`, G1 list components, `graph-params.ts`, ego graph | Panel, links to the parts, focus mode |

**Evidence is never precomputed, and selecting a conversation doesn't generate it** (owner
clarification). The first visit to a conversation costs 0.5–3.4 s of worker time (the
boilerplate check), so tens of thousands of edges in advance would cost hours.
- **Selecting a conversation** shows its links from the prepared graph (scores, provenance,
  reciprocal or not) at no evidence cost.
- **Inspecting one relationship** asks the worker for that pair only: `pairEvidence(a, b)`, the
  same `chooseEvidence` and boilerplate rule. It is cached with the related results, and reused
  when the related list of either side already holds it.
- The panel shows "Finding the passages…" past 2 s, as today.

## 9. Accessibility and alternatives to the drawing

- **List first, as G1, but not a 10,000-row list:** `/graph` renders server-side a search field
  and the themes with their counts (each collapsed, showing the first 50 as the map does), and
  the selected conversation's panel: neighbours with scores and evidence, themes with part links,
  *Open*, *Focus mode*, *Show on the map*. The map and the ego list remain the equivalents for
  browsing the whole archive.
- **Canvas** is `aria-hidden` with a text summary (counts of conversations, themes, links);
  search and the panel are the keyboard path into it; selecting in the list selects on the
  canvas and back.
- **Focus mode** (the existing React Flow ego graph, with its focus stops) is the accessible
  drawn alternative.
- Reduced motion (no camera animation), dark mode, 3:1 line contrast, 200% zoom, phone width
  (list only), no JavaScript (list only).

## 10. Navigation and URLs

- **Graph** in the main navigation, between Map and Import.
- `/graph`: the overview. `/graph?focus=<id>`: the overview, that conversation selected and in
  view (existing links keep working). `/graph?focus=<id>&view=ego&open=…`: focus mode.
- Search is a client-side filter over the loaded titles; the query never enters the URL.

## 11. Implementation plan (each slice released alone)

| Slice | Content | Acceptance |
| --- | --- | --- |
| **G1e.0 layout spike** (done 2026-11-30: [results](spikes/g1e0-layout/README.md)) | Float64 kNN (one and four threads); PCA vs UMAP (precomputed kNN, seeded; test the warm-start workaround) vs ForceAtlas2, on the 453-conversation labelled set and the 2,953 large synthetic archive, resampled to 1k/3k/10k; static images only | Share of each related list within its 15 nearest in 2-d; share of 2-d neighbours that aren't semantic neighbours; theme purity; displacement after +1% and +10% with warm start and Procrustes; time and memory. Exploratory targets, not gates |
| **G1e server model** (implemented 2026-11-30, approved 2026-12-01: *G1e as built*) | `graph/global-knn.ts` (pure, blocked, Float64), vector export from the related worker, graph worker, host with key, warm-up, cooldown, time limit and size safeguard, `GET` overview payload, `pairEvidence` | Edges equal the union of `findRelated` for every synthetic conversation; deterministic; never two states; no atlas preparation; timings at 1k/3k/10k synthetic |
| **G1f overview page** (approved and committed 2026-12-02: *G1f as built*) | Nav item, Sigma overview, theme colours and labels, progressive labels, search, selection and neighbourhood highlight, panel with lazy evidence, list view, focus mode link | e2e: nav → overview → select → evidence → message; list ↔ canvas; keyboard; reduced motion; dark mode; no WebGL; no requests off the machine; `web-interface-review` |
| **G1g stability** (deferred 2026-12-02: optional future improvement) | Warm start from the previous layout and alignment; optional persistence decision | Mean displacement after +10% on synthetic data |
| **G1h owner evaluation** (initial exploratory session done 2026-12-02: positive, subjective; the controlled rediscovery comparison was not run) | Rediscovery tasks: overview vs focus mode vs related list and search; numbers only | Decides bridges filter, section satellites, persistence |

## 12. Approved decisions (owner, 2026-11-30)

1. **ADR 0004 revised:** the global semantic landscape is the primary graph view; the existing ego
   graph is kept as focus mode.
2. **Dedicated Graph navigation** in the implementation.
3. **Semantics unchanged:** the similarity measure, the top-5 related rule and the 0.35 floor.
4. **Edges:** the deduplicated union of the related-conversation relationships.
5. **One node per conversation** in v1.
6. **Sigma.js and Graphology** approved in principle, for the global overview only, subject to a
   dependency, licence and privacy review before production installation.
7. **React Flow** kept for the map and the ego graph.
8. **Architecture:** a separate background graph worker, and lazy evidence.
9. **Deferred:** section satellites and persistent layout storage.
10. **G1e.0 approved,** with `umap-js` and ForceAtlas2 in an isolated scratch environment.

**Clarifications:**
- Preserve edge provenance, including whether a relationship is reciprocal.
- Spatial proximity is not a measured relationship.
- Selecting a node mustn't require expensive evidence; generate it when a relationship is inspected.
- Stable positions during exploration and reproducibility for an unchanged state are essential.
- Stability across imports is deferred to G1g; consider a versioned local derived-data cache.
- No promise of theme-colour continuity without persistence.
- Record the limits of conversation-level positions for multi-subject conversations.
- Graph-worker memory is measured apart from index loading; measured results and estimates are
  kept distinct.

11. **Layout (G1e.0 fully approved, 2026-11-30):** after the owner's visual review of the
    synthetic sheets, the final layout is UMAP with a PCA start, `minDist` 0.5, 15 layout
    neighbours and a fixed seed (column 4: the preferred balance between neighbourhood
    preservation, readable regions and continuous spatial exploration). The undocumented
    umap-js initialisation behaviour is accepted with safeguards:
    - the exact `umap-js` version is pinned when production installation is approved;
    - the workaround is isolated behind a small adapter;
    - a behavioural regression test checks that the supplied start coordinates are actually used;
    - if the workaround fails, the layout falls back to the supported seeded random start;
    - if UMAP fails, times out or exceeds the resource safeguards, the layout falls back to PCA.

    ForceAtlas2 is kept as an alternative for G1g's stability evaluation, not as a second
    production layout.

**Findings to carry into G1e–G1h (G1e.0, measured on synthetic data):**
- Spatial proximity is not a semantic relationship: about half of a conversation's five nearest
  dots on the 2,953 map are not among its semantic neighbours. Only lines are claims.
- Theme purity misleads: UMAP's 2-d theme coherence can exceed the 384-d value (0.77 against
  0.71 at 453), so purity or visual separation alone can't choose or judge a layout.
- Cross-subject relationships are drawn long by the layout (31% drawn short at 10,000, against
  67% within a subject) and need explicit highlighting.
- Edges are 1.9–4.1 per conversation (12,077 at 2,953), only 21–57% reciprocal; provenance is
  kept per edge.
- The graph must use the related list's exact arithmetic: Float64 dot products summed in index
  order with one accumulator, and its tie rule. A different summation order changed 178 of
  2,953 lists.
- Conversation-level positions average multi-subject conversations (§7, §13).
- The resampled 10,000 set is valid for time and memory, not for semantic quality.
- Not yet verified: the graph worker and the related worker running at the same time (memory
  estimated above 1.5 GB at 10,000), and browser rendering. *G1e measured the first: 2.4 GB with
  the map's preparation as well (above); the browser remains G1f's.*

12. **G1e approved (2026-11-30):** implement the server model with the approved architecture:
    `umap-js` installed at the exact approved version after a dependency, licence and privacy
    review; the workaround behind a small adapter with a behavioural regression test; fallbacks
    seeded random UMAP, then PCA; the related list's exact arithmetic, ranking, ties and
    thresholds; directional provenance and reciprocity; preparation in the separate background
    worker from the existing prepared vectors; cached per index state; theme metadata
    independent of coordinates; lazy evidence with the existing rules; the shared
    related-conversation service kept responsive; bounded resources, loading states and graceful
    failures. No layout research, embedding or clustering changes, migrations or persistent
    layout storage. Stop after G1e, uncommitted, for review.

**Interface priorities for G1f (owner, 2026-11-30; not implemented yet):**
- a dedicated **Graph** navigation item;
- a spacious, zoomable global semantic landscape;
- progressive label visibility;
- theme colours, with optional filtering by theme;
- connections shown on hover or selection, never all at once;
- a collapsible information panel;
- search and camera navigation that never reposition nodes;
- the existing ego graph kept as focus mode.

## Advisory review (Fable, 2026-11-30; read-only)

Adopted after checking: separate graph worker instead of slicing the related worker; Float64
and the related list's tie rule; persistence needed for stability across imports (§3, §4);
themes at 10,000 come from the conversation map (checked in `atlas.ts`: it falls back with
primary themes, not none); lines on demand; colour stability by member overlap; no 10,000-row
list; ForceAtlas2 as the spike's challenger; `umap-js` initialisation to verify.
Not adopted: its 100 s estimate for kNN at 10,000 (extrapolated from the unoptimised spike;
25–29 s measured).

**Corrected by G1e.0:** I had rejected its "20–40k edges" at 10,000 using the 453-conversation
spike's mean degree (1.9 n). The long-conversation archives measure 3.3–4.1 n (33,460 edges on
the resampled 10,000), so its estimate was closer. The umap-js initialisation claim is confirmed.

## G1e as built (2026-11-30, approved 2026-12-01)

Measurements and verification: [spikes/g1-graph/g1e](spikes/g1-graph/g1e/README.md).

**Modules** (`src/lib/semantic/graph/`):
- `global-knn.ts`: exact layout neighbours (15) and semantic edges; the related list's arithmetic
  (Float64, one accumulator in dimension order), ranking, ties and thresholds; edges `a < b` with
  `from` bits (which side's list found it; both = reciprocal).
- `umap-adapter.ts`: the only module importing `umap-js` (exactly 1.4.0); the start-layout
  workaround behind `writeStart`, which checks the internals before writing and otherwise leaves
  UMAP's own seeded random start; `umap-adapter.test.ts` is the behavioural regression test.
- `global-layout.ts`: PCA (the spike's, unchanged), the approved UMAP and the fallbacks;
  positions centred and scaled to a root-mean-square radius of 1. `global-params.ts`: parameters
  and safeguards.
- `graph-worker.ts`: the short-lived worker; vectors in, typed arrays out, progress per stage.
- `global-graph.ts`: the host (cache per database and index state, one preparation at a time,
  fallbacks, cool-down, warm-up), the overview and the relationship evidence.
- `global-http.ts` with `GET /api/graph` and `GET /api/graph/evidence?a=&b=`: read-only JSON,
  their own Host and `Sec-Fetch-Site` checks, no error details.
- The related worker gained two requests in its queue: `vectors` (a packed copy of the centred
  vectors and ids, transferred) and `pair` (one relationship's evidence, `computePairEvidence`,
  the same `chooseEvidence` and passage rules; its passage lookup is now shared with
  `computeRelated`, unchanged in behaviour). `runWorker` gained optional progress messages and
  heap limits.

**Decisions taken during implementation (routine, for review):**
- **No inline computation:** if the graph worker can't load, the graph is a failure (remembered
  for the cool-down), never computed on the server thread.
- **PCA retry:** a graph worker that dies or hangs while laying out (after its "layout"
  progress message) is run once more with PCA only; the related worker exports the vectors again
  (milliseconds). A failure while computing neighbours is not retried.
- **Safeguards** (provisional, `global-params.ts`): no graph above 15,000 conversations
  (`too-large`); PCA instead of UMAP above 12,000; UMAP budget 120 s; worker time limit 600 s;
  worker heap limit 2,048 MB (a worker past it stops, the server doesn't). Accepted by the
  owner as internal constants (G1e review, 2026-12-01), not user settings.
- **What the heap limit enforces, exactly:** Node's `resourceLimits.maxOldGenerationSizeMb` caps
  only the graph worker's V8 old-generation heap (JavaScript objects and arrays, where umap-js
  keeps most of its state). It does **not** count `ArrayBuffer` memory (the transferred vectors,
  about 31 MB at 10,000 × 384, and the neighbour, edge and position arrays), the worker's young
  generation, compiled code or the thread's native overhead, and it does not bound the process's
  resident memory: at 10,000 conversations the worker's heap peaked at 161 MB while resident
  memory rose by about 0.5 GB. The related worker (which exports the vectors) and the map's
  worker run without this limit. It is a guard against a runaway layout, not a memory budget;
  the process can still run out of memory if the machine does.
- **Warm-up only once in use:** after an indexing run the graph is prepared after the map's
  warm-up, never at the same time, and only if the graph has been asked for since the process
  started (no page uses it before G1f).
- **Evidence only for edges** of the current graph (`not-related` otherwise), never starting the
  graph's own preparation; reused from a cached related list of either side, else cached per
  state. Selection needs no evidence: the overview carries every edge's score and provenance.
- **Overview payload:** columns (`id`, `title`, `x`, `y`, `theme`), themes largest first, edges
  as columns (`a`, `b`, `similarity`, `from`); coordinates and similarities rounded to 4
  decimals (the prepared graph keeps them exact). Conversations deleted since the vectors were
  read are left out with their edges, as the related list leaves them out.
- **Themes:** the primary theme per conversation from the cached production section map, only if
  it was prepared from the graph's state; positions never depend on it.

**Measured (synthetic):** preparation 2.4 s / 9.6 s / 42 s at 1,000 / 3,000 / 10,000
conversations (8.6 s on the real-model 2,953 archive), mostly the exact neighbours at 10,000
(28 s); the server thread blocked at most 89 ms during a preparation and 95 ms while assembling
the 10,000-conversation overview (1.4 MB); related lists no slower while the graph worker runs;
evidence on first inspection 15–378 ms median; everything at once from cold peaked at 0.7 /
1.2 / 2.0 / 2.4 GB (1,000 / 3,000 / real-model 2,953 / 10,000).

## G1f as built (2026-12-01, approved 2026-12-02)

Measurements: [spikes/g1-graph/g1f](spikes/g1-graph/g1f/README.md); screenshots of a synthetic
3,000-conversation archive in [screenshots/g1f](screenshots/g1f/).

**Owner's G1f brief (2026-12-01), in short:** a Graph navigation item between Map and Import;
`/graph` the landscape; existing conversation-specific graph links preserved; locate a
conversation and enter the ego graph's focus mode; a traversable knowledge space rather than a
network diagram (most of the screen, theme colours with a toggle and filtering, smooth camera,
progressive labels, unobtrusive region labels, lines on hover or selection only, dimming,
fixed positions, a collapsible panel, search); semantic integrity (the approved data, edges
apart from proximity, directional provenance, lazy evidence, primary and secondary themes with
supporting sections, no causality); loading, fallbacks, an accessible list, keyboard and
phones; caching the overview if themes can't go stale. No layout research, embedding or
clustering changes, persistence or migrations.

**Dependencies:** `sigma` 3.0.3 and `graphology` 0.26.0, exact (`--save-exact
--ignore-scripts`), with `graphology-utils` 2.5.2 and `events` 3.3.0; `graphology-types` 0.24.8
as an exact development dependency (types only). All MIT, no install scripts; their code has no
network, storage or `eval` (only a `process.env.NODE_ENV` check). Sigma 3 rather than the
month-old 4.0 line: this proposal named Sigma.js 3, 3.0.3 is its maintained release, and 4.0.x
had six patch releases in its first month. `npm audit` lists nothing for them (its existing
advisories are in the Prisma, ESLint, `adm-zip` and `onnxruntime-node` chains).

**URLs (deviation from §10, following the brief's "preserve existing links"):**
`/graph?focus=<id>` keeps meaning the ego graph (the focus mode), so every existing link works
unchanged; `/graph?conversation=<id>` selects a conversation in the landscape;
`&view=list` the list. Only ids; the title search and the theme filter stay out of the URL
(theme ids belong to one index state).

**Modules:**
- `src/lib/semantic/graph/landscape.ts`: the browser model, pure: CSR adjacency (each edge from
  both sides, strongest first, with which side's list found it), the palette, the filter, title
  search, region-label placement, `landscapeHref`.
- `src/app/graph/landscape.tsx` (loading, states, URL, layout), `landscape-canvas.tsx` (Sigma:
  the only WebGL code), `landscape-panel.tsx`, `landscape-list.tsx`, `landscape-search.tsx`.
- Server additions in `global-graph.ts`: the overview's `also` column (secondary themes) and
  per-theme `also` counts; the preparation's `stage` in "preparing" answers; the kept overview
  (below); `conversationThemes` and `GET /api/graph/conversation?id=` (one conversation's
  primary and secondary themes with links to their supporting sections, a lookup in the cached
  section map that never prepares anything). The semantic computations are unchanged.

**Decisions taken during implementation (routine, for review):**
- **The browser never lays out.** Graphology holds every conversation at its prepared position;
  selection, hover, search, filtering, colours and the light/dark switch change only colours,
  sizes, labels and the camera.
- **Lines only for the hovered and selected conversations:** the graph holds just their edges
  (added and removed on each change), never all of them, so the "Show all links" toggle in §6
  was not built. All lines are similarity (no dashes: Sigma's line program draws solid lines,
  and there is no other kind of line here); both lists → darker and thicker; thickness grows
  with the score. Provenance is in words in the panel ("in this conversation's related list",
  "this conversation is in its related list", "each lists the other").
- **Colours:** the eight validated categorical hues for the eight largest themes of the state,
  in a fixed order, then one "other themes" grey and a lighter "no theme" grey (a scatter puts
  every pair of colours side by side, and no eight hues stay distinguishable there, so names
  never rely on colour). Filtering by themes dims the rest; conversations that touch on a
  filtered theme as a secondary theme are drawn smaller in its colour.
- **Region labels:** one per theme with at least 0.4% of the conversations (at least 3), where
  its conversations are densest (a 20 × 20 grid, the cell with its neighbours holding most),
  just above that spot; at most 14, larger themes first, never overlapping, fading out between
  camera ratios 0.6 and 0.25. An HTML overlay hidden from assistive technology (the panel and
  list carry the names).
- **Progressive titles:** Sigma's label grid, with dots growing as ratio^−0.3 (gentler than
  Sigma's square root) and titles from 1.75× the overview size; titles that would overlap one
  already drawn are skipped (Sigma's grid lets more through the further you zoom, assuming dots
  spread apart). The selected and linked conversations always show theirs.
- **Locating a conversation** frames it with every conversation linked to it (the camera
  centres on them and zooms until they fill most of the view), so its lines are visible.
- **Panel beside the drawing** on wide screens (22 rem, collapsible; below the drawing on
  phones), so fitting and locating frame dots in the visible area.
- **The kept overview:** per prepared graph, the assembled overview and its JSON text are kept
  and used again while the theme overlay (the cached section map object and its status) and the
  stored conversations (their count and the latest import) are unchanged; otherwise assembled
  again. Themes can't go stale: a newly prepared map is a new object.
- **Index changes while open:** answers from another state (or from a graph the server no
  longer holds) make the page say so and offer to reload; it never swaps the picture itself.
  Themes still being prepared are fetched again every 6 s and added in place (same state, same
  positions).
- **Fallbacks:** no WebGL, or Sigma failing to start, leaves the list with a note saying which;
  the PCA fallback and missing or fallback themes are explained in the panel; a failed
  preparation offers to try again.

**Verified:** unit tests (`landscape.test.ts`, `landscape-panel.test.tsx`), integration tests
(the G1f block of `global-graph.int.test.ts`), `e2e/landscape.spec.ts` on the shared production
server (software WebGL) and the browser benchmark on the development Mac's GPU at 1,000 /
3,000 / 10,000 synthetic conversations: 60 frames per second while panning, zooming and
hovering at every size; warm load 0.3–0.5 s; restyles 2–17 ms; first visit 4.8 / about 13–15 /
55 s (the server's preparation).

## 13. Risks

- **2-d positions mislead:** UMAP clusters can suggest relations that aren't there, and gaps
  between clusters are not distances. Mitigated by wording, lines as the only claims, and
  measurement; not removed.
- **Worker memory at 10,000 conversations (G1e, measured on synthetic archives):**
  - the graph preparation raised resident memory by about 0.5 GB at 10,000 (its V8 heap peak
    161 MB; G1e.0's standalone process peaked at 0.7 GB);
  - the related worker's index load: +0.6 GB at 10,000 fake-vector conversations, +1.0 GB at
    2,953 long real-model conversations;
  - the map, the graph and related lists from cold at the same time: 2.4 GB at 10,000 and 2.0 GB
    on the real-model 2,953 archive. The warm-up serialises the map and the graph; a first visit
    can still overlap them.
- **Reliance on umap-js internals** for the PCA start (G1e.0; accepted by the owner); mitigated by
  pinning, an adapter, a behavioural regression test and the fallbacks in §12 (decision 11).
- **Conversation-level positions:** a multi-subject conversation sits at its averaged vector,
  near one subject or between them, and may be coloured by another. In G1e.0 the 2-d
  neighbourhoods kept most of what the averaged vector has (0.76 against 0.80 covering two
  subjects); the averaged vector itself is the limit.
- **Mixed themes** (ADR 0003's residual problem) become very visible as colour.
- **Canvas accessibility** depends on the list equivalent being complete.
- **One synthetic author:** layout quality on a real archive is the owner's evaluation to judge.
