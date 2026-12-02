# D2: section-based grouping (2026-11-24)

Status: **read-only experiment; production grouping, embeddings, schema and UI unchanged.**

**Question.** D1b showed that long conversations are less cohesive, so one averaged vector
describes them poorly. Can contiguous sections, cut from the existing chunk vectors, give one
conversation several topic associations without splitting or copying it? Each association
would be supported by a specific section.

**Tool.** `npm run diagnose:sections` (`scripts/sections.ts`, `src/lib/diagnostics/sections.ts`,
`sections-run.ts`):
- read-only, numbers only (strict schema);
- optional private review file;
- nothing stored.

## Method

1. **Turns.** The visible path, in reading order, is cut into turns. Each turn starts at a user
   message. The chunks are the ones behind the map's vector, language-corrected exactly as for
   the map.
2. **Sections** (a similarity dip, TextTiling-style):
   - at each chunk position, the similarity of the mean of the 8 chunks before and the 8 after
     (`block`);
   - candidates are turn starts; a candidate's *depth* is how far it sits below the peaks
     reached climbing left and right;
   - candidates are accepted deepest first if their depth is at least `minDepth` (0.1) and every
     section keeps at least `minChunks` (10) chunks and `minTurns` (2) turns. The turn count
     stops one very long message from making a section by itself.
3. **Section tree.** Section vectors are the normalised mean of each section's chunks, centred
   across sections. They go through the production tree and cut rules (topics, at most 15
   themes).
4. **Associations.** A conversation is associated with the themes of its sections, weighted by
   chunk share:
   - the heaviest theme is primary;
   - a secondary is kept if a supporting section fits its theme (non-negative margin) and holds
     at least `minSecondaryWeight` (0) of the chunks;
   - topic associations are the topics behind kept themes.

   A conversation shorter than 20 chunks stays one section.

Every setting is a command-line option. The defaults are starting points, not tuned optima.

## Synthetic evaluation (`sections.mts`, `results/sections.md`)

Long conversations are chained from the labelled v2 set, in blocks of 3–4 conversations on one
theme. The 453 originals stay in the archive, and each kind is run with 3 seeds:
- **mixed:** 2–3 blocks from different themes, switching abruptly;
- **gradual:** block A, then A and B alternating for 6 conversations, then block B;
- **focused:** 2–3 blocks from one theme;
- **related:** two topics of one theme, a subtle drift;
- **digression:** a focused conversation with 1–3 conversations from another theme inside it,
  6–15 chunks.

| Measure | Baseline (one vector) | Sections |
| --- | --- | --- |
| Mixed: themes recovered / precision | 31% / 73% | **61% / 68%** |
| Gradual: themes recovered / precision | 27% / 54% | **56% / 61%** |
| Switches found within one turn (mixed / gradual zone) | – | 91% / 100% |
| Focused: exactly one theme | 100% | **100%** (2.3 sections, all in one theme) |
| Related topics: one theme / topics associated | 100% / – | 79% / 1.9 |
| Digression of 6 / 9 / 15 chunks: extra theme | – | 33% / 42% / 75% |
| Single conversations: B³ F | 0.52 | 0.57 |
| Time (about 500 conversations, 571 sections) | 150 ms | 430 ms |

- **Hidden themes.** Sections roughly double the themes found in mixed and gradual
  conversations, at similar precision. Recall can't approach 100% here: even a single
  conversation's theme matches its label only 53–58% of the time at this theme quality.
- **Focused conversations stay focused.** Sections do split them (2.3 on average), but every
  section lands in the same theme.
- **Digressions are the weak spot.** A 6-chunk aside, below the minimum section size, still
  adds a theme 33% of the time. Only 60% of the extra themes carry the digression's subject;
  the rest are sections that mix it with the main subject.
  - A weight floor of 0.3 cuts the extras to 8–17%.
  - It also costs mixed recall (61% → 52%) and gradual recall (56% → 44%).
  - The report gives multi-theme shares at floors of 0.2 and 0.3, so no rerun is needed.
- **Depth sweep:** 0.05–0.2 give similar results; 0.3 misses more switches.
- **Single conversations group slightly better** in the section tree (B³ F 0.57 against 0.52).
  Long mixed conversations no longer glue themes together.

**End-to-end check:** 25 mixed and 25 focused long conversations (8–12 parts, median 40–46
chunks) were imported and indexed by the app into a temporary database.
- Several themes: 96% of the mixed conversations, 12% of the focused ones.
- The run took 1.6 s with a peak RSS of 227 MB.
- The review file was written with mode 600; nothing private reached the output.

## Running it on a real archive (the owner, in a separate terminal)

Real data never goes near a Claude Code session. Keep the real database, reports and review
files in one private folder outside the repository (not in an iCloud, Dropbox or other synced
folder), called `$PRIVATE_DIR` below.

1. **Open a new terminal** used only for this. Don't start Claude Code from it, and don't add
   `DATABASE_URL` to a shell profile (`~/.zshrc` and similar), so no other shell inherits it.
2. **Stop the app** if it is running against that database.
3. **Point the command at the private database, for this terminal only:**

   ```
   cd <your ThreadAtlas checkout>
   export PRIVATE_DIR="<your private data folder>"
   export DATABASE_URL="file:$PRIVATE_DIR/threadatlas.db"
   ```
4. **Numbers only** (the default). The report goes into the private folder:

   ```
   fnm exec --using=24 -- npm run -s diagnose:sections > "$PRIVATE_DIR/d2-report.json"
   ```
5. **Optional private review**, a new file in the same folder:

   ```
   fnm exec --using=24 -- npm run -s diagnose:sections -- --review "$PRIVATE_DIR/d2-review.txt" --review-size 20 > "$PRIVATE_DIR/d2-report-2.json"
   ```
6. **Close the terminal** (or `unset DATABASE_URL`) when done.

Then:
- **Read the report yourself before sharing it.** Share numbers from it, not the review file.
  Anything pasted into a Claude conversation is sent to Claude and kept in that session's
  transcript.
- **Never** create a project `.env*` file pointing at the private database, and never start
  Claude Code where `DATABASE_URL` points there. The privacy guard
  (`.claude/hooks/protect-private.mjs`) refuses every tool call in either case, but it can't
  see a variable set inside a script.
- **`.gitignore`** also ignores `d*-report*.json` and `*review*.txt` as a backstop, should a
  report land in the repository by mistake.

## Review file (optional, private)

`--review /absolute/path/review.txt [--review-size N]` writes a plain-text sample (default 20
conversations):
- about two thirds have several themes;
- the rest are split conversations with at most one theme, as a control.

For each conversation it gives:
- the title, its size and today's theme, with typical titles;
- each section: its message range (path positions as stored), turns, chunks, theme and topic
  (with typical titles), primary / secondary / rejected, margin, and a 240-character excerpt of
  its most typical chunk.

Rules:
- The path must be absolute, in an existing folder outside the repository.
- The file must not exist yet; it is created with mode 600.
- Plain text, so nothing in it is rendered or fetched. Titles and excerpts are cut to one line.
- Standard output and standard error never contain private text or the path.

## Limits

- **Synthetic data:** blocks are whole short conversations, so switches fall on their edges. Real
  drift is subtler; the gradual set only approximates it.
- **Synthetic lengths:** up to about 60 chunks, while the real archive averages well over 100.
- **Theme labels** come from the single conversations' majority label. That is also where the
  recall limit comes from.
- **Boundaries:** fixed thresholds again; the real `boundaries.candidateDepth` shows how real
  dips compare.
- **Cost:** section count S grows with length. The tree holds two S × S matrices; above 8,000
  sections the command stops unless `--full` is given.

## Reproduce (synthetic)

```
fnm exec --using=24 -- node docs/spikes/d2-sections/sections.mts <scratch>/v2.json docs/spikes/d2-sections/results/sections.md
```
