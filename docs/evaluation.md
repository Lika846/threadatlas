# Evaluation

How ThreadAtlas's search by meaning, map, related conversations and graph were evaluated, and how to
reproduce the numbers. Every figure here comes from **synthetic** conversations written for the
purpose (English, Norwegian and Russian), never from a real archive, so they show that each
design works and how the alternatives compare, not how well it will do on your data. The
owner's real-archive checks are aggregate numbers or usability judgements, kept apart below
(*Semantic discovery research*).

## Data sets

| Set | Size | Used for | Where |
| --- | --- | --- | --- |
| v0 research set | 51 conversations, 38 graded queries | choosing the model, chunking and search rules | `docs/spikes/m5.0/eval/` |
| Long set | 60 conversations, 20 queries (long, mixed-language conversations) | the same, under harder conditions | `docs/spikes/m5.0/eval/` |
| Mind-map v2 set | 453 conversations (en 252, no 113, ru 88) with theme and topic labels, 34 queries | held-out check of the map and search rules | `docs/spikes/mindmap/v2/` |
| Chatter archive | 34 conversations + 300 template fillers | search robustness to boilerplate | `src/lib/semantic/search/meaning-search.model.test.ts` |

## Results

**Search by meaning** (nDCG@10, meaning only, before and after the correction for generic
passages; `docs/spikes/search-v3/`):

| Set | Best passage | With the correction (production) |
| --- | --- | --- |
| v0 | 0.840 | 0.852 |
| Long | 0.828 | 0.866 |
| v2 (held out) | 0.556 | 0.596 |

The correction's weight was chosen on v0 only; the chatter archive's targets all stay first.
Fused with exact-word matches, both research sets clear nDCG@10 0.80 in the model tests.

**Map** (`docs/spikes/mindmap/`):
- Average-linkage hierarchical clustering with language correction against the earlier k-means
  map on the held-out v2 set: B³ F **0.53 against 0.16**. Without the language correction, groups
  split by language first.
- Themes: the finest cut of the same tree with at most 15 themes keeps the theme count steady as
  the archive grows (14 / 14 / 14 / 15 at 100 / 200 / 300 / 453 conversations), where a fixed
  distance grows from 14 to 24.
- Theme names from the vocabulary of everyday subjects matched the label for 9 of 9 clear themes
  on the held-out set, against 3–4 for title or keyword names.

**Related conversations** (`docs/spikes/graph/`): top 5 at cosine similarity ≥ 0.35 on
language-corrected conversation vectors. About **8%** of links were wrong on the synthetic set,
and about one in nine conversations that had related ones got none.

## Semantic discovery research, D0–D5 (concluded 2026-11-28)

The research behind the map's section-based grouping and naming (ADR 0003). Each step's
question, method, data, results and reproduction commands are in its folder under
`docs/spikes/`; this section only says what kind of evidence each step gave, because the kinds
support different claims.

| Kind of evidence | Steps | What it supports | What it cannot support |
| --- | --- | --- | --- |
| **Controlled synthetic evaluation** (development sets, labels written with the data) | D1, D2, D3a–D3d dev sets (`d1-grouping/` … `d3d-hierarchy/`); naming audit fixture (`d4.1d-naming/`) | how alternatives compare when the right answer is known; where thresholds came from | accuracy on real data; independence from the author |
| **Independent synthetic evaluation** (held-out sets, criteria or rule frozen first) | D1–D3d held-out sets; D4.1d.1 independent naming set (`d4.1d1-naming/`, written after the rule was frozen, run once) | that a rule generalises beyond the data it was tuned on | real-archive accuracy; it was written by the same person who designed the rules |
| **Real-world quantitative diagnostics without ground truth** (owner-run, aggregate numbers only) | D0 (`d0-diagnostics/`); real-archive checks in D1b–D3d | structure and stability on a real archive: theme sizes, concentration, cohesion by length, split rates | whether a group or association is correct |
| **Qualitative failure analysis** | D3d's missing-subject analysis; the D4.1d naming audit; D4.1d.1's failure list | why specific cases fail, and which failures are representation limits rather than rule choices | how often they occur on real data |
| **Subjective real-world usability** (D5, one person, the owner, also the designer) | D5 exploratory session with `docs/d5-evaluation-checklist.md` | which configuration is preferred in use, and which problems are noticeable | accuracy, the separate effect of each component, or rediscovery gains |

Negative findings are kept in their folders: role weighting (D3a) and content weighting (D3b)
were not adopted; no D3c association method passed its criteria (chunk votes raised recovery
but added wrong secondaries); the topic-first hierarchy failed two D3d criteria and the
adaptive cut failed fragmentation; the original naming rule misled on 7 of 12–13 independent
themes. Frozen parameters are pinned by tests (`section-config.test.ts`: the D3d adaptive cut
and D3c σ; `theme-labels.ts`: `LABEL_RULE_VERSION` 1, frozen as blob `6d894a7`).

**D5 findings** (generalised; no private titles, content or statistics recorded here). The
owner compared the conversation map with section configurations A, B and C under both namings
on their own archive:
- the improved names were more representative of the conversations' subjects than the original
  names;
- grouping by sections with adaptive themes and chunk votes (C) gave the most interesting
  overall exploration;
- the additional secondary associations were interesting enough to keep;
- some themes remain heterogeneous. One relatively large theme held many small, individually
  meaningful topics spanning unrelated subject domains, and its title-based fallback name
  represented only one of those topics. This is consistent with a residual cluster combined
  with misleading fallback naming; the cause has not been established;
- no clear improvement was seen in discovering forgotten conversations or unexpected
  connections compared with the original map.

**Production choice (D4.1e, ADR 0003 decision 8):** grouping by sections in configuration C,
with the improved names on both maps, because it was preferred in D5 and each part is
supported by synthetic evaluation. It is not shown to be more accurate, the contributions of
the adaptive cut and of chunk votes were not separated, and rediscovery is not shown to
improve. The next phase therefore aims at discovery value (G1–G3 in
`ThreadAtlas_Discovery_Roadmap.md`) rather than further classification refinement.

## Knowledge graph and semantic landscape, G1 (done 2026-12-02)

The Graph page (G1e–G1f) and its focus mode, the ego graph (G1a–G1c), add no new semantics:
their lines are the related-conversation links (top 5 at cosine ≥ 0.35), their colours the
section map's themes. What was evaluated is how faithfully the 2-d picture shows those
relationships, how it performs, and whether it is worth using.

| Kind of evidence | What was found | Where |
| --- | --- | --- |
| **Controlled synthetic evaluation** (layout spike, metrics defined before the runs) | UMAP kept neighbourhoods best at every size (NP@15 0.34–0.54 from 453 to 10,000 conversations; ForceAtlas2 0.24–0.41, PCA about 0.1–0.2); the chosen setting (PCA start, `minDist` 0.5) trades a little of that (0.31 at 2,953) for readable regions, draws about half of the real links short, and is identical for an unchanged index state | [`spikes/g1e0-layout/`](spikes/g1e0-layout/README.md) |
| **Negative finding** (same spike) | Even the best layout puts many non-neighbours side by side: at 2,953 conversations, 52–59% of a dot's five nearest dots are neither a link nor among its 15 most similar conversations, and 11–13% are below the 0.35 floor (1.4% in the original space). Position is therefore never presented as a relationship; only lines are | same |
| **Correctness checks** (synthetic) | The graph's edges equal the union of every conversation's related list, for every synthetic conversation, with identical scores | [`spikes/g1-graph/g1e/`](spikes/g1-graph/g1e/README.md) |
| **Performance** (synthetic, one development laptop) | 60 frames per second while panning, zooming and hovering at 1,000, 3,000 and 10,000 conversations; warm load 0.3–0.5 s; first preparation about 5 s / 13–15 s / 55 s | [`spikes/g1-graph/g1f/`](spikes/g1-graph/g1f/README.md) |
| **Subjective real-world usability** (the owner, one person, also the designer) | G1d: the ego graph alone was usable but not the whole-archive view wanted, which led to the landscape. G1f: exploratory use of the landscape on a real archive was positive, and it was kept | [g1-global-graph-proposal.md](g1-global-graph-proposal.md) |

**Not shown:** that the landscape or the ego graph helps rediscover forgotten conversations
better than the map, related conversations or search. The owner's G1f session was an
exploratory usability judgement, not a controlled comparison; the planned rediscovery tasks
(G1h) were not run. Layout stability across imports (G1g) was not measured in production and
is deferred. G2 (Rediscover) defines its own baselines and metrics before implementation.

## Reproducing

- **Model tests** (about 20 s after `npm run model:fetch`): `npm run test:model` checks the
  tokenizer and vectors against reference outputs, runs the full search path on the v0, long, v2
  and chatter sets and fails below the bars above, and groups a test corpus with the real model.
- **Spikes:** each folder under `docs/spikes/` has a README with its question, method, results and
  the commands that produced them. The scripts run on temporary databases and the synthetic sets
  in the same folders (`docs/spikes/mindmap/v2/README.md` explains how to rebuild that set's
  export byte for byte).
- **Speed:** `THREADATLAS_PERF=1` and `THREADATLAS_SEARCH_PERF=1` turn on the opt-in performance
  tests (see [development.md](development.md#testing)).

## What is not evaluated yet

- Accuracy of theme names, groups and associations on a real archive. On synthetic data:
  - a naming audit ([d4.1d-naming](spikes/d4.1d-naming/README.md)) shows how names fail
    independently of grouping;
  - the improved naming rule, evaluated on an independent synthetic set written after its
    thresholds were frozen ([d4.1d1-naming](spikes/d4.1d1-naming/README.md)), cuts misleading
    theme names from 7 to 2–4 of 12–13 (4 to 1 of 9 in the adaptive configurations), with
    groups unchanged.

  On real data there is only the owner's D5 preference (above).
- Whether the map, the landscape or the ego graph helps rediscover forgotten conversations.
  G2 (Rediscover) and G3 (Timeline) define their own baselines and metrics before
  implementation.
- Relevance on a real archive, and independent relevance judgements (the queries and judgements
  were written by the same person as the conversations).
- Languages other than English, Norwegian and Russian.
- Archives much larger than 3,000 conversations (the map and related conversations were timed at
  3,000; search at 50,000 chunks).
