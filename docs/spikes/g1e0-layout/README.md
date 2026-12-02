# G1e.0 — Layout spike for the global semantic graph (2026-11-30)

Status: **experiment only.** No production code, dependency, schema or semantic parameter
changed. Synthetic data only; no private data accessed. Approved by the owner on 2026-11-30
(proposal: [g1-global-graph-proposal.md](../../g1-global-graph-proposal.md)).

**Question:** which 2-d layout should place every indexed conversation on the global graph?
Compared: PCA, UMAP on precomputed nearest neighbours (fixed seed), and ForceAtlas2 on the
layout-neighbour graph.

**Answer in short:** UMAP, started from PCA, with `minDist` ≈ 0.5. It preserves
neighbourhoods best of the readable layouts, keeps most real links short, and is identical for
an unchanged index state. Its PCA start relies on umap-js internals, so it needs a pinned version,
a guard test and a fallback (below). ForceAtlas2 is the most stable when conversations are added,
but it keeps neighbourhoods markedly worse. PCA is useful only as the start and the fallback.

## Setup

**Data** (all synthetic; vectors from the production pipeline with the real model, int8):

| Set | Conversations | What it is | Themes |
| --- | --- | --- | --- |
| `labelled453` | 453 | The hand-labelled mind-map v2 conversations alone (15 labelled subjects, 105 topics, 58 one-offs), imported and indexed here | Production section map C: 15 |
| `sub1000` | 1,000 | Seeded sample of `large2953`, re-centred | Inherited from `large2953` (not recomputed) |
| `large2953` | 2,953 | The section-map benchmark's kept archive: v2 plus 2,500 long composites built from v2's conversations (mixed, gradual, focused, related, digression); composite labels regenerated with the same deterministic builder | Production section map C: 12 |
| `aug10000` | 10,000 | `large2953` plus 7,047 **resampled** vectors (a conversation mixed with one of its 15 nearest, plus noise), re-centred. Not real embeddings: timings and memory are representative, quality figures only indicative | Inherited |
| `*-base90`, `*-base99` | −10%, −1% | Seeded removals, re-centred, for "adding conversations" | — |

**Exporter (in the repository, opt-in):** `src/lib/semantic/graph/layout-spike.model.test.ts`
writes, per archive, conversation keys, production conversation vectors (before and after
centring, from `currentSnapshot`), the production section map's associations (`buildAtlas`,
configuration C) and the fixture labels. **No titles or text** are exported.

**Layouts** (`layout.mjs`, one process per run, so its memory is the graph work alone):
- **Neighbours:** exact all-pairs k = 15 on the centred vectors, in Float64 with production's
  summation order and tie rule. The drawn edges are the top 5 at ≥ 0.35. `check-edges.mjs`
  compares every conversation's list with production `nearestConversations` (imported
  unchanged): **identical for 453 of 453 and 2,953 of 2,953, score difference 0.** A first run
  with a 4-way unrolled dot product differed in 178 of 2,953 lists (near-ties reordered at
  ~1e-15), so the summation order matters.
- **PCA:** 2 components, deterministic power iteration. Variance explained: 11% (453), 24–26%
  (1k–10k).
- **UMAP:** umap-js 1.4.0, `setPrecomputedKNN` with self + 15 neighbours (Euclidean on the unit
  sphere), seeded random. Default epochs (500 up to 2,500 points, 400 up to 5,000, 200 above
  7,500), `minDist` 0.1 (default) or 0.5. `umap`: its own random start (supported API).
  `umap-pca`: PCA start (see *UMAP initialisation*).
- **ForceAtlas2:** graphology-layout-forceatlas2 0.10.1 on the undirected k = 15 graph (weight =
  similarity), `inferSettings`, Barnes–Hut above 1,000 nodes, 300 iterations, PCA start.

**Metrics** (defined before the runs; `evaluate.mjs`):
- **NP@k:** share of each conversation's k nearest in 384-d that are among its k nearest in 2-d.
- **Edges drawn short:** share of semantic edges whose ends are within each other's 15 nearest
  in 2-d.
- **False 2-d neighbours:** share of 2-d top-5 neighbours that are neither a semantic edge nor in
  the 384-d top 15. Also the share below 0.35, beside the same share for the 384-d top 5.
- **Coherence:** share of the 10 nearest in 2-d with the same production theme, and separately
  the same labelled subject or topic, beside the 384-d value and chance.
- **Cross-subject edges:** edges whose ends share no labelled subject, and how often they are
  drawn short compared with edges within a subject.
- **Multi-subject:** share of conversations with ≥ 2 labelled subjects whose 2-d top 15 covers
  at least two of them (384-d reference).
- **Isolated:** conversations without an edge; their 2-d nearest-neighbour distance relative to
  the others'.
- **Reproducibility and displacement:** after Procrustes alignment, relative to the layout's RMS
  radius (so 0.1 means a tenth of the map's typical radius).

## Results

Full tables: [results/summary.md](results/summary.md); raw lines in `results/*.jsonl`.
Timings are from one Intel Mac (Node 24, one thread) and varied by up to about 2× between
the two full runs.

### Edges (union of directed top-5 lists, ≥ 0.35)

| Set | Edges | per conversation | Reciprocal | Max degree | Degree > 5 | Isolated |
| --- | --- | --- | --- | --- | --- | --- |
| labelled453 | 868 | 1.9 | 57% | 20 | 25% | 64 |
| sub1000 | 4,012 | 4.0 | 22% | 27 | 69% | 8 |
| large2953 | 12,077 | 4.1 | 21% | 26 | 73% | 14 |
| aug10000 | 33,460 | 3.3 | 49% | 42 | 57% | 0 |

The long-conversation archive has **twice the edges the proposal assumed** (4.1 n, not 1.9 n),
and most links are one-sided. Keeping each edge's provenance (which side's list, reciprocal or
not) matters, and lines must be shown on demand.

### Neighbourhoods (`large2953`; other sizes in the summary, same ranking)

| Method | NP@5 | NP@15 | Edges drawn short | False 2-d neighbours | 2-d top 5 below 0.35 (384-d: 0.014) | Theme / subject coherence (384-d 0.85 / 0.78) |
| --- | --- | --- | --- | --- | --- | --- |
| PCA | 0.06 | 0.11 | 0.14 | 0.88 | 0.54 | 0.43 / 0.37 |
| UMAP (random start) | 0.25 | 0.34 | 0.52 | 0.53 | 0.11 | 0.80 / 0.70 |
| UMAP (PCA start) | 0.25 | 0.34 | 0.52 | 0.52 | 0.11 | 0.80 / 0.70 |
| **UMAP (PCA start, minDist 0.5)** | 0.21 | 0.31 | 0.48 | 0.59 | 0.13 | 0.79 / 0.69 |
| ForceAtlas2 | 0.14 | 0.24 | 0.32 | 0.71 | 0.25 | 0.74 / 0.64 |

- **UMAP leads at every size** (NP@15: 0.54, 0.44, 0.34, 0.41 at 453 / 1k / 3k / 10k).
  ForceAtlas2 reaches 0.41, 0.39, 0.24, 0.25; PCA about 0.1–0.2.
- **Even the best layout puts many non-neighbours next to each other:** about half of UMAP's
  2-d top 5 at 2,953 are neither a semantic edge nor in the 384-d top 15, and 11% are below the
  floor (1.4% in 384-d). **Spatial proximity is not a measured relationship**; only lines are.
- **Coherence warning:** at 453, UMAP's theme coherence (0.77) *exceeds* the 384-d value (0.71).
  2-d clusters can look cleaner than the data, so purity and visual separation alone would favour
  the wrong layout.

### Cross-subject links, multi-subject and isolated conversations

- **Cross-subject links are drawn long more often at scale:** with UMAP (PCA start) 0.53 vs 0.52
  drawn short at 2,953, but 0.31 vs 0.67 at 10,000. Many cross-topic connections join distant
  clusters, so **proximity alone hides them**: they need lines, shown on selection.
- **Multi-subject conversations:** with conversation-level nodes, their 2-d top 15 covers two of
  their subjects 0.76 (UMAP) vs 0.80 in 384-d at 2,953, and 0.74 vs 0.91 at 453. The layout keeps
  most of what the averaged vector has; the averaged vector itself is the limit (ADR 0003).
- **Isolated conversations stand apart in UMAP** (nearest-neighbour distance 1.2–4.2× the
  others'), barely in PCA (0.8–1.1×). Drawing them hollow is still needed.

### Reproducibility, adding conversations, warm starts

Median displacement relative to the map radius (p90 in the summary):

| | PCA | UMAP random start | UMAP PCA start | UMAP PCA start, minDist 0.5 | ForceAtlas2 |
| --- | --- | --- | --- | --- | --- |
| Same seed, same data (453, 2,953) | identical | identical | identical | identical | identical |
| Other seed (2,953) | — | 0.83–0.88 | 0.16–0.20 | not run | — |
| +1%, recomputed cold (2,953) | 0.008 | 0.86 | 0.22 | not run | 0.066 |
| +1%, warm start, 100 epochs / iterations (2,953) | — | — | 0.13 | **0.076** | 0.029 |
| +10%, warm start, short (2,953) | — | — | 0.14 | not run | 0.037 |

- **Identical for an unchanged index state** for every method (byte-identical positions).
- **A random start reshuffles the whole map** whenever anything changes (median 0.86 at +1%).
  The PCA start fixes the large-scale arrangement.
- **Warm starts work but don't freeze the map:** UMAP keeps moving some points (max about 2
  radii: small groups relocate). ForceAtlas2 warm-starts best, through its supported API.

### UMAP initialisation (verified)

- umap-js 1.4.0 has **no option for an initial embedding**: `initializeFit` fills it with random
  values in [−10, 10] (`initializeSimplicialSetEmbedding`).
- `getEmbedding()` returns the same array the optimiser uses as its head and tail embedding.
  Writing a start layout into its rows after `initializeFit` therefore works.
- `check-init.mjs` (`results/check-init.json`) confirms this:
  - the arrays are the same object;
  - a written start is returned unchanged before optimisation;
  - without the write, the start is a median 0.91 radius away from PCA.
- With precomputed neighbours, umap-js reads only the number of rows of `X`, so the layout worker
  needs no vectors at all.
- **Maintenance risk:** both behaviours are internal. Any umap-js update could break the PCA or
  warm start silently, turning stable layouts into reshuffled ones. Mitigations if adopted:
  - pin the exact version;
  - a unit test that fails if the aliasing changes (as `check-init.mjs`);
  - at run time, verify the write and fall back to the supported random start, which is still
    reproducible per state but not stable across imports;
  - alternatively, vendor the optimiser (MIT, one file).

### Time and peak memory of the graph work alone

One process per layout: vectors loaded from a file (standing in for the buffer the related
worker would hand over), all-pairs neighbours, then the layout. Node's own baseline is about
42 MB. This **excludes** the related worker's index load (0.6–1.0 GB at 2,953, G1c.1).

| Set | Neighbours (k = 15) | PCA | UMAP (PCA start, incl. PCA) | ForceAtlas2 | Peak RSS: PCA / UMAP / FA2 |
| --- | --- | --- | --- | --- | --- |
| 453 | 0.1 s | 0.2 s | 0.9 s | 0.7 s | 63 / 108 / 77 MB |
| 1,000 | 0.3 s | 0.3 s | 2.1–2.2 s | 2.8 s | 67 / 168 / 83 MB |
| 2,953 | 2.5–5.0 s | 0.9 s | 6.4–11.7 s | 5.6 s | 79 / 350 / 195 MB |
| 10,000 (resampled) | 27–29 s | 2.7 s | 12–14 s | 21 s | 129 / 714 / 506 MB |

- **At 10,000:** about 40 s of background work for neighbours and UMAP, with a graph-worker
  peak of about 0.7 GB. That is the umap-js implementation's memory (nested arrays and sparse
  maps), not the vectors (31 MB).
- **A concurrent peak with the related worker at 10,000 is not measured;** it is likely above
  1.5 GB (estimate).
- **The neighbour step dominates at 10,000** and parallelises across threads, which wasn't
  tested here.

### Visual readability (sheets)

Each sheet has columns PCA · UMAP (random start) · UMAP (PCA start) · UMAP (PCA start,
`minDist` 0.5) · ForceAtlas2, and rows:
1. uncoloured;
2. production theme (8 largest coloured, other themes grey);
3. labelled subject (8 most frequent coloured, others grey);
4. semantic edges (grey), cross-subject edges (orange), isolated conversations (blue rings).

Panel size, dot size, alpha and palette are the same everywhere (the dataviz skill's validated
categorical palette). Bounds are the 0.5–99.5 percentile box; at 10,000, 22 points of UMAP
(random start) fall outside it.

[453](results/sheet-labelled453.png) · [1,000](results/sheet-sub1000.png) ·
[2,953](results/sheet-large2953.png) · [10,000](results/sheet-aug10000.png)

- **PCA:** one overlapping cloud at every size; themes are visible only as colour gradients.
- **UMAP, minDist 0.1:** tight, well-separated islands with most of the canvas empty. Inside an
  island, conversations overplot heavily at overview zoom, and the gaps between islands suggest
  distances that aren't measured.
- **UMAP, minDist 0.5:** the same neighbourhoods, spread into readable regions. Gaps are smaller
  and individual conversations are visible at 1,000–3,000.
- **ForceAtlas2:** fills the space evenly, with clear regions. Between regions a scatter of
  conversations sits where the forces balance rather than where their neighbours are.
- **Edges (row 4):** at 2,953 and 10,000 every layout's full edge set is a dense web. This
  confirms "lines on demand" for the overview.
- **Theme colouring and the uncoloured rows agree on the large structure.** The layouts aren't
  borrowing structure from the themes: none of them sees the themes.

## Recommendation

**Owner decision (2026-11-30):** approved technically. UMAP with a PCA start, a fixed seed and
`minDist` 0.5 is the preferred production candidate, subject to the final visual review of the
sheets. The umap-js workaround is accepted behind an adapter, with a pinned version, a
behavioural regression test and both fallbacks. ForceAtlas2 is kept only for G1g's stability
evaluation. The proposal's §12 (decision 11) records the details.

1. **Layout: UMAP on the k = 15 neighbours, PCA start, `minDist` ≈ 0.5, fixed seed,** prepared per
   index state in the graph worker. It is the best compromise between faithful neighbourhoods
   (clearly ahead of ForceAtlas2) and a readable overview (clearly ahead of `minDist` 0.1).
   `minDist` is a display setting and can be tuned at implementation without touching semantics.
2. **PCA start through the documented workaround,** with a pinned umap-js, a guard test and a
   run-time fallback to the supported random start. If the owner prefers no reliance on
   internals, the alternative is to use the random start in v1: it is reproducible per state,
   which is what v1 needs, and stability across imports was deferred to G1g anyway.
3. **PCA as the failure and time-limit fallback.**
4. **ForceAtlas2 stays the candidate for G1g** if stability across imports turns out to matter
   more than neighbourhood fidelity. It warm-starts best with a supported API, at a clear cost in
   neighbourhoods.
5. **Unchanged from the approved design:** lines only for the selected or hovered conversation
   (the overview's edges are a web); isolated conversations drawn hollow; the "position is
   approximate" wording. Cross-topic links in particular must be drawn, because proximity
   doesn't show them.

## Limitations

- **Synthetic, one author.** `large2953`'s composites are built from the same 453 texts, so its
  structure is unusually clustered (15 labelled subjects). A real archive is likely less
  separated, and readability may differ: the owner's evaluation decides.
- **`sub1000` and `aug10000` inherit the 2,953 archive's themes** instead of recomputing them.
  `aug10000` consists of resampled vectors (no isolated conversations, inflated topic coherence),
  so at 10,000 only time, memory and the qualitative picture are representative.
- **One `minDist` variant, one neighbour count (15), one seed per configuration** besides the
  seed comparison. Parameters weren't tuned.
- **Conversation-level positions** average multi-subject conversations: a conversation can sit
  near one subject and be coloured by another. The layout doesn't remove this limit (ADR 0003).
- **Not measured:** the related worker and the graph worker at the same time, multi-threaded
  neighbours, browser rendering (Sigma.js wasn't part of this spike), labels.
- **Displacement** is measured on removals from one archive, re-centred; real imports also
  change the language means and the themes.

## Reproduce

Scratch environment outside the repository and private folders (approved for this spike):

```
E=<scratch>/g1e0-env; D=<scratch>/g1e0-data      # absolute paths
mkdir -p "$E" "$D"; cd "$E"; echo '{"private":true,"type":"module"}' > package.json
npm install --ignore-scripts umap-js@1.4.0 graphology@0.26.0 graphology-types graphology-layout-forceatlas2@0.10.1
cp <repo>/docs/spikes/g1e0-layout/{lib,datasets,layout,evaluate,render,stability,check-edges,check-init,summary}.mjs <repo>/docs/spikes/g1e0-layout/run*.sh "$E"/
# Export (in the repository; indexes the labelled set with the real model on first run;
# large2953 needs the section-map benchmark's kept archive, THREADATLAS_BENCH_KEEP=1):
(cd <repo> && THREADATLAS_LAYOUT_SPIKE=1 THREADATLAS_LAYOUT_OUT="$D" npm run test:model -- layout-spike)
node datasets.mjs "$D"
bash run.sh <repo> "$D" "$D/results"          # about 7 minutes
bash run-mindist.sh "$D" "$D/results"
node check-init.mjs "$D" labelled453
node summary.mjs "$D/results" > "$D/results/summary.md"
```

Delete the scratch environment afterwards. Node 24 (`fnm exec --using=24 --`).
