# ThreadAtlas — Discovery & Knowledge Graph Roadmap

**Status:** Active planning after the 0.1.0 public release. Nothing here is approved for
implementation until its own proposal is approved.
**Version:** 5.2 — 6 December 2026 (5.1: 5 December 2026; 5.0: 2 December 2026; 4.0: 28
November 2026; 3.0: 24 November 2026; 2.0: 23 November 2026; 1.0: 19 November 2026)

**Changes in 5.2** (6 December 2026):
- **Pre-G2 UX phase closed.** The baseline UX audit's essential and small fixes are in
  (`docs/ui-review/2026-12-05/`, *Follow-up*): accurate import status (F1), "closest in meaning"
  wording (F2), one set of terms (F5), labelled related counts (F6), a mind map that keeps its
  shape and moves the view as little as possible (F9), wrapping navigation (F16), plain-text
  passages (F17), unbroken dates (F18), indexing controls (F20) and dark-mode readability
  (F21). The remaining findings are in the audit's backlog, most of them assigned to G2 or R4.
- **G2 is unchanged:** still the next major phase, proposal first; not started.

**Changes in 5.1** (owner decisions, 5 December 2026; design foundation in `docs/design/`):
- **Terminology:** Mind map, Graph (navigation) with its views Landscape and Connections, Theme
  and Topic, Related conversations, Why related?, Rediscover, Timeline (`docs/design/PRODUCT.md`).
- **G2 also delivers** one shared theme-colour assignment for all views of the same index (not
  persistent across imports; G1g stays deferred) and one evidence presentation for "Why
  related?". Dates are displayed in local time, with relative age in Rediscover.
- **R4 recorded:** a relevance evaluation of search by meaning (below). No arbitrary similarity
  thresholds or confidence percentages before it.

**Changes in 5.0** (owner decisions, 2 December 2026):
- **G1 is complete.** The owner's G1d session found the ego graph accessible and functional
  but not the whole-archive view they wanted, so G1 was revised
  (`docs/g1-global-graph-proposal.md`, ADR 0004 decision 10): a global semantic landscape of
  every indexed conversation (G1e server model, G1f Graph page; UMAP layout, Sigma.js and
  Graphology drawing) with the ego graph as its focus mode. G1e and G1f are approved and
  committed, and **Open the graph** sits beside **Open the map** on the home page.
- **Initial real-world usability evaluation done.** The owner's exploratory use of the
  landscape on their own archive was positive, and the landscape is kept. This was a
  subjective, single-user judgement (the owner is also the designer), not a controlled
  demonstration of better rediscovery.
- **G1g deferred:** keeping the layout (and theme colours) stable across imports is an optional
  future improvement, not a planned step. Each index change still gives a new, deterministic
  picture.
- **G2 Rediscover is the next major development phase.** Not started: its proposal, with the
  baselines and metrics below defined first, comes before any implementation.
- **G3 Timeline is retained** after G2.
- **R1 semantic landscape** became the product's landscape (G1e.0 spike, then G1e–G1f); see
  the technology shortlist.

**Changes in 4.0** (owner decisions, 28 November 2026):
- **The D0–D5 semantic discovery research phase is concluded.** D5, the owner's single-user
  exploratory usability evaluation, preferred grouping by sections with the adaptive hierarchy,
  chunk-vote secondary associations and the improved theme names. D4.1e makes that the map's
  production default (ADR 0003 decision 8); whole conversations stay one switch away. Evidence
  by kind, including what D5 does not establish: `docs/evaluation.md`.
- **Next priority: discovery value, not classification accuracy.** D5 showed no clear
  improvement in rediscovering forgotten conversations or unexpected connections, so the next
  phase builds discovery features rather than refining grouping and naming further. Remaining
  semantic problems (heterogeneous themes, misleading fallback names) are recorded as
  limitations and a backlog item, not a new research cycle.
- **Product phase G1–G3:**
  - **G1 — Knowledge graph:** exploring meaningful relationships across conversations, topics
    and themes;
  - **G2 — Rediscover:** active discovery of forgotten or relevant knowledge;
  - **G3 — Timeline:** chronological exploration.
- **The mind map remains the primary everyday interface.** The knowledge graph is a
  complementary exploration view over the existing relationship model (ADR 0003 decision 7):
  conversations, sections, themes, topics, primary and secondary associations and similarity
  links. It is not a separate semantic system. **G1a–G1c implemented (2026-11-28, awaiting
  review):** `/graph`, a derived read model (ADR 0004, `docs/g1-knowledge-graph-proposal.md`);
  G1d, the owner-run rediscovery evaluation, is next.

**Changes in 3.0** (owner decisions, 24 November 2026):
- **The research phase is concluded.** It ran D0 diagnostics, then grouping experiments D1, D2
  and D3a–D3d (see *Research phase*). Its decisions are recorded in ADR 0003
  (`docs/adr/0003-section-based-grouping.md`):
  - D2 semantic segmentation is the production foundation;
  - chunking, the embedding model, whole-conversation vectors and hierarchical clustering stay;
  - the adaptive cut and chunk votes are experimental options;
  - role and content weighting, topic-first, HDBSCAN and Leiden are deferred;
  - one shared relationship model serves the mind map and knowledge-graph discovery.
- **D4 is the next product step:** the section-based foundation. D4.0 consolidates the research
  and plans D4.1 (`docs/d4.1-implementation-plan.md`). D4.1 was approved on 25 November 2026
  with four adjustments recorded in the plan; its default switch (D4.1e) follows D5.
- **Renamed:** the experiments used the labels D1–D3 for grouping research, so the earlier
  product steps D1 (ego graph), D2 (Rediscover) and D3 (timeline) are now G1, G2 and G3. They
  follow D4 and read its shared relationship model.

**Changes in 2.0** (owner decisions, 23 November 2026):
- Two tracks:
  - a **product track**: D0 diagnostics → D1 ego graph → D2 Rediscover → D3 timeline (renamed G1–G3 in 3.0);
  - a separate **research track**: R1 semantic landscape, R2 concept network, R3 entity–relationship
    extraction.
- Every experiment uses the same record: hypothesis, baselines, metrics, results, limitations and
  decision.
- The landscape experiment stays. It is judged on discovery usefulness as well as projection
  quality, stability and performance.
- Entity–relationship extraction stays as its own research objective. The concept network is its
  baseline, not a substitute.
- Rediscover is compared with random-old, longest-conversation and the existing related
  conversations. Its relevance, novelty and explanation-quality metrics are defined before any
  implementation.
- **Approved:**
  - designing the read-only D0 diagnostics (no conversation text, titles or identifiers logged or
    exported);
  - `umap-js` in an isolated scratch environment for R1, with no change to production
    dependencies.

## Vision

ThreadAtlas should help people rediscover valuable ideas in their conversation archive without
knowing what to search for. The everyday interface remains the map. A semantic landscape and a
relationship network become complementary discovery views over the same corpus.

## Current foundation (0.1.0, November 2026)

- **App:** a local-first Next.js app with SQLite. It imports the official ChatGPT export and offers
  reading, keyword search (FTS5) and search by meaning.
- **Embeddings:** `multilingual-e5-small`, 384 dimensions, stored as int8 per 64-token chunk.
- **Map:** language-corrected average-linkage themes and topics, built in a worker thread, with
  the outline, map and panel kept in the URL. Since D4.1e it groups topical sections by default
  (configuration C, improved names), with whole conversations one switch away.
- **Related conversations (graph step 1, shipped):**
  - up to 5 per conversation, using language-corrected conversation vectors and a 0.35
    similarity floor;
  - each link explained by a passage from each side;
  - computed on request in about 1.7 ms per conversation at 3,000 conversations.
- **Graph spike** (`docs/spikes/graph/`): compared representations and edge rules, and designed
  the ego graph (`/graph?focus=<id>`), which has not been built.
- **Known gaps that this roadmap depends on:**
  - Every grouping and threshold was tuned on synthetic archives written by one author, and none
    has been checked on a real archive. *(Since then: aggregate real-archive diagnostics, D0–D3d,
    and the owner's exploratory usability evaluation, D5; still no real-archive accuracy
    measurement.)*
  - The 0.35 floor is untested above 453 conversations.
  - The grouping keeps an n × n distance matrix: 36 MB at 3,000 conversations, 400 MB at 10,000.

## Product principles

- One corpus and one relationship model, with several views; each view answers a question the
  others don't.
- Links are backed by evidence and lead to the original messages.
- Processing is local by default. No remote LLM or data transfer without explicit consent.
- Discovery must be useful and testable, not merely visually impressive.
- Prefer simple additions to the existing SQLite and Next.js stack; any new production dependency
  needs approval.
- Keyboard and mobile access are preserved; every visual view has an accessible equivalent.
- Views stay stable when a newer export is re-imported.
- Real-archive checks are run by the owner, locally, and share aggregate numbers only.
- Anything new that is stored (feedback, caches) stays local and is covered by delete-all.

## How every experiment is recorded

Each experiment has its own folder: `docs/spikes/<name>/README.md`, with its scripts and results
beside it. The README answers, in this order:

1. **Hypothesis:** what should be true, and for whom.
2. **Baselines:** what the result is compared with, including the simplest thing that could work.
3. **Metrics:** defined and written down *before* the results. Any threshold is stated as a
   guide, not as the only basis for the decision.
4. **Data:** which synthetic sets (at least two, including a held-out one) and whether a
   real-archive check by the owner is needed.
5. **Results:** tables, and where they were run.
6. **Limitations:** including that one author wrote the synthetic data.
7. **Decision:** proceed, change course or stop, with the reasons, approved by the owner.

## Product track

### D0 — Real-archive diagnostics (done, 2026-11-23)

- **Question:** do the thresholds and groupings tuned on synthetic data hold on a real archive,
  and does the archive's size require scaling work first?
- **How:** a read-only command the owner runs locally. It prints only aggregate numbers: archive
  size, language mix, similarity distributions, links per conversation at several floors, theme
  and topic sizes, the share in Other, and time and memory.
- **Never output:** no text, titles, identifiers or paths are logged, exported or written to a
  file. It runs first on the synthetic sets, which gives the reference values.
- **Decision:**
  - keep or adjust the related floor and the "across topics" flag;
  - whether the grouping needs scaling work before G1 (likely if the archive has more than about
    5,000 conversations);
  - which signals Rediscover can rely on.

### Research phase: D1–D3d (concluded 2026-11-24)

What D0 found on the real archive (concentrated themes, long conversations with many subjects)
led to a run of read-only grouping experiments. Each one has a dev and a held-out synthetic set,
criteria frozen before held-out, and, where needed, a numbers-only check on the owner's archive.

| Step | Folder | Decision |
| --- | --- | --- |
| D1, D1b | `docs/spikes/d1-grouping/` | Cut variants help little; cohesion falls with conversation length |
| D2 | `docs/spikes/d2-sections/` | **Sections become the foundation** |
| D3a | `docs/spikes/d3a-intent/` | Role weighting deferred |
| D3b | `docs/spikes/d3b-content/` | Content weighting deferred |
| D3c | `docs/spikes/d3c-associations/` | Chunk votes kept as an optional experiment |
| D3d | `docs/spikes/d3d-hierarchy/` | Adaptive cut kept as an experimental alternative; topic-first, HDBSCAN and Leiden deferred |

Summary and decisions: ADR 0003. There is no further research spike before D4.

### D4 — Section-based foundation (done; D4.1e awaiting review)

- **D4.0 (this consolidation):**
  - the ADR and this roadmap;
  - a review of the research code;
  - a publication-safety review;
  - the D4.1 plan.
- **D4.1 (approved 2026-11-25):** D2's sections in production, in the map's grouping, as
  described in `docs/d4.1-implementation-plan.md`. It also covers:
  - deterministic section keys, not yet used as permanent references;
  - recomputation with archive-level cache invalidation;
  - a provisional size safeguard that falls back to conversation-level grouping;
  - the experimental options behind configuration.
- **D4.1d (committed):** section configurations A (D2), B (adaptive cut) and C
  (adaptive cut + chunk votes) behind `THREADATLAS_MAP_EXPERIMENTS=1`, with an evaluation
  selector; and a naming audit (`docs/spikes/d4.1d-naming/`). The owner's preliminary
  usability session found that misleading theme names can hide coherent groups, so names are
  evaluated separately from grouping.
- **D4.1d.1 (committed):** the audit's improved naming rule as a second, independent
  experimental setting (Original | Improved) on both maps, behind the same variable. It changes
  names only, never groups. On an independent synthetic set, misleading theme names fall from 7
  to 2–4 of 12–13 (`docs/spikes/d4.1d1-naming/`).
- **D5 (done, 2026-11-28):** an interface-level evaluation with the owner's archive (the
  conversation map against section configurations A, B and C, each under both namings), before
  G1–G3 build on the shared relationship model. Findings: `docs/d4.1-implementation-plan.md`,
  *D5 findings*.
  - Five dimensions are judged independently: semantic grouping quality, subject coverage,
    primary and secondary association quality, theme and topic naming quality, and practical
    discovery effectiveness.
  - Grouping and naming are compared separately (`docs/d4.1-implementation-plan.md`, *D5: what
    is evaluated*).
- **D4.1e (implemented, awaiting review):** the production configuration: sections in
  configuration C with the improved names by default; whole conversations as the user's
  alternative; A, B and the original names for evaluation only. Backlog from D5:
  confidence-aware handling of weakly assigned conversations and heterogeneous themes
  (coherent but unnamed, mixed, or residual; `docs/d4.1-implementation-plan.md`).

**Readiness for G1.** The relationship model G1 reads exists and is in production: conversations
and their sections (deterministic keys, not yet permanent), themes and topics, primary and
secondary associations with their sections and weights, related themes, and the existing
similarity links between conversations. Before G1 starts, its own proposal must define the
baselines and metrics below and say how section keys are referenced, since they can change with
segmentation.

### G1 — Knowledge graph (relationship exploration; formerly the ego graph, D1 in 2.0, KG2)

- **Status: done (2026-12-02).** G1a–G1c (ego graph, `/graph?focus=<id>`) and G1c.1 committed
  2026-11-28; G1d (owner evaluation) led to the revised global graph; G1e (server model) and
  G1f (the Graph page's landscape, with the ego graph as its focus mode) approved and
  committed; initial real-world exploratory usability evaluation positive (subjective). G1g
  (layout stability across imports) deferred as optional. Design and decisions:
  `docs/g1-knowledge-graph-proposal.md`, `docs/g1-global-graph-proposal.md`, ADR 0004.
- The design notes below are G1's original plan (2026-11-28), kept as the record.

- **Purpose:** explore meaningful relationships across conversations, topics and themes. A
  complementary view to the mind map, which stays the everyday interface, reading the same
  relationship model (ADR 0003 decision 7) rather than computing its own semantics.
- **Question:** does a focus conversation with its neighbours, and their neighbours on request,
  help someone rediscover relevant conversations better than the related list alone?
- **Design** (from the graph spike):
  - `/graph?focus=<id>`, using React Flow with a hand-placed radial layout;
  - no new dependency and no stored edges;
  - the related list serves as the accessible equivalent;
  - an "across topics" flag only if D0 supports it.
- **Visual language:** similarity links are dashed and labelled with their score. Evidence-backed
  typed relations (R3), if they ever exist, would be solid and carry a quote.
- **Baselines:** the related list; search.
- **Metrics:** success and time on owner-run rediscovery tasks; the share of hops that reach a
  new theme (8% in the spike); how often a second hop is used.

### G2 — Rediscover (forgotten gems; D2 in 2.0, formerly KG3)

- **Status: next major phase (2026-12-02); not started.** A proposal comes first. The pre-G2
  UX phase is closed (2026-12-06); G2 takes up the audit backlog items assigned to it (F3, F4,
  F7, F8, F13, F18 local time).
- **Purpose:** active discovery of forgotten or relevant knowledge, the gap D5 left open.
- **Hypothesis:** an explainable ranking surfaces conversations you are glad to see again more
  often than simple baselines do.
- **Candidate signals:**
  - your own effort: the length of your messages, the number of turns, regenerations and
    branches, code;
  - returning to it: the span between first and last activity;
  - age;
  - bridging between topics;
  - distance from recent activity.

  "Distinctive" alone is not a signal: outliers are mostly one-off chores.
- **Baselines:**
  1. **Random-old:** a random conversation older than 6 months.
  2. **Longest:** by number of messages.
  3. **Related to recent:** the existing related conversations of the last 30 days'
     conversations, excluding those recent ones.
- **Metrics** (defined before implementation):
  - **Relevance:** the owner rates each suggestion as worth revisiting, fine but not now, or not
    useful. Reported as precision@5 ("worth revisiting") and the mean rating.
  - **Novelty:**
    - subjective: the share the owner marks "I had forgotten this";
    - objective: age, similarity to the last 90 days' conversations, and whether the suggestion
      already appears among the related conversations of recent ones.
  - **Explanation quality:**
    - subjective: per suggestion, is the reason accurate? Is it helpful?
    - objective: faithfulness, meaning the stated signal is true, checked automatically;
    - evidence coverage: the reason quotes a linked passage.
  - **Diversity:** distinct themes among the 5 suggestions.
- **Protocol:**
  - suggestions from all methods are interleaved and shown without saying which method produced
    them;
  - ratings stay local, and only aggregate counts per method are reported;
  - at least 60 rated items per method, over several sessions.
- **Decision guide:** Rediscover beats the best baseline on relevance without being worse on
  novelty, and its explanations are rated accurate. This is a guide for judgement, not an
  automatic gate.
- **Limitation:** one rater, the owner, who is also the designer.

### G3 — Timeline (D3 in 2.0)

- **Status:** retained; after G2.
- **Purpose:** chronological exploration.
- Themes over months, counted from conversation creation times.
- An accessible table plus an SVG chart, with each cell linking to the map's selection.
- **Question:** does it help answer "what was I working on then?"
- **Baseline:** the conversation list sorted by date.

## Research track (separate from the product; results feed later product decisions)

### R1 — Semantic landscape (formerly KG1)

- **Status:** taken into the product as G1e–G1f (layout spike `docs/spikes/g1e0-layout/`);
  stability across imports deferred with G1g. The plan below is the original research plan.
- **Hypothesis:** a 2D landscape of the language-corrected vectors shows useful neighbourhoods
  and cross-topic proximity that the map and related list do not, and stays stable enough to
  learn.
- **Variants:**
  - UMAP (`umap-js`, in an isolated scratch environment only);
  - PCA and classical MDS, hand-written with no dependency;
  - each at the level of conversations and of topic centroids.
- **Baselines:** the existing map, and the related list.
- **Metrics:**
  - neighbourhood preservation against the original cosine similarity (trustworthiness and
    continuity at k = 10, kNN recall);
  - stability: how far points move, after aligning the layouts, when 10% more conversations
    are added or a newer export is re-imported;
  - performance at 453 and 3,000 conversations (compute in a worker, rendering, interaction);
  - **discovery usefulness:**
    - a synthetic proxy: the share of 2D neighbours that are truly related (by the labels) but
      not already in the related list or the same topic;
    - owner-run rediscovery tasks comparing the landscape with the map and search;
    - accessibility, judged as a whole.
- **Decision:** a judgement over all of these, recorded with its reasons. Projection scores alone
  are not grounds to reject the landscape.
- **Privacy:** synthetic data only. The scratch environment is outside the repository and is
  deleted afterwards.

### R2 — Concept co-occurrence network (baseline)

- Key phrases per conversation, scored with the existing embedding model and no LLM, joined
  through shared concepts (an InfraNodus-style approach).
- **Metrics:**
  - phrase precision on hand-labelled synthetic conversations;
  - usefulness of concept bridges compared with similarity links.
- Serves as R3's baseline and may improve topic names (compare with BERTopic-style c-TF-IDF
  labels).

### R3 — Entity–relationship extraction (knowledge graph)

- **Objective:** explicit, typed relationships between projects, concepts, people and
  conversations. Each relation is backed by a source passage with message offsets, has a
  confidence, and has its entities resolved across languages.
- **Data:** a hand-annotated synthetic set of 30–50 conversations in English, Norwegian and
  Russian, with a held-out part.
- **Approaches to compare:**
  - the R2 baseline;
  - local extraction models, each with an ADR first: no local LLM runtime exists in the stack,
    and the development Mac's Intel CPU limits the options;
  - a hosted LLM only as an explicitly consented, synthetic-data-only reference, never as the
    default.
- **Metrics:**
  - relation precision and recall;
  - entity-resolution accuracy;
  - evidence coverage;
  - hallucinated-relation rate;
  - cost per 1,000 conversations on the development Mac.
- **Storage, if it proceeds:** SQLite tables for entities, mentions and relations, with
  provenance, covered by delete-all. Not a graph database.

### R4 — Relevance of search by meaning (recorded 2026-12-05; not started)

- **Why:** search by meaning ranks by closeness and always returns the closest conversations,
  even for a nonsense query (UX audit 2026-12-05, F2). The wording was corrected; how to show
  strength was deliberately left open. No arbitrary similarity thresholds or confidence
  percentages until this study supports something better.
- **Questions:**
  - nonsense and out-of-archive queries: what do their best scores look like, compared with
    real queries?
  - weak matches: where do useful results end in the ranking, and can the user tell?
  - multilingual queries: do scores differ by language pair (same-language versus
    cross-language), so that one cut-off would be unfair?
  - similarity distributions per query and per archive: are scores comparable between queries
    at all, or only within one list?
  - progressive disclosure: showing the first results and revealing more on request, versus a
    fixed list of up to 50.
- **Data:** the hand-written synthetic sets with labelled relevant conversations, plus
  hand-written nonsense and out-of-archive queries in English, Norwegian and Russian. Real-archive
  measurements only as owner-run commands with number-only output.
- **Metrics:** precision and recall at k against the labels; the score distributions of relevant,
  irrelevant and nonsense results; separation between them per language pair.
- **Link to G2:** the same distributions bear on Rediscover's candidate ranking (for example the
  "related to recent" baseline and any similarity-based signal), so R4's measurements should be
  reusable there.

### Not planned

- **3D:** only with its own hypothesis, after R1 shows that 2D is valuable.
- A graph database, a hosted LLM by default, a full ontology, a 3D-first interface, or an
  infrastructure migration.

## Evaluation principles

- Metrics and baselines are written down before the results.
- Thresholds guide decisions but don't replace judgement.
- At least two synthetic sets, one of them held out. No choice is based on a single synthetic
  set.
- The owner runs real-archive checks locally and shares aggregate numbers only.
- Owner-run task studies hide which method produced each result where possible, and their
  limitation (one rater) is stated.

## Risks

- 2D projections distort similarity, and projections like UMAP vary from run to run.
- LLM extraction can invent relations.
- Dense graphs become clutter.
- Synthetic archives by one author may not generalise.
- Scaling: the grouping's n × n memory at large archive sizes.
- Views can be reshuffled by re-imports.
- GPU-heavy tools would complicate offline use.

## Technology shortlist (status)

| Tool | Status |
|---|---|
| `umap-js` 1.4.0 (in use) | The landscape's layout, in a worker thread (G1e; pinned, behind an adapter, with fallbacks) |
| Sigma.js 3 and Graphology (in use) | The landscape's WebGL drawing (G1f) |
| React Flow (in use) | The map and the ego graph (the landscape's focus mode) |
| BERTopic | Reference only (Python): topic evolution, c-TF-IDF labels |
| InfraNodus | Inspiration for R2 (graph gaps, bridging concepts) |
| Cytoscape.js, Cosmograph | Not needed at the current scale; Cosmograph's licence needs checking |
| Graphiti, Memgraph | Reference only; SQLite first |
| Anthropic knowledge-graph cookbook | Method reference for R3; its hosted API is not a default for private archives |

## Reference links

- BERTopic visualization: https://maartengr.github.io/BERTopic/getting_started/visualization/visualization.html
- InfraNodus: https://infranodus.com/
- Cytoscape.js: https://js.cytoscape.org/
- Cosmograph: https://cosmograph.app/library/
- Graphiti: https://github.com/getzep/graphiti
- Memgraph knowledge graph creation: https://memgraph.com/docs/ai-ecosystem/knowledge-graph-creation
- Anthropic knowledge graph guide: https://platform.claude.com/cookbook/capabilities-knowledge-graph-guide
- Alan Turing Institute: https://www.turing.ac.uk/research/interest-groups/knowledge-graphs
- ThreadAtlas graph spike: `docs/spikes/graph/README.md`

## Working rules for Claude

Treat this as a research roadmap, not an implementation order. For each stage:

1. Propose it first, covering dependencies, privacy, the evaluation plan, the performance budget
   and the rollback path.
2. Wait for approval.
3. Record the experiment using the template above.

Don't modify the production app, install tools or change storage until a proposal is approved.
