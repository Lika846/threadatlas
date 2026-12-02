# D3c: overlapping semantic associations (2026-11-24)

Status: **closed (2026-11-24).** D2 stays the baseline and nothing is integrated; chunk-level
votes remain an experimental candidate. See *Real-archive results* below; the coverage question
continues in D3d (`../d3d-hierarchy/`). This was a read-only experiment: D2's segmentation,
section vectors, section tree and cut rules are unchanged, as are production grouping, schema and
UI. No new model, no external service.

**Question.** Can a single semantic section recover more than one meaningful subject (a
technique applied to an everyday domain, two everyday subjects at once, a minor subject, two
subjects one after the other in a short conversation) without adding false associations to
focused conversations or to subjects only mentioned in passing?

**Answer: not well enough yet.** No method met all the acceptance criteria frozen on the
development set when run on the fresh held-out set:
- **Chunk-level evidence** recovers far more second subjects than D2 (held-out recovery 63%
  against 7%), but adds a wrong secondary to 7.3% of focused conversations (limit 5%) and lowers
  precision by 4 points (limit 3).
- **The prose/non-prose split** keeps false associations low and raises F1 the most, but only
  helps where code is involved, so its recovery gain (+16 points) misses the +20 required.
- **The user/assistant split** gained on development but not on held-out.
- **Whole-section similarity** barely moves.

Keep D2. Chunk-level evidence is the experimental candidate; its false associations are the
blocker.

A second finding matters as much: **many wanted subjects have no theme at all** in the hierarchy
(garden never on development, health in 3 of 27 held-out runs). Those are coverage failures, not
assignment failures, and no association method can fix them.

## 1. What stays fixed, what is added (`src/lib/diagnostics/associations.ts`)

- **D2 as it is:** sections, their vectors, the centred section space, the tree, the theme cut,
  and each conversation's associations (the primary and D2's kept secondaries). Nothing is
  re-clustered; the primary never changes.
- **Additions only:** each method compares some representation of a conversation with the
  existing themes' centroids (the normalised sum of a theme's centred section vectors) and may
  add secondary associations.
- **One space:** chunks and parts of sections are centred with the same mean as the section
  vectors (checked to match `centre` exactly) and normalised, so every comparison is a cosine
  with a centroid.

| Method | Representation | Proposes a theme when | Parameter (frozen) |
| --- | --- | --- | --- |
| `section` | each whole section | its cosine is within δ of the section's most similar theme | δ = 0.02 |
| `chunks` | each used chunk | at least a share σ of the conversation's chunks (and 2 chunks) vote for it as their most similar theme | σ = 0.2 |
| `roles` | each section's user part and assistant part (2+ chunks each) | it is the part's most similar theme and beats the primary by γ | γ = 0.05 |
| `content` | each section's prose part and non-prose part (D3b's classifier, 1+ chunk of weight each) | as for roles | γ = 0 |

They are in order of complexity: the simplest (whole sections) first; the part-based ones reuse
D3a's roles and D3b's content classifier.

## 2. Benchmark (`scenarios.mjs`, `associations.mts`)

**Background archive, as in D2 to D3b** (`../d3a-intent/harness.mts`): the labelled v2 test
conversations, split in two halves (development, held-out), and D2's composites built from them.

**New fixtures:** 68 hand-written synthetic conversations in two disjoint text pools (34
development, 34 held-out), each labelled with:
- the subjects that should be associated;
- which subjects are acceptable as the main one;
- minor subjects;
- subjects mentioned only in passing.

They are built from a bank of four turns for each of six subjects that exist in the v2 hierarchy
(garden, food, fitness, money, travel, home), plus hand-written conversations:

| Scenario | Per set | What it tests | Subjects to associate |
| --- | --- | --- | --- |
| focused | 6 | one subject, three turns | the subject |
| incidental | 6 | as focused, plus one sentence mentioning another subject in passing | the subject only |
| minor | 6 | three turns on the subject, one turn on another | both |
| sequential | 6 | two turns on one subject, then two on another; too short for D2 to split | both (either may be the main one) |
| simultaneous | 6 | both subjects throughout: code or smart-home tech applied to fitness, money, garden, food, travel, home; and food + fitness, money + travel, home + money, garden + food, fitness + travel, career + money | both (either may be the main one) |
| absent | 4 | subjects with no v2 theme (development: astronomy, beekeeping; held-out: chess, sailing), alone and with code | coverage failures, scored apart |

Within one scenario no turn is used twice, so its conversations share no text. All the conversations of
a scenario are added to the background together, in one run per scenario.

**Reused slices:**
- D3a's technical conversations, relabelled as simultaneous: subject plus code;
- D3b's code-centric conversations, as focused: code;
- the v2 conversations: focused ones and those labelled with two themes;
- D2's composites:
  - focused and related, as focused;
  - mixed and gradual, as the existing sequential recovery;
  - digressions, as a minor subject.

**Theme labels and coverage.** A theme's label is the majority label of the single v2
conversations in it, as before. A subject is *covered* in a run if some theme carries its label.
- **An uncovered subject is a coverage failure,** counted apart and never as a false association.
- **A primary forced onto a conversation whose main subject is uncovered** is not counted as
  false either.
- **Absent-only conversations:** only secondaries added to them count as false.

**Metrics:**
- **Primary accuracy:** the same for every method by construction, since the primary is D2's.
- **Multi-label precision, recall and F1** on covered subjects: pooled per slice, then averaged
  over slices so that the 480 v2 conversations don't drown the designed cases.
- **False secondary rate:** focused conversations given a wrong secondary.
- **Subjects per focused conversation.**
- **Recovery,** the main target: the mean over three cases of "both subjects found":
  - designed simultaneous (D3c's slice plus D3a technical);
  - D3c minor;
  - D3c short sequential.
- **Incidental:** the passing subject was associated (lower is better).
- **Existing sequential recovery:** composites, both subjects found.
- **Runtime and memory.**

Ordinary single-label clustering metrics are not used.

## 3. Protocol: development choices frozen before held-out

1. **Development grid** (`results/dev-grid.md`): every method over a grid of its parameter, on
   the development half, development fixtures and seeds 1–3.
2. **Selection rule** (declared in `associations.mts`): per method, the highest F1 among values
   whose focused false rate is at most D2's + 5 points; values within 0.002 count as tied, and
   the most conservative wins.
3. **Frozen** in `frozen.json` before any held-out run (SHA-256 `a167e665…5d72` at freezing):
   - the four parameters;
   - the acceptance criteria below. They are relative to D2 on the same runs, and a method must
     meet all of them.
4. **Held-out, once** (`results/heldout.md`): held-out half, held-out fixtures, seeds 11–13.

| Criterion | Threshold |
| --- | --- |
| recovery | ≥ D2 + 20 points |
| F1 (mean over slices) | ≥ D2 + 0.02 |
| precision (mean over slices) | ≥ D2 − 3 points |
| focused false secondary rate | ≤ 5% and ≤ D2 + 5 points |
| subjects per focused conversation | ≤ 1.10 |
| incidental subject associated | ≤ D2 + 10 points |
| existing (long) sequential recovery | ≥ D2 − 5 points |
| primary accuracy | ≥ D2 − 1 point |
| added time per run | ≤ 25% of D2's pipeline and grouping |

**Disclosure (one rerun):**
- **What happened:** the first held-out run showed D2's F1 as undefined. A slice where D2 found
  nothing (absent + code) gave 0/0 instead of F1 = 0, so every F1 criterion compared against
  "undefined" and failed.
- **The fix:** the F1 computation and NaN-safe averaging over slices. Parameters and criteria
  were not touched.
- **The rerun:** dev and held-out were run again. The rerun changed only D2's F1 and the F1
  criterion row; every other figure in the first held-out output was the same.

## 4. Results

**Development** (frozen parameters; `results/dev.md`). Columns: F1 and precision are means over
slices; "Focused false" and "Subj./focused" are the false secondary rate and subjects per focused
conversation; "Designed sim.", "Minor" and "Short seq." are the three recovery cases; "Long seq."
is existing sequential recovery; "+ms/run" is added time per run.

| Method | F1 | Precision | Focused false | Subj./focused | Recovery | Designed sim. | Minor | Short seq. | Incidental | Long seq. | +ms/run | Criteria |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **D2** | 0.669 | 74% | 0.0% | 1.00 | 8% | 0% | 23% | 0% | 17% | 57% | (525) | |
| section | 0.684 | 74% | 1.6% | 1.02 | 16% | 16% | 23% | 8% | 17% | 59% | 4 | fail |
| chunks | 0.724 | 73% | 4.5% | 1.05 | 54% | 48% | 46% | 67% | 22% | 62% | 41 | pass |
| roles | 0.694 | 72% | 1.9% | 1.02 | 35% | 40% | 23% | 42% | 17% | 59% | 12 | pass |
| content | 0.700 | 73% | 1.7% | 1.02 | 26% | 48% | 23% | 8% | 17% | 62% | 9 | fail |

**Held-out** (run once with the frozen parameters; `results/heldout.md`):

| Method | F1 | Precision | Focused false | Subj./focused | Recovery | Designed sim. | Minor | Short seq. | Incidental | Long seq. | +ms/run | Criteria |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **D2** | 0.757 | 84% | 0.5% | 1.01 | 7% | 0% | 21% | 0% | 0% | 92% | (556) | |
| section | 0.779 | 84% | 3.1% | 1.04 | 14% | 11% | 21% | 8% | 0% | 96% | 6 | fail: recovery |
| chunks | 0.810 | 80% | **7.3%** | 1.08 | **63%** | 41% | 57% | 92% | 0% | 96% | 43 | fail: precision, focused false |
| roles | 0.774 | 83% | 3.7% | 1.04 | 15% | 7% | 21% | 17% | 0% | 96% | 10 | fail: recovery, F1 |
| content | **0.817** | **86%** | 3.0% | 1.03 | 24% | 41% | 21% | 8% | 0% | 96% | 9 | fail: recovery |

**More from held-out:**
- **Primary accuracy:** 90% for all methods (81% on development), unchanged by construction.
- **Cost:**
  - peak RSS 432 MB for the whole benchmark;
  - no new S × S matrix: the methods need the K theme centroids and one pass over each
    conversation's chunks;
  - the chunk method adds about 8% to D2's time per run.
- **Chunk-level evidence by slice:** see the "By slice" tables in `results/*.md`.
  - **Recovery:** D3c's simultaneous cases 75% both found, against 0% for D2; short sequential
    92%; minor 57%.
  - **False associations:**
    - wrong secondaries on 17% of D3c's focused conversations, 17% of the incidental ones, 6% of
      v2's focused ones and 11% of the composite focused ones;
    - a secondary on 33% of absent-only conversations (50% on development).
  - **Reading the dump:** on D3c's own focused and incidental conversations, its wrong
    secondaries are neighbouring subjects rather than noise. A travel conversation that asks
    about cheap flights gains money on held-out; on development, a money conversation about
    investing and budgets gains family in one seed and home in another. The labels count them as
    wrong, and a user might too.
- **Content split:**
  - gains almost only where code is involved: D3a technical 40% both found against 0%;
  - minor and sequential subjects stay at D2's level, as expected of a prose/non-prose split.
- **v2 conversations labelled with two themes:**
  - no method finds both themes in more than 6% of them;
  - why was not investigated; their second labels were assigned for an earlier experiment;
  - they are reported, not part of the criteria.

**Coverage failures** (the same for every method):

| | Development | Held-out |
| --- | --- | --- |
| v2 focused conversations with an uncovered subject | 16% | 23% |
| D3c simultaneous | 28% | 33% |
| D3c minor | 44% | 44% |
| Themes missing in some runs | garden 27 of 27, tech 24 of 27, home 18 of 27 | health 24 of 27, admin 19 of 27, learning 17 of 27 |

The theme cut merges small subjects into a neighbour: garden conversations land in a food theme,
and fitness often in health.
- **Coverage, not assignment:** a missing theme can't be fixed by any association method; it is a
  question for the hierarchy (D2's cut rules), which D3c deliberately left alone.
- **Effect on scores:** it explains D2's 17% "incidental" rate on development. The home
  conversation's subject has no theme there, so its forced primary is food, which happens to be
  its incidental mention. The per-conversation dump in `results/dev.json` shows this.

## What the evidence says

- **A single section can carry a second subject, and its chunks can find it.** Chunk-level
  voting is the only method that recovers subjects inside a section at scale: simultaneous,
  minor and short sequential alike. Whole-section similarity barely helps: even with a wide
  margin (δ = 0.15 on development) it reached 31% recovery while the focused false rate rose to
  11%.
- **The cost is false secondaries.** The same chunk votes that find a second subject also
  find related-but-unwanted ones. A fixed share threshold cannot separate them, so the method
  misses the frozen limits on held-out (focused false 7.3%, precision −4 points).
- **Part-based splits are precise but narrow.**
  - **Prose/non-prose** is the safest gain (best F1 and precision on held-out), but only for
    code-in-domain conversations.
  - **User/assistant** did not generalise.
- **Incidental mentions** were never turned into associations by any method on held-out (0%).
  A one-sentence mention is at most about one chunk, below the chunk method's two-vote minimum.
  On development, chunks associated one passing mention in one seed (22% against D2's 17%).
- **Existing sequential recovery** is untouched or slightly better (D2's segmentation does that
  work).
- **Coverage** limits everything: in 16–23% of focused v2 conversations and up to 44% of some
  D3c slices, the subject has no theme to be associated with.

## Recommendation

- **Keep D2 as the baseline. Don't integrate any association method.**
- **Chunk-level evidence (σ = 0.2) is the experimental candidate** (like D3a's 50/50). It is the
  only approach that recovers subjects inside a section, and it is cheap (about 8% of D2's time).
  Its false secondaries are what stands in the way.
- **If D3c continues,** the next step is the smallest change that targets the false secondaries.
  It has to be evaluated on a new, fresh fixture pool, because the held-out pool is now spent:
  - **corroboration:** keep a chunk-proposed theme only if a second signal agrees, such as the
    content or role split, or a section within δ;
  - **or a share threshold scaled by conversation length.**
- **Coverage is a separate problem,** for the hierarchy's cut rules, not for associations. The
  archive command below shows how much it could matter on a real archive.

## Running it on a real archive (the owner, in a separate terminal)

The setup is the same as for D2 (`docs/spikes/d2-sections/README.md`, "Running it on a real
archive"): a new terminal that never starts Claude Code, the app stopped, and `DATABASE_URL`
exported in that terminal only.

```
fnm exec --using=24 -- npm run -s diagnose:associations > "$PRIVATE_DIR/d3c-report.json"
```

**What it reads:**
- the index and messages as D2 does;
- message text, in memory, to classify chunks for the content method, as D3b does.

The report holds numbers only, with no review option. Without labels it cannot say whether an
added association is right; it shows how much each method would change, and where. **What
matters most:**
- **`singleSectionShare`:** how many conversations are one section. Only associations can give
  those a second theme.
- **`methods.chunks.gainedShare`, `gainedSingleSectionShare` and `addedPerConversation`:** how
  often the candidate would add a secondary. On synthetic data it was 19% of conversations; much
  more on a real archive would mean many false secondaries.
- **`methods.*.topTwoThemesShare` and `receivingThemes`:** whether additions spread over many
  themes or pile onto a few hub themes. Piling up is a warning sign.
- **`methods.*.gainedShareByLength`:** whether additions concentrate in short conversations,
  where chunk votes are fewest.
- **`overlap`:** how much the methods agree on which associations to add. High overlap between
  chunks and content would support a corroboration rule.
- **`d2.unassociatedShare`:** conversations with no theme at all, a coverage signal.

**On a synthetic app-indexed database** (D3b's 609 conversations, indexed with the local model):
- every conversation was one section;
- chunks added a secondary to 19% of conversations, content 13%, section 9% and roles 8%;
- overlap between methods was 0.22–0.60 (section and content highest);
- the run took 1.4 s at a 277 MB peak, with the database hash unchanged.

## Real-archive results (the owner's run, 2026-11-24)

Aggregates only, as reported by the owner from `diagnose:associations`:

| Method | Multi-theme share | Gained associations | Gained, single-section share | Top two receiving themes |
| --- | ---: | ---: | ---: | ---: |
| D2 | 9.7% | – | – | – |
| Section | 28.7% | 23.6% | 19.4% | 26.0% |
| Chunks | 35.5% | 27.1% | 31.2% | 25.5% |
| Roles | 31.6% | 28.7% | 17.5% | 31.9% |
| Content | 33.4% | 29.7% | 23.1% | 25.8% |

- Chunk votes are most active in conversations of 4–30 chunks; the role and content methods
  propose more as conversations get longer.
- Chunk votes overlap little with the other methods (Jaccard 0.23–0.33).
- About 30 s in total, peaking under 1 GB.

Every method adds far more on the real archive than on synthetic data (chunks: 27% of
conversations against 19% on the synthetic database), and none of these numbers says whether an
addition is right.

**Decision (the owner):** the real-archive diagnostics support keeping chunk votes as an
experimental candidate but do not establish semantic accuracy, and no method passed the frozen
synthetic criteria. D3c is closed: D2 stays the baseline and nothing is integrated.

## Limits

- **Small cells:** about 18 conversations per D3c slice per set (six conversations × three
  seeds, with the same text each seed). Differences under about 15 points are noise there.
  - The v2 and composite slices are larger: 480 v2 focused conversations, 54 composite
    sequential ones.
- **One author, English only, templated banks:**
  - six subjects in the banks;
  - the simultaneous cases are hand-written per pair.
- **Labels:**
  - theme labels come from the v2 conversations, so coverage depends on how the v2 halves
    cluster;
  - "wrong" secondaries include plausible neighbours;
  - v2's second labels were assigned for another purpose.
- **Fixed thresholds:** one parameter per method. No combinations were tried, by design: the
  held-out set allowed one comparison.
- **Real archive:** the command reports structure, not correctness.

## Files

- **Methods:** `src/lib/diagnostics/associations.ts` (pure functions and frozen parameters) and
  `associations.test.ts`.
- **Archive command:**
  - `associations-run.ts`, `associations.int.test.ts`;
  - `scripts/associations.ts` (`npm run diagnose:associations`), `tests/associations-cli.int.test.ts`.
- **Spike files** in `docs/spikes/d3c-associations/`:
  - **Fixtures:** `scenarios.mjs`, the deterministic generator, and `fixtures/scenarios.json`,
    its output, committed.
  - **Evaluation:** `associations.mts`, on the shared harness.
  - **Frozen choice:** `frozen.json`, the parameters and criteria.
  - **Results:** `results/dev-grid`, `dev` and `heldout`, each `.md` and `.json`. The `.json`
    files include per-conversation labels for the scenario slices: synthetic ids and labels only.
  - **`reproduce.sh`.**

## Reproduce (synthetic)

```
fnm exec --using=24 -- bash docs/spikes/d3c-associations/reproduce.sh
```

**What it does:**
- regenerates the fixtures and checks them against the committed files;
- embeds with the local model into the gitignored `.cache/spikes/`, reused while up to date;
- reruns the development grid, development and held-out.

A clean run took 74 s and gave results identical to `results/` apart from timings.
