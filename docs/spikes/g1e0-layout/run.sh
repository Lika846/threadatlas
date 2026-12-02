#!/bin/bash
# G1e.0: the whole evaluation. Usage (from the scratch environment that holds copies of these
# scripts and node_modules; README.md):
#   bash run.sh <repo root> <absolute data dir> <absolute results dir>
set -euo pipefail
REPO="$1"; D="$2"; OUT="$3"
NODE="fnm exec --using=24 -- node"
P="$D/pos"
mkdir -p "$P" "$OUT"
: > "$OUT/runs.jsonl"; : > "$OUT/metrics.jsonl"; : > "$OUT/stability.jsonl"; : > "$OUT/edges.jsonl"; : > "$OUT/sheets.jsonl"

$NODE check-edges.mjs "$REPO" "$D" labelled453 large2953 >> "$OUT/edges.jsonl"

METHODS="pca umap umap-pca fa2"
for ds in labelled453 sub1000 large2953 aug10000; do
  for m in $METHODS; do
    $NODE layout.mjs "$D" "$ds" "$m" 1 "$P/$ds-$m.f64" >> "$OUT/runs.jsonl"
    $NODE evaluate.mjs "$D" "$ds" "$P/$ds-$m.f64" | sed "s/^{/{\"method\":\"$m\",/" >> "$OUT/metrics.jsonl"
  done
done

# Reproducibility: the same seed again; other seeds (UMAP only: PCA and FA2 use no random numbers).
for ds in labelled453 large2953; do
  for m in pca umap umap-pca fa2; do
    $NODE layout.mjs "$D" "$ds" "$m" 1 "$P/$ds-$m-again.f64" >> "$OUT/runs.jsonl"
    $NODE stability.mjs "$D" "$ds" "$P/$ds-$m-again.f64" "$ds" "$P/$ds-$m.f64" "$m same seed" >> "$OUT/stability.jsonl"
  done
  for m in umap umap-pca; do
    for s in 2 3; do
      $NODE layout.mjs "$D" "$ds" "$m" "$s" "$P/$ds-$m-seed$s.f64" >> "$OUT/runs.jsonl"
      $NODE stability.mjs "$D" "$ds" "$P/$ds-$m-seed$s.f64" "$ds" "$P/$ds-$m.f64" "$m seed $s vs 1" >> "$OUT/stability.jsonl"
    done
  done
done

# Adding conversations: layout of the base (10% or 1% fewer), then of the full set cold or warm-started from the base.
for ds in labelled453 large2953; do
  for b in base90 base99; do
    base="$ds-$b"
    for m in pca umap umap-pca fa2; do
      $NODE layout.mjs "$D" "$base" "$m" 1 "$P/$base-$m.f64" >> "$OUT/runs.jsonl"
      $NODE stability.mjs "$D" "$base" "$P/$base-$m.f64" "$ds" "$P/$ds-$m.f64" "$m cold, +$([ $b = base90 ] && echo 10 || echo 1)%" >> "$OUT/stability.jsonl"
    done
    # full = the cold run's default (umap-js: 500 epochs up to 2,500 points, 400 up to 5,000; FA2: 300 iterations).
    for w in "umap-pca::full" "umap-pca:--epochs 100:short" "fa2:--iterations 300:full" "fa2:--iterations 100:short"; do
      m="${w%%:*}"; rest="${w#*:}"; args="${rest%%:*}"; tag="${rest##*:}"
      f="$P/$ds-$m-warm-$b-$tag.f64"
      # shellcheck disable=SC2086
      $NODE layout.mjs "$D" "$ds" "$m" 1 "$f" --init "$P/$base-$m.f64" --map "$base" $args >> "$OUT/runs.jsonl"
      $NODE stability.mjs "$D" "$base" "$P/$base-$m.f64" "$ds" "$f" "$m warm ($tag), +$([ $b = base90 ] && echo 10 || echo 1)%" >> "$OUT/stability.jsonl"
      $NODE evaluate.mjs "$D" "$ds" "$f" | sed "s/^{/{\"method\":\"$m warm $tag $b\",/" >> "$OUT/metrics.jsonl"
    done
  done
done

for ds in labelled453 sub1000 large2953 aug10000; do
  $NODE render.mjs "$D" "$ds" "$OUT/sheet-$ds.png" "$P" $METHODS >> "$OUT/sheets.jsonl"
done
