#!/usr/bin/env bash
# The self-compile fuel of each master commit, recorded after merge and never graded: HEAD's fuel
# against the nearest first-parent ancestor that has a reading, as commit status
# `self-compile-fuel` on HEAD and a line in the run summary. A coalesced range that rose more than
# 0.3% is split by bisection, each measured commit getting its own status, so neither a merge race
# nor a pull request measured without a base master can hide a share (rules-ratchets.md, Fuel drift).
#
#     scripts/fuel-record.sh                      # CI (master-fast): HEAD with its plain fixpoint
#     scripts/fuel-record.sh --parse "<desc>"     # the fuel a status description carries
#     scripts/fuel-record.sh --base <sha> [depth] # "<ancestor> <fuel> <commits>" or nothing
#     scripts/fuel-record.sh --guard-ok <dir>     # exit 0 when the cleanup may remove <dir>
#
# `$REPO` is owner/name; `$VL_BIN` the host. It needs `gh` and the first-parent history.
# Kind: ci
# Siblings: scripts/ci-bisect.sh (bisects a red master push by dispatching CI per commit; this bisects a fuel rise by measuring, and never reds)
set -uo pipefail
CTX=self-compile-fuel
SPLIT_PCT=0.3
MAX_POINTS=6

# The cleanup removes only a directory this script made with mktemp -d (SAFETY RULE, 2026-12-04).
guard_ok() {
  local d="$1" t="${TMPDIR:-/tmp}"
  t="${t%/}"
  case "$d" in
    "$t"/vl-fuelrec.*) ;;
    *) return 1 ;;
  esac
  case "${d#"$t"/vl-fuelrec.}" in
    "" | */* | *..*) return 1 ;;
  esac
  [ -d "$d" ]
}
# The fuel a status description starts with, or nothing.
parse() { printf '%s\n' "$1" | sed -nE 's/^([0-9]+)( .*)?$/\1/p'; }
# The fuel recorded on commit `$1`, or nothing.
recorded() {
  local d
  d=$(gh api "repos/$REPO/commits/$1/statuses?per_page=100" \
    --jq "[.[] | select(.context == \"$CTX\")][0].description // empty" 2>/dev/null) || return 0
  parse "$d"
}
# The nearest first-parent ancestor of `$1` (itself excluded) with a reading, within `$2` commits:
# "<sha> <fuel> <commits from it to $1>".
base_of() {
  local k=0 c f
  for c in $(git rev-list --first-parent -n "${2:-40}" "$1^" 2>/dev/null); do
    k=$((k + 1))
    f=$(recorded "$c")
    if [ -n "$f" ]; then echo "$c $f $k"; return 0; fi
  done
}
pct() { awk -v a="$1" -v b="$2" 'BEGIN { printf "%+.2f", 100 * (a - b) / b }'; }

case "${1:-}" in
  --parse) parse "${2:-}"; exit 0 ;;
  --base) base_of "${2:?--base takes a commit}" "${3:-40}"; exit 0 ;;
  --guard-ok) guard_ok "${2:?--guard-ok takes a directory}"; exit $? ;;
esac

ROOT=$(pwd)
VL="${VL_BIN:-$ROOT/scripts/vl-host/target/release/vl}"
# The plain fixpoint, the seed the ledger's readings are taken with (scripts/self-compile-time.sh).
SEED="$ROOT/$(scripts/fixpoint-seed.sh build/vl-compiler.wasm)"
REPO="${REPO:?REPO is owner/name}"
WORK=$(mktemp -d "${TMPDIR:-/tmp}/vl-fuelrec.XXXXXX")
cleanup() { if guard_ok "$WORK"; then rm -rf -- "$WORK"; fi; }
trap cleanup EXIT

# Guest fuel of compiler `$2` compiling the tree at `$1`, caches off.
fuel_of() {
  (cd "$1" && VL_STD="$1/std" VL_FUEL=1 VL_COMPILE_CACHE=0 VL_NO_CACHE=1 \
    timeout 1200 "$VL" build compiler/entry.vl -o "$WORK/o.wasm" --compiler "$2" 2>&1 \
    | sed -n 's/^\[fuel\] guest: //p' | head -1)
}
# The fuel of commit `$1`'s tree at its own fixpoint, reached from HEAD's seed in two compiles.
fuel_at() {
  local t="$WORK/t-$1"
  mkdir -p "$t" && git archive "$1" | tar -x -C "$t" || return 0
  (cd "$t" && VL_STD="$t/std" timeout 1200 "$VL" build compiler/entry.vl -o "$t/l1.wasm" --compiler "$SEED" \
    && VL_STD="$t/std" timeout 1200 "$VL" build compiler/entry.vl -o "$t/l2.wasm" --compiler "$t/l1.wasm") \
    >/dev/null 2>&1 || return 0
  fuel_of "$t" "$t/l2.wasm"
}
post() { # sha fuel description-tail
  gh api -X POST "repos/$REPO/statuses/$1" -f state=success -f context="$CTX" \
    -f description="$2 $3" >/dev/null 2>&1 || echo "fuel-record: could not post on $1"
}
say() { echo "$1"; [ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "$1" >> "$GITHUB_STEP_SUMMARY"; return 0; }

HEAD_SHA=$(git rev-parse HEAD)
# The fuel engine's sidecar warmed first: Cranelift costs time, never fuel.
printf 'print(1)\n' > "$WORK/warm.vl"
VL_FUEL=1 timeout 600 "$VL" build "$WORK/warm.vl" -o "$WORK/warm.wasm" --compiler "$SEED" >/dev/null 2>&1
F=$(fuel_of "$ROOT" "$SEED")
if [ -z "$F" ]; then say "fuel-record: no reading for $HEAD_SHA (the self-compile failed)"; exit 0; fi
read -r B BF K <<< "$(base_of "$HEAD_SHA")"
if [ -z "${B:-}" ]; then
  post "$HEAD_SHA" "$F" "(no recorded ancestor)"
  say "self-compile fuel $F at ${HEAD_SHA:0:9}: no recorded ancestor within 40 commits"
  exit 0
fi
P=$(pct "$F" "$BF")
post "$HEAD_SHA" "$F" "($P% on ${B:0:9} over $K commit(s))"
say "self-compile fuel $F at ${HEAD_SHA:0:9}: $P% on $BF at ${B:0:9}, over $K commit(s)"

# A range past the split threshold is bisected: each midpoint measured, recorded and recursed
# into while its half still rose past it, at most MAX_POINTS readings.
[ "$K" -gt 1 ] || exit 0
awk -v p="$P" -v t="$SPLIT_PCT" 'BEGIN { exit !(p + 0 > t) }' || exit 0
mapfile -t RANGE < <(git rev-list --first-parent --reverse "$B..$HEAD_SHA^")
points=0
split() { # lo-index lo-fuel hi-index hi-fuel (indices into RANGE; -1 = B, ${#RANGE[@]} = HEAD)
  local lo=$1 lf=$2 hi=$3 hf=$4 mid mf
  [ $((hi - lo)) -gt 1 ] || return 0
  awk -v a="$hf" -v b="$lf" -v t="$SPLIT_PCT" 'BEGIN { exit !(100 * (a - b) / b > t) }' || return 0
  [ "$points" -lt "$MAX_POINTS" ] || { say "fuel-record: stopped at $MAX_POINTS readings"; return 0; }
  mid=$(((lo + hi) / 2))
  mf=$(fuel_at "${RANGE[$mid]}")
  points=$((points + 1))
  [ -n "$mf" ] || { say "fuel-record: no reading for ${RANGE[$mid]:0:9}"; return 0; }
  post "${RANGE[$mid]}" "$mf" "(bisected for ${HEAD_SHA:0:9})"
  say "  bisect: $mf at ${RANGE[$mid]:0:9} ($(pct "$mf" "$lf")% on its lower end)"
  split "$lo" "$lf" "$mid" "$mf"
  split "$mid" "$mf" "$hi" "$hf"
}
split -1 "$BF" "${#RANGE[@]}" "$F"
exit 0
