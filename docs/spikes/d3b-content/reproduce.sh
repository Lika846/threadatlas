#!/usr/bin/env bash
# Reproduces the D3a and D3b synthetic results from the repository alone. Synthetic data only;
# no database, no network (the local model must be installed: `npm run model:fetch`).
#
# Text fixtures are generated deterministically; embeddings go to a gitignored cache in the
# project (.cache/spikes, or $CACHE) and are reused while they are newer than their fixtures.
# Results are written to docs/spikes/d3a-intent/results and docs/spikes/d3b-content/results.
#
# Usage, from anywhere: fnm exec --using=24 -- bash docs/spikes/d3b-content/reproduce.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
C="${CACHE:-.cache/spikes}"
N=(node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON)
D3A=docs/spikes/d3a-intent
D3B=docs/spikes/d3b-content
FIX="$D3B/fixtures/scenarios.json"
mkdir -p "$C"

# 1. Text fixtures: D3a's into the cache; D3b's must match the committed file.
"${N[@]}" "$D3A/scenarios.mjs" "$C/d3a-scenarios.json"
"${N[@]}" "$D3B/scenarios.mjs" "$C/d3b-check.json"
cmp -s "$C/d3b-check.json" "$FIX" || { echo "D3b fixtures differ from $FIX: regenerate them with scenarios.mjs and review the change" >&2; exit 1; }

# 2. Embeddings with the production chunker and the local model (reused while up to date).
embed() { # <output> <input> <command...>
  local out=$1 in=$2
  shift 2
  if [ ! -s "$out" ] || [ "$in" -nt "$out" ]; then "$@"; fi
}
embed "$C/v2.json" docs/spikes/mindmap/v2/conversations.json "${N[@]}" docs/spikes/mindmap/v2/embed-v2.mts "$C/v2.json"
embed "$C/d3a-scenarios-embedded.json" "$C/d3a-scenarios.json" "${N[@]}" "$D3A/embed.mts" "$C/d3a-scenarios.json" "$C/d3a-scenarios-embedded.json"
embed "$C/d3b-scenarios-embedded.json" "$FIX" "${N[@]}" "$D3A/embed.mts" "$FIX" "$C/d3b-scenarios-embedded.json"
embed "$C/d3b-aware-embedded.json" "$FIX" "${N[@]}" "$D3B/embed-aware.mts" "$FIX" "$C/d3b-aware-embedded.json"

# 3. D3a.
"${N[@]}" "$D3A/intent.mts" "$C/v2.json" "$C/d3a-scenarios.json" "$C/d3a-scenarios-embedded.json" "$D3A/results/intent.md" > /dev/null

# 4. D3b: classification, then the weighting on each set, then the diagnostic upper bounds.
R="$D3B/results"
mkdir -p "$R"
ARGS=("$C/v2.json" "$C/d3a-scenarios.json" "$C/d3a-scenarios-embedded.json" "$FIX")
"${N[@]}" "$D3B/classify.mts" "$FIX" "$C/d3b-scenarios-embedded.json" "$R/classify.md" > /dev/null
"${N[@]}" "$D3B/content.mts" "${ARGS[@]}" "$C/d3b-scenarios-embedded.json" "$R/content-dev.md" dev --grid > /dev/null
for set in heldout final; do
  "${N[@]}" "$D3B/content.mts" "${ARGS[@]}" "$C/d3b-scenarios-embedded.json" "$R/content-$set.md" "$set" > /dev/null
done
for set in dev heldout final; do
  "${N[@]}" "$D3B/content.mts" "${ARGS[@]}" "$C/d3b-scenarios-embedded.json" "$R/oracle-labels-$set.md" "$set" --truth > /dev/null
  "${N[@]}" "$D3B/content.mts" "${ARGS[@]}" "$C/d3b-aware-embedded.json" "$R/oracle-aware-$set.md" "$set" --truth > /dev/null
done
echo "Done: $D3A/results and $R"
