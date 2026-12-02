#!/usr/bin/env bash
# Reproduces the D3c synthetic results from the repository alone. Synthetic data only; no
# database, no network (the local model must be installed: `npm run model:fetch`).
#
# Text fixtures are generated deterministically and must match the committed ones; embeddings go to
# the gitignored cache (.cache/spikes, or $CACHE), shared with D3a and D3b, and are reused while
# they are newer than their fixtures. Results are written to docs/spikes/d3c-associations/results.
#
# The held-out run uses the frozen parameters and criteria in frozen.json; the grid is the
# development set's only.
#
# Usage, from anywhere: fnm exec --using=24 -- bash docs/spikes/d3c-associations/reproduce.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
C="${CACHE:-.cache/spikes}"
N=(node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON)
D3A=docs/spikes/d3a-intent
D3B=docs/spikes/d3b-content
D3C=docs/spikes/d3c-associations
mkdir -p "$C"

# 1. Text fixtures: D3a's into the cache; D3b's and D3c's must match the committed files.
"${N[@]}" "$D3A/scenarios.mjs" "$C/d3a-scenarios.json"
for d in "$D3B" "$D3C"; do
  "${N[@]}" "$d/scenarios.mjs" "$C/check.json"
  cmp -s "$C/check.json" "$d/fixtures/scenarios.json" || { echo "fixtures differ from $d/fixtures/scenarios.json: regenerate them with scenarios.mjs and review the change" >&2; exit 1; }
done

# 2. Embeddings with the production chunker and the local model (reused while up to date).
embed() { # <output> <input> <command...>
  local out=$1 in=$2
  shift 2
  if [ ! -s "$out" ] || [ "$in" -nt "$out" ]; then "$@"; fi
}
embed "$C/v2.json" docs/spikes/mindmap/v2/conversations.json "${N[@]}" docs/spikes/mindmap/v2/embed-v2.mts "$C/v2.json"
embed "$C/d3a-scenarios-embedded.json" "$C/d3a-scenarios.json" "${N[@]}" "$D3A/embed.mts" "$C/d3a-scenarios.json" "$C/d3a-scenarios-embedded.json"
embed "$C/d3b-scenarios-embedded.json" "$D3B/fixtures/scenarios.json" "${N[@]}" "$D3A/embed.mts" "$D3B/fixtures/scenarios.json" "$C/d3b-scenarios-embedded.json"
embed "$C/d3c-scenarios-embedded.json" "$D3C/fixtures/scenarios.json" "${N[@]}" "$D3A/embed.mts" "$D3C/fixtures/scenarios.json" "$C/d3c-scenarios-embedded.json"

# 3. Development grid, development with the frozen choice, then held-out.
R="$D3C/results"
mkdir -p "$R"
ARGS=("$C/v2.json" "$C/d3a-scenarios.json" "$C/d3a-scenarios-embedded.json" "$D3B/fixtures/scenarios.json" "$C/d3b-scenarios-embedded.json" "$D3C/fixtures/scenarios.json" "$C/d3c-scenarios-embedded.json")
"${N[@]}" "$D3C/associations.mts" "${ARGS[@]}" "$R/dev-grid.md" dev --grid > /dev/null
"${N[@]}" "$D3C/associations.mts" "${ARGS[@]}" "$R/dev.md" dev > /dev/null
"${N[@]}" "$D3C/associations.mts" "${ARGS[@]}" "$R/heldout.md" heldout > /dev/null
echo "Done: $R"
