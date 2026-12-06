# ThreadAtlas — product brief

> **Status:** accepted in principle by the owner on 2026-12-05, including the decisions in
> [Owner decisions](#owner-decisions-2026-12-05). It describes the product as built (0.1.0 plus
> G1) and the decisions made since. Items marked **Proposal** are not decided yet.
> Companion: [DESIGN.md](DESIGN.md). Sources and provenance: [last section](#sources-and-provenance).
> **Updated 2026-12-06:** the terminology and the decisions below are in the interface since the
> pre-G2 UX phase (closed 2026-12-06; see the
> [audit's follow-up](../ui-review/2026-12-05/README.md#follow-up)).

## In one sentence

ThreadAtlas is a **private, local-first semantic knowledge atlas** for a personal archive of AI
conversations. It helps you find, understand and rediscover what you have already thought
through, without the archive ever leaving your computer.

It is **not** a SaaS dashboard, an analytics product, a chat client or a note-taking app. It has
no accounts, no cloud, no metrics about the user, and no engagement loops.

## Who it is for

- **Primary:** one person with a large, multi-year ChatGPT history (hundreds to several thousand
  conversations), often in **several languages** (the synthetic test sets use English, Norwegian
  and Russian). They care about privacy and are willing to run a local app.
- **Situation:** they know they have discussed something before but not when, in which thread or
  in what words. Or they want to see what their archive holds and how it hangs together.
- **Context of use:** a laptop or desktop browser for exploring; a phone is good enough for
  reading and searching. Sessions are either *retrieval* (minutes, goal-directed) or
  *exploration* (longer, open-ended, curiosity-driven).
- **Expertise:** comfortable with ordinary web interfaces. They should not need to know what an
  embedding, a cosine score or UMAP is to use the product correctly.

## The questions each view answers

| View (navigation entry) | The user's question | Surface mode* |
| --- | --- | --- |
| **Home**: guided first run | *How do I get my archive in, and where do I start?* | Operate |
| **Import** and the semantic index | *Is my archive in, complete and searchable?* | Operate |
| **Search**: exact words and by meaning | *Where did I discuss this?* | Operate → Read |
| **Conversation reader** (Conversations) | *What exactly was said, and what is it related to?* | Read |
| **Mind map** (Mind map): **primary exploration interface** | *What have I talked about, and how is it organised?* | Operate |
| **Landscape** (Graph): complementary | *What is near what, across the whole archive?* | Operate |
| **Connections** (Graph): complementary | *What is this conversation connected to, and why?* | Operate |
| **Rediscover** (G2, not started) | *What is worth seeing again that I would not have searched for?* | Operate → Read |
| **Timeline** (G3, planned) | *What was I working on then?* | Operate |
| **Settings** | *How do I remove everything?* | Operate |

\* Surface modes are adapted from Impeccable's mode guidance (see
[Sources](#sources-and-provenance)). *Operate* means a task in a tool, so familiarity and
precision come before expression. *Read* means understanding a text, so the reading column and
comfort come first. ThreadAtlas has no *Persuade* or *Experience* surfaces.

## Established product decisions (not up for redesign)

1. **The mind map is the primary exploration interface.** It is the everyday overview: themes →
   topics → conversations, built from topical *sections* (ADR 0003), with whole conversations one
   switch away.
2. **The landscape is complementary.** It shows neighbourhoods and cross-theme structure that a
   hierarchy cannot. Its positions are approximate; only its links are measured.
3. **Search, conversation reading and supporting evidence remain central.** Every view leads back
   to the original messages.
4. **Relationships are evidence-backed suggestions.** Every link between conversations has a
   score, a provenance ("in this conversation's related list", "each lists the other") and, on
   request, a passage from each side linked to its message. Links are *reasons to look*, never
   stated, causal or dependent relationships.
5. **Every visual view has an accessible text equivalent** (mind map list, landscape list,
   connections list), and everything works from the keyboard and on a phone.
6. **One corpus, one relationship model, several views** (roadmap principles). Views link to each
   other and keep the selection in the URL.
7. **Privacy, local processing and performance are non-negotiable** (next section).
8. **Discovery must be useful and testable**, not merely impressive (roadmap). Visual changes
   follow the same rule.

## Non-negotiables

- **Privacy and local processing.** No request leaves the machine at run time (the CSP allows
  only the app itself). There is no telemetry, no web fonts, no CDN and no remote model. The only
  network use is setup: npm packages and the one-time model download. The interface must never
  suggest otherwise, and must not add external links or assets without a reason.
- **Imported content is untrusted data.** It is never rendered as HTML; Markdown goes through
  the project's safe renderer.
- **Performance budgets** (measured, `docs/limitations.md`, `docs/evaluation.md`): pages stay
  responsive while heavy work runs in worker threads. The landscape pans and zooms at 60 fps up to
  10,000 conversations on the development laptop. Design work must not add per-frame costs or
  large client payloads without measurement.
- **Accessibility:** visible focus, keyboard operation, colour never the only carrier of
  meaning, reduced motion respected, 200% zoom without loss (all in place today; contrast is
  measured in `styles.test.ts`). **Proposal:** name WCAG 2.2 AA as the explicit target.
- **No new dependencies or services** for design reasons without an approved decision.

## Design principles (owner, 2026-12-05)

The principles are the owner's. The right-hand column is how they apply to ThreadAtlas; concrete
rules, with their sources, are in [DESIGN.md](DESIGN.md).

| Principle | What it means here |
| --- | --- |
| **Intellectual, calm, precise and exploratory** | A quiet, text-first tool. Neutral surfaces; colour used for meaning; exact numbers where they help; curiosity invited by links, not by decoration |
| **Information before decoration** | Every mark, colour and line encodes something the user can name; no ornamental gradients, glows, illustrations or animated flourishes |
| **Familiar interactions before novelty** | Standard links, buttons, lists, disclosure widgets, tabs and map controls; nothing the user has to learn twice |
| **Progressive disclosure of complexity** | Overview first; scores, provenance, passages, method switches and experimental settings one step away |
| **Overview first, zoom and filter, details on demand** | Shneiderman's information-seeking mantra (1996) shapes every exploration view: mind map, landscape, connections, Rediscover |
| **Meaningful visual encoding and consistent semantic colours** | One meaning per encoding across all views; a theme looks the same everywhere in one index |
| **Preserve spatial orientation during exploration** | Selection, filtering and expansion never move what the user was looking at without telling them; Back restores the view |
| **Evidence before interpretation** | Show the passage and its source before (or beside) any label, score or claim derived from it |
| **Accessibility and readable typography** | Readable sizes at default zoom, a reading column for messages, text equivalents for every drawing |
| **Explicit communication of uncertainty and limitations** | Automatically derived names, groupings, positions and scores say so, in plain words, where they appear |
| **Privacy, local processing and performance are non-negotiable** | See above; design never trades these for appearance |

## Terminology (owner decision, 2026-12-05)

One term per concept, in the interface and the user documentation. Technical documents may add
the technical name in brackets.

| Term | Meaning | Where it appears |
| --- | --- | --- |
| **Mind map** | Hierarchical knowledge organisation: themes → topics → conversations | Navigation entry and page `/map` |
| **Graph** | The navigation entry for the two graph views below | Main navigation only |
| **Landscape** | The global semantic space: every conversation placed by similarity | View of Graph, `/graph` |
| **Connections** | The local conversation graph: one conversation and what it links to (technical: ego graph) | View of Graph, `/graph?focus=…` |
| **Theme**, **Topic** | Hierarchical semantic groupings: a theme contains topics | Mind map, landscape, connections |
| **Related conversations** | Semantic relationships between conversations | Reader, landscape panel, connections list |
| **Why related?** | The supporting evidence for one relationship: score, provenance, passages | Wherever a relationship is listed |
| **Rediscover** | Knowledge discovery recommendations (G2) | Future view |
| **Timeline** | Temporal exploration (G3) | Future view |

Retired in the interface: "Map" as a page name (now "Mind map"), "Graph" as a page heading,
"focus mode", "Similar in meaning" as a heading, "Why?", "Why connected". Where counts of
related conversations differ between views, each count says what it counts (see DESIGN.md §8).

## Owner decisions (2026-12-05)

1. **Terminology** as above, applied before G2.
2. **Theme colours** are consistent across all views of the same index, using one shared
   assignment mechanism. Built as part of G2. No persistent colour or layout stability across
   imports yet (that remains G1g, deferred).
3. **Weak search-by-meaning matches:** correct misleading result wording now. No arbitrary
   similarity thresholds or confidence percentages. A separate **relevance evaluation**
   (roadmap R4) studies nonsense queries, weak matches, multilingual queries, similarity
   distributions and progressive disclosure. Its results may also inform G2's candidate ranking.
4. **Dates and times** are stored in UTC and displayed in the user's local time. Relative age is
   used where it helps, particularly in Rediscover, and the exact date and time stay available.

## Voice and content

- **Plain, calm, exact.** Short sentences; say what happened and what to do next. No marketing
  claims, superlatives or exclamation marks.
- **Honest about method.** "Found automatically, so some links may be loose." "Position is
  approximate." Never "AI-powered insights". Never claim a result *matches* when the system only
  knows it is *closest*.
- **British English** (current copy: "colour", "organised").
- **Numbers:** exact counts with thousands separators; similarity scores always with a statement
  of what they are (DESIGN.md §8), never as percentages or confidences.
- **Languages:** conversation content appears in its own language; interface copy is English.

## What success looks like

- **Retrieval:** the user finds a half-remembered conversation from a vague description, in any
  language, within a few steps.
- **Orientation:** after a few minutes on the mind map, the user can say what the archive mostly
  contains and where an unexpected cluster is.
- **Trust:** the user can tell, for any link or suggestion, why it is shown and how it was
  measured, and can verify it in the original messages.
- **Rediscovery (G2):** measured by the roadmap's protocol (precision@5 "worth revisiting",
  novelty, explanation accuracy), not by time-on-site or clicks.

## Out of scope (non-goals)

- Dashboards of usage statistics, streaks, scores about the user, gamification.
- Accounts, sharing, collaboration, sync, cloud processing, hosted LLMs by default.
- Decorative 3D or animated "wow" visualisations (3D only with its own hypothesis; roadmap).
- Editing conversation content. (G2's local ratings of suggestions are feedback for evaluation,
  not annotation.)

## Open questions

- Name WCAG 2.2 AA as the explicit accessibility target?
- The remaining proposals in DESIGN.md §15.

## Sources and provenance

- **Original to ThreadAtlas:** the product definition, users, views, established decisions,
  non-negotiables, the design principles (the owner's), terminology, owner decisions, voice and
  success criteria. They come from the README, `docs/ThreadAtlas_Discovery_Roadmap.md`,
  ADRs 0001–0004, `docs/limitations.md` and the owner's decisions of 2026-12-05.
- **Adapted from Impeccable:** the idea of classifying surfaces by mode (*Operate*, *Read*,
  *Persuade*, *Experience*) and of writing a product brief before design work. Source:
  Impeccable by Paul Bakaus, version `skill-v4.13.2` (files `reference/operate.md`,
  `reference/mode-operate.md`, `reference/mode-read.md`, `reference/shape.md`),
  <https://impeccable.style>, <https://github.com/pbakaus/impeccable>, Apache License 2.0.
  Rewritten for ThreadAtlas, not copied. Licence and notice:
  [impeccable/README.md](impeccable/README.md#licence-and-attribution).
- **Literature:** Shneiderman (1996) for the information-seeking mantra; the other works behind
  the principles are cited in [DESIGN.md, References](DESIGN.md#references).
- ThreadAtlas is not affiliated with or endorsed by Impeccable or its author, and does not run
  any Impeccable software.
