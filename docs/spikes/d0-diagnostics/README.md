# D0: real-archive diagnostics (2026-11-23)

Stage D0 of the discovery roadmap. Everything ThreadAtlas groups and links was tuned on
synthetic archives written by one author. D0 measures, on a real archive and with numbers only,
whether those settings hold, before any discovery feature is built on them.

## Hypothesis

These settings carry over from the synthetic sets to a real archive closely enough to build on:

- the related-conversations floor (0.35, from the graph spike);
- the topic and theme cut rules (map);
- language correction.

Otherwise the numbers show which of them to revisit, and whether the archive's size calls for
scaling work first.

## Baselines

- **The synthetic reference values below,** measured with the same command.
- **The graph spike's figures:** about 3.0 links per conversation at 0.35, 8% wrong links.
- **The map spikes' cut rules:** at most 15% of conversations alone at the topic cut, at most 15
  themes.

## Metrics (fixed before any real-archive run)

`npm run diagnose` prints one JSON report. It contains numbers and fixed keys only, enforced by a
strict schema before printing.

| Group | Numbers | Used for |
|---|---|---|
| `archive` | conversations, indexed, not indexed; chunks; chunks per conversation (p10/p50/p90/p99/max); short chunks; chunks left out of conversation vectors | size; how different real conversations are from the synthetic ones |
| `conversationsPerYear` | count per creation year (`unknown` if missing) | timeline (D3), "old" for Rediscover (D2) |
| `languages` | share of conversations (by main language) and of chunks: `en`, `no`, `ru`, `other` | language correction |
| `similarity.randomPairs` | similarity of 20,000 sampled pairs (quantiles) | where the 0.35 floor sits in this archive |
| `similarity.nearestNeighbour` | each conversation's best similarity (quantiles) | whether conversations have close neighbours |
| `similarity.linksPerConversation` | at floors 0.30 / 0.35 / 0.40 / 0.45: mean, share with none, histogram of 0–5 | the related floor |
| `similarity.nearDuplicatePairs` | pairs at ≥ 0.9 among the related lists | regenerated or reused conversations |
| `map` | themes, topics, the cuts, shares in topics / loose / Other / not grouped, theme sizes, topic sizes | the cut rules |
| `map.linkBoundaries` | at 0.35 and 0.45: share of related links within one topic, within one theme across topics, across themes, involving Other | the "across topics" flag (D1); discovery value |
| `cost` | time per stage, distance-matrix size, peak memory | scaling |

## How it works

- **The app's own functions:** `currentVectors`, `correctedVectors`, `buildAtlas` and
  `nearestConversations`. The numbers are the ones the app works with; nothing is
  reimplemented.
- **Read-only:**
  - The Prisma adapter passes `readonly: true` to better-sqlite3, which opens SQLite read-only.
    The adapter's source does this, and the tests confirm it: a `CREATE TABLE`, an `UPDATE` and
    a delete are all refused.
  - The tests also confirm the database file's hash, size and modification time are unchanged,
    and that no journal file appears.
- **Numbers only:**
  - The report schema refuses any string outside its fixed keys.
  - Errors are printed as fixed codes with a hint, never their message, which can contain the
    file path.
  - Message text is read in memory only, for language detection, as the map does.
- **Size guard:** above 8,000 indexed conversations, the map (an n × n matrix: 4n² bytes) is
  skipped after a warning with the estimate. `--full` computes it after the same warning. The
  estimate covers the distance matrix only, not the process's total memory, which is several
  times larger (below).
- **Time warning:** the related lists compare every pair of conversations, so their time grows
  with n². Above 2,000 indexed conversations a warning with a rough estimate is printed before
  that stage (scaled from the 3,000-conversation benchmark: about 8 s).
- **No network,** no model process, no file written.

Run with the app stopped, if possible:

```bash
npm run diagnose            # or: npm run diagnose -- --full
```

## Results: synthetic reference values

Development Mac (Intel), Node 24, real model (`multilingual-e5-small`), production import and
indexing into temporary databases.

**v2 set, 453 conversations** (hand-written, English / Norwegian / Russian; the realistic reference):

| | |
|---|---|
| Chunks | 2,124; per conversation p50 4, p90 7, max 18 |
| Languages (conversations) | en 0.57, no 0.24, ru 0.19 |
| Random pairs | p50 −0.02, p90 0.15, p99 0.36 |
| Nearest neighbour | p10 0.34, p50 0.44, p90 0.55 |
| Links per conversation | 0.30: 4.09 (5% none) · **0.35: 3.02 (14% none)** · 0.40: 1.95 (33% none) · 0.45: 1.02 (57% none) |
| Map | 15 themes, 94 topics, cuts 0.72 / 0.94; 88% in topics, 12% loose, 0% Other |
| Links at 0.35 | 1,367: 70% same topic, 23% same theme / other topic, **7% across themes** |
| Links at 0.45 | 460: 90% same topic, 9% same theme, 1% across themes |
| Cost | 0.7 s in the report (1.2 s wall); peak memory 230 MB |

**Scaled set, 3,000 conversations** (the 453 plus re-dated, retitled copies of each, up to 6): **for
time and memory only.** Every conversation has exact copies, so its similarity and link numbers
are meaningless (nearest neighbour 1.0, 8,205 near-duplicate pairs).

| Stage | Time (2 runs) | Memory (RSS) after the stage |
|---|---|---|
| Vectors (cache + language-corrected vectors) | 1.2–1.5 s | 372 MB |
| Map (`buildAtlas`, worker thread, 36 MB matrix) | 2.7–3.0 s | 480 MB |
| Related lists (3,000 × all pairs) | 7.6–8.8 s | 480 MB |
| **Total** | **11.6–13.4 s** (wall 12–14 s) | **peak 490–520 MB** |

Benchmark targets were 15 s and 150 MB, both treated as targets rather than gates:

- **Time:** met.
- **Memory:** not met, and not reachable. Node with the loaded modules and Prisma already uses
  about 147 MB, and the rest is the app's own map pipeline, which the server also uses:
  - the vector cache: +63 MB;
  - `correctedVectors`, which reads all message text for language detection: +162 MB;
  - the map's worker and matrix: +108 MB.

## Limitations

- The reference values come from one author's synthetic data. Real conversations are longer
  (here a median of 4 chunks), so real memory and time per conversation will be higher.
- **Time grows with n²:** the related-lists stage alone would be about 10 times slower at 10,000
  conversations. The size guard covers only the map's memory, not this time; a warning
  announces it instead.
- Peak memory is measured inside the process, including the map's worker thread.
- **The report reveals** the archive's size, its language mix and its activity per year. The
  owner reviews it before sharing.

## Decision

Pending the owner's run on the real archive. Then decide:

1. Keep or adjust the 0.35 floor.
2. Show an "across topics" flag in D1 or not: 7% of links cross themes in the synthetic set.
3. Whether scaling work is needed before D1: memory and time at the archive's size.
4. Which Rediscover signals the archive supports.
