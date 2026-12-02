# G1e: global graph server model, verification and measurements

Synthetic data only, development Mac (Intel x64, 12 logical CPUs, Node 24). Every row is
**measured** unless marked as an estimate. Raw numbers: [`bench.jsonl`](bench.jsonl), one line
per run, each run in a fresh process (`global-graph.bench.model.test.ts`, commands in
`docs/development.md`).

## Archives

| Archive | Conversations | Vectors | Notes |
| --- | --- | --- | --- |
| `words1000`, `words3000`, `words10000` | 1,000 / 3,000 / 10,000 | Fake embedder, bag of words (no model) | 60 topics with their own vocabularies, a quarter of conversations with a second topic, 4–10 messages each. Structured enough to lay out; **not** a test of semantic quality |
| `longLarge` | 2,953 | Real model (multilingual-e5-small) | The section-map benchmark's archive: long synthetic conversations composed from the labelled set |

## Correctness

- **Edges are exactly the related lists.** Every conversation's `nearestConversations` (the
  related list's rule) against the graph's directed edges, comparing members and similarities
  bit for bit:

  | Archive | Directed links | Identical | `findRelated` sample identical |
  | --- | --- | --- | --- |
  | `words1000` | 4,995 | 4,995 | 20 / 20 |
  | `words3000` | 15,000 | 15,000 | 20 / 20 |
  | `longLarge` | 14,564 | 14,564 | 20 / 20 |
  | `words10000` | 50,000 | 50,000 | 20 / 20 |

  The integration test (`global-graph.int.test.ts`) checks the same for every conversation of
  its archive through `findRelated`, with which side found each link.
- **The approved layout, bit for bit.** `compare-column4.mts` runs the G1e.0 spike's own code
  for column 4 (UMAP, PCA start, `minDist` 0.5, seed 1) and the production modules on the same
  exported vectors. On the labelled 453 and the 2,953 archive, neighbours, PCA start and every
  coordinate are identical (maximum difference 0).
- **Deterministic:** identical coordinates and edges after preparing again and after a restart
  (every cache and worker dropped), on all four archives.

## Preparation (graph alone, the related worker already warm)

| | 1,000 | 3,000 | 2,953 (real model) | 10,000 |
| --- | --- | --- | --- | --- |
| Vector export from the related worker | 2 ms | 5 ms | 3 ms | 17 ms |
| Exact neighbours and edges | 0.3 s | 2.7 s | 2.6 s | 27.8 s |
| PCA (start layout) | 0.3 s | 1.0 s | 0.9 s | 2.7 s |
| UMAP (epochs) | 1.6 s (500) | 5.8 s (400) | 5.1 s (400) | 11.4 s (200) |
| **Total** | **2.4 s** | **9.6 s** | **8.6 s** | **42.0 s** |
| Graph worker's V8 heap peak (sampled) | 79 MB | 194 MB | 123 MB | 161 MB |
| Process resident memory rise while it ran | 120 MB | 89 MB | 140 MB | 531 MB |
| Longest server-thread block | 3 ms | 47 ms | 3 ms | 89 ms |
| Unrelated query, p95 / max | 1.6 / 2.9 ms | 2.2 / 7.1 ms | 2.4 / 3.3 ms | 2.0 / 62 ms |
| Edges (per conversation, reciprocal) | 3,745 (3.7, 33%) | 12,623 (4.2, 19%) | 12,077 (4.1, 21%) | 44,385 (4.4, 13%) |
| Layout | UMAP, PCA start | same | same | same |

The related worker's own cold load, measured just before (it is shared with related lists and
was already paid by them): 0.9 s / 2.1 s / 9.4 s / 5.9 s, rising resident memory by 144 MB /
281 MB / 1,030 MB / 585 MB. The real-model archive's long conversations and many chunks make its
load the most expensive.

## Serving

| | 1,000 | 3,000 | 2,953 | 10,000 |
| --- | --- | --- | --- | --- |
| Overview assembled on the server thread (titles, theme overlay, columns) | 13 ms | 39 ms | 36 ms | 95 ms |
| JSON size | 0.1 MB | 0.4 MB | 0.4 MB | 1.4 MB |
| Evidence, first inspection of an edge (p50 / p95) | 15 / 29 ms | 36 / 97 ms | 378 / 1,620 ms | 87 / 187 ms |
| Evidence, repeated | 1.2 ms | 1.3 ms | 1.4 ms | 1.3 ms |

The overview's assembly is the graph's only real server-thread cost: about 95 ms at 10,000
(one query for the titles, the section map's cache lookup, building the columns). The real-model
archive's evidence is slower because its boilerplate check scans many more chunks per passage.

## The related service stays responsive

Related lists (20 first visits, 30 ms apart) with the related worker warm, without and while the
graph worker computes (every request ran during it, except on `longLarge` where the preparation
finished after 8 of them):

| | 1,000 | 3,000 | 2,953 | 10,000 |
| --- | --- | --- | --- | --- |
| Without the graph (p50 / p95) | 45 / 53 ms | 103 / 132 ms | 1,966 / 3,663 ms | 277 / 345 ms |
| While the graph prepares (p50 / p95) | 30 / 49 ms | 87 / 120 ms | 687 / 3,011 ms | 272 / 344 ms |

No slowdown (different conversations in each set, so the absolute values vary with the
boilerplate check). The graph worker is a separate thread; the related worker only spends the
milliseconds of the export.

## Everything at once, from cold (combined memory)

The map's preparation (production section map), the graph's preparation and 20 related-list
requests, started together after a restart. Resident memory is the whole process (every worker
thread included; the test process itself starts at about 125–135 MB):

| | 1,000 | 3,000 | 2,953 (real model) | 10,000 |
| --- | --- | --- | --- | --- |
| Map ready | 2.5 s | 17.9 s | 37.4 s | 42.4 s (conversation map: over the section safeguard) |
| Graph ready | 3.4 s | 21.7 s | 17.3 s | 50.4 s |
| 20 related lists done | 2.3 s | 5.5 s | 31.6 s | 12.9 s |
| Related list p50 / max (the first waits for the cold load) | 38 / 942 ms | 116 / 2,621 ms | 864 / 9,170 ms | 293 / 6,442 ms |
| **Peak resident memory** | **714 MB** | **1,213 MB** | **2,003 MB** | **2,441 MB** |
| Longest server-thread block | 43 ms | 45 ms | 37 ms | 37 ms |
| Unrelated query p95 / max | 2.3 / 20 ms | 2.6 / 30 ms | 2.1 / 21 ms | 2.0 / 4 ms |

The G1e.0 estimate ("above 1.5 GB at 10,000") was low: with the map's preparation at the same
time the process peaked at 2.4 GB at 10,000 and 2.0 GB on the real-model 2,953 archive. The
warm-up after indexing runs the graph after the map, never at the same time; a first visit to the
graph while the map prepares can still overlap them, as measured here.

## Limitations of these measurements

- One machine, one run per archive and scenario; times vary by tens of percent between runs.
- The `words` archives use fake bag-of-words vectors: their neighbourhood structure, edge counts
  and reciprocity are not those of a real archive, and their related-list and evidence times are
  lower than the real model's (fewer, shorter chunks). Only `longLarge` has real-model vectors,
  at 2,953 conversations.
- Resident memory is the whole test process; it includes freed memory not yet returned to the
  system, so rises overstate what a single stage needs, and the graph worker's heap peak is
  sampled between epochs.
- Not measured: the browser (G1f), a real archive, the server under several simultaneous page
  loads.
