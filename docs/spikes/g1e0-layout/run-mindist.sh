#!/bin/bash
# G1e.0 follow-up: one readability variant, UMAP (PCA start) with minDist 0.5 instead of 0.1.
# Run after run.sh. Usage: bash run-mindist.sh <absolute data dir> <absolute results dir>
set -euo pipefail
D="$1"; OUT="$2"
NODE="fnm exec --using=24 -- node"
P="$D/pos"
for ds in labelled453 sub1000 large2953 aug10000; do
  $NODE layout.mjs "$D" "$ds" umap-pca 1 "$P/$ds-umap-pca-md05.f64" --min-dist 0.5 >> "$OUT/runs.jsonl"
  $NODE evaluate.mjs "$D" "$ds" "$P/$ds-umap-pca-md05.f64" | sed 's/^{/{"method":"umap-pca-md05",/' >> "$OUT/metrics.jsonl"
done
for ds in labelled453 large2953; do
  $NODE layout.mjs "$D" "$ds" umap-pca 1 "$P/$ds-umap-pca-md05-again.f64" --min-dist 0.5 >> "$OUT/runs.jsonl"
  $NODE stability.mjs "$D" "$ds" "$P/$ds-umap-pca-md05-again.f64" "$ds" "$P/$ds-umap-pca-md05.f64" "umap-pca-md05 same seed" >> "$OUT/stability.jsonl"
  $NODE layout.mjs "$D" "$ds-base99" umap-pca 1 "$P/$ds-base99-umap-pca-md05.f64" --min-dist 0.5 >> "$OUT/runs.jsonl"
  $NODE layout.mjs "$D" "$ds" umap-pca 1 "$P/$ds-umap-pca-md05-warm.f64" --min-dist 0.5 --init "$P/$ds-base99-umap-pca-md05.f64" --map "$ds-base99" --epochs 100 >> "$OUT/runs.jsonl"
  $NODE stability.mjs "$D" "$ds-base99" "$P/$ds-base99-umap-pca-md05.f64" "$ds" "$P/$ds-umap-pca-md05-warm.f64" "umap-pca-md05 warm (short), +1%" >> "$OUT/stability.jsonl"
done
for ds in labelled453 sub1000 large2953 aug10000; do
  $NODE render.mjs "$D" "$ds" "$OUT/sheet-$ds.png" "$P" pca umap umap-pca umap-pca-md05 fa2 > /dev/null
done
