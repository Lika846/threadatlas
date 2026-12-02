# D3d: clustering, hierarchy and subject coverage (2026-11-24)

Status: **closed (2026-11-24); the research phase ends here (no D3e).** The adaptive cut is kept
as an experimental alternative, with its failed fragmentation criterion unchanged; see
*Real-archive results* and ADR 0003 (`docs/adr/0003-section-based-grouping.md`). This was a
read-only experiment: D2's segmentation, section vectors, section tree and topics are unchanged,
as are production grouping, schema and UI. No new model, no new dependency, no external service.
Synthetic data only.

**Question.** When a wanted subject has no theme (D3c's coverage failures), is that because its
conversations are not distinguishable in the embeddings (*representation*), because the
clustering never forms a clean group for them (*clustering*), or because the one global height
at which D2 cuts its tree into themes merges them away (*the cut*)? And does a better cut fix it
without other damage?

**Answer.**
- **It is mostly the cut.**
  - Every v2 subject exists as a coherent D2 topic in every run (100% topic-level coverage, on
    both sets). Most are then lost at the theme level: 33–36% of v2 subjects under D2.
  - Of D2's misses of v2 subjects (both sets, three seeds each), 20 subject-runs have a
    near-pure node in the tree that the cut passes over. 9 are representation (the subject's
    sections are not each other's nearest neighbours). None are clustering (separable, but no
    clean node). All 12 misses of rare subjects are the cut.
- **The adaptive cut fixes most of it, but did not pass every frozen criterion.** It is the same
  tree, the same 15-theme budget and the same height range; only splits that leave both sides
  with at least 2.5% of sections count against the budget. On the fresh held-out set:
  - subject coverage 64% → 86%, small subjects 29% → 71%;
  - B³ F1 0.587 → 0.628, multi-subject recovery 23% → 42%;
  - wrong themes forced by missing candidates 22% → 10%;
  - misassignments 8% → 10% (within the limit), no section unassigned;
  - **it fails one criterion:** long focused conversations given two themes rose from 4% to 11%
    (limit +5 points). That is 5 of 47 conversations against 2.
- **Topic-first** (topics built first, then grouped into themes) is the most precise. It failed
  two criteria: its coverage gain on held-out (+9.5 points) fell short of the +10 required, and
  it fragmented as much as the adaptive cut.
- **The gain is not a matter of more themes.** On held-out, D2 already used all 15 themes; the
  theme-count control was identical to D2.
- **The cost:** the adaptive cut no longer gives tiny groups a theme. Subjects of 3–5
  conversations lost theme-level coverage on held-out (56% → 33%); they remain coherent topics.
- **Chunk votes benefit, but the gain comes from the hierarchy.** D3c's frozen votes find all
  subjects in 53% of multi-subject conversations on the adaptive cut, against 32% on D2, with
  barely more misassignments (13% against 12%). The votes themselves add about the same (+9–11 points)
  on either hierarchy.
- **HDBSCAN and Leiden were not investigated.** What the simpler cuts leave unresolved is
  representation, which neither changes; and leaving sections without a theme (HDBSCAN's noise)
  mostly dropped real content here (see *Evidence*).

**Recommendation:** keep D2's cut for now, since no candidate passed. The adaptive cut is the
candidate for interface-level evaluation (details under *Recommendation*).

## 1. What stays fixed, what changes (`src/lib/diagnostics/hierarchy-variants.ts`)

Every hierarchy starts from D2's sections, centred section vectors, average-linkage tree and
topics (groups of two or more at the production topic cut). Only the choice of themes differs.
Each conversation's associations then come from D2's own rule (`associate`, checked at runtime to
reproduce `groupSections` exactly for D2's cut), so all hierarchies are scored the same way.

| Hierarchy | How themes are chosen |
| --- | --- |
| **D2** (control) | One global height: the finest in [max(topic cut, 0.8), 1.2] leaving at most 15 groups of two or more. A group of two one-off conversations uses up a theme like any other. |
| **Count** (control) | The same cut taken exactly to the budget of 15 (the budgeted split below with a smallest side of 2). It separates "more themes" from "better themes". |
| **Adaptive** | Top-down, highest merge first, never below D2's floor. A split counts against the 15 only when both sides have at least `minShare` of all sections (at least 3); a smaller side is *shed*. Branches therefore stop at different heights, and small pieces don't use up the budget. Shed pieces either join the theme their sibling branch ends in (`keep`) or get no theme (`noise`). |
| **Topic-first** | D2's topics first. Their centroids get their own average-linkage tree, with each topic counting once whatever its size, cut by the same budgeted split (sizes in sections). A section left over joins its most similar theme if it is at least as similar as the themes' own members at quantile `attachQuantile`; otherwise it gets no theme. |

The adaptive cut and topic-first are pure functions over the existing tree. They take a few
milliseconds against D2's ~650 ms pipeline per synthetic run, and 7 and 13 ms on a 609-section
indexed database.

## 2. Benchmark (`scenarios.mjs`, `hierarchy.mts`)

One archive per seed holds:
- the v2 half (dev or held-out) and its D2 composites;
- D3c's six simultaneous conversations of that set;
- D3d's fixtures of that set.

None of these share text.

**D3d fixtures** (`fixtures/scenarios.json`, 30 hand-written conversations, disjoint pools):
- **rare subjects** missing from the v2 taxonomy, each with a plausible neighbour, of 3, 4 and 5
  conversations of two turns, every conversation with its own text:
  - dev: pottery, birdwatching, aquarium;
  - held-out: genealogy, woodworking, photography;
- **rare + existing:** one conversation per rare subject with an existing subject throughout:
  - dev: pottery + money, birdwatching + travel, aquarium + code;
  - held-out: genealogy + travel, woodworking + money, photography + code.

**Labels.** A theme's label is the majority label of its *labelling* sections: single v2
conversations and D3d's rare-subject conversations. The rare conversations are included so a
rare subject can name a theme.

**Metrics.** Ordinary single-label scores are not the measure of success here.

**Subject coverage:**
- A subject is covered when at least half of its labelling sections lie in themes carrying its
  label.
- A majority label alone is not enough. In the first dev run, fitness was the "majority" of a
  two-section theme while ten of its eleven sections sat in health's theme.
- Coverage is reported separately for:
  - v2 subjects;
  - *small* v2 subjects (at or below the median size of that run);
  - rare subjects;
  - and at topic level.
- *Recall*: the mean share of a subject's sections in themes carrying its label.

**Missing candidate against misassignment.** For each conversation:
- *missing candidate*: a subject of the conversation has no theme at all;
- *forced*: a wrong theme while a subject of the conversation has no theme, the cost of a
  missing candidate;
- *incorrect*: a wrong theme while every subject of the conversation has one, a real
  misassignment.

Incorrect and forced are reported on focused conversations (v2 focused, composite focused,
rare).

**Other scores:**
- **B³:** extended B³ P/R/F1 on single v2 and rare conversations. One-offs are included, so a
  one-off without a theme counts as correct.
- **Multi:** all subjects found (absolute: a subject without a theme counts as missed) in:
  - composite sequential and digression conversations;
  - D3c simultaneous;
  - rare + existing.
- **Fragmented:** composite focused and related conversations given more than one theme.
- **Shape:**
  - theme count, largest and two largest themes, median and smallest theme;
  - unassigned sections, and the share of those that are one-offs;
  - conversations with no theme.
- **Cost:** time and peak RSS.
- **Cause of D2's misses** (per subject and run, D2's tree):
  - *cut* when some tree node matches the subject with F1 ≥ 0.67;
  - *clustering* when its sections' 5 nearest labelling neighbours are mostly (≥ 0.5) its own
    but no such node exists;
  - *representation* otherwise.

**Chunk votes.** D3c's chunk votes, frozen at σ = 0.2, are run on each hierarchy's own themes in
a separate table: same runs, votes on or off.

## 3. Protocol: development choices frozen before held-out

1. **Diagnosis on dev only** (an exploration script, since removed, on seed 1). It found
   near-pure tree nodes for garden, home, fitness and tech, all merged away at the 0.91 cut,
   while groups of one-offs held theme slots. Both candidates were designed from this.
2. **Dev grid** (`results/dev-grid.md`): adaptive minShare 0.01–0.04 × shed noise/keep;
   topic-first minShare 0.01–0.04 × attachQuantile 0/0.05.
3. **Selection rule**, written into `hierarchy.mts` before the grid ran. Among settings with:
   - unassigned sections ≤ 10%;
   - focused incorrect ≤ D2 + 2 points;
   - fragmentation ≤ D2 + 5 points;
   - B³ F1 ≥ D2 − 0.01;

   take the highest v2 coverage; ties go to the higher B³ F1, then to fewer unassigned sections.
4. **Disclosed amendment, on dev, before any held-out run.**
   - **What happened:** the first grid's choice for the adaptive cut (2.5%, noise) left 9.7% of
     sections but 11.4% of conversations without a theme. That passed the section guard but not
     the acceptance criterion planned for conversations.
   - **What changed:** the rule gained "conversations without a theme ≤ 10%". The grid was also
     extended from 2.5% to 4%, since the choice had landed on its edge.
   - **Choices:**
     - adaptive: **2.5%, keep** (the smallest counted side is 10 sections on a synthetic run, 16
       on the 609-section database);
     - topic-first: **1%, attachQuantile 0**.
5. **Freeze:** a dev run with these choices under draft criteria, then `frozen.json` frozen
   unchanged from the draft (SHA-256 `a8aea669…65fe8a`). It holds the parameters, 12 acceptance
   criteria and 2 chunk-vote criteria.
6. **One held-out run:**
   - the v2 held-out half;
   - fresh composites (seeds 21–23; D3c used 11–13);
   - D3d's held-out fixtures, written before any run.

   Afterwards the harness was refactored to share `cutFor` with the archive command. All three
   results reproduce identically apart from timings; no parameter or criterion changed.

**What was not fresh:**
- D2's coverage failures on the v2 held-out half were already reported in D3c (health, admin,
  learning missing). Nothing here was tuned on that half.
- D3c's held-out simultaneous conversations were scored in D3c, not used for any choice here.

The D3d fixtures and the seeds are new.

## 4. Results

### Held-out (frozen settings; `results/heldout.md`)

| Hierarchy | Coverage | Small | Rare | Recall | B³ F1 | Incorrect | Forced | Multi | Fragmented | Largest / top two | Unassigned | No theme |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D2 | 64% | 29% | 56% | 59% | 0.587 | 8% | 22% | 23% | 4% | 17% / 32% | 0% | 0% |
| Count | 64% | 29% | 56% | 59% | 0.588 | 8% | 22% | 23% | 4% | 17% / 32% | 0% | 0% |
| **Adaptive** | **86%** | **71%** | 33% | **74%** | 0.628 | 10% | **10%** | **42%** | 11% | 12% / 23% | 0% | 0% |
| Topic-first | 74% | 48% | 56% | 67% | **0.657** | **6%** | 17% | 36% | 11% | 14% / 25% | 5% | 6% |

- Topic-level coverage: 100% for every subject on every hierarchy, rare subjects included.
- Lost at the theme level, though present as a topic: D2 36%, adaptive 14%, topic-first 26%.
- Primary theme correct on focused conversations: D2 70%, adaptive 81%, topic-first 75%.

**Acceptance** (frozen criteria; a hierarchy passes only if it meets all):

| Criterion | Adaptive | Topic-first |
| --- | --- | --- |
| coverage ≥ D2 + 0.10 | pass (+21) | **fail** (+9.5) |
| coverage ≥ theme-count control + 0.05 | pass | pass |
| subject recall ≥ D2 + 0.05 | pass | pass |
| small-subject coverage ≥ D2 | pass | pass |
| B³ F1 ≥ D2 − 0.01 | pass | pass |
| focused incorrect ≤ D2 + 0.02 | pass (+1.6) | pass |
| fragmentation ≤ D2 + 0.05 | **fail** (+6.4) | **fail** (+6.4) |
| multi all found ≥ D2 − 0.05 | pass | pass |
| unassigned sections and conversations without a theme ≤ 10% | pass | pass |
| largest theme ≤ D2 + 0.05 | pass | pass |
| themes ≤ 15 | pass | pass |
| time ≤ 0.1 × D2's pipeline | pass | pass |
| **all** | fail | fail |

**Chunk votes** (D3c's frozen σ = 0.2, on each hierarchy's themes):

| Hierarchy | Multi, all found (no votes → votes) | D3c simultaneous | Rare + existing | Focused incorrect | Focused, >1 theme |
| --- | --- | --- | --- | --- | --- |
| D2 | 23% → 32% | 0% → 50% | 0% → 0% | 8% → 12% | 0% → 9% |
| Adaptive | 42% → 53% | 0% → 56% | 0% → 0% | 10% → 13% | 1% → 8% |
| Topic-first | 36% → 46% | 0% → 56% | 0% → 11% | 6% → 9% | 1% → 7% |

Both chunk-vote criteria pass for both hierarchies:
- votes on the candidate find all subjects ≥ 5 points more often than votes on D2;
- they misassign no more than 2 points more.

### Development (frozen settings; `results/dev.md`)

| Hierarchy | Coverage | Small | Rare | Recall | B³ F1 | Incorrect | Forced | Multi | Fragmented | Unassigned |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D2 | 67% | 62% | 11% | 59% | 0.598 | 11% | 21% | 27% | 7% | 0% |
| Count | 74% | 67% | 11% | 63% | 0.617 | 13% | 15% | 30% | 7% | 0% |
| Adaptive | 83% | 90% | 0% | 74% | 0.627 | 12% | 10% | 51% | 10% | 0% |
| Topic-first | 81% | 76% | 0% | 72% | 0.663 | 7% | 13% | 43% | 7% | 3% |

Both candidates passed every criterion on dev.

### Where subjects get lost (D2's misses, subject-runs over three seeds)

| Set | Cut | Clustering | Representation |
| --- | --- | --- | --- |
| dev, v2 subjects | 10 (garden 3, tech 3, home 2, fitness 1, health 1) | 0 | 4 (learning 3, family 1) |
| held-out, v2 subjects | 10 (garden, tech, health, learning, admin) | 0 | 5 (home, admin, health, learning) |
| dev, rare subjects | 8 | 0 | 0 |
| held-out, rare subjects | 4 | 0 | 0 |

The adaptive cut recovers most cut-caused misses:
- tech: 0 → 3 of 3 runs on both sets;
- health: 0 → 2 of 3 on held-out;
- home: 1 → 3 of 3 on dev.

It cannot recover learning on dev, where kNN purity is 0.26 and no tree node reaches F1 0.5.
Garden stays hard on both sets (covered in 1 of 3 runs), although on held-out it is a perfect
node (best-node F1 1.00): its 8 labelling sections sit close to the minimum of about 10, so
whether its branch counts as a theme depends on the run.

### Synthetic app-indexed database (the archive command end to end)

D3b's 609 synthetic conversations, imported and indexed by the app with the local model into a
temporary database (removed afterwards):
- **Size:** 609 sections (every conversation one section), 111 topics.
- **D2:** 14 themes; the largest holds 23% of sections, the two largest 45%; cohesion 0.211.
- **Adaptive:**
  - 15 themes; the largest holds 17%, the two largest 30%;
  - smallest theme 16 sections (D2's: 2); cohesion 0.253;
  - ARI with D2 0.67; it splits 5 of D2's themes and merges 2;
  - no section unassigned.
- **Topic-first:** 15 themes; negative margins 8% against D2's 14%; ARI 0.78.
- **Chunk votes** add a secondary to 18–20% of conversations on every hierarchy. Their top-two
  concentration is lowest on the adaptive cut (30% against 36%).
- **Cost:** 1.7 s, 238 MB peak RSS. Database hash unchanged.

## What the evidence says

- **The missing subjects are a cut problem, not a representation problem, in most cases.** Every
  subject exists as a coherent topic. Clean tree nodes exist for most of the subjects D2 drops.
  The single global height plus a theme budget spent on tiny groups (pairs of one-offs) merges
  them into neighbours: garden into food, tech into code, fitness into health.
- **Representation limits what any cut can do:**
  - on dev, learning's nearest neighbours are mostly career;
  - on held-out, admin, home and health have kNN purity under 0.3.

  No cut fixes that, and nothing in D3d attempts to (no new models).
- **The adaptive cut's gains are not explained by theme count.** On held-out D2 already had 15
  themes, and the count control equalled D2, while the adaptive cut covered 22 points more.
  Themes are also more even: the two largest hold 23% against 32%.
- **Its costs are real but bounded:**
  - more long focused conversations split across two themes (11% against 4%), because finer
    branches sometimes separate a subject's sub-areas;
  - small subjects below the minimum size lose their theme, though they remain topics;
  - misassignments rise slightly (+1.6 points).
- **Topic-first is more precise** (fewest misassignments, best B³ F1) and keeps rare subjects as
  themes more often, but its coverage gain is smaller and less stable between dev (+14) and
  held-out (+9.5).
- **Leaving sections without a theme is not a free precision gain.**
  - With `noise`, most unassigned sections were not one-offs: 72% of them on dev at 2.5% belonged
    to real subjects.
  - Topic-first did better: 59% of its unassigned held-out sections were one-offs, which
    rightly have no theme, and 41% were not.
  - A density method that labels noise risks the same, which is part of why HDBSCAN was not
    pursued.
- **Chunk votes work better on better candidates,** but they cannot create a candidate. Rare +
  existing conversations stayed at 0% on the adaptive cut, because the rare subject had no theme.

## Recommendation

- **No hierarchy passed the frozen criteria. Keep D2's cut; integrate nothing on the strength of
  this spike alone.**
- **The adaptive cut (2.5%, keep) is the candidate.**
  - It met 11 of 12 criteria on held-out.
  - It missed the fragmentation limit by 1.4 points, three conversations in a cell of 47.
  - Its gains are large and held from dev to held-out.

  Whether that miss is acceptable is a product decision, not one this benchmark can settle.
- **If it goes forward,** evaluate it at the interface level beside D2, with the owner's archive.
  The change is small: a different theme rule over the same tree, as `chooseThemeCut` is today.
  Look at whether:
  - split themes read as distinct subjects;
  - small subjects are still easy to find as topics inside their theme.
- **Topic-first** is the precision-oriented alternative, if misassignments matter more than
  coverage.
- **Chunk votes stay experimental.** They gain on either hierarchy and slightly more on the
  candidate, but D3c's false-secondary concern still applies.
- **Not pursued:** HDBSCAN and Leiden. The unresolved cases are representation (and subjects
  smaller than any reasonable theme), not clustering; no "clustering" cause was found in 41
  subject-run misses.

## Running it on a real archive (the owner, in a separate terminal)

The setup is the same as for D2 (`docs/spikes/d2-sections/README.md`, "Running it on a real
archive"): a new terminal that never starts Claude Code, the app stopped, and `DATABASE_URL`
exported in that terminal only.

```
fnm exec --using=24 -- npm run -s diagnose:hierarchy > "$PRIVATE_DIR/d3d-report.json"
```

**What it reads:** the index and message order, as D2 does. It reads no message text.

The report holds numbers only, with no review option. Without labels it cannot say whether a
theme is right; it shows the shape of each hierarchy and how it differs from D2. **What matters
most, comparing `hierarchies.adaptive` (and `topic`) with `hierarchies.d2`:**
- **`largestShare`, `topTwoShare`, `smallestSections`:** whether the adaptive cut breaks up hub
  themes and stops spending themes on tiny groups. On synthetic data the two largest fell from
  45% to 30%, and the smallest theme rose from 2 to 16 sections.
- **`cohesion` and `negativeMarginShare`:** whether themes get tighter. On synthetic data
  cohesion rose from 0.21 to 0.25.
- **`d2ThemesSplit`, `themesMergingD2`, `agreementWithD2`:** how much changes. Many splits with
  low agreement means a very different map.
- **`unassignedSectionShare`, `noThemeConversationShare`:** should stay 0 for the adaptive cut
  (keep); topic-first may leave a few.
- **`topicsSplitShare`:** D2 topics cut across themes. It should stay near 0.
- **`chunkVotes`:** what D3c's votes would add on each hierarchy; compare it with the D3c run.
- **`minSize.adaptive`:** the smallest counted side on your archive. Subjects smaller than this
  can still be topics, but not themes of their own.
- **`cost`:** time and memory. There is a size guard at 8,000 sections, as for the other D
  commands.

## Real-archive results (the owner's run, 2026-11-24)

Aggregates only, as reported by the owner from `diagnose:hierarchy`:

| Metric | D2 | Adaptive | Topic-first |
| --- | ---: | ---: | ---: |
| Themes | 15 | 15 | 15 |
| Largest theme (share of sections) | 15.6% | 16.0% | 15.8% |
| Two largest themes | 31.1% | 31.6% | 31.2% |
| Smallest theme (share of sections) | 0.5% | 2.5% | 1.3% |
| Cohesion | 0.2964 | 0.3051 | 0.2664 |
| Negative margins | 15.4% | 13.7% | 15.7% |
| Multi-theme conversations | 9.7% | 11.2% | 9.8% |
| Conversations without a theme | 0% | 0% | 0% |
| Agreement with D2 (ARI) | 1 | 0.8734 | 0.6967 |
| D2 topics split across themes | 0% | 0% | 0.5% |

- **Adaptive cut:** the smallest counted side is 2.5% of sections, by design (`minShare`). About
  40 s in total, peaking under 1 GB.
- **Shape:** unlike the synthetic database, the real archive has no hub themes to break up; the
  largest themes stay the same size under every hierarchy.
- **Adaptive cut against D2:**
  - smallest theme 0.5% → 2.5% of sections, so small groups no longer take up themes;
  - cohesion up, negative margins down;
  - agreement with D2 high (0.87);
  - slightly more multi-theme conversations, consistent with the synthetic fragmentation
    finding.
- **Topic-first** departs much further from D2 (0.70) and is less cohesive.

The two-largest figure (31.1%) is not comparable with D3a/D3b's "largest two themes" for D2
(29.0%), though the tree is the same (identical cohesion, margins and multi-theme share):
- D3a/D3b rank themes by chunks and count chunks;
- this command ranks themes by sections and counts sections.

On synthetic data the same D2 tree gives 32.6% by sections and 31.5% by chunks (held-out half,
seed 21), because the largest themes hold shorter-than-average sections (7.1 chunks against a
mean of 8.0).

**Decision (the owner):** the real-archive diagnostics support the adaptive cut's stability and
its better internal grouping metrics, but do not establish semantic superiority. It stays an
experimental alternative. Its failed synthetic fragmentation criterion stays documented and
unchanged. D3d is closed, and with it the research phase: there is no D3e.

## Limits

- **Small cells:**
  - composite focused: 41–47 conversations;
  - rare subjects: 3 per set × 3 seeds;
  - rare + existing: 3 per set.

  Differences under about 10 points there are noise. The fragmentation failure is one of them.
- **Labels and one taxonomy:**
  - coverage depends on the v2 labels and on how its halves cluster;
  - "wrong" themes include plausible neighbours;
  - rare subjects were written by one author, English only.
- **Synthetic scale:** about 400 sections per run. The minimum size is a share of sections, so
  it scales with an archive (about 100 sections at 4,000), but how subjects of 20–100
  conversations behave on a real archive is untested.
- **One cut rule each:** the budget of 15 and D2's height range were kept fixed on purpose, so
  that theme count could not explain gains. Neither was varied.
- **Real archive:** the command reports structure, not correctness.

## Files

- `hierarchy.mts`: the benchmark run (dev grid, dev, held-out), on the shared harness
  (`../d3a-intent/harness.mts`).
- `scenarios.mjs` → `fixtures/scenarios.json`: D3d's hand-written fixtures (dev and held-out
  pools).
- `frozen.json`: parameters and acceptance criteria, frozen before the held-out run.
- `results/`: `dev-grid`, `dev`, `heldout` (Markdown and JSON).
- `reproduce.sh`: regenerates everything.
- `src/lib/diagnostics/hierarchy-variants.ts`: the cuts and the association rule (pure); tests
  in `hierarchy-variants.test.ts`.
- `src/lib/diagnostics/hierarchy-run.ts`, `scripts/hierarchy.ts`: `npm run diagnose:hierarchy`
  (numbers only); tests in `hierarchy.int.test.ts` and `tests/hierarchy-cli.int.test.ts`.

## Reproduce (synthetic)

```
fnm exec --using=24 -- bash docs/spikes/d3d-hierarchy/reproduce.sh
```

It checks that the fixtures match, embeds anything missing with the local model, and reruns the
dev grid, dev and held-out (about 15 s with a warm cache). Results are identical apart from
timings.
