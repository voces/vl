#!/usr/bin/env bash
# THE L2 TRIPWIRE: the candidate compiling the compiler, in guest FUEL. Fails past the per-PR tier
# (+1%) on the BASE MASTER the tree was built on (that base's own L2, measured from its fixpoint and
# cached, or $SELF_COMPILE_BASE_FUEL), past the committed baseline's factor (1.5x), and when the
# live set nears the heap's cap. The rise on the ledgered baseline is printed as the cumulative
# line and reds only at the factor; past +3% it is reported for the coordinator's next drift
# refresh, which attributes it by measurement. A rise a
# PR owns is accepted by `--write-baseline` in that PR with a line in
# scripts/self-compile-ledger.txt naming the PR and the mechanism; the check refuses a baseline
# whose fuel the ledger's last line does not name.
# Kind: ratchet
#
# MEMORY, beside fuel, on the same base: the PEAK LIVE SET after a collection is printed beside the
# base's, not graded: where the collections fall moves it by several percent with no holder
# (rules-ratchets.md). The heap-headroom cap below still fails, and allocations are graded.
#
# ALLOCATION, beside them: the count and the field bytes of every guest allocation the candidate
# makes compiling the compiler (`scripts/alloc-census.vl --self`, counters the census rewrites into
# the seed, so no engine, heap or load moves them). Each fails past the per-PR tier (+1%) on the
# base's own reading; accepted like fuel. They also catch a compiler that allocates more per byte
# it keeps, which the heap's collection count reads only coarsely. Whether an allocation cut is KEPT is decided by paired
# wall runs, never here (profiling-the-compiler.md, Guards).
#
# It is a tripwire, not a measurement. A cost regression does not slow the SOURCE, it
# slows the compiler BUILT from it — stage 3 runs the old compiler and stays fast, so an
# L1-only check is vacuous for this class (CLAUDE.md, "A COST REGRESSION SHOWS UP ONE
# BOOTSTRAP STEP LATE"; one ungated collect pass can read 32 s at L1 against 321 s at L2).
# The shape family in tests/vl-scaling/scaling_shape.test.vl is the instrument that
# says WHICH axis; this one only says the bootstrap got dearer.
#
# FUEL, NOT CPU SECONDS. `$VL_FUEL=1` makes the host meter the guest in wasmtime fuel, about
# one unit per guest instruction: a COUNT, the same on every run of the same seed over the
# same source however busy the box is. The CPU-second version of this row read 6.3 s idle
# and 26.8-27.6 s at load 40-50 on docs-only PRs whose seed was master's own fixpoint, past
# a 4x line whose factor was mostly there to pay for contention. With the contention gone
# the factor only has to pay for the compiler GROWING between re-baselines, so it is 1.5x —
# tighter than the old line ever was on a quiet box. CPU is still printed, and not graded.
#
#   scripts/self-compile-time.sh                   # grade
#   scripts/self-compile-time.sh --write-baseline  # after a real change in cost lands
#   scripts/self-compile-time.sh --pair <dir>      # grade the stage 4 scripts/self-compile-pair.vl built
#   scripts/self-compile-time.sh --phases          # also print the fuel per pipeline phase
#   SELF_COMPILE_BASE=<commit>|none                # the per-PR base (default: merge-base with origin/master)
#   SELF_COMPILE_BASE_FUEL=<fuel>                  # that base's L2 fuel, when the caller measured it
#   SELF_COMPILE_BASE_LIVE_KIB=<kib>               # that base's peak live set (else the baseline's)
#   SELF_COMPILE_BASE_ALLOCS=<n>                   # that base's allocation count (else the baseline's)
#   SELF_COMPILE_BASE_ALLOC_BYTES=<bytes>          # that base's allocated field bytes (else the baseline's)
#   SELF_COMPILE_BASE_SEED=<wasm>                  # that base's fixpoint seed, saving its first rebuild
#   SELF_COMPILE_BASE_TRUST_CACHE=1                # take the base's fixpoint and readings from a cached entry
#   SELF_COMPILE_EMIT=<file>                       # on a pass, write the candidate's readings there (scripts/early-base-status.sh)
#
# ON THE NATIVE `vl` ($VL writes no seed) one census reads both: the instructions that the candidate runs on Node, which are
# wasmtime's fuel, and its allocations, and what it built proves the fixpoint. There is no live set to read: that is
# wasmtime's collector's.
#
# THE PHASE SPLIT is printed, never graded: the run's fuel shared out by guest-profile sample
# (scripts/perf/profile-phases.vl), so a rise can be read by phase. The pair's stage 4 is already
# profiled on a `--names` seed, so `--pair` prints it free; `--phases` builds that seed first.
set -euo pipefail
WRITE=0; PAIR=""; PHASES=0
while [ $# -gt 0 ]; do
  case "$1" in
    --write-baseline) WRITE=1; shift ;;
    --pair) PAIR="${2:?--pair takes a directory}"; shift 2 ;;
    --phases) PHASES=1; shift ;;
    *) echo "usage: scripts/self-compile-time.sh [--write-baseline] [--pair <dir>] [--phases]"; exit 2 ;;
  esac
done
cd "$(dirname "$0")/.."

VL="${VL:-scripts/vl-host/target/release/vl}"
# The self-compile's collector is a CHOICE, not the default's accident: pinned by
# scripts/self-compile-gc.sh, so this row times the build the other self-compile rows run.
# Fuel does not depend on the collector; the heap headroom below does.
. scripts/self-compile-gc.sh
SEED="${SEED:-$(scripts/fixpoint-seed.sh build/vl-compiler.wasm)}"
SRC="${SRC:-compiler/entry.vl}"
BASELINE="${BASELINE:-scripts/self-compile-baseline.json}"
LEDGER="${LEDGER:-scripts/self-compile-ledger.txt}"
# Read from the baseline file, so the committed number and the committed band travel
# together and `--write-baseline` cannot silently change the band.
FACTOR="${FACTOR:-$(awk -F'[:,]' '/"factor"/{gsub(/[^0-9.]/, "", $2); print $2}' "$BASELINE")}"
TIER="${TIER:-$(awk -F'[:,]' '/"tier"/{gsub(/[^0-9.]/, "", $2); print $2}' "$BASELINE")}"
[ -n "$TIER" ] || TIER=0.01

[ -x "$VL" ] || { echo "missing vl binary: $VL (cd scripts/vl-host && cargo build --release)"; exit 1; }
NATIVE=0; HOST="$VL"
"$VL" seed > /dev/null 2>&1 || { NATIVE=1; HOST="${VL_NATIVE:-build/vl-native}"; }
[ "$NATIVE" = 0 ] || [ -z "$PAIR" ] && [ "$NATIVE$PHASES" != 11 ] \
  || { echo "self-compile-time: --pair and --phases read wasmtime's profiler, which the native vl has none of"; exit 2; }
[ -f "$SEED" ] || { echo "missing seed: $SEED (scripts/refresh-compiler.sh)"; exit 1; }

WORK="$(mktemp -d)"
BASE_BG=""
trap '[ -z "$BASE_BG" ] || wait "$BASE_BG" 2>/dev/null; rm -rf "$WORK"' EXIT

# The candidate's allocation census is a second self-compile of the same seed and source, with
# no input from the fuel run below, so it runs beside it: the readings are counts, which load
# cannot move.
# The allocation census of seed $1 compiling $SRC, run from the checkout $2 (its compiler/ and
# std/, all that a base's has): "<count> <bytes>". The fuel run proves the output, so the census
# skips its reference run.
# $ALLOC_CENSUS names the census command (a test's stand-in prints a canned row). One census runs at
# a time: beside a fueled build of the candidate and one of the base, a second overruns 16 GiB.
ROOT=$(pwd)
ALLOC_CENSUS="${ALLOC_CENSUS:-$(realpath "$VL") run $ROOT/scripts/alloc-census.vl --}"
# On the native `vl` also what it built, to $4, and the instructions that took, to $4.fuel as the host's `[fuel]` line.
alloc_of() {
  local seed="$1" dir="$2" err="${3:-$WORK/ac.err}" out="${4:-$WORK/ac.wasm}" more="" vl row n b w
  [ "$NATIVE" = 0 ] || more="--work --out $out"
  vl=$(realpath "$VL")
  until mkdir "$WORK/census.lock" 2> /dev/null; do sleep 1; done
  # shellcheck disable=SC2086
  row=$(cd "$dir" && VL="$vl" AC_GUEST="$ROOT/scripts/lib/guest.mjs" timeout 900 $ALLOC_CENSUS \
    --json --no-same-output $more --self "$seed" "$SRC" 2> "$err" | tail -1) || { rmdir "$WORK/census.lock"; return 1; }
  rmdir "$WORK/census.lock"
  n=$(printf '%s' "$row" | sed -n 's/.*"total_count":\([0-9][0-9]*\).*/\1/p')
  b=$(printf '%s' "$row" | sed -n 's/.*"total_bytes":\([0-9][0-9]*\).*/\1/p')
  [ -n "$n" ] && [ -n "$b" ] || return 1
  if [ "$NATIVE" = 1 ]; then
    w=$(printf '%s' "$row" | sed -n 's/.*"work":\([0-9][0-9]*\).*/\1/p')
    [ -n "$w" ] || return 1
    echo "[fuel] guest: $w" > "$out.fuel"
  fi
  echo "$n $b"
}
( alloc_of "$(realpath "$SEED")" "$ROOT" "$WORK/ac.cand.err" "$WORK/l2.wasm" > "$WORK/ac.cand" ) &
CAND_ALLOC_PID=$!

# THE BASE'S MEASUREMENT RUNS BESIDE THE CANDIDATE'S: when no
# reading of the base is to be had from its commit status, the base's rebuilds are the last
# job of the run, and they need nothing from the candidate. They are single-threaded after their
# JIT, so they start here and are collected where the grade needs them; every reading is a count,
# which load does not move.
# PER-PR: against the base master this tree was built on, so a
# batch reds on its own rise and never on master's drift. The base is $SELF_COMPILE_BASE_FUEL, or
# the L2 fuel of $SELF_COMPILE_BASE (a commit; default: the merge-base of HEAD and origin/master)
# compiling its own compiler/ from its fixpoint seed. With no base to be had, the per-PR tier is
# graded on the ledgered baseline, as before, and says so.
# THE CACHE is keyed by that fixpoint seed's hash with the base's tree, $SRC and this host, and an
# entry is read only while its stored seed is that seed byte for byte: a seed from another lineage
# fixes the same tree at other bytes and other fuel. $SELF_COMPILE_BASE_SEED (the base's fixpoint)
# skips rebuilding it; otherwise rung 1 builds it every run and only the fueled rebuild caches.
# A base entry's key: the base's compiler/ tree, its fixpoint seed, this host and the build env.
BF_ROOT="${XDG_CACHE_HOME:-$HOME/.cache}/vl/base-fuel-seed"
bf_key() { # <tree> <seed>
  { echo "$1"; sha256sum < "$2"; sha256sum < "$HOST"; echo "$SRC $VL_COMPILE_GC $VL_COMPILE_GC_HEAP"; } \
    | sha256sum | cut -c1-24
}
# A cached fixpoint of <tree>: an entry whose key recomputes from its own seed, so the tree, the
# host and the env match. Read only under $SELF_COMPILE_BASE_TRUST_CACHE=1, which ci.yml sets
# where the cache holds only the entry the base commit's own master push wrote; elsewhere another
# lineage's fixpoint of the tree could be read in place of the one this seed builds.
bf_lookup() { # <tree>
  local d
  for d in "$BF_ROOT"/*/; do
    [ -s "$d/seed.wasm" ] && [ "$(bf_key "$1" "$d/seed.wasm")" = "$(basename "$d")" ] \
      && { echo "${d%/}/seed.wasm"; return 0; }
  done
  return 1
}
base_fuel() {
  local ref="$1" tree key cache dir fix climb=0 census built counted am a1 a2
  tree=$(git rev-parse --verify --quiet "$ref:compiler") || { echo "base $ref: no compiler/ tree" >&2; return 1; }
  dir="$WORK/base"; mkdir -p "$dir"
  # std/ too, which the census reads an import from; a base without one archives none.
  git archive "$ref" compiler package.json $(git ls-tree --name-only "$ref" std) | tar -x -C "$dir" \
    || { echo "base $ref: exporting its tree failed" >&2; return 1; }
  # Built from inside the exported tree by the same relative path as the candidate's $SRC: the
  # path is compiled in, so another spelling of it costs other fuel.
  local vl seed; vl=$(realpath "$VL"); seed=$(realpath "$SEED")
  if [ -n "${SELF_COMPILE_BASE_SEED:-}" ]; then
    fix=$(realpath "$SELF_COMPILE_BASE_SEED") || return 1
  elif [ "${SELF_COMPILE_BASE_TRUST_CACHE:-0}" = 1 ] && fix=$(bf_lookup "$tree"); then
    echo "base $ref: its fixpoint and readings from cache entry $(basename "$(dirname "$fix")")" >&2
  else
    # Rung 1: this seed builds the base compiler. The fueled rebuild below proves it the base's
    # fixpoint, or, when this tree's codegen differs from the base's, builds the next rung to try.
    # A rung that fails names itself and the tail of what it printed, so the fallback below
    # is never silent about why there was no base to grade against.
    ( cd "$dir" || exit 1
      timeout 600 "$vl" build "$SRC" -o "$WORK/b1.wasm" --compiler "$seed" > /dev/null 2> "$WORK/rung.err" ) \
      || { echo "base $ref: rung 1 (this seed builds the base compiler) failed:" >&2; head -n 20 "$WORK/rung.err" >&2; return 1; }
    fix="$WORK/b1.wasm"; climb=1
  fi
  while :; do
    key=$(bf_key "$tree" "$fix") || return 1
    cache="$BF_ROOT/$key"
    # An entry from before the memory readings has no live set: measured again. One from before the
    # allocation readings takes its census alone.
    if [ -s "$cache/fuel" ] && [ -s "$cache/live" ]; then
      if cmp -s "$cache/seed.wasm" "$fix"; then
        if [ ! -s "$cache/allocs" ]; then
          am=$(alloc_of "$fix" "$dir") || return 1
          read -r a1 a2 <<< "$am"; echo "$a1" > "$cache/allocs"; echo "$a2" > "$cache/alloc_bytes"
        fi
        echo "$(cat "$cache/fuel") $(cat "$cache/live") $(cat "$cache/allocs") $(cat "$cache/alloc_bytes")"; return 0
      fi
      echo "base $ref: cache entry $key holds another seed; measured again" >&2
    fi
    # Fueled: the fixpoint builds the base compiler again, which is the base's L2, with its
    # allocation census beside it (both are counts, which load does not move).
    ( alloc_of "$fix" "$dir" "$WORK/ac.base.err" "$WORK/b3.wasm" > "$WORK/ac.base" ) &
    census=$!
    built=0; counted=0
    [ "$NATIVE" = 1 ] || ( cd "$dir" || exit 1
      VL_FUEL=1 timeout 600 "$vl" build "$WORK/warm.vl" -o "$WORK/base-warm.wasm" --compiler "$fix" > /dev/null 2>&1
      VL_FUEL=1 VL_GC_STATS=1 \
        timeout 900 "$vl" build "$SRC" -o "$WORK/b3.wasm" --compiler "$fix" \
        > /dev/null 2> "$WORK/bt" ) || built=$?
    wait "$census" || counted=$?
    if [ "$NATIVE" = 1 ]; then
      [ "$counted" = 0 ] || { echo "base $ref: its counted rebuild failed:" >&2; tail -n 20 "$WORK/ac.base.err" >&2; return 1; }
      { cat "$WORK/b3.wasm.fuel"; echo "peak live after a collection: 0 KiB"; } > "$WORK/bt"
    fi
    [ "$built" = 0 ] \
      || { echo "base $ref: the fueled rebuild failed, rc $built:" >&2; tail -n 20 "$WORK/bt" >&2; return 1; }
    cmp -s "$fix" "$WORK/b3.wasm" && break
    [ "$climb" = 1 ] || { echo "base $ref: its seed does not rebuild itself, not a fixpoint" >&2; return 1; }
    climb=0; mv "$WORK/b3.wasm" "$WORK/b2.wasm"; fix="$WORK/b2.wasm"
  done
  local f l; f=$(awk '/^\[fuel\] guest: [0-9]+$/{print $3}' "$WORK/bt")
  l=$(sed -n 's/.*peak live after a collection: \([0-9][0-9]*\) KiB.*/\1/p' "$WORK/bt")
  [ -n "$f" ] && [ -n "$l" ] \
    || { echo "base $ref: the fueled rebuild printed no fuel or live set:" >&2; tail -n 20 "$WORK/bt" >&2; return 1; }
  [ "$counted" = 0 ] \
    || { echo "base $ref: its allocation census failed:" >&2; tail -n 20 "$WORK/ac.base.err" >&2; return 1; }
  read -r a1 a2 < "$WORK/ac.base"
  mkdir -p "$cache" && cp "$fix" "$cache/seed.wasm" && echo "$f" > "$cache/fuel" \
    && echo "$l" > "$cache/live" \
    && echo "$a1" > "$cache/allocs" && echo "$a2" > "$cache/alloc_bytes"
  echo "$f $l $a1 $a2"
}
BASEREF="${SELF_COMPILE_BASE:-$("$ROOT/scripts/ci-merge-base.sh")}"
BASE_BG=""
BASE_NEEDED=0
if [ -z "${SELF_COMPILE_BASE_FUEL:-}" ] && [ -n "$BASEREF" ] && [ "$BASEREF" != none ] && [ "$WRITE" = 0 ]; then
  BASE_NEEDED=1
  # The grade's own exemptions (below) that need no base reading: a tree that is its own base, and
  # a tree whose baseline the base's differs from.
  if [ "$(git rev-parse "$BASEREF" 2>/dev/null)" = "$(git rev-parse HEAD 2>/dev/null)" ] \
    && git diff --quiet HEAD -- compiler package.json 2>/dev/null; then BASE_NEEDED=0; fi
  EARLYBL=$(git show "$BASEREF:$BASELINE" 2>/dev/null | awk -F'[:,]' '/"fuel"/{gsub(/[^0-9]/, "", $2); print $2}' || true)
  if [ -n "$EARLYBL" ] && [ "$EARLYBL" != "$(awk -F'[:,]' '/"fuel"/{gsub(/[^0-9]/, "", $2); print $2}' "$BASELINE")" ]; then BASE_NEEDED=0; fi
fi
if [ "$BASE_NEEDED" = 1 ]; then
  printf 'print(1)\n' > "$WORK/warm.vl"
  ( rc=0; base_fuel "$BASEREF" > "$WORK/base.m" 2> "$WORK/base.err" || rc=$?; echo "$rc" > "$WORK/base.rc" ) &
  BASE_BG=$!
fi

if [ -n "$PAIR" ]; then
  # The pair's stage 4 is this row's L2 build: the candidate compiling the compiler under
  # VL_FUEL=1 VL_GC_STATS=1. Its compiler is the seed's `--names` build, whose custom sections
  # add no fuel, and its profiler ticks add none either; its CPU also pays the profiler and a
  # fresh sidecar, which is why CPU is not graded.
  [ -f "$PAIR/stage4.time" ] || { echo "missing $PAIR/stage4.time (vl run scripts/self-compile-pair.vl -- --build $PAIR)"; exit 1; }
  cp "$PAIR/stage4.time" "$WORK/t"
  [ -s "$PAIR/profile.json" ] && cp "$PAIR/profile.json" "$WORK/profile.json"
else
# The candidate is measured at its fixpoint, as the base is: a seed that is not one (the fast tier
# ships compile 1's output) carries an older compiler's codegen, and its fuel and live set are that
# compiler's. The measured run's output is the next rung, so when it differs from the seed the run
# is taken again from it, at most twice, and the allocation census follows it.
measure_candidate() {
  if [ "$NATIVE" = 1 ]; then
    wait "$CAND_ALLOC_PID" || { echo "L2 self-compile FAILED:"; cat "$WORK/ac.cand.err"; exit 1; }
    { cat "$WORK/l2.wasm.fuel"; echo "peak live after a collection: 0 KiB"; } > "$WORK/t"
    return
  fi
  # WARM THE FUEL ENGINE'S `.cwasm` SIDECAR FIRST, untimed. A fuel engine compiles the seed to
  # different code and caches it under its own sidecar; a fresh seed has none, and Cranelift
  # costs CPU but no fuel, so this only keeps the printed CPU honest.
  printf 'print(1)\n' > "$WORK/warm.vl"
  VL_FUEL=1 timeout 600 "$VL" build "$WORK/warm.vl" -o "$WORK/warm.wasm" --compiler "$SEED" > /dev/null 2>&1

  # The seed was refreshed from the current source, so this IS stage 4: the candidate
  # compiling the compiler. `timeout` bounds the BUILD, never the shell around it — a
  # killed shell leaves the build re-parented to init at 90% of a core (CLAUDE.md,
  # "timeout KILLS THE SHELL, NOT THE BUILD").
  # Under `--phases` the build runs on the seed's `--names` build, which costs the same fuel, so its
  # profile's frames carry names; the profiler's ticks add no fuel.
  L2SEED="$SEED"; PROFENV=""
  if [ "$PHASES" = 1 ]; then
    timeout 300 "$VL" build "$SRC" -o "$WORK/names.wasm" --names --compiler "$SEED" > /dev/null 2>&1 \
      || { echo "--phases: the --names build failed"; exit 1; }
    VL_FUEL=1 timeout 600 "$VL" build "$WORK/warm.vl" -o "$WORK/warm.wasm" --compiler "$WORK/names.wasm" > /dev/null 2>&1
    L2SEED="$WORK/names.wasm"; PROFENV="VL_PROFILE_GUEST=$WORK/profile.json VL_PROFILE_GUEST_FUEL=1"
  fi
  { time -p env VL_FUEL=1 VL_GC_STATS=1 $PROFENV \
      timeout 900 "$VL" build "$SRC" -o "$WORK/l2.wasm" --compiler "$L2SEED"; } \
    2> "$WORK/t" || { echo "L2 self-compile FAILED (rc above; 124 is a real hang)"; cat "$WORK/t"; exit 1; }
}
for rung in 1 2 3; do
  measure_candidate
  cmp -s "$SEED" "$WORK/l2.wasm" && break
  [ "$rung" = 3 ] && { echo "L2 self-compile: the seed's output still differs after two more rungs, not a fixpoint"; exit 1; }
  echo "L2 self-compile: $SEED is not this tree's fixpoint; measuring again from its output (rung $((rung + 1)))"
  wait "$CAND_ALLOC_PID" 2>/dev/null || true
  cp "$WORK/l2.wasm" "$WORK/cand$rung.wasm"; SEED="$WORK/cand$rung.wasm"
  ( alloc_of "$(realpath "$SEED")" "$ROOT" "$WORK/ac.cand.err" "$WORK/l2.wasm" > "$WORK/ac.cand" ) &
  CAND_ALLOC_PID=$!
done
fi
CPU=$(awk '/^user/{u=$2} /^sys/{s=$2} END{printf "%.1f", u + s}' "$WORK/t")
FUEL=$(awk '/^\[fuel\] guest: [0-9]+$/{print $3}' "$WORK/t")
[ -n "$FUEL" ] || { echo "this host prints no \`[fuel]\` line (it predates \$VL_FUEL); rebuild scripts/vl-host"; exit 1; }

# HEAP HEADROOM: this run's peak live set, sampled by its own collections, against what a copying heap can hold (scripts/heap-headroom.vl). Not a ratchet: the live
# set may grow, it may not approach the cap unnoticed.
LIVE_KIB=$(sed -n 's/.*peak live after a collection: \([0-9][0-9]*\) KiB.*/\1/p' "$WORK/t")
[ -n "$LIVE_KIB" ] || { echo "this host prints no peak live set under \$VL_GC_STATS=1; rebuild scripts/vl-host"; exit 1; }
wait "$CAND_ALLOC_PID" || { echo "the allocation census of the candidate failed:"; cat "$WORK/ac.cand.err"; exit 1; }
read -r ALLOCS ALLOC_BYTES < "$WORK/ac.cand"
[ -n "$ALLOC_BYTES" ] || { echo "the allocation census of the candidate failed:"; cat "$WORK/ac.cand.err"; exit 1; }
[ "$NATIVE" = 1 ] || "$VL" run scripts/heap-headroom.vl -- grade "$WORK/t"

if [ "$WRITE" = 1 ]; then
  [ "$NATIVE" = 0 ] || LIVE_KIB=$(awk -F'[:,]' '/"peak_live_kib"/{gsub(/[^0-9]/, "", $2); print $2}' "$BASELINE")
  COMMIT=$(git rev-parse --short HEAD 2>/dev/null || echo unknown)
  printf '{\n"fuel": %s,\n"peak_live_kib": %s,\n"alloc_count": %s,\n"alloc_bytes": %s,\n"factor": %s,\n"tier": %s,\n"commit": "%s",\n"note": "candidate compiles the compiler, VL_FUEL=1 guest fuel: a count, so load cannot move it; the peak live set beside it, sampled by its own collections; the count and field bytes of its allocations (scripts/alloc-census.vl). A rise past the tier is accepted with scripts/self-compile-time.sh --write-baseline and a line in scripts/self-compile-ledger.txt; write it from a fixpoint seed"\n}\n' \
    "$FUEL" "$LIVE_KIB" "$ALLOCS" "$ALLOC_BYTES" "$FACTOR" "$TIER" "$COMMIT" > "$BASELINE"
  echo "wrote $BASELINE: fuel $FUEL, peak live $LIVE_KIB KiB, allocations $ALLOCS ($ALLOC_BYTES bytes) (${CPU}s CPU, not recorded)"
  echo "now add its line to $LEDGER: $FUEL<TAB>$COMMIT<TAB><PR><TAB><delta and mechanism><TAB>$ALLOCS<TAB>$ALLOC_BYTES"
  exit 0
fi

BASE=$(awk -F'[:,]' '/"fuel"/{gsub(/[^0-9]/, "", $2); print $2}' "$BASELINE")
# The ledger's last entry must be the baseline's own: a baseline rewritten without a line saying
# why is refused, whatever the fuel reads.
LAST=$(awk -F'\t' '!/^#/ && NF >= 4 {f = $1} END {print f}' "$LEDGER" 2>/dev/null || true)
if [ "$LAST" != "$BASE" ]; then
  echo "SELF-COMPILE LEDGER: $BASELINE holds fuel $BASE, but the last line of $LEDGER names"
  echo "  '${LAST:-nothing}'. A baseline rewrite carries one ledger line: fuel, commit, PR, mechanism."
  exit 1
fi
LIMIT=$(awk -v b="$BASE" -v f="$FACTOR" 'BEGIN{printf "%.0f", b * f}')
PCT=$(awk -v c="$FUEL" -v b="$BASE" 'BEGIN{printf "%+.1f", 100 * (c - b) / b}')
# CUMULATIVE: against the ledgered baseline. Reported; it reds only past the 1.5x factor.
echo "L2 self-compile fuel $FUEL (${PCT}% cumulative on baseline $BASE, trips past $LIMIT = ${FACTOR}x); ${CPU}s CPU, not graded"
if [ -s "$WORK/profile.json" ]; then
  echo "L2 self-compile fuel by phase (printed, not graded):"
  "$VL" run scripts/perf/profile-phases.vl -- "$WORK/profile.json" --fuel "$FUEL" --weighted 2>&1 || true
fi
awk -v c="$FUEL" -v l="$LIMIT" 'BEGIN{exit !(c > l)}' && {
  echo "SELF-COMPILE COST TRIPWIRE: fuel $FUEL is over ${FACTOR}x the $BASE baseline."
  echo "  Fuel is a count of guest work, so a busy box is NOT the explanation. A pass is"
  echo "  probably scaling with the program rather than with its input. Rank the run by"
  echo "  self time (docs/internals/profiling-the-compiler.md), and read"
  echo "  tests/vl-scaling/scaling_shape.test.vl's failures for which axis. If the cost is accepted,"
  echo "  or the compiler genuinely got cheaper, re-baseline in the same PR with"
  echo "  scripts/self-compile-time.sh --write-baseline"
  exit 1
}
DRIFT="${DRIFT:-0.03}"
awk -v c="$FUEL" -v b="$BASE" -v d="$DRIFT" 'BEGIN{exit !(c > b * (1 + d))}' && {
  echo "  CUMULATIVE DRIFT past +$(awk -v d="$DRIFT" 'BEGIN{printf "%g", 100 * d}')% on the ledgered baseline: reported, not graded. The coordinator's next"
  echo "  drift refresh attributes the rise by measurement first (rules-ratchets.md, Fuel drift)."
}

# A default base behind origin/master's tip grades this tree against the merges since too: warned,
# not red, since a branch may truly sit on an older master. A stale local origin/master hides it.
TIP=$(git rev-parse --verify --quiet origin/master 2>/dev/null || true)
if [ -z "${SELF_COMPILE_BASE:-}" ] && [ -n "$BASEREF" ] && [ -n "$TIP" ] \
  && [ "$(git rev-parse "$BASEREF")" != "$TIP" ]; then
  LAG=$(git rev-list --count --first-parent "$BASEREF..$TIP" 2>/dev/null || echo "?")
  echo "WARNING: graded against a base $LAG merges old: base $(git rev-parse --short "$BASEREF"), origin/master $(git rev-parse --short "$TIP"); run git fetch, or pass SELF_COMPILE_BASE"
fi
PRBASE="${SELF_COMPILE_BASE_FUEL:-}"; PRFROM="base fuel given"
PRLIVE="${SELF_COMPILE_BASE_LIVE_KIB:-}"
PRALLOCS="${SELF_COMPILE_BASE_ALLOCS:-}"; PRALLOCB="${SELF_COMPILE_BASE_ALLOC_BYTES:-}"
# A RISE THIS TREE ACCEPTS: its baseline is not its base's, and the
# ledger's last line (which names that fuel, checked above) is one this tree adds, naming this PR
# when the PR is known ($SELF_COMPILE_PR, else a pull request's $GITHUB_REF). The per-PR tier then
# grades the readings it accepted, ahead of any base reading; a changed baseline that fails this reds.
if [ -n "$BASEREF" ] && [ "$BASEREF" != none ]; then
  BASEBL=$(git show "$BASEREF:$BASELINE" 2>/dev/null | awk -F'[:,]' '/"fuel"/{gsub(/[^0-9]/, "", $2); print $2}' || true)
  if [ -n "$BASEBL" ] && [ "$BASEBL" != "$BASE" ]; then
    LASTLINE=$(awk -F'\t' '!/^#/ && NF >= 4 {l = $0} END {print l}' "$LEDGER")
    LASTPR=$(printf '%s\n' "$LASTLINE" | cut -f3)
    PRNUM="${SELF_COMPILE_PR:-$(printf '%s' "${GITHUB_REF:-}" | sed -n 's|^refs/pull/\([0-9][0-9]*\)/.*|\1|p')}"
    WHY=""
    if grep -qxF -- "$LASTLINE" < <(git show "$BASEREF:$LEDGER" 2>/dev/null); then
      WHY="the ledger's last line is already on the base, so this tree adds none"
    elif [ -n "$PRNUM" ] && [ "$LASTPR" != "#$PRNUM" ]; then
      WHY="the ledger's last line names $LASTPR, and this is #$PRNUM"
    fi
    if [ -n "$WHY" ]; then
      echo "SELF-COMPILE BASELINE: this tree moves $BASELINE from fuel $BASEBL to $BASE, but $WHY."
      echo "  A rise is accepted in the PR that owns it: --write-baseline from a fixpoint seed, and a"
      echo "  new last line in $LEDGER naming the PR and the mechanism."
      exit 1
    fi
    PRBASE="$BASE"; PRFROM="the baseline this tree accepts, ledgered by ${LASTPR:-its last line}"
    PRLIVE=""; PRALLOCS=""; PRALLOCB=""
  fi
fi
# A tree that is its own base (master itself, compiler/ unedited) is graded on its own reading.
if [ -z "$PRBASE" ] && [ -n "$BASEREF" ] && [ "$BASEREF" != none ] \
  && [ "$(git rev-parse "$BASEREF" 2>/dev/null)" = "$(git rev-parse HEAD 2>/dev/null)" ] \
  && git diff --quiet HEAD -- compiler package.json 2>/dev/null; then
  PRBASE="$FUEL"; PRLIVE="$LIVE_KIB"; PRALLOCS="$ALLOCS"; PRALLOCB="$ALLOC_BYTES"
  PRFROM="the tree is its own base"
  # Recorded as this commit's base entry, which ci.yml saves on a master push for the pull
  # requests based on it; only from a seed that rebuilt itself, and not from the --names build.
  if [ "$PHASES" = 0 ] && [ -z "$PAIR" ] && cmp -s "$SEED" "$WORK/l2.wasm"; then
    BFDIR="$BF_ROOT/$(bf_key "$(git rev-parse HEAD:compiler)" "$SEED")"
    mkdir -p "$BFDIR" && cp "$SEED" "$BFDIR/seed.wasm" && echo "$FUEL" > "$BFDIR/fuel" \
      && echo "$LIVE_KIB" > "$BFDIR/live" \
      && echo "$ALLOCS" > "$BFDIR/allocs" && echo "$ALLOC_BYTES" > "$BFDIR/alloc_bytes" \
      && echo "recorded this commit's base entry $(basename "$BFDIR")"
  fi
fi
if [ -z "$PRBASE" ] && [ -n "$BASEREF" ] && [ "$BASEREF" != none ]; then
  [ -f "$WORK/warm.vl" ] || printf 'print(1)\n' > "$WORK/warm.vl"
  if [ -n "$BASE_BG" ]; then
    wait "$BASE_BG" || true
    BASE_BG=""
    cat "$WORK/base.err" >&2
    if [ "$(cat "$WORK/base.rc" 2>/dev/null || echo 1)" = 0 ]; then BASEM=$(cat "$WORK/base.m"); else BASEM=""; fi
  else
    BASEM=$(base_fuel "$BASEREF") || BASEM=""
  fi
  if [ -n "$BASEM" ]; then
    read -r PRBASE PRLIVE PRALLOCS PRALLOCB <<< "$BASEM"
    PRFROM="base $(git rev-parse --short "$BASEREF")"
  else
    PRBASE=""
  fi
fi
if [ -z "$PRBASE" ] && { [ -z "$BASEREF" ] || [ "$BASEREF" = none ]; } \
  && [ "${GITHUB_EVENT_NAME:-}" = pull_request ]; then
  echo "L2 self-compile fuel: CANNOT MEASURE, this pull request's checkout has no merge-base with origin/master (ci-merge-base.sh's stderr above says why); not graded on the ledgered baseline"
  exit 2
fi
if [ -z "$PRBASE" ]; then
  PRBASE="$BASE"; PRFROM="ledgered baseline (no base master to measure)"
fi
# A base given by fuel alone, or the ledgered fallback, grades memory on the baseline's readings.
[ -n "$PRLIVE" ] || PRLIVE=$(awk -F'[:,]' '/"peak_live_kib"/{gsub(/[^0-9]/, "", $2); print $2}' "$BASELINE")
[ -n "$PRALLOCS" ] || PRALLOCS=$(awk -F'[:,]' '/"alloc_count"/{gsub(/[^0-9]/, "", $2); print $2}' "$BASELINE")
[ -n "$PRALLOCB" ] || PRALLOCB=$(awk -F'[:,]' '/"alloc_bytes"/{gsub(/[^0-9]/, "", $2); print $2}' "$BASELINE")
PRPCT=$(awk -v c="$FUEL" -v b="$PRBASE" 'BEGIN{printf "%+.2f", 100 * (c - b) / b}')
echo "L2 self-compile fuel per PR: ${PRPCT}% on $PRBASE ($PRFROM), per-PR tier +$(awk -v t="$TIER" 'BEGIN{printf "%g", 100 * t}')%"
TIERLIM=$(awk -v b="$PRBASE" -v t="$TIER" 'BEGIN{printf "%.0f", b * (1 + t)}')
awk -v c="$FUEL" -v l="$TIERLIM" 'BEGIN{exit !(c > l)}' && {
  echo "SELF-COMPILE FUEL ROSE ${PRPCT}% on its base (per-PR tier +$(awk -v t="$TIER" 'BEGIN{printf "%g", 100 * t}')%): fuel $FUEL against"
  echo "  $PRBASE ($PRFROM). Find the mechanism (profile the self-compile, docs/internals/"
  echo "  profiling-the-compiler.md) and fix it, or accept it in this PR: run, from a fixpoint seed,"
  echo "  scripts/self-compile-time.sh --write-baseline, and add its line to $LEDGER."
  exit 1
}
awk -v c="$FUEL" -v b="$PRBASE" -v t="$TIER" 'BEGIN{exit !(c < b * (1 - t))}' &&
  echo "  fell ${PRPCT}% on its base: the PR that earned it may lower the baseline (--write-baseline and a ledger line)"

# MEMORY, on the same base as fuel: the peak live set, printed and not graded (header).
if [ "$NATIVE" = 1 ]; then
  :
elif [ -z "$PRLIVE" ]; then
  echo "L2 self-compile peak live $LIVE_KIB KiB: no base reading"
else
  LIVEPCT=$(awk -v c="$LIVE_KIB" -v b="$PRLIVE" 'BEGIN{printf "%+.2f", 100 * (c - b) / b}')
  echo "L2 self-compile peak live per PR: ${LIVEPCT}% ($LIVE_KIB KiB on $PRLIVE), printed, not graded"
fi

# ALLOCATION, on the same base: the count and the field bytes, each past +1%.
ALLOC_TIER=0.01
if [ -z "$PRALLOCS" ] || [ -z "$PRALLOCB" ]; then
  echo "L2 self-compile allocations $ALLOCS ($ALLOC_BYTES bytes): no base reading, not graded"
else
  ALLOCFAIL=0
  # One reading against its base: prints its line, and sets ALLOCFAIL past the tier.
  alloc_row() {
    local what="$1" now="$2" was="$3" pct
    pct=$(awk -v c="$now" -v b="$was" 'BEGIN{printf "%+.2f", 100 * (c - b) / b}')
    echo "L2 self-compile $what per PR: ${pct}% ($now on $was, $PRFROM), per-PR tier +$(awk -v t="$ALLOC_TIER" 'BEGIN{printf "%g", 100 * t}')%"
    if awk -v c="$now" -v b="$was" -v t="$ALLOC_TIER" 'BEGIN{exit !(c > b * (1 + t))}'; then
      echo "SELF-COMPILE $what ROSE ${pct}%: $now against $was ($PRFROM). Find the sites"
      echo "  (vl run scripts/alloc-census.vl -- --self <seed> compiler/entry.vl --sites) and fix it, or accept it"
      echo "  here with --write-baseline from a fixpoint seed and a ledger line."
      ALLOCFAIL=1
    fi
  }
  alloc_row allocations "$ALLOCS" "$PRALLOCS"
  alloc_row "allocated bytes" "$ALLOC_BYTES" "$PRALLOCB"
  [ "$ALLOCFAIL" = 0 ] || exit 1
fi
# The candidate's readings, for scripts/early-base-status.sh: a tree measured at its plain fixpoint.
[ -z "${SELF_COMPILE_EMIT:-}" ] || printf 'fuel=%s live=%s allocs=%s bytes=%s\n' "$FUEL" "$LIVE_KIB" "$ALLOCS" "$ALLOC_BYTES" > "$SELF_COMPILE_EMIT"
echo "self-compile time ok"
