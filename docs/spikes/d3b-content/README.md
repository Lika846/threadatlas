# D3b: content-aware section vectors (2026-11-24)

Status: **closed** (the owner's decision after the real-archive run below). A read-only
experiment: the model, chunks, D2 sections, tree and cut rules are unchanged, as are production
grouping, schema and UI. The open problem moved to D3c (`../d3c-associations/`).

**Question.** In D3a's shared-technical-content scenario, every role weighting put non-programming
conversations that contain code and pasted logs into a code theme. Can weighting a section's
chunks by content type (prose against code, commands, terminal output and logs) fix that, without
harming conversations where the code *is* the subject?

**Answer: no.** It did no harm, but its one gain (on development) did not survive held-out or the
fresh final cases. Upper bounds with perfect labels and unmixed chunks show why: what remains after
removing the code is still technical prose, and these short conversations get a single theme. Keep
D2; don't integrate content weighting.

## 1. Can the existing chunks be classified?

**What the chunker does** (`src/lib/semantic/chunker.ts`, `sentence-pack-v1`):
- splits a message at line breaks and sentence ends;
- packs consecutive units into chunks of at most 64 tokens, overlapping by one unit;
- knows nothing of Markdown fences or content types.

**What follows:**
- **Mixed chunks.** A chunk at a prose/code boundary holds both, for example a "Here is the
  script:" lead-in with the first lines of the code.
- **No context inside blocks.** A chunk from the middle of a code block has no fence in it, so its
  own text cannot say it is code.
- **Whole code lines.** A code line without punctuation is one unit, so code chunks hold whole
  lines.

**What a diagnostic can use:** each chunk's offsets into `Message.contentText`, the message's role,
and its stored content type (`code`, `execution_output`). Classification can therefore work on the
whole message, line by line, and be projected onto the existing chunks as character shares. A
mixed chunk gets a fractional prose share; no re-chunking is needed for that.

## 2. Classification (`src/lib/diagnostics/content.ts`, `classify.mts`)

**The five types:**
- **code:** fenced blocks in a programming language, stored code messages, and unfenced lines
  with strong code signals;
- **command:** shell blocks, prompt lines (`$ ls`), and unfenced lines that start with a known
  command and look like one;
- **output:** non-prompt lines of a shell block with prompts, `text` or untagged blocks, stored
  execution output, and unfenced lines right after a command;
- **log:** timestamped or levelled lines, tracebacks, stack frames and error lines;
- **prose:** everything else, including lists, tables and headings.

**Evaluation:**
- It is compared with the same rules applied to the chunk's own text alone.
- The fixtures (`scenarios.mjs`) label every line.
- The rules were written before the fixtures, and were not changed after the first development
  run.

| Set | Classifier | Chunks | Prose/non-prose correct | Prose-share error | Non-prose found | Prose kept |
| --- | --- | --- | --- | --- | --- | --- |
| dev | chunk text only | 120 | 74% | 0.21 | 70% | 85% |
| dev | **message context** | 120 | 91% | 0.07 | 84% | 100% |
| held-out | chunk text only | 111 | 69% | 0.28 | 56% | 82% |
| held-out | **message context** | 111 | 88% | 0.10 | 76% | 100% |
| final | chunk text only | 198 | 72% | 0.26 | 65% | 84% |
| final | **message context** | 198 | 88% | 0.10 | 79% | 100% |

**Message context is necessary.** From its own text alone, a chunk's prose share is off by 0.21–0.28
on average, against 0.07–0.10 with the message.

**By content type** (characters, message context, all sets; `results/classify.md` has the
confusion matrices):
- **Fenced content is reliable.** Code and command blocks are 100% right in every set, and prose
  is never taken for non-prose, including the structured hard negatives (recipes, budgets,
  schedules, tables).
- **Unfenced pasted content is not.** Logs were found 58% of the time on development but 8% and
  15% on held-out and final, because each set's log formats differ (Rust and Go errors,
  `program: message` errors, browser warnings). Terminal output pasted without its command was
  found 13–47% of the time. Pasting this way is common for users, so this is the weak point.

**Mixed chunks** (true labels):
- In these technical fixtures, 17–30% of chunks mix two or more types (at least 20% each), and
  17–19% mix prose with non-prose.
- Structure-aware chunking (a new chunk wherever prose and non-prose meet) removes prose/non-prose
  mixing entirely, at 18–25% more chunks.

**Verdict:** reliable enough for fenced content to test weighting with the existing chunks. Unfenced
logs and output are mostly missed. Step 4 measures whether better classification or unmixed
chunks would change the result.

## 3. Content-weighted section vectors (`content.ts`, `content.mts`)

Each D2 section is described by a weighted mean of its chunks. The weight depends on each chunk's
prose share s, from the message-context classifier, never from the labels:

| Variant | Weight | Safeguard |
| --- | --- | --- |
| `prose` | s | less than one chunk's worth of prose: D2's plain mean |
| `down25` | s + 0.25 · (1 − s) | none needed |
| `guarded` | as `prose` | D2's plain mean when the section's prose and non-prose parts agree (cosine ≥ τ): code about what the prose is about is knowledge, not noise |

**Everything else is unchanged** (D2's segmentation, tree, cut rules and benchmark), so content
weighting is the only variable.

**Benchmark:** D3a's harness (`../d3a-intent/harness.mts`, shared and verified to reproduce D3a
exactly), with D3b's scenarios added one per run:

| Scenario | Label | What it tests |
| --- | --- | --- |
| technical (D3a) | subject | code answers and pasted logs about a non-programming subject |
| commands | subject | the same shell commands for every subject; pasted terminal output |
| code-centric | code | programming questions where the code is the subject (the safeguard case) |
| structured | subject | prose that looks like lists, quantities and tables (must stay prose) |
| v2 code | code / tech | the labelled v2 programming conversations (safeguard) |
| verbose, follow-up, multilingual, aside (D3a) | subject | no harm elsewhere |

**Three sets, kept apart:**
- **Development:** v2 development half; seeds 1–3; used to choose τ.
- **Held-out:** v2 held-out half; seeds 11–13.
- **Final:** fresh technical, commands, code-centric and structured cases from a third text pool,
  on the held-out background; seeds 21–23. Run once, after τ was frozen.

**Choosing τ (development only).** The objective, fixed before the run, was the mean main-theme
correctness over technical, commands, code-centric and v2 code, with ties going to the smaller τ.
Over the grid 0.1–0.7, τ = 0.7 scored best (49.5%), so the guard rarely fires and `guarded` behaves
almost like `prose`.

**Results:**
- Main theme correct, with *false* = put in a code or tech theme.
- *Other D3a* = mean over verbose, follow-up, multilingual and aside.
- B³ F, cohesion, negative margins and agreement come from the background archive.
- Means of three runs.

| Set | Method | B³ F | Technical (false) | Commands (false) | Code-centric | v2 code | Structured | Other D3a | Cohesion | Negative margins | ARI with D2 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| dev | D2 | 0.64 | 0% (100%) | 0% (100%) | 100% | 76% | 50% | 39% | 0.28 | 9% | 1 |
| dev | prose | 0.65 | **22% (11%)** | 0% (100%) | 100% | 80% | 50% | 44% | 0.30 | 9% | 0.85 |
| dev | down25 | 0.65 | 0% (100%) | 0% (100%) | 100% | 77% | 50% | 43% | 0.30 | 9% | 0.89 |
| dev | guarded | 0.64 | 22% (11%) | 0% (100%) | 100% | 76% | 50% | 44% | 0.29 | 10% | 0.86 |
| held-out | D2 | 0.63 | 0% (100%) | 0% (100%) | 100% | 76% | 83% | 63% | 0.30 | 9% | 1 |
| held-out | prose | 0.62 | 0% (100%) | 0% (100%) | 100% | 74% | 83% | 63% | 0.29 | 10% | 0.92 |
| held-out | down25 | 0.62 | 0% (100%) | 0% (100%) | 100% | 74% | 83% | 63% | 0.30 | 11% | 0.92 |
| held-out | guarded | 0.61 | 0% (100%) | 0% (100%) | 100% | 73% | 83% | 63% | 0.29 | 10% | 0.92 |
| final | D2 | 0.61 | 0% (100%) | 0% (100%) | 100% | 75% | 67% | – | 0.29 | 10% | 1 |
| final | prose | 0.63 | 0% (100%) | 0% (100%) | 100% | 75% | 67% | – | 0.30 | 9% | 0.90 |
| final | down25 | 0.64 | 0% (100%) | 0% (100%) | 100% | 78% | 67% | – | 0.30 | 9% | 0.92 |
| final | guarded | 0.63 | 0% (100%) | 0% (100%) | 100% | 74% | 67% | – | 0.30 | 9% | 0.90 |

**Other measures:**
- Secondary-subject precision and recall stay within 6 points of D2 in every set (`results/`).
- Fragmentation stays at 0–2%.
- About 20–25% of sections hold more than 5% non-prose.
- No section needed the too-little-prose fallback.

## 4. Upper bounds: perfect labels, unmixed chunks

These are diagnostic bounds that explain the result; they are not candidate methods (`--truth`,
`embed-aware.mts`). For D3b's scenarios, the prose shares come from the true line labels, and then
also from chunks re-embedded with structure-aware boundaries.

| Scenario (set) | Classifier, production chunks | True labels, production chunks | True labels, structure-aware chunks |
| --- | --- | --- | --- |
| commands (dev, held-out, final), `prose` | 0% (100%) | 0% (100%) | 0% (100%) |
| technical (final), `prose` | 0% (100%) | 0% (100%) | 0% (67%) |
| code-centric, all sets, all variants | 100% | 100% | 100% |

**Neither classification nor mixed chunks is the bottleneck.** With every code, command, output and
log line removed perfectly, and no chunk mixing them with prose, the subject is still not found.

**What remains is technical prose.** For example: "Here is a short awk script that does it", "Run
it with …", "That error means some rows hold text instead of a number". The embedding puts it with
the programming conversations, which form a large, tight theme in the v2 set.

**One section, one theme.** These conversations are short (4–6 messages, one D2 section), so they
get exactly one theme. They are genuinely about two things (a subject, and the technique used for
it), and the representation lets them have one.

## What the evidence says

1. **Content weighting is not the lever for shared technical content.**
   - Its only gain was on development: with prose only, the technical scenario's false code
     association fell from 100% to 11%.
   - That gain disappeared on held-out and on the fresh final cases.
   - No variant moved the commands scenario in any set.
2. **It does no harm either:**
   - code-centric conversations 100% in every set and variant;
   - v2 programming conversations within ±5 points of D2;
   - structured prose unchanged;
   - cohesion and margins at D2's level;
   - agreement with D2 0.85–0.92.
3. **The safeguard isn't needed.** Code-centric conversations survive prose weighting because their
   prose is about code too. The prose/non-prose cosine overlaps between code-centric (0.62–0.78)
   and technical or commands (0.39–0.69) sections, so a cosine guard cannot tell them apart anyway.
4. **Classification is good for fenced content and weak for unfenced pasted logs and output.** By
   the upper bound, a better log detector would not change the grouping.
5. **Structure-aware chunking** removes mixed chunks at 18–25% more chunks, but changed nothing in
   the upper bound. It is not worth re-embedding an archive for grouping (its effect on search
   excerpts is untested).

## Recommendation

- **Keep D2 as the baseline.** Don't integrate content weighting. U50 (D3a) stays the experimental
  candidate it was.
- **Stop pursuing content-type weighting for grouping.**
- **The open problem is representational, not a weighting:**
  - a conversation that is "about X, done with technique Y" needs two associations;
  - a short conversation currently has one section and so one theme;
  - a next experiment could let a section's parts (for example its prose and non-prose halves, or
    groups of chunks) each propose a theme, and keep a secondary association where it fits.
  - This is a proposal only; nothing was implemented.
- **The archive command below** shows how much non-prose your archive has, which bounds how much
  any content treatment could matter.

## Real-archive results (the owner's run, 2026-11-24)

The owner ran the command below on their archive and reported these aggregates. They are numbers
only; nothing from the archive was read during development.

| Variant | Cohesion | Negative margins | Multi-theme share | Largest two themes |
| --- | --- | --- | --- | --- |
| **D2** | 0.2964 | 15.4% | 9.7% | 29.0% |
| prose only | 0.2583 | 13.4% | 9.1% | 36.9% |
| non-prose at 25% | 0.2720 | 14.4% | 9.2% | 29.7% |
| guarded (τ 0.7) | 0.2774 | 13.1% | 9.8% | 28.5% |

- **Content:** 15.7% of chunk characters are not prose; 30.7% of conversations contain some
  non-prose and 1.9% are mostly non-prose; 6.4% of chunks are mixed.
- **Guarded against D2:** agreement 0.84. The run took about 40 s, peaking under 1 GB.
- **Reading:** guarded has slightly fewer negative margins than D2 at nearly the same cohesion,
  but changes the grouping in places (agreement 0.84) without synthetic evidence that the change
  is an improvement. Prose only lowers cohesion and makes the two largest themes grow.

**Conclusion (the owner's decision):** the guarded variant has promising internal diagnostics, but
neither synthetic nor real-archive evidence shows enough semantic improvement to adopt it. D2
stays the baseline and D3b is closed.

### Why D3b counts about 3% more chunks than D2

The two reports count different things; no chunk is lost or duplicated.

- **D3b's `content.chunks`** counts every chunk of every message on the visible path, because it
  classifies all of them (`content-run.ts`).
- **D2's `chunks`** counts only the chunks its vectors use (`sectionsOf` in `sections-run.ts`,
  following `chunkSelection` in `conversation-vectors.ts`, the rule the map uses). Left out are:
  - chunks under 8 model tokens (`MIN_SEARCH_TOKENS`, for example "ok" or "yes"), when the
    conversation has longer ones;
  - chunks whose text appears in 10 or more conversations (`REPEATED_IN`, boilerplate).
- **On the real archive** that is 2.7% of chunks left out.
- **Confirmed on synthetic data:** `content.int.test.ts` builds a database where two short replies
  and ten copies of one sentence are left out, and the two reports differ by exactly 12.
- **What uses which:** the content statistics (`chunkTypes`, `mixedChunkShare`,
  `chunkOnlyDisagreement`, `nonProseCharacterShare`) cover all chunks; the sections, variants and
  `conversationsWithNonProse` cover only the used ones, as D2 does.

## Running it on a real archive (the owner, in a separate terminal)

The setup is the same as for D2 (`docs/spikes/d2-sections/README.md`, "Running it on a real
archive"): a new terminal that never starts Claude Code, the app stopped, and `DATABASE_URL`
exported in that terminal only.

```
fnm exec --using=24 -- npm run -s diagnose:content > "$PRIVATE_DIR/d3b-report.json"
```

**What it reads:** message text, in memory, to classify each chunk. Only per-chunk shares are
kept, and the report holds numbers only, with no review option.

**What matters most:**
- **`content.chunkTypes`, `userChunkTypes`, `otherChunkTypes`, `nonProseCharacterShare`:** how
  much of the archive is code, commands, output and logs, and who writes it. With only a few
  percent, no content treatment can change much.
- **`content.mixedChunkShare` and `proseMixedChunkShare`:** how often existing chunks mix types,
  which is the structure-aware chunking question.
- **`content.chunkOnlyDisagreement`:** how often a chunk's own text gives a different type than its
  message; this is how much fence context matters.
- **`content.conversationsWithNonProse` and `conversationsMostlyNonProse`.**
- **`variants.prose` against `variants.d2`:**
  - `agreementWithD2`, `cohesion` and `negativeMarginShare`;
  - `technicalThemes` and `nonProseInTechnicalThemes`: whether code-heavy sections gather in a few
    themes under D2, and spread out under prose weighting.

**On a synthetic app-indexed database** (609 conversations, 3,802 chunks):
- 14.6% of chunks were non-prose, and 7.5% mixed;
- D2 put 92% of the non-prose into one technical theme, and prose weighting 53%;
- agreement with D2 was 0.68;
- the whole run took 2.0 s at 285 MB, with the database hash unchanged.

## Limits

- **Synthetic, one author.** The fixtures are templated, in English only, with six subjects. Each
  scenario cell is 6 conversations × 3 seeds (code-centric: 2 per run, 6 in total), so steps of
  about 6–17 points are noise.
- **Order of writing.** The classifier rules were written before any fixture and not changed after
  the first development run. All three fixture pools were written before any run.
- **Labelling conventions:**
  - fence lines take their block's type;
  - shell-language blocks are commands;
  - source lines quoted inside a traceback are log.
- **Strict truth.** A conversation about a subject done with a technique is labelled with the
  subject only; "subject first, code second" would arguably be the ideal answer.
- **Real archive:** the command reports structure, not classification accuracy, which would need
  labelled real text.

## Files

- `src/lib/diagnostics/content.ts`: classifier, composition and weighting.
- `src/lib/diagnostics/content-run.ts` and `scripts/content.ts`: `npm run diagnose:content`.
- `scenarios.mjs` → `fixtures/scenarios.json`: the labelled fixtures (committed, deterministic).
- `classify.mts`: step 2.
- `content.mts`: steps 3 and 4.
- `embed-aware.mts`: structure-aware chunks.
- `../d3a-intent/harness.mts`: the shared benchmark.
- `results/`: the result tables.

## Reproduce (synthetic)

```
fnm exec --using=24 -- bash docs/spikes/d3b-content/reproduce.sh
```

**What it does:**
- regenerates every text fixture, and checks D3b's against the committed file;
- embeds with the local model into the gitignored `.cache/spikes/` (reused while up to date);
- reruns D3a and every D3b table.

It does not depend on any temporary or scratch folder.
