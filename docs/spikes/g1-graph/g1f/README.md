# G1f: the global semantic landscape in the browser (measurements)

Synthetic data only. Numbers only in `bench.jsonl` (no titles, ids or text); screenshots in
[`docs/screenshots/g1f/`](../../../screenshots/g1f/) are of a synthetic archive.

## Method

- **Archives:** `tests/helpers/landscape-archive.ts`: 1,000, 3,000 and 10,000 conversations on
  32 everyday subjects with hand-authored English vocabularies and readable titles. Subject
  sizes are skewed; each subject's three title stems lean on their own third of its words
  (sub-topics); everyday words are shared by all subjects; a quarter of the conversations mix
  in a second subject. Indexed with the fake embedder's bag-of-words vectors (no model), built
  once by `landscape-archive.bench.model.test.ts` and kept in the system temp directory.
  Their subjects separate much more cleanly than real conversations do, so the pictures show
  more distinct islands than a real archive will.
- **Server:** a production build (`next start`) on a temporary copy of the archive, started by
  `e2e/landscape-bench.spec.ts` (port 3109), without map experiments.
- **Browser:** Playwright's Chromium, 1440 × 900, device scale 1. The spec tries the full
  Chromium with Metal first and falls back to the software renderer; the kind of renderer used
  (`hardware` or `software`, never the GPU's model) is in each line (`webgl`). Every run here
  used the development Mac's integrated laptop GPU through ANGLE/Metal; a software renderer was
  not measured.
- **Sequence per archive:** the map is prepared first (as after indexing), then the first
  visit to `/graph` (the graph's preparation: the related worker's index load and the graph
  worker), three warm reloads, mouse pan and zoom (12 wheel steps and a 40-step drag), title
  suggestions, five selections through the search, a mouse sweep over the selected area
  (hover), the first evidence, a two-theme filter, and the page's JavaScript heap.
- **Fields:** `coldReadySeconds` (first visit until the drawing is ready, including the
  server's preparation), `warmLoad` (navigation until the drawing is ready; `fetchMs` the
  overview request, `modelMs` the browser model, `sigmaMs` Sigma's start), `payloadMB`,
  `panZoomFrameMs` and `hoverFrameMs` (intervals between animation frames: 16.7 ms = 60 frames
  per second), `selectToPanelMs` (Enter in the search until the panel shows the selection),
  `updateAfterSelectMs`, `updateOnHoverMs`, `updateOnFilterMs` (the canvas's synchronous
  restyle and redraw), `searchSuggestMs`, `firstEvidenceMs` (`Why?` until the passages), `jsHeapMB`.
  Exploratory measurements, not gates.

## Results

All runs: Node 24.22.2, darwin x64 (an Intel laptop), Chromium with the integrated GPU
(through ANGLE/Metal). Medians unless stated, then p95 and max; `bench.jsonl` has
every field.

| | 1,000 | 3,000 | 10,000 |
| --- | --- | --- | --- |
| Conversations, links (edges), themes | 1,000, 3,375, 15 | 3,000, 12,013, 15 | 10,000, 43,409, 12 (conversation map: the section map's size bound) |
| Overview payload | 0.1 MB | 0.4 MB | 1.5 MB |
| First visit until drawn (server preparation included) | 4.8 s | 14.7 s ¹ | 55 s |
| Warm reload until drawn | 281 ms | 306 ms | 437 ms (max 497) |
| … overview fetch / browser model / Sigma start | 31 / 3 / 75 ms | 77 / 12 / 78 ms | 154 / 23 / 97 ms |
| Pan and zoom: frame interval p50 / p95 / max | 16.7 / 16.7 / 16.8 ms | 16.7 / 16.7 / 33.4 ms | 16.7 / 16.8 / 400 ms ² |
| Hover sweep: frame interval p50 / p95 / max | 16.7 / 16.7 / 16.8 ms | 16.7 / 16.8 / 16.8 ms | 16.7 / 16.8 / 33.3 ms |
| Restyle after a selection (p50, max) | 3.4, 40 ms | 5.6, 35 ms | 13.7, 38 ms |
| Restyle on hover (p50) | 2.3 ms | (no dot hit) | 12.5 ms |
| Restyle on a theme filter | 3.1 ms | 6.7 ms | 17.4 ms |
| Selection until the panel shows it (p50, max) | 42, 119 ms | 53, 299 ms | 51, 111 ms |
| Title suggestions (p50, max) | 38, 64 ms | 27, 56 ms | 21, 47 ms |
| First evidence (`Why?`) | 92 ms | 235 ms | 245 ms |
| Page JavaScript heap | 15 MB | 17 MB | 43 MB |

¹ The 3,000 run overlapped with a unit-test run on the same machine (its map took 19 s to
prepare, 8 s in an earlier clean run, whose first visit took 13.1 s); its browser-side numbers
matched that earlier run. ² A single 400 ms frame at 10,000 during the pan-and-zoom sequence
(cause not isolated); the rest stayed at 60 frames per second.

**Reading:**
- Interaction stays at 60 frames per second on this GPU at every size: panning, zooming and
  hovering never redraw lines for the whole archive (only the pointed or selected
  conversation's), and a restyle (dimming, highlighting, filtering) costs 2–17 ms.
- Opening the page warm takes 0.3–0.5 s; the first visit after indexing or a restart is the
  server's preparation (G1e: mostly the exact neighbours, quadratic) and shows its stage.
- The 10,000 archive is over the section map's provisional bound, so its themes come from the
  conversation map (`themeStatus: fallback`), which the page says.
- Not measured: a software renderer, phones, other GPUs, real archives.

Screenshots (3,000 conversations, synthetic): `landscape-3000-overview.png`,
`-zoomed.png` (titles appear as you zoom in; overlapping titles are skipped),
`-overview-selected.png`, `-zoomed-selected.png` (the selected conversation framed with its
linked ones, its lines and panel), `-filtered.png` (two themes; the filtered-out region names
are caught mid-fade) and `-overview-dark.png`.
