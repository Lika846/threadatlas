# ThreadAtlas

**A private, local-first semantic knowledge atlas for your AI conversations.** Import the
official ChatGPT export, then search it by meaning, browse it as a mind map of themes and
topics, and explore it as a landscape of related conversations. Embeddings are computed by a
small multilingual model on your own computer; your conversations are processed locally and
are never sent to an external service.

| Mind map | Global semantic landscape |
| --- | --- |
| ![The mind map: 453 synthetic conversations in 15 themes around the archive, with the theme outline on the left](docs/screenshots/map.png) | ![The Graph page: every conversation as a dot placed by meaning, coloured by theme, with theme names over their densest areas](docs/screenshots/graph-landscape.png) |

The screenshots show a synthetic archive written for testing (English, Norwegian and Russian).

## Why

After a few years, a ChatGPT history is an archive you can't navigate. The sidebar lists titles
by date, search matches exact words, and one subject is spread over dozens of threads, often in
several languages. ThreadAtlas turns the export into something you can browse and rediscover,
without uploading a private archive to yet another service.

## Four ways to explore

Each view answers a different question, and they link to each other: from any conversation you
can open it on the mind map, in the landscape, or as the centre of its own connections.

| View | The question it answers | How it works |
| --- | --- | --- |
| **Search** (keyword and by meaning) | *Where did I discuss this?* | Exact words (SQLite FTS5) combined with meaning (local embeddings), in any of the archive's languages |
| **Mind map** (`/map`) | *What have I talked about, and how is it organised?* | A hierarchy: up to 15 themes, each with topics, built from the topical **sections** of conversations |
| **Landscape** (Graph, `/graph`): the global semantic space | *What is near what, across the whole archive?* | Every indexed conversation as a dot placed by meaning (UMAP), coloured by theme, with measured links on demand |
| **Connections** (Graph, *Explore connections*; technically an ego graph) | *What is this conversation connected to, and why?* | One conversation, its most similar conversations and their themes, expandable step by step |

The mind map stays the everyday overview; the landscape shows neighbourhoods and cross-topic
structure that a hierarchy can't; Connections follows links from one conversation across
themes and languages; search finds what you can already name.

## What makes it different

- **Section-based grouping.** Long conversations are rarely about one thing. ThreadAtlas cuts
  each conversation into topical sections where the subject shifts, and groups the sections,
  not whole conversations. Grouping whole conversations stays one switch away.
- **Multiple theme associations.** A conversation is filed under the theme it is mainly about
  and is also listed under the themes it touches on, each with a link to the part of the
  conversation concerned.
- **Local embeddings.** `multilingual-e5-small` runs on your computer through ONNX Runtime, in
  a separate process. Each language's average vector is removed before conversations are
  compared, so conversations on one subject in English, Norwegian and Russian can meet.
- **Evidence-backed semantic relationships.** Every link between two conversations has a
  similarity score, says where it comes from (one conversation's related list, the other's,
  or both) and, on request, shows one passage from each side that explains it, linked to its
  message. Links are presented as reasons to look, never as stated or causal relationships,
  and the landscape's positions are explicitly approximate: only its lines are measured.

## Features

- **Guided first run:** the home page walks through export → import → indexing → exploring and
  checks each step off from the archive's actual state.
- **Import** that tolerates format changes. Branching threads are rebuilt along the path that was
  open in ChatGPT, and re-importing a newer export updates changed conversations without
  duplicating anything ([import-format.md](docs/import-format.md)).
- **Reading:** your messages are shown as typed; assistant replies are rendered from Markdown by
  a small, safe renderer, with related conversations beside them on wide screens.
- **Keyword search** with accent folding, highlighted snippets and links to the matching
  message, and **search by meaning** combined with exact-word matches.
- **Mind map:** themes and topics in a synchronized outline, map and panel; the selection is kept
  in the URL, everything works from the keyboard, and phones get a list first.
- **Related conversations** for each conversation, each with a passage from both sides.
- **Graph:** the global landscape with theme colours and a theme filter, titles as you zoom in,
  title search, a panel with each link's score, provenance and evidence, and a text list as the
  accessible equivalent (also used when the browser has no WebGL). Its second view,
  **Connections**, shows one conversation's links (an ego graph), as a list and a drawing.
- **Delete everything** in one step, including the search indexes, followed by a file compaction.

| First run | Search by meaning | Reading | A selected conversation in the graph |
| --- | --- | --- | --- |
| ![The home page's four first-run steps](docs/screenshots/home-first-run.png) | ![Results for a query that shares no words with the matching conversation](docs/screenshots/search-by-meaning.png) | ![A conversation with formatted code and related conversations beside it](docs/screenshots/conversation.png) | ![The landscape with one conversation selected: its links, their scores and one explained with a passage from each side](docs/screenshots/graph-selected.png) |

## How it works

```mermaid
flowchart LR
  subgraph B["Browser (CSP: this app only)"]
    UI["Pages<br/>map: React Flow<br/>graph: Sigma.js (WebGL)"]
  end
  UI -- "HTTP on 127.0.0.1" --> N["Next.js server<br/>App Router, Server Actions,<br/>read-only JSON endpoints"]
  N --> D[("SQLite file<br/>conversations, FTS5 index,<br/>int8 chunk vectors")]
  N -- "IPC" --> I["Inference process<br/>ONNX Runtime +<br/>multilingual-e5-small"]
  N --> W["Worker threads<br/>map: sections, themes, topics<br/>related conversations<br/>graph: neighbours + UMAP layout"]
  M["Model files<br/>(downloaded once by<br/>npm run model:fetch)"] -.-> I
```

Everything above runs on your computer. The only connections that leave it are the setup
downloads: dependencies from npm and the model files from Hugging Face, when you run
`npm run model:fetch` ([privacy.md](docs/privacy.md)).

```mermaid
flowchart TD
  E["conversations.json"] --> P["Import: validate, rebuild the visible path through branches"]
  P --> S[("Conversations and messages")]
  S --> K["Keyword index (FTS5)"]
  S --> C["Chunks of up to 64 tokens → 384-d vectors (int8)"]
  C --> Q["Search by meaning"]
  C --> SEC["Sections: where the subject shifts within a conversation"]
  SEC --> T["Themes and topics; main and secondary associations"]
  T --> MAP["Mind map"]
  C --> V["Conversation vectors, language-corrected"]
  V --> R["Related conversations: top 5 at cosine ≥ 0.35, with passages"]
  R --> G["Global graph: edges = related links; UMAP layout"]
  G --> L["Landscape"]
  T --> L
  R --> EGO["Ego graph"]
  T --> EGO
```

| Layer | Technology |
| --- | --- |
| App | Next.js 16 (App Router, Server Actions), React 19, TypeScript (strict), Tailwind CSS 4 |
| Storage | SQLite through Prisma 7 and better-sqlite3; FTS5 for keyword search |
| Embeddings | `multilingual-e5-small` (ONNX, pinned and checksummed), ONNX Runtime in a child process |
| Map | React Flow; segmentation and clustering in a worker thread |
| Graph | umap-js in a worker thread for the layout; Sigma.js and Graphology (WebGL) for the landscape; React Flow for the ego graph |
| Tests | Vitest (unit, integration, real model), Playwright (end-to-end) |

- **Embeddings:** each chunk becomes a 384-dimensional vector, stored as int8 (388 bytes) with
  its message and character offsets; no message text is duplicated. Inference runs in a
  separate process, so a native crash can't take the server down. Vectors are searched in
  memory, with no vector database ([ADR 0002](docs/adr/0002-local-semantic-retrieval.md)).
- **Hybrid search:** a conversation scores its best passage, reduced by half its average
  similarity to about 150 everyday subjects so generic text doesn't crowd out real matches.
  Meaning and keyword rankings are fused by reciprocal rank fusion (k = 60).
- **Sections and themes:** conversations are cut where consecutive chunks stop resembling each
  other; sections are grouped by one average-linkage tree, cut into topics and into at most 15
  themes with an adaptive rule. A conversation's main theme is where most of its text is;
  "also touching on" associations come from its chunks' votes. Themes are named from a
  vocabulary matched by the model, topics by their most typical titles
  ([ADR 0003](docs/adr/0003-section-based-grouping.md)).
- **Graph:** the edges are exactly the related-conversation links; the layout is UMAP on the
  15 nearest neighbours, started from PCA with a fixed seed, so an unchanged index always gives
  the same picture. It is prepared in the background and kept in memory; evidence is computed
  only when you ask for it. Nothing new is stored
  ([ADR 0004](docs/adr/0004-knowledge-graph-read-model.md)).

## Research and evaluation

ThreadAtlas's design choices were made by experiment, and the experiments are part of the
repository: each records its hypothesis, baselines, metrics, results, limitations and decision,
including what didn't work.

- **[Evaluation](docs/evaluation.md):** data sets, results, the kind of evidence behind each
  claim, and how to reproduce them. Highlights on synthetic data:

  | Measure (synthetic data) | Result |
  | --- | --- |
  | Search by meaning, nDCG@10 (v0 / long / held-out v2) | 0.852 / 0.866 / 0.596 |
  | Map grouping, B³ F on the held-out set: hierarchical vs the earlier k-means | 0.53 vs 0.16 |
  | Related conversations: share of wrong links at the 0.35 threshold | about 8% |
  | Landscape layout: share of a dot's 5 nearest dots that are not related (2,953 conversations) | 52–59% |

- **Long conversations are not one subject.** In one personal archive (several hundred
  conversations), the median cohesion of a conversation's own stretches fell from **0.666** for
  conversations of 11–30 chunks to **0.372** for those of more than 300. One averaged vector can
  describe none of a long conversation's subjects well, which is why the map groups sections
  ([D1 diagnostics](docs/spikes/d1-grouping/README.md), [ADR 0003](docs/adr/0003-section-based-grouping.md)).
- **Research phase D0–D5** (segmentation, role and content weighting, secondary associations,
  hierarchy, naming): every step in [docs/spikes](docs/spikes/), summarised by kind of evidence
  in [evaluation.md](docs/evaluation.md#semantic-discovery-research-d0d5-concluded-2026-11-28).
- **Graph (G1):** the [global graph proposal](docs/g1-global-graph-proposal.md), the
  [layout spike](docs/spikes/g1e0-layout/README.md) comparing PCA, UMAP and ForceAtlas2, and
  the [server](docs/spikes/g1-graph/g1e/README.md) and
  [browser](docs/spikes/g1-graph/g1f/README.md) measurements.

**Negative findings are kept.** Role weighting and content weighting were not adopted; no
secondary-association method met its criteria (chunk votes were kept as the best trade-off);
the topic-first hierarchy and the original naming rule failed independent checks; and even
the best 2-d layout puts many unrelated conversations side by side, so the landscape treats
position as approximate and only lines as relationships.

**What the evidence does not show.** Most figures come from synthetic conversations written by
one person. The real-archive evidence is aggregate diagnostics and the owner's own exploratory
use: the section map (D5) and the landscape (G1f) were preferred and kept, but those were
subjective, single-user judgements by the designer. Neither the map nor the graph has been
shown to help rediscover forgotten conversations better than search or the related list; that
is what the next phase, G2, sets out to test.

## Privacy and local-first design

- **Conversation content stays on your computer.** Import, storage, indexing, grouping, search
  and the graph all run locally, and no conversation content is sent to an external service:
  no cloud API, no remote model, no telemetry (Next.js and Prisma telemetry are off).
- **What does use the network:** ThreadAtlas is a local web app, so the browser talks to its
  server over HTTP on `127.0.0.1`, and the server talks to its inference process over IPC.
  The app makes no outbound requests while running. Setup does: `npm ci` downloads
  dependencies, and `npm run model:fetch` downloads the model files from Hugging Face, once.
  Every outbound request made by the app or its tooling is listed in
  [privacy.md](docs/privacy.md).
- **Locked to this machine:** the server binds to `127.0.0.1` and refuses other `Host` headers,
  which blocks DNS-rebinding attacks, and a strict Content-Security-Policy (`'self'`) stops
  rendered content from contacting other hosts.
- **Untrusted content:** imported messages are never rendered as HTML; links work only to
  `http`, `https` and `mailto` and open without a referrer; images are never loaded; graph
  titles are drawn as text.
- **Search terms** stay out of URLs, browser storage and logs; the graph's URLs carry
  conversation ids, never titles.
- **Testing never touches your data:** tests run on temporary databases only, behind a path
  guard. Fixtures are synthetic, and the browser tests fail on any request to a non-local host.
  When developing with Claude Code, a hook keeps the assistant away from the folder that holds
  real data ([privacy.md](docs/privacy.md#development-with-claude-code)).

These are design properties checked by tests and observation, which can't prove zero network
traffic ([limitations.md](docs/limitations.md)).

## Installation

Requirements: Node.js 24+ and npm 11+, on macOS or Linux (Windows through WSL).

```bash
npm ci                            # exact dependency versions
npm run db:deploy                 # create the local database (data/threadatlas.db)
npm run model:fetch               # download and verify the model (135 MB), for search, map and graph
npm run build && npm run start    # http://127.0.0.1:3000
```

Then follow the steps on the home page:
1. **Export** your ChatGPT data: Settings → Data controls → Export data, as described in
   [OpenAI's instructions](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data).
2. **Import** `conversations.json` on the Import page.
3. **Start indexing** there.
4. **Open the mind map** or **open the landscape.**

After installation everything runs offline. The model can also be installed from a local copy
(`npm run model:fetch -- --from <folder>`), and the app without it still imports, reads and
searches by keyword. `npm run dev` starts a development server. Details, including the four
dependency install scripts that npm approves, are in [development.md](docs/development.md).

## Tests

- **About 2,100 Vitest tests** cover unit and integration cases on temporary databases: import
  validation and data integrity, crash recovery with killed child processes, search, indexing,
  sections and themes, the graph's edges, layout and fallbacks, and Markdown security (hostile
  URLs and messages, plus 2,000 random hostile messages).
- **About 120 Playwright end-to-end tests** run against a production build. They cover the full
  first-run flow, the map and the graph (including software WebGL and the no-WebGL list),
  keyboard navigation, 200% zoom, phone widths, reduced motion, forged requests and DNS
  rebinding, and every page fails on a console error or a non-local request.
- **Real-model tests** (`npm run test:model`) check the vectors against reference outputs and
  the search relevance bars.
- **CI** runs the check and end-to-end jobs on GitHub Actions; the model tests are opt-in.

`npm run check` runs typecheck, lint and the Vitest suites; `npm run test:e2e` runs the
browser tests. More in [development.md](docs/development.md#testing).

## Limitations

- **Groupings, thresholds and the layout were tuned on synthetic data.** Real-archive checks so
  far are aggregate diagnostics and one person's exploratory use, not accuracy measurements.
- **Some themes mix unrelated conversations**, and their names (English only) can then fit only
  part of the theme. Some "also touching on" associations are minor or wrong.
- **The landscape is approximate:** about half of a dot's nearest dots are not related to it,
  and gaps between groups are not distances. It isn't kept stable across imports: each index
  change gives a new (deterministic) picture. Only the eight largest themes get their own
  colour, and there is no landscape above 15,000 conversations.
- **First visits after indexing or a restart** are prepared in the background: on about 3,000
  long synthetic conversations, about 36 s for the section map and about 15 s for the graph.
  Other pages stay responsive; later visits are immediate.
- **The small model** handles cross-language searches buried in long conversations least well.
  Exact words still find them.
- **Markdown** covers the common subset; footnotes, maths and raw HTML stay as text.
- **Other branches** of a conversation are marked but can't be opened yet.
- **Tested** in Chromium only, with the graph measured on one laptop GPU. Not tested with a real
  screen reader, Safari or Firefox.

The full list: [limitations.md](docs/limitations.md).

## Status and roadmap

**Current release: 0.2.0, Public Preview** (source code only; what changed, and how versions are
numbered: [CHANGELOG.md](CHANGELOG.md)).

**Implemented:** import, reading, keyword search, search by meaning, related conversations, the
section-based mind map, the landscape and connections (Graph), and delete-all.

**Next: G2 Rediscover**, the next major phase: suggesting forgotten conversations worth
revisiting, with an explanation for each, compared against simple baselines (random old
conversations, the longest ones, links from recent conversations). Not started; its proposal
defines the metrics before anything is built.

**Planned:** G3 Timeline, chronological exploration of themes over months.

**Deferred (optional):** G1g, keeping the landscape's layout and colours stable across imports.

**Not started:** a larger embedding model for cross-language search, opening other branches of
a conversation, an assistant over the archive.

Details: [roadmap](docs/ThreadAtlas_Discovery_Roadmap.md) and [progress](docs/PROGRESS.md).

## Documentation

- [Using ThreadAtlas](docs/guide.md): every part of the app, the map and the graph included
- [Evaluation](docs/evaluation.md): data sets, results, kinds of evidence, and how to reproduce
  them
- [Privacy](docs/privacy.md): the design, the network connections and every outbound request
- [Limitations](docs/limitations.md): everything known to be missing or approximate
- [Development](docs/development.md): scripts, test suites, benchmarks, CI
- [Import format](docs/import-format.md): how exports are parsed, and the visible path through
  branches
- [Product brief](docs/design/PRODUCT.md) and [design guidelines](docs/design/DESIGN.md), with
  the latest [UX audit](docs/ui-review/2026-12-05/README.md)
- [Architecture decisions](docs/adr/): stack and privacy (0001), local semantic retrieval
  (0002), section-based grouping (0003), the knowledge graph as a derived read model (0004)
- [Changelog](CHANGELOG.md): releases and the versioning convention
- [Roadmap](docs/ThreadAtlas_Discovery_Roadmap.md), [progress and main decisions](docs/PROGRESS.md),
  [implementation plan](docs/IMPLEMENTATION_PLAN.md), experiments in [docs/spikes](docs/spikes/)

ThreadAtlas was built with Claude Code as a pair programmer. `CLAUDE.md` holds the working
agreement, and the plans, proposals and spikes record how decisions were made.

## Licence and credits

ThreadAtlas is released under the [MIT License](LICENSE).

- **Embedding model:** [`intfloat/multilingual-e5-small`](https://huggingface.co/intfloat/multilingual-e5-small)
  (MIT) by Liang Wang et al., *Multilingual E5 Text Embeddings: A Technical Report*
  (2024), used as the ONNX conversion
  [`Xenova/multilingual-e5-small`](https://huggingface.co/Xenova/multilingual-e5-small) at the
  revision pinned in `src/lib/semantic/model-manifest.ts`. The model isn't part of this
  repository; `npm run model:fetch` downloads it.
- **Libraries:** Next.js, React, Prisma, better-sqlite3, ONNX Runtime, Hugging Face
  Tokenizers, React Flow, umap-js (with its `ml-*` dependencies, for the graph's layout),
  Sigma.js and Graphology (with `graphology-utils` and `events`, for the graph's drawing), Zod
  and Tailwind CSS, each under its own licence (MIT or Apache-2.0; see
  `node_modules/<package>/LICENSE`). Next.js can install the optional image library `sharp`,
  whose native `libvips` build is LGPL-3.0; npm installs it from the registry and this
  repository doesn't include it.

## Acknowledgements

- **Impeccable.** ThreadAtlas's design guidelines and its UX evaluation method draw on
  [Impeccable](https://impeccable.style) by Paul Bakaus
  ([source](https://github.com/pbakaus/impeccable)), version `skill-v4.13.2`, Apache License 2.0.
  Its playbooks shaped the surface modes, the quality-floor checks, and the audit and critique
  method used in the [2026-12-05 UX audit](docs/ui-review/2026-12-05/README.md). ThreadAtlas uses
  them as reference text only: it does not install, run or integrate any Impeccable software,
  and it is not affiliated with or endorsed by Impeccable or its author. What was adopted,
  adapted or left out, and the licence and notice, are in
  [docs/design/impeccable/](docs/design/impeccable/README.md); the product decisions themselves
  are ThreadAtlas's own ([PRODUCT.md](docs/design/PRODUCT.md), [DESIGN.md](docs/design/DESIGN.md)).
- **Research.** The visualisation and cognitive-ergonomics principles behind the mind map, the
  landscape and the connections view come from published work, among others Shneiderman (1996)
  on overview first and details on demand, Misue et al. (1995) and Archambault and Purchase
  (2013) on preserving the mental map, Furnas (1986) on focus and context, Roberts (2007) on
  coordinated views, Pirolli and Card (1999) on information scent, and Hullman (2020) on
  communicating uncertainty. Full references: [DESIGN.md, References](docs/design/DESIGN.md#references).
