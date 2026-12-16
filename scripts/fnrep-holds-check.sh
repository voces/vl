#!/usr/bin/env bash
# The FNREP hold ratchet against this tree's base (rules-ratchets.md): `fnrep-shadow.vl --holds
# --tsv` read at the base's tree and at this one, graded by `arch-ratchets.vl --compare --owner
# fnrep-holds:`. A reason that rose must be named, with its exact rise, as row
# `fnrep-holds:<reason>` in an entry this change adds under scripts/ratchet-ledger.d/. No committed
# baseline (coordinator ruling, 2026-12-05). The base is arch-ratchets-check.vl's (same knobs:
# RATCHET_BASE, RATCHET_BASE_REF). Run it from the checkout root.
#
#     scripts/fnrep-holds-check.sh [--compiler <seed.wasm>]
#
# The base reading builds the base's shadow compiler with this tree's seed. `$FNREP_SHADOW_COMPILER`,
# when set, is this tree's shadow compiler, already built. `$FNREP_HOLDS_BASE_TSV`, when set, caches
# the base reading: a non-empty file there is read instead of measuring, and an absent one is written.
# Kind: ratchet
# Siblings: scripts/arch-ratchets-check.vl reads text counters with no compile; this reading needs a
# shadow build per side, so it runs only where CI's fnrep-shadow job runs.
set -euo pipefail

ROOT=$(pwd)
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
VL="${VL_BIN:-$ROOT/scripts/vl-host/target/release/vl}"
case "$VL" in /*) ;; *) VL="$ROOT/$VL" ;; esac
SEED="$ROOT/build/vl-compiler.wasm"
if [ "${1:-}" = --compiler ] && [ $# -gt 1 ]; then SEED="$2"; fi
case "$SEED" in /*) ;; *) SEED="$ROOT/$SEED" ;; esac
BASE=$("$VL" run "$HERE/arch-ratchets-check.vl" --compiler "$SEED" -- --resolve | awk '$1 == "base" { print $2 }')
[ -n "$BASE" ] || { echo "fnrep-holds: no base"; exit 2; }

WORK=$(mktemp -d "${TMPDIR:-/tmp}/vl-ratchet.XXXXXX")
cleanup() { if "$VL" run "$HERE/arch-ratchets-check.vl" --compiler "$SEED" -- --guard-ok "$WORK"; then rm -rf -- "$WORK"; fi; }
trap cleanup EXIT

# The base's compiler, std and population, read by this tree's script.
CACHED="${FNREP_HOLDS_BASE_TSV:-}"
if [ -n "$CACHED" ] && [ -s "$CACHED" ]; then
  echo "fnrep-holds: the base reading from $CACHED"
  cp "$CACHED" "$WORK/base.tsv"
else
  mkdir -p "$WORK/tree"
  git archive "$BASE" compiler std tests/cases/closures | tar -x -C "$WORK/tree"
  (cd "$WORK/tree" && VL_BIN="$VL" VL_STD="$WORK/tree/std" FNREP_SHADOW_COMPILER= FNREP_SHADOW_SEED="$SEED" \
    "$VL" run "$HERE/fnrep-shadow.vl" --compiler "$SEED" -- --holds --tsv) > "$WORK/base.tsv" \
    || { echo "fnrep-holds: the base reading ($BASE) failed"; cat "$WORK/base.tsv"; exit 1; }
  if [ -n "$CACHED" ]; then cp "$WORK/base.tsv" "$CACHED"; fi
fi
VL_BIN="$VL" FNREP_SHADOW_SEED="$SEED" "$VL" run "$HERE/fnrep-shadow.vl" --compiler "$SEED" -- --holds --tsv \
  > "$WORK/head.tsv" || { echo "fnrep-holds: the head reading failed"; cat "$WORK/head.tsv"; exit 1; }

ENTRIES=()
while IFS= read -r f; do [ -n "$f" ] && ENTRIES+=("$f"); done < <("$VL" run "$HERE/arch-ratchets-check.vl" --compiler "$SEED" -- --entries "$BASE")
echo "fnrep-holds: base $BASE; entries this change adds: ${#ENTRIES[@]}"
"$VL" run "$HERE/arch-ratchets.vl" --compiler "$SEED" -- --compare "$WORK/base.tsv" "$WORK/head.tsv" \
  --owner fnrep-holds: "${ENTRIES[@]}"
