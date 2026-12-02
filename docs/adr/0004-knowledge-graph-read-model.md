# ADR 0004: The knowledge graph as a derived read model

- **Status:** **Accepted 2026-11-28** (owner approval of the G1 proposal,
  `docs/g1-knowledge-graph-proposal.md`, with the decisions recorded there). Implemented as
  G1a–G1c (committed). **Amended 2026-11-28 (G1c.1, approved and committed):** related conversations
  are computed off the server's main thread (decision 9). **Amended 2026-11-30 (G1 revised,
  approved in principle):** a global semantic graph becomes the primary graph view and the ego
  graph its focus mode (decision 10, superseding decision 2's "ego graphs only";
  `docs/g1-global-graph-proposal.md`). Layout final after G1e.0; the server model implemented as
  G1e (approved 2026-12-01); the Graph page's landscape implemented as G1f (approved
  2026-12-02, after a positive but subjective exploratory evaluation by the owner). Layout
  stability across imports (G1g) is deferred.
- **Deciders:** project owner; drafted with Claude Code
- **Related:** ADR 0002 (local semantic retrieval), ADR 0003 decision 7 (one shared relationship
  model), `docs/ThreadAtlas_Discovery_Roadmap.md` (G1), `docs/spikes/graph/`

## Context

The mind map is the everyday interface: a hierarchy of themes and topics. It can't show
non-hierarchical links: one conversation that is similar to another in a different theme or
language, and onwards. ThreadAtlas already computes those links (related conversations, with
the passages that explain them) and each conversation's theme associations (the production
section map). The D0–D5 research phase is concluded; no new semantics are wanted.

## Decision

1. **A derived read model, not a data model.** The graph of one focus conversation is
   assembled on request from existing computations: `relatedIn` (the related conversations
   and their passages) and the production section map's associations. Nothing is stored: no
   table, migration, graph database, new model, threshold or LLM.
2. **Ego graphs only.** A focus, its related conversations (up to 5), and the neighbours of
   conversations expanded on request, in URL order. No whole-archive graph: all pairs is
   quadratic, unreadable, and the overview is the map's job. Internal limits: 6 expansions,
   about 40 nodes (`GRAPH_LIMITS`), for readability.
3. **Identity.** URLs carry conversation ids only (kept across re-imports). Theme, topic and
   section ids belong to one index state: they appear only in links generated for that state,
   and parts are linked by their first message, as on the map.
4. **One index state per graph.** Every related list comes from one snapshot of the semantic
   index. Themes are used only if the cached section map was prepared from that same state;
   otherwise the graph is shown without themes and says so. Expansions that are no longer
   connected after a reindex are dropped, with a note.
5. **No map preparation from the graph.** Themes come from the section map only if it is
   already cached (`cachedProductionAtlas`); a graph request never starts its preparation.
6. **Typed, explainable edges.** "Similar in meaning" (dashed, scored, with passages; records
   which side's list found it) and theme membership (dotted; primary or secondary, from
   sections or votes) are distinct in the data, the list and the drawing. Solid lines are
   reserved for stated relationships, which don't exist.
7. **List first, drawing second.** A server-rendered list is the accessible equivalent and the
   phone view; the drawing (React Flow, already a dependency, with a deterministic radial
   layout in which placed conversations never move) links each node to its list entry.
8. **Integration.** Entered from the conversation page and from the map's selected conversation
   (`/map?conversation=<id>`, set by "Show on the map"); no control on every map row. Theme
   nodes link to the map with the conversation selected.

9. **Related conversations off the server's main thread (G1c.1, amended 2026-11-28).** G1
   measured the server thread blocked for up to 9.7 s by a cold graph request (and 7.4 s by
   loading the index for related conversations). The computation now runs in one long-lived
   worker thread at the shared service layer (`related-host.ts`, `related-worker.ts`), for the
   conversation page and the graph alike:
   - the worker reads the database through its own read-only connection and keeps the index
     state's archive-wide results (vector cache, corrected vectors, remembered boilerplate
     checks); requests carry ids and replies plain results, so no embedding array crosses;
   - one worker per server process, requests one at a time, closed after 10 minutes idle; the
     host deduplicates in-flight requests and keeps finished results per database and index
     state; every reply names its state, and the graph rebuilds once if the index changed;
   - failures (worker error, 120 s limit, more than 32 waiting) degrade to "couldn't be
     loaded"; only when the worker's code can't load and the index is small does the server
     thread compute, as the map does;
   - pages wait at most 2 s, then show "Finding…" and refresh themselves (a "Check again" link
     without JavaScript) while the worker finishes.

   The computation itself (`related-compute.ts`) is unchanged: same scores, order, passages and
   rules; the server thread only builds the passages' links.

10. **A global semantic graph, the ego graph as focus mode (amended 2026-11-30, approved in
    principle; server model implemented as G1e, page as G1f).** The owner's G1d evaluation found the ego graph accessible
    and functional but felt like a drawing of the related list, with no sense of the archive's
    structure. Decision 2's "ego graphs only" is superseded:
    - **Primary view:** every indexed conversation on one prepared 2-d layout, with its own
      **Graph** navigation item. The existing ego graph remains as focus mode.
    - **Edges:** the deduplicated union of every conversation's related list (top 5, ≥ 0.35,
      unchanged arithmetic). Each edge keeps which side found it and whether it is reciprocal.
      Spatial proximity is not a relationship; only edges are claims.
    - **Nodes:** one per conversation. Section satellites are deferred.
    - **Preparation:** in a separate background graph worker, from a copy of the centred vectors
      handed over by the related worker. Cached per index state; reproducible for an unchanged
      state.
    - **Evidence:** generated only when a relationship is inspected, with the existing rules.
    - **Renderer:** Sigma.js and Graphology for the overview only, subject to a dependency,
      licence and privacy review before installation. React Flow stays for the map and the ego
      graph.
    - **Persistence:** none. Layout stability across imports and theme-colour continuity are
      deferred to G1g: a versioned local derived-data cache or a table, either needing a further
      amendment to decision 1.
    - **Layout (G1e.0, `docs/spikes/g1e0-layout/`; final after the owner's visual review):**
      UMAP on the precomputed 15 nearest neighbours, with a PCA start, a fixed seed and
      `minDist` 0.5. The PCA start relies on undocumented umap-js behaviour, accepted with
      safeguards: a pinned version (`umap-js` 1.4.0, MIT, installed after a dependency, licence
      and privacy review), an adapter, a behavioural regression test, a fallback to the supported
      seeded random start, and PCA if UMAP fails, times out or exceeds its resource limits.
      ForceAtlas2 is kept only for G1g's stability evaluation.
    - **As built (G1e):** the related worker exports the packed vectors and computes one
      relationship's evidence on request, in its own queue; a short-lived graph worker (time and
      heap limits) computes the edges and the layout; the server keeps the result per database
      and index state and serves read-only `GET /api/graph` and `/api/graph/evidence`. Details
      in the proposal's *G1e as built*.
    - **As built (G1f):** `/graph` is the landscape: Sigma.js 3.0.3 and Graphology 0.26.0
      (exact versions, installed after a dependency, licence and privacy review) draw the
      prepared positions in the browser, which never computes a layout. `/graph?focus=<id>` stays
      the ego graph (the focus mode; existing links unchanged) and `/graph?conversation=<id>`
      selects a conversation in the landscape. Edges are drawn only for the hovered or selected
      conversation; the panel shows each edge's score and which side's related list found it;
      evidence is fetched only on "Why?". Themes: the primary theme colours the dot (the eight
      largest themes, the rest grey), secondary themes and the links to their supporting
      sections come from `GET /api/graph/conversation` on selection, a lookup in the cached
      section map. The assembled overview is kept per prepared graph and assembled again only
      when the theme overlay or the stored conversations change. Without WebGL the page shows
      its list, the accessible equivalent. Details in the proposal's *G1f as built*.

    Decisions 1 and 3–9 stand.

## Consequences

- Ego graphs (G1a–G1c): no new infrastructure or dependency; the cost per request is one related list per focus or
  expansion, computed in the worker, and one message-link query on the server thread.
- **G1c.1 measurements** (large synthetic archive, 2,953 long conversations;
  `docs/spikes/g1-graph/bench-large-g1c1.json`): the longest server-thread block during graph
  and related-conversation requests fell from 7.4–9.7 s to 20–72 ms, and an unrelated query
  every 50 ms kept a p95 of about 2 ms (max 78 ms). Total time is unchanged: a first visit to a
  conversation still takes a median 0.6–1.2 s of worker time (up to 3.4 s), a cold start after a
  restart about 9–11 s; repeats take about 10 ms. The worker's answers were identical to the
  server-thread computation (20 of 20 on that archive; every conversation in the tests).
- The worker holds the index state's results in memory (a rise of about 0.6–1.0 GB at its
  cold load on that archive) until it has been idle for 10 minutes; the map's worker builds its
  own copy while it prepares. Requests queue in the one worker.
- Search by meaning still loads its vector cache on the server thread; it was outside this
  correction.
- Theme context depends on the map having been prepared for the current state. Just after
  indexing or a restart, the graph shows links without themes until then.
- The graph inherits the related conversations' limits: tuned on synthetic data, some links
  loose, cross-language links buried in long conversations weaker.
- Stated (explicit) relationships would need stored data and their own decision.
- **Global graph (decision 10, G1e; synthetic archives, `docs/spikes/g1-graph/g1e/`):**
  - one new dependency, `umap-js` 1.4.0 (pure JavaScript, MIT, no install scripts);
  - its edges equal the related lists exactly (every directed link at 1,000–10,000
    conversations), and the layout reproduces the approved G1e.0 sheets bit for bit;
  - preparation 2.4 s / 9.6 s / 42 s at 1,000 / 3,000 / 10,000 conversations (8.6 s on the
    real-model 2,953 archive) in the graph worker; the server thread blocked at most about
    90 ms (a 10,000-conversation overview's assembly); related lists no slower meanwhile;
  - memory: the map, the graph and related lists prepared at once from cold peaked at 2.0 GB
    (real-model 2,953) and 2.4 GB (10,000); the warm-up runs the graph after the map;
  - every index change prepares the graph again, and positions are stable only within one
    state (no persistence until G1g).
- **The Graph page's landscape (G1f; synthetic archives, `docs/spikes/g1-graph/g1f/`):**
  - two more dependencies, `sigma` 3.0.3 and `graphology` 0.26.0 (browser JavaScript, MIT, no
    install scripts), used only by this page; React Flow stays for the map and the focus mode;
  - the drawing needs WebGL; the list is its accessible equivalent and its fallback;
  - on the development Mac's GPU: 60 frames per second while panning, zooming and hovering at
    1,000–10,000 conversations, a warm page load of 0.3–0.5 s, restyles of 2–17 ms; the first
    visit after indexing or a restart waits for the server's preparation (55 s at 10,000);
  - one more read-only endpoint (`/api/graph/conversation`), and the assembled overview kept per
    prepared graph (assembled again when the themes or the stored conversations change).
