#!/usr/bin/env bash
# Reproduces the D3d synthetic results from the repository alone. Synthetic data only; no
# database, no network (the local model must be installed: `npm run model:fetch`).
#
# Text fixtures are generated deterministically and must match the committed ones; embeddings go to
# the gitignored cache (.cache/spikes, or $CACHE), shared with D3a–D3c, and are reused while they
# are newer than their fixtures. Results are written to docs/spikes/d3d-hierarchy/results.
#
# The held-out run uses the frozen parameters and criteria in frozen.json; the grid is the
# development set's only.
#
# Usage, from anywhere: fnm exec --using=24 -- bash docs/spikes/d3d-hierarchy/reproduce.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
C="${CACHE:-.cache/spikes}"
N=(node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON)
D3C=docs/spikes/d3c-associations
D3D=docs/spikes/d3d-hierarchy
mkdir -p "$C"

# 1. Text fixtures must match the committed files.
for d in "$D3C" "$D3D"; do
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
embed "$C/d3c-scenarios-embedded.json" "$D3C/fixtures/scenarios.json" "${N[@]}" docs/spikes/d3a-intent/embed.mts "$D3C/fixtures/scenarios.json" "$C/d3c-scenarios-embedded.json"
embed "$C/d3d-scenarios-embedded.json" "$D3D/fixtures/scenarios.json" "${N[@]}" docs/spikes/d3a-intent/embed.mts "$D3D/fixtures/scenarios.json" "$C/d3d-scenarios-embedded.json"

# 3. Development grid, development with the frozen choice, then held-out.
R="$D3D/results"
mkdir -p "$R"
ARGS=("$C/v2.json" "$D3C/fixtures/scenarios.json" "$C/d3c-scenarios-embedded.json" "$D3D/fixtures/scenarios.json" "$C/d3d-scenarios-embedded.json")
"${N[@]}" "$D3D/hierarchy.mts" "${ARGS[@]}" "$R/dev-grid.md" dev --grid > /dev/null
"${N[@]}" "$D3D/hierarchy.mts" "${ARGS[@]}" "$R/dev.md" dev > /dev/null
"${N[@]}" "$D3D/hierarchy.mts" "${ARGS[@]}" "$R/heldout.md" heldout > /dev/null
echo "Done: $R"
