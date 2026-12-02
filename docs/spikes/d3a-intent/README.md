# D3a: role-aware section vectors (2026-11-24)

Status: **read-only experiment.** The model, chunks, D2 sections, tree and cut rules are unchanged,
as are production grouping, schema and UI.

**Question.** D2 describes a section by the plain mean of its chunks, so whoever wrote more
decides. A long assistant answer full of code, logs or boilerplate outweighs a one-line question.
Does weighting the user's and the assistant's text separately group conversations by what the
user was asking about, and find secondary subjects better?

## Method (`src/lib/diagnostics/intent.ts`)

For each D2 section, the two roles are averaged separately and then mixed with a fixed user
weight w:

```
v = normalise(w · û + (1 − w) · â)    û = normalise(Σ user chunks)    â = normalise(Σ other chunks)
```

- **Chunks:** the map's own language-corrected unit vectors.
- **User chunks:** the ones D2 already uses (long, not boilerplate).
- **Assistant chunks:** every other used chunk (assistant, tool, system).
- **Short user follow-ups** ("continue", "yes please") are left out of D2's vector. They count
  only when a section has no other user text.
- **Missing role:** a section with only one role takes that role's average at any w.
- **Grouping:** the vectors are then centred and cut by the same tree and rules as D2.

**Variants:** D2's plain mean, and w = 1, 0.75, 0.5, 0.25 and 0 (user/assistant 100/0 … 0/100).
The conversation-level map is a reference.

## Benchmark (`scenarios.mjs`, `intent.mts`)

Two disjoint sets, each with its own seeds: **development** (seeds 1–3) and **held-out** (seeds
11–13).
- **v2 conversations:** the labelled v2 set, split in half by a hash of the id.
- **D2's composites** built from each half: mixed, gradual, focused, related, and digression.
  Digression is a focused conversation with 1–3 conversations from another theme inside it; that
  other theme counts as a real secondary subject.
- **Five new scenarios**, six subjects each (garden, food, fitness, money, travel, home), written
  from separate dev and held-out text pools:

| Scenario | What it tests |
| --- | --- |
| technical | the user asks about the subject; the assistant answers with code, and the user pastes logs or a traceback (shared technical vocabulary) |
| verbose | long answers padded with generic, subject-free boilerplate (disproportionate assistant length) |
| followup | one real question, then "continue", "and the second one?" (short contextual follow-ups) |
| multilingual | Norwegian or Russian questions answered in English |
| aside | a focused conversation with trivial chit-chat asides (no second subject) |

**Benchmark design:**
- **One scenario per run.** Each scenario is added to the archive in its own run, one
  conversation per subject. When all were added together, a subject's scenario conversations
  (which share hand-written answers) clustered with each other and the per-scenario results
  were meaningless. I found this in the first combined run and changed the design for both sets
  alike; no parameter was tuned.
- **The rules were fixed before any run** (D2's defaults, the five weights, the fallback rules).
- **Each benchmark half** holds 270 conversations and about 350 sections, plus 6 scenario
  conversations per run.

## Results (`results/intent.md`, `results/intent.json`)

Theme level; a theme's label is the majority label of the v2 conversations in it. The table
shows dev / held-out, each the mean of three seeds:

| Method | B³ F | Primary correct | Scenario primary | Secondary P | Secondary R | Technical false | Fragmentation | Cohesion | Negative margins | ARI with D2 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| map (conversation) | 0.59 / 0.56 | 66 / 61% | 40 / 49% | – | 0 / 0% | 100 / 100% | 0 / 0% | 0.23 / 0.22 | 11 / 12% | – |
| **D2 (plain mean)** | 0.64 / 0.63 | 64 / 65% | 31 / 50% | 58 / 56% | 31 / 38% | 100 / 100% | 3 / 3% | 0.28 / 0.30 | 9 / 9% | 1 |
| user 100 / 0 | 0.65 / 0.57 | 69 / 62% | 48 / 33% | 72 / 57% | 46 / 37% | 67 / 100% | 3 / 4% | 0.22 / 0.22 | 13 / 16% | 0.54 / 0.61 |
| 75 / 25 | 0.64 / 0.61 | 67 / 62% | 48 / 56% | 71 / 56% | 42 / 36% | 67 / 100% | 1 / 3% | 0.25 / 0.25 | 11 / 12% | 0.73 / 0.77 |
| **50 / 50** | **0.66 / 0.63** | 68 / 65% | 44 / **64%** | 69 / **59%** | 39 / 38% | 100 / 100% | 1 / 3% | 0.30 / 0.29 | 8 / 10% | 0.82 / 0.90 |
| 25 / 75 | 0.64 / 0.62 | 64 / 63% | 36 / 48% | 54 / 53% | 29 / 32% | 100 / 100% | 1 / 3% | 0.29 / 0.30 | 10 / 9% | 0.93 / 0.90 |
| 0 / 100 | 0.61 / 0.62 | 60 / 63% | 32 / 47% | 55 / 53% | 26 / 34% | 100 / 100% | 1 / 5% | 0.26 / 0.29 | 13 / 9% | 0.89 / 0.86 |

Column meanings:
- **Scenario primary:** how often a scenario conversation's main theme is its subject.
- **Secondary P:** secondary themes that are true subjects.
- **Secondary R:** true secondary subjects found, in mixed, gradual and digression conversations.
- **Technical false:** technical-scenario conversations placed in a code theme.
- **Fragmentation:** long single-subject conversations split over more than one theme.
- **Cohesion and margins** are measured in each variant's own space, so they compare only
  loosely across variants.

**By scenario** (main theme correct, dev / held-out):

| Scenario | D2 | 100 / 0 | 75 / 25 | 50 / 50 |
| --- | --- | --- | --- | --- |
| verbose | 6 / 0% | 78 / 61% | 61 / 72% | 44 / **78%** |
| followup | 50 / 83% | 72 / **44%** | 61 / 67% | 61 / 78% |
| multilingual | 50 / 83% | 72 / 56% | 67 / 78% | 56 / 83% |
| aside | 50 / 83% | **11 / 6%** | 44 / 61% | 61 / 83% |
| technical | 0 / 0% | 6 / 0% | 6 / 0% | 0 / 0% |

**Cost:**
- **Aggregation** adds almost nothing: one pass over the chunks per section; each weight is a mix
  of two vectors.
- **The tree** is the cost, once per variant: 100–190 ms for about 350 sections.
- **The full synthetic run** peaked at 435 MB RSS.
- **End to end:** an app-indexed temporary database (503 conversations, 601 sections), grouped
  six ways in 3.3 s at a 274 MB peak.

## What the evidence says

1. **Verbose assistants are D2's clearest failure, and role weighting fixes it.** With
   boilerplate-padded answers, D2 put the conversation in the right theme 0–6% of the time.
   Every user-weighted variant did far better, 50/50 best on held-out (78%).
2. **Weighting the user heavily backfires** when the user's own text is uninformative or off
   subject:
   - with chit-chat asides, 100/0 finds the subject 6–11% of the time;
   - on held-out short follow-ups it drops to 44%;
   - its held-out B³ F falls to 0.57.

   Its strong development numbers for secondary subjects (P 72%, R 46%) don't hold on held-out
   (57%, 37%).
3. **50/50 is the only weighting that is never clearly worse than D2 on held-out:**
   - B³ F 0.63 as D2's;
   - scenario primary 64% against 50%;
   - secondary precision 59% against 56%;
   - asides, follow-ups and multilingual at D2's level;
   - cohesion and margins at D2's level;
   - 0.82–0.90 agreement with D2, so it changes the grouping modestly.

   On development it is best on B³ F (0.66) and secondary precision rises 58 → 69%.
4. **Shared technical content is not solved by any weighting.** In the technical scenario the
   user's own pasted logs carry the code vocabulary, so every variant puts these conversations
   with code. Only the user-heavy weights, on development, escape a third of the time. That needs
   a different treatment, such as weighting code and log chunks down, not a role weight.
5. **Fragmentation stays low (1–5%) everywhere.** Weighting doesn't split focused conversations.

**Recommendation:**
- Take **50/50** forward as the candidate. D2's plain mean stays the baseline.
- Don't adopt 100/0 or 75/25: their development gains don't survive held-out, and they fail on
  asides and follow-ups.
- Treat code and log content as a separate experiment (D3b).
- These differences rest on small samples: each scenario cell is 6 conversations × 3 seeds, with
  2–3 distinct conversations per subject, so steps of about 6–17 points are noise. Confirm on
  the real archive (below) before changing anything.

## Real-archive results (the owner's run, 2026-11-24)

The owner ran the command below on their archive and reported these aggregates. They are numbers
only; nothing from the archive was read during development.

- **Size:** several hundred conversations, about three sections per conversation on average.
- **Median assistant chunk share:** 91.6%. D2's plain mean is mostly the assistant's text.

| Variant | Cohesion | Negative margins | Multi-theme share | Largest two themes |
| --- | --- | --- | --- | --- |
| **D2** | 0.2964 | 15.4% | 9.7% | 29.0% |
| user 100 / 0 | 0.1436 | 30.5% | 13.3% | 41.8% |
| 75 / 25 | 0.1668 | 21.8% | 11.1% | 35.1% |
| **50 / 50** | 0.2471 | 17.2% | 8.8% | 29.4% |
| 25 / 75 | 0.2693 | 14.5% | 9.1% | 31.2% |
| 0 / 100 | 0.2733 | 16.1% | 9.2% | 30.3% |

- **50/50 against D2:** agreement 0.7086. The run took about 40 s, peaking under 1 GB.
- **User-heavy weights** (100/0, 75/25) halve cohesion, double negative margins and make the two
  largest themes grow. This matches their synthetic failures on asides and follow-ups.
- **50/50** is close to D2 on structure but slightly worse: cohesion 0.25 against 0.30, negative
  margins 17% against 15%. It changes the grouping enough (agreement 0.71) that this is not a
  neutral swap.

**Conclusion (the owner's decision):**
- Role weighting made grouping more robust to verbose assistant answers on synthetic data, but the
  real archive does not show that it is better overall.
- D2 stays the baseline and 50/50 an experimental candidate. Role weighting is not integrated into
  production.
- Shared technical content went on to D3b (`../d3b-content/`).

## Running it on a real archive (the owner, in a separate terminal)

The setup is the same as for D2 (`docs/spikes/d2-sections/README.md`, "Running it on a real
archive"): a new terminal that never starts Claude Code, the app stopped, and `DATABASE_URL`
exported in that terminal only.

```
fnm exec --using=24 -- npm run -s diagnose:intent > "$PRIVATE_DIR/d3a-report.json"
```

The report holds numbers only, with no review option. What matters most:
- **`roles.assistantChunkShare`:** how much of each conversation the assistant wrote. The higher
  it is, the more D2's plain mean is about the answers.
- **`variants.u50.agreementWithD2`:** how much 50/50 changes the grouping. Near 1 means little
  difference on your archive; below about 0.7 is worth a look in the app.
- **`variants.*.multiThemeShareByLength`** (101–300, 301+): whether role weighting changes how
  many long conversations get secondary themes.
- **`variants.*.cohesion` and `negativeMarginShare`,** u50 against d2: a large drop in cohesion,
  or a rise in negative margins, would argue against it.
- **`roles.sectionsWithContextOnly` and `sectionsWithoutUser`:** how often the follow-up and
  missing-role fallbacks apply.

## Limits

- **Synthetic data, one author:** templated scenarios, six subjects, and small cells (see above).
- **Labels:** theme labels come from the v2 conversations, so results are bounded by D2's theme
  quality.
- **The technical scenario** includes pasted logs in user turns on purpose. A scenario with code
  only in answers would favour user weighting more.
- **Fixed weights:** no per-conversation or learned weighting was tried. The short-chunk
  threshold (8 tokens) and D2's segmentation are as they were.
- **Real archive:** the command reports structure, not correctness. Whether 50/50 groups your
  conversations better needs your judgement in the app.

## Reproduce (synthetic)

```
fnm exec --using=24 -- bash docs/spikes/d3b-content/reproduce.sh
```

**What it does:**
- regenerates the scenarios;
- embeds them and the v2 set with the local model into the gitignored `.cache/spikes/`;
- reruns this experiment and D3b.

The benchmark code is in `harness.mts`, shared with D3b; `intent.mts` holds only D3a's variants.
Moving it there reproduced `results/intent.md` exactly, apart from timings.
