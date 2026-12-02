# D1: grouping comparison, by length (2026-11-23)

Status: **read-only comparison; the production grouping is unchanged.**

**Question.** On a real archive, D0 showed 13 themes at t = 0.92. Two themes held 47% of the
conversations, and none were left outside themes. Do more themes, or a rule that checks how well
each member fits its theme, give more coherent themes? And do they stop unrelated conversations
being forced into the largest ones?

**Tool.** `npm run diagnose:grouping` (`scripts/compare-grouping.ts`, `src/lib/diagnostics/grouping.ts`):
- the map's own vectors and tree, cut four ways;
- read-only, numbers only (strict schema, as D0);
- no network, no file written.

## Variants

All four cut the same average-linkage tree, at or below the current cut. Their themes are pieces
of the current themes, and the topic cut is the same in all of them.

| Variant | Theme cut |
| --- | --- |
| `current` | The production rule: the finest t in [max(topic cut, 0.8), 1.2] leaving at most 15 groups of two or more. |
| `max20`, `max30` | The same rule with at most 20 or 30 groups. |
| `coherent` | Two changes together. First, only groups of at least max(3, ⌈1.5% of n⌉) count towards the 15; smaller groups stay outside themes ("small"). Second, members with a negative margin leave their theme ("unsorted"). One pass, and the tree is unchanged. |

## Measures

Similarity is the dot product of the centred unit vectors the tree is built from.
- **Coverage:** in topics / loose / small groups / alone / unsorted, as shares of the indexed
  conversations. They add up to 1.
- **Theme sizes:** shares of the archive, largest first, and the share of the largest two.
- **Within-theme similarity:** the mean over a theme's pairs. It is given per theme and
  size-weighted. Compare it with `similarity.allPairsMean`, which any random group scores on
  average, whatever its size.
- **Margin:** for each themed member, its average similarity to the rest of its theme minus its
  highest average similarity to another theme. A negative margin means the member is closer, on
  average, to another theme. The output gives the share of negative margins (overall and per
  theme) and their quantiles.
- **Weak fit:** a member's average similarity to its theme is below the 90th percentile of
  random pairs. That percentile is D0's `similarity.randomPairs.p90`, computed from the same
  sample.
- **The two largest current themes** (`largestThemes`), per variant:
  - the pieces they split into (`pieceShares`, as shares of the theme);
  - the share left outside themes;
  - within-theme similarity and negative margins of what stays in themes;
  - `forced`: where the current theme's negative-margin members go. They can end up outside
    themes, in a theme where they fit, or still in a theme with a negative margin.

These thresholds are exploratory, not acceptance gates.

## Synthetic results (`synthetic.mts`, `results/synthetic.md`)

The labelled synthetic sets use the same production vectors as spike v3. B³ is scored against
the theme labels; a conversation outside themes counts as alone. *Misplaced* means a themed
conversation without its theme's majority label.

**Test set (v2, 453 conversations):**

| Variant | t | Themes | Largest two | Outside themes | Within | Negative margin | Weak fit | B³ F | Catch-alls | Misplaced |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| current | 0.94 | 15 | 34% | 0% | 0.17 | 16% | 38% | 0.53 | 5 | 42% |
| max20 | 0.91 | 20 | 32% | 0% | 0.19 | 19% | 27% | 0.57 | 4 | 37% |
| max30 | 0.89 | 26 | 31% | 0% | 0.21 | 18% | 16% | 0.58 | 6 | 33% |
| coherent | 0.91 | 14 | 28% | 18% | 0.21 | 2% | 12% | **0.61** | **2** | **29%** |

- **More themes helped only a little.** At 20 or 30 themes, B³ F and within-theme similarity rise
  slightly. The largest theme stays almost whole (89% and 87% of it in one piece). The share of
  negative margins doesn't fall (16% → 18–19%).
- **A negative margin is a good sign of a misplaced member.** In the current variant, 81% of
  negative-margin members are misplaced, against 35% of the rest. On the small dev set the
  figures are 64% and 43%.
- **The coherent variant:**
  - fewest misplaced members and catch-alls, and the best B³ F;
  - 2% negative margins remain after its single pass;
  - **cost:** 18% of conversations end up outside themes (14% unsorted and 4% in small groups),
    against none today. That is the main trade-off to judge on the real archive.
- **Dev set (94):**
  - the variants differ less;
  - `max20` scores best (0.52), against 0.49 for both `current` and `coherent`;
  - `coherent` keeps the current cut, because at this size its minimum group is 3.

**End-to-end check:** the CLI on a temporary database from the synthetic 453 export gives the
same numbers as the spike script (real model and indexer, 0.4 s, peak RSS 199 MB).

## Running it on a real archive

Use the same terminal setup as for D2 (`docs/spikes/d2-sections/README.md`): the app stopped,
`PRIVATE_DIR` set to your private data folder outside the repository, and `DATABASE_URL`
exported to the archive's database there.

```
export DATABASE_URL="file:$PRIVATE_DIR/threadatlas.db"
fnm exec --using=24 -- npm run -s diagnose:grouping > "$PRIVATE_DIR/d1-report.json"
```

Write reports next to the private database, not into the repository; `.gitignore` also ignores
`d*-report*.json` as a backstop.

The output has no text, titles, ids or paths, but review it before sharing.
- On the real archive (several hundred conversations), the coherent variant's smallest counted
  theme held under 2% of conversations.
- The output names no themes, so comparing it with what the map shows needs a local look:
  themes are numbered largest first, as in the map.

## D1b: conversation length and the single vector (`representation.ts`, `length.mts`, `results/length.md`)

**Question.** Many real conversations are long and move between subjects, while the map places
each one by a single vector, the mean of its chunks. Does that misplace long, mixed
conversations? Does it make themes broader?

Nothing here segments conversations or gives them more than one place. The windows exist only
inside the measurement.

**What the tool adds** (same command, same strict numbers-only output):
- **`lengths`**: strata by the number of chunks that make the vector: 1–3, 4–10, 11–30,
  31–100, 101–300, 301+. Per stratum it reports:
  - share in the two largest themes, outside themes, negative margins and similarity to the own
    theme, per variant;
  - *resultant*: the length of the mean of the corrected unit chunks. It is lower when the
    chunks spread, but it also falls with length by chance;
  - *distinctiveness*: the distance from the archive's average before normalising;
  - nearest-neighbour similarity;
  - the window probe.
- **Window probe:** chunks in reading order (the visible path, then offsets) are cut into
  contiguous windows of 5–9 chunks, 2 to 64 per conversation. Each window is placed against the
  current themes by the same average similarity as the margin, without the conversation itself.
  - *Cohesion* is the mean similarity between a conversation's own windows. *Low cohesion*
    means below 0.15, exploratory: halfway between the synthetic medians of mixed (0.05) and
    focused (0.30) composites.
  - *Mostly elsewhere*: fewer than half of the windows prefer the assigned theme.
  - *Orphaned*: no window prefers it.
- **`singleVector`:**
  - counts of the flagged conversations;
  - how often the flagged conversations sit in the two largest themes;
  - their negative-margin rate;
  - `withoutLowCohesion`: the tree rebuilt without the low-cohesion conversations, against the
    same number removed at random within the same length strata (3 repeats). This tests whether
    the flagged conversations make themes broader by pulling separate subjects together.

**Synthetic method.** The labelled set is short (median 4 chunks, at most 18), so long
conversations are built from it:
- *mixed* composites join 2, 4 or 8 conversations from different themes;
- *focused* composites join the same number from one theme, as a control: as long, but on one
  subject.

The chunks keep their real vectors and their order. Two scenarios, with 3 seeds each:
- **A:** composites are added and their parts stay in the archive;
- **B:** the parts live only inside the composites.

A dose series replaces up to 22% of the archive with composites.

**Synthetic findings:**

| | Mixed composites | Focused composites | Single conversations |
| --- | --- | --- | --- |
| Negative margin (current) | 28–31% | 3–8% | 15–16% |
| Outside themes (coherent variant) | 35–39% | 3–10% | 16–26% |
| Low window cohesion | 87–94% | 6–11% | (too short to probe) |
| Mostly elsewhere | 66–70% | 4–13% | |
| Represented: share of parts whose label is the theme's label | 16–20% (one theme can show at most 29%) | 46–65% | 57–61% |
| Lands in the theme of one of its parts | 71–74% | 63–65% | 57–61% |
| Orphaned (no window prefers its theme) | 7–13% | 0–8% | |

- **Misplacement:** a single vector rarely puts a mixed conversation somewhere unrelated. It
  lands in the theme of one of its parts (71–74%), and the rest of its content is missing from
  the map.
  - It fits that theme poorly: its negative-margin rate is twice that of single conversations.
  - The coherent variant moves about a third of mixed conversations outside themes.
  - **Long, focused conversations are not a problem:** they fit better than short ones.
- **Broader themes:** a small effect, which grows with the share of mixed conversations.
  - With 24 mixed composites added (5%), the two largest themes grow from 34% to 37% of the
    archive.
  - The B³ F of the single conversations falls slightly (current 0.53 → 0.52, coherent
    0.61 → 0.58). Focused composites change neither.
  - When 22% of the archive is mixed, within-theme similarity falls to 0.15, against 0.20 with
    focused composites.
  - Removing the low-cohesion conversations moved the theme count and the share of the two
    largest themes by about one theme or two percentage points from the length-matched control,
    in either direction.
- **Signals:** separating mixed from focused composites:
  - window cohesion: AUC 0.96;
  - margin: 0.91;
  - resultant: 0.73, weaker because it also falls with length.

  The first multi-theme flag (two themes with a quarter of the windows each) missed the most
  mixed conversations. In the end-to-end check it flagged 8% of mixed conversations and 28% of
  focused ones, so it was replaced by *mostly elsewhere*.

**End-to-end check:** an export with 25 mixed and 25 focused long conversations (8–12 parts,
median 40–46 chunks), chained as real conversations, was imported and indexed by the app into a
temporary database. The command took 1.4 s with a peak RSS of 243 MB.
- 100% of the mixed conversations had low cohesion, against 8% of the focused ones (median
  cohesion 0.00 against 0.28).
- 32% of the mixed conversations had negative margins, against 12% of the focused ones.
- The coherent variant left 36% of the mixed conversations outside themes, against 12% of the
  focused ones.
- Reading order is proven by a test: windows sorted by message id instead of the visible path
  fail it.

**Limits:**
- Composites switch subject abruptly; real conversations drift and branch.
- The composites are 4–60 chunks long, while the real archive averages well over 100.
- The windows are 5–9 chunks, so a digression shorter than about 5 chunks is invisible.
- The cohesion cutoff comes from synthetic data and the e5 model.
- The tool's windows are centred by the plain mean of the conversation vectors, whereas the map
  counts duplicate conversations once.

**What to read in a real report:**
- `lengths.*.windows.cohesion` and `lowCohesionShare` per stratum. Do the long strata drop
  towards the mixed median (about 0.05) or stay near the focused one (about 0.30)?
- `lengths.*.variants.current.inLargestTwo` against the archive's share in the two largest
  themes. Do long conversations crowd into them?
- `singleVector.negativeShare.lowCohesion` against `otherProbed`.
- `singleVector.withoutLowCohesion.reduced` against `control`: more, tighter themes without
  the low-cohesion conversations would mean they glue themes together.

## Limits

- **One author:** synthetic data and labels by one author, as in v2/v3.
- **Not tuned:** the minimum size (1.5%) and the margin rule are first guesses, not tuned.
- **One pass:** the coherent variant moves members out once, without reassigning them, so a
  few negative margins remain.
- **No stability runs and no blind review yet**, by decision.
- **Memory:** two n × n Float32 matrices (the tree's distances and the similarities). Above
  8,000 conversations the tool stops unless `--full` is given.

## Reproduce (synthetic)

```
fnm exec --using=24 -- node docs/spikes/d1-grouping/synthetic.mts <scratch>/v1.json <scratch>/v2.json docs/spikes/d1-grouping/results/synthetic.md
fnm exec --using=24 -- node docs/spikes/d1-grouping/length.mts <scratch>/v2.json docs/spikes/d1-grouping/results/length.md
```

The inputs come from the v1 and v2 embed scripts (see `docs/spikes/mindmap/v3/README.md`).
