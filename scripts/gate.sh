#!/usr/bin/env bash
# The PR gate, as one command, fanned out. The rows and their commands are scripts/gate-rows.txt.
# Kind: ci
#
# Every row is independent once the seed is built, so the rows run concurrently and the wall clock
# is the slowest row rather than the sum. Each row's exit code is captured and reported in a table:
# a row is read by its exit code, never by its last line.
#
#   scripts/gate.sh                      # build the seed, then every row
#   scripts/gate.sh --no-build           # every row, on build/vl-compiler.wasm as it stands
#   scripts/gate.sh --fast               # a local pre-push check, not the merge gate
#   scripts/gate.sh --ci <part>          # the rows tagged ci:<part> at $GATE_TIER (CI's checks job)
#   scripts/gate.sh --row <name> [arg...] # one row in the foreground, args appended (CI's other steps)
#   scripts/gate.sh --list               # each row as `<name><TAB><tags>`, for scripts that read the table
set -u
# Everything this gate starts is a preferred OOM victim, ahead of the session that ran it.
[ "$(cat /proc/self/oom_score_adj 2>/dev/null || echo 1000)" -lt 300 ] && echo 300 >/proc/self/oom_score_adj 2>/dev/null
cd "$(dirname "$0")/.."
MODE=all; SEL=""; FAST=0; BUILD=1
case "${1:-}" in
  --list) MODE=list; BUILD=0 ;;
  --row|--ci) MODE=${1#--}; SEL=${2:?"usage: scripts/gate.sh $1 <name>"}; shift 2; BUILD=0 ;;
  --no-build) BUILD=0 ;;
esac
[ "$MODE" = all ] && for a in "$@"; do [ "$a" = --fast ] && FAST=1; done
# A builder worktree runs `--fast`, not the full gate: the merge queue gates every PR on the
# merged tree, so a builder's own full run is spent twice. GATE_IN_WORKTREE=1 overrides.
case "$PWD" in */.claude/worktrees/*) [ "${GATE_IN_WORKTREE:-0}" = 1 ] || [ "$FAST" = 1 ] || [ "$MODE" != all ] || {
  echo "gate.sh: refusing the full gate in a builder worktree ($PWD); run scripts/gate.sh --fast, or set GATE_IN_WORKTREE=1" >&2; exit 2; } ;; esac
# Grade the tree's own std: the host resolves std: from the binary's checkout, which a worktree
# shares with the main repo. Callers may still override.
export VL_STD="${VL_STD:-$PWD/std}"
# An invalid IR-claimed module is a loud rc 70 in every row, never legacy's fallback bytes.
export VL_IR_STRICT=1
# Every row compiles cold, so a compile-cache defect cannot hide a compiler regression. A caller
# that sets VL_NO_CACHE (empty included) keeps its own.
export VL_NO_CACHE="${VL_NO_CACHE-compile}"
# scripts/compat/ stands in for a GNU tool a host lacks (macOS has no `timeout`). It goes last
# on PATH, so wherever the real tool exists it still wins.
export PATH="$PATH:$PWD/scripts/compat"
# $VL_TMP: put every row's temp files in one directory, e.g. one the virus scanner skips.
if [ -n "${VL_TMP:-}" ]; then
  mkdir -p "$VL_TMP"
  if command -v cygpath >/dev/null; then
    export TMPDIR="$(cygpath -u "$VL_TMP")" TMP="$(cygpath -w "$VL_TMP")" TEMP="$(cygpath -w "$VL_TMP")"
  else
    export TMPDIR="$VL_TMP" TMP="$VL_TMP" TEMP="$VL_TMP"
  fi
fi
# macOS's TMPDIR sits under the /var -> /private/var symlink, and tests that compare a path a
# tool printed against the one they made would read two spellings of one directory.
if ! command -v cygpath >/dev/null && [ -n "${TMPDIR:-}" ] && [ -d "$TMPDIR" ]; then
  TMPDIR="$(cd "$TMPDIR" && pwd -P)"; export TMPDIR
fi
LOGS="${TMPDIR:-/tmp}/vl-gate.$$"; mkdir -p "$LOGS"
# The logs are removed when every row passed. A failure keeps them: callers copy the failed rows'
# logs out of $LOGS. GATE_KEEP_LOGS=1 keeps them regardless.
GATE_PASSED=0
trap '[ "$GATE_PASSED" = 1 ] && [ "${GATE_KEEP_LOGS:-0}" != 1 ] && rm -rf "$LOGS"' EXIT
: "${JOBS:=4}"; export JOBS
VL="${VL:-$PWD/scripts/vl-host/target/release/vl}"
SEED="${SEED:-$PWD/build/vl-compiler.wasm}"
TOOLING=""
export VL SEED LOGS TOOLING

# THE ROW TABLE: R_NAME, R_MEM, R_TAGS and R_CMD by index, in the file's order.
ROWS_FILE=scripts/gate-rows.txt
R_NAME=(); R_MEM=(); R_TAGS=(); R_CMD=()
trim() { local s="$1"; s="${s#"${s%%[![:space:]]*}"}"; printf '%s' "${s%"${s##*[![:space:]]}"}"; }
while IFS='|' read -r n m t c; do
  case "$n" in ''|'#'*) continue ;; esac
  R_NAME+=("$(trim "$n")"); R_MEM+=("$(trim "$m")"); R_TAGS+=(" $(trim "$t") "); R_CMD+=("$(trim "$c")")
done < "$ROWS_FILE"
has_tag() { [[ "${R_TAGS[$1]}" == *" $2 "* ]]; }
row_index() { local i; for i in "${!R_NAME[@]}"; do [ "${R_NAME[$i]}" = "$1" ] && { echo "$i"; return 0; }; done
              echo "gate.sh: no row \"$1\" in $ROWS_FILE" >&2; return 1; }

if [ "$MODE" = list ]; then
  for i in "${!R_NAME[@]}"; do printf "%s\t%s\n" "${R_NAME[$i]}" "$(trim "${R_TAGS[$i]}")"; done; GATE_PASSED=1; exit 0
fi
# --row: one row in the foreground, its exit code the gate's.
if [ "$MODE" = row ]; then
  i=$(row_index "$SEL") || exit 2
  if [ $# -gt 0 ]; then ( eval "${R_CMD[$i]}"' "$@"' ); else ( eval "${R_CMD[$i]}" ); fi
  rc=$?; GATE_PASSED=1; exit $rc
fi

# A stale host fails rows on a missing import, which would read as the change's fault.
. scripts/lib/host-stamp.sh
if stamps=$(host_stamp_mismatch "$VL" "$PWD"); then
  echo "gate.sh: stale host: $VL was built from host sources ${stamps% *}, this tree's are ${stamps#* }; run scripts/fetch-host.sh" >&2
  exit 1
fi
# The suites' binaryen: the native release at package.json's version, which writes the same
# bytes as npm's JS build at a fraction of the CPU. Where it cannot be fetched the suites fall
# back to npm's, slower and still correct.
if [ -z "${VL_BINARYEN:-}" ]; then
  if VL_BINARYEN=$(bash scripts/fetch-binaryen.sh); then export VL_BINARYEN
  else unset VL_BINARYEN; echo "gate.sh: no native binaryen; the suites use npm's (slower)" >&2; fi
fi

# THE BUILD IS THE SELF-COMPILE PAIR when it can be. The pair built from the seed on disk is
# `names` (that seed's `--names` build of the source) and `stage4` (what `names` compiles).
# When `stage4` equals `names`' plain bytes, the seed the source builds reproduces itself:
# `stage4` ships, and the `self-compile pair` row grades this pair (SELF_COMPILE_PAIR) instead of
# compiling two more. Anything else (no seed, a build that fails, a codegen change that is not
# yet a fixpoint) takes scripts/refresh-compiler.sh, and the row builds its own pair.
build_from_pair() {
  local pair="$LOGS/pair" s4
  [ -s "$SEED" ] || return 1
  mkdir -p "$pair"
  SEED="$SEED" "$VL" run scripts/self-compile-pair.vl --compiler "$SEED" -- --build "$pair" || return 1
  s4=$(wc -c < "$pair/stage4.wasm")
  cmp -s -n "$s4" "$pair/names.wasm" "$pair/stage4.wasm" || { echo "not a first-level fixpoint"; return 1; }
  printf 'print(6 * 7)\n' > "$pair/hello.vl"
  [ "$("$VL" run "$pair/hello.vl" --compiler "$pair/stage4.wasm" 2>&1)" = 42 ] || { echo "stage4 fails the sanity run"; return 1; }
  cp "$pair/stage4.wasm" "$SEED.gate-tmp" && mv "$SEED.gate-tmp" "$SEED" || return 1
  rm -f "$SEED".*.cwasm
  VL="$VL" scripts/warm-seed.sh "$SEED" && VL="$VL" "$VL" run scripts/record-seed-provenance.vl --compiler "$SEED" -- "$SEED" || return 1
  echo "built $SEED ($(wc -c < "$SEED") bytes) as the self-compile pair's stage 4"
}
# `--fast` skips the `self-compile pair` row, so the pair's two self-compiles buy it nothing: it
# builds the seed with refresh-compiler.sh, whose compile cache makes a rebuild of the seed a lane
# just refreshed one compile. The rows below stay cold (VL_NO_CACHE above).
GATE_SALT=$(cat scripts/gate.sh scripts/row-cache.sh "$ROWS_FILE" | sha256sum | cut -c1-16)
if [ "$BUILD" = 1 ]; then
  echo "== building the seed (everything below reads it) =="
  if [ "$FAST" = 1 ] && env -u VL_NO_CACHE bash scripts/refresh-compiler.sh > "$LOGS/build.log" 2>&1; then
    :
  elif [ "$FAST" = 0 ] && build_from_pair > "$LOGS/build.log" 2>&1; then
    export SELF_COMPILE_PAIR="$LOGS/pair"
  elif ! bash scripts/refresh-compiler.sh >> "$LOGS/build.log" 2>&1; then
    echo "SEED BUILD FAILED — nothing else can be trusted; see $LOGS/build.log"; tail -20 "$LOGS/build.log"; exit 1
  fi
  grep -E 'refreshed|bytes' "$LOGS/build.log" | tail -1
fi

# THE TOOLING COMPILER (compiler/entry_tooling.vl): the default seed leaves the tooling out, so a
# row tagged tooling:<family> needs this build. It is built once, before any row, and only when
# some family's surface is touched (scripts/tooling-surface.sh); every such row shares it.
TOOLING_FAMILIES=()
if [ "$MODE" = all ]; then
  for fam in $(bash scripts/tooling-surface.sh --families); do
    if bash scripts/tooling-surface.sh "$fam"; then TOOLING_FAMILIES+=("$fam"); fi
  done
fi
if [ "${#TOOLING_FAMILIES[@]}" -gt 0 ]; then
  TOOLING="$LOGS/tooling-compiler.wasm"
  echo "== building the tooling compiler (surface: ${TOOLING_FAMILIES[*]}) =="
  if ! "$VL" build compiler/entry_tooling.vl --compiler "$SEED" -o "$TOOLING" > "$LOGS/tooling-build.log" 2>&1; then
    echo "TOOLING COMPILER BUILD FAILED; see $LOGS/tooling-build.log"; tail -20 "$LOGS/tooling-build.log"; exit 1
  fi
fi
tooling_touched() { [[ " ${TOOLING_FAMILIES[*]} " == *" $1 "* ]]; }

NAMES=(); PIDS=(); STARTS=(); MEMS=(); CMDS=()
# WALL is each gate's OWN elapsed, which is why the subshell stamps its finish into
# `$LOGS/<i>.t`: the report loop `wait`s in index order and a job that already exited
# returns instantly, so an elapsed computed there is the loop's clock. No stamp falls back
# to that reading. CPU is the same subshell's `times`, whose second line is its reaped
# children's user+sys — the whole row's process tree, which the box cannot inflate.
# `GATE_MAX_PAR` caps how many rows run at once (0: no cap), for a box shared with a
# foreground user. A row's WALL starts when it launches, not while it queues. The default is
# the core count (every row on a 24-thread box, 4 at once on 4 cores); on Windows it is 6, where
# running every row at once loses to contention (README, "Developing on Windows").
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) : "${GATE_MAX_PAR:=6}" ;; esac
NPROC=$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || echo 0)
GATE_MAX_PAR="${GATE_MAX_PAR:-$NPROC}"; GATE_MAX_PAR="${GATE_MAX_PAR//[!0-9]/}"; GATE_MAX_PAR="${GATE_MAX_PAR:-0}"
# THE MEMORY BUDGET. Rows are admitted while the peak-RSS estimates (the table's MiB) of the
# rows running fit in what the box had free at launch, less earlyoom's 10% and 1 GiB. A row
# that alone exceeds the budget still runs once nothing else does, and a box with the memory
# for every row launches every row. `GATE_MEM_BUDGET_MB`
# overrides the budget, and 0 turns it off. No reading (macOS, Windows) is no budget.
mem_budget_mb() {
  local avail total cg
  avail=$(awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo 2>/dev/null)
  total=$(awk '/^MemTotal:/ { print int($2 / 1024) }' /proc/meminfo 2>/dev/null)
  [ -n "$avail" ] && [ -n "$total" ] || { echo 0; return; }
  if [ -r /sys/fs/cgroup/memory.max ] && cg=$(cat /sys/fs/cgroup/memory.max) && [ "$cg" != max ]; then
    cg=$(( (cg - $(cat /sys/fs/cgroup/memory.current)) / 1048576 )); [ "$cg" -lt "$avail" ] && avail=$cg
  fi
  local b=$(( avail - total / 10 - 1024 )) cap=$(( total * 56 / 100 ))
  # The row estimates (the table's MiB) are peaks of a row alone; rows launched together peak above their sum
  # (a 15 GiB box admitted 12.9 GiB of estimates and the kernel killed a row), so no more than 56% of RAM.
  [ "$b" -le "$cap" ] || b=$cap
  [ "$b" -gt 0 ] || b=1
  echo "$b"
}
GATE_MEM_BUDGET_MB="${GATE_MEM_BUDGET_MB:-$(mem_budget_mb)}"; GATE_MEM_BUDGET_MB="${GATE_MEM_BUDGET_MB//[!0-9]/}"
GATE_MEM_BUDGET_MB="${GATE_MEM_BUDGET_MB:-0}"
SKIPPED=()
# A queued row polls the finish stamps rather than `wait -n`, which bash 3.2 (macOS) lacks and
# which, on bash 5.2, blocks for the NEXT exit when a row exited between the scan and the call.
wait_any() { sleep 0.5; }
# A BSD `date` older than macOS 26 prints `%N` literally; perl's clock stands in there.
if [ "$(date +%N)" != N ]; then now() { date +%s.%N; }
else now() { perl -MTime::HiRes=time -e 'printf "%.6f\n", time'; }; fi
# Queue row <i>. Under `--fast` a `cache` row goes through scripts/row-cache.sh, which replays it
# when no input its trace named changed (ROW_CACHE=0 turns it off).
queue() { local i=$1 n=${R_NAME[$1]} mem=${R_MEM[$1]}
          [ "$n" = "self-compile pair" ] && [ -n "${SELF_COMPILE_PAIR:-}" ] && mem=1400
          NAMES+=("$n"); MEMS+=("$mem")
          if [ "$FAST" = 1 ] && [ "${ROW_CACHE:-1}" != 0 ] && has_tag "$i" cache; then
            CMDS+=("$(printf '%q ' env ROW_CACHE_SALT="$GATE_SALT" bash scripts/row-cache.sh "$n" -- bash -c "${R_CMD[$i]}")")
          else CMDS+=("${R_CMD[$i]}"); fi; }
tier_rank() { case "$1" in proof) echo 0 ;; fast) echo 1 ;; *) echo 2 ;; esac; }
for i in "${!R_NAME[@]}"; do
  if [ "$MODE" = ci ]; then
    has_tag "$i" "ci:$SEL" || continue
    t=$(tr ' ' '\n' <<< "${R_TAGS[$i]}" | sed -n 's/^tier://p')
    [ "$(tier_rank "${GATE_TIER:-full}")" -ge "$(tier_rank "${t:-proof}")" ] || continue
    for x in ${GATE_UNREACHED:-}; do if has_tag "$i" "needs:$x"; then echo "gate.sh: ${R_NAME[$i]} skipped (no change reaches $x)"; continue 2; fi; done
  elif [ "$FAST" = 1 ] && has_tag "$i" slow; then SKIPPED+=("${R_NAME[$i]}"); continue
  fi
  fam=$(tr ' ' '\n' <<< "${R_TAGS[$i]}" | sed -n 's/^tooling://p')
  if [ -n "$fam" ] && ! tooling_touched "$fam"; then
    echo "gate.sh: ${R_NAME[$i]} skipped (no $fam surface change)"; SKIPPED+=("${R_NAME[$i]} (no $fam surface change)"); continue
  fi
  queue "$i"
done
[ "${#CMDS[@]}" -gt 0 ] || { echo "gate.sh: no row is tagged ci:$SEL at tier ${GATE_TIER:-full}" >&2; exit 2; }
# Launch the queued rows in order: the next one starts when a slot is free and its estimate
# fits beside the running rows', so a large row waits for room rather than being passed.
launch() { local i=$1
           STARTS[$i]=$(now)
           ( eval "${CMDS[$i]}" > "$LOGS/$i.log" 2>&1; rc=$?; echo "$rc" > "$LOGS/$i.rc"; now > "$LOGS/$i.t"; times > "$LOGS/$i.cpu"; exit $rc ) &
           PIDS[$i]=$!; }
dispatch() { local i j live used
             for i in "${!CMDS[@]}"; do
               while :; do
                 live=0; used=0
                 for ((j = 0; j < i; j++)); do
                   [ -e "$LOGS/$j.t" ] || { live=$((live + 1)); used=$((used + MEMS[j])); }
                 done
                 [ "$live" = 0 ] && break
                 { [ "$GATE_MAX_PAR" = 0 ] || [ "$live" -lt "$GATE_MAX_PAR" ]; } &&
                   { [ "$GATE_MEM_BUDGET_MB" = 0 ] || [ $((used + MEMS[i])) -le "$GATE_MEM_BUDGET_MB" ]; } && break
                 wait_any
               done
               launch "$i"
             done; }
# `times` prints `<m>m<s>s <m>m<s>s`; sum both into seconds.
cpusec() { local tot=0 p m x
           for p in "$@"; do m=${p%%m*}; x=${p#*m}; x=${x%s}; tot=$(awk -v t="$tot" -v m="$m" -v x="$x" 'BEGIN { print t + m * 60 + x }'); done
           printf '%s' "$tot"; }


# THE OOM WATCH. A kill the kernel made during the run fails the gate, whatever the rows read:
# a test that expected a failure, or a grader that reads a refusal, takes a killed child for one.
. scripts/lib/oom-kills.sh
OOM0=$(oom_kills)
[ -n "$OOM0" ] || echo "gate.sh: no OOM counter is readable here (/proc/vmstat, memory.events); an OOM kill would go unseen"
echo "== $((${#CMDS[@]})) rows, at most $([ "$GATE_MAX_PAR" = 0 ] && echo all || echo "$GATE_MAX_PAR") at once, memory budget $([ "$GATE_MEM_BUDGET_MB" = 0 ] && echo none || echo "${GATE_MEM_BUDGET_MB} MiB") =="
dispatch

FAIL=0
# WALL is contended — every row is measured with all its siblings on the box, so it reads
# up to 3.8x the row's cost and a scheduling decision taken off it is wrong by that much.
# CPU is the row's own user+sys, which contention cannot inflate: WALL/CPU is the waiting,
# so a row that is SLOW (high CPU) and one that is STARVED (high WALL, low CPU) separate.
echo
echo "WALL = elapsed once launched   CPU = the row's own user+sys (WALL>>CPU means starved, not slow)"
printf '%-22s %8s %8s  %s\n' "GATE" "WALL" "CPU" "RESULT"
# A row's rc is the one its subshell wrote to `$LOGS/<i>.rc`, not `wait`'s: on a 32768-pid
# box the polling forks wrap the pid space during a long gate, and once a later child takes a
# finished row's pid, `wait` reports that child (0, or 127 "not a child of this shell").
# `wait`'s status stands only for a row killed before it could write its file.
for i in "${!PIDS[@]}"; do
  wait "${PIDS[$i]}" 2>/dev/null; rc=$?
  [ -s "$LOGS/$i.rc" ] && rc=$(cat "$LOGS/$i.rc")
  fin=$(cat "$LOGS/$i.t" 2>/dev/null)
  [ -n "$fin" ] || fin=$(now)
  el=$(awk -v f="$fin" -v s="${STARTS[$i]}" 'BEGIN { print f - s }')
  cpu=$(cpusec $(tail -1 "$LOGS/$i.cpu" 2>/dev/null))
  [ -n "$cpu" ] || cpu=0
  if [ $rc -eq 0 ]; then printf '%-22s %7.1fs %7.1fs  ok\n' "${NAMES[$i]}" "$el" "$cpu"
  else
    FAIL=1; printf '%-22s %7.1fs %7.1fs  FAILED rc=%d   %s\n' "${NAMES[$i]}" "$el" "$cpu" "$rc" "$LOGS/$i.log"
    [ "$rc" -ge 128 ] && echo "                       ^ rc $rc is a death by signal (the OOM killer, earlyoom or a KILL): not a reading"
  fi
done
# CI reads the logs in the job output: a passing row folded, a failing one open.
if [ "$MODE" = ci ]; then
  for i in "${!PIDS[@]}"; do
    if [ "$(cat "$LOGS/$i.rc" 2>/dev/null)" = 0 ]; then echo "::group::${NAMES[$i]}"; cat "$LOGS/$i.log"; echo "::endgroup::"
    else echo "== ${NAMES[$i]} (failed) =="; cat "$LOGS/$i.log"; fi
  done
fi
OOM1=$(oom_kills)
if [ -n "$OOM0" ] && [ -n "$OOM1" ] && [ "$OOM1" -gt "$OOM0" ]; then
  FAIL=1
  echo "OOM KILL: the kernel killed $((OOM1 - OOM0)) process(es) for memory during this run, so no row's"
  echo "  result is a reading (an expected failure, or a refusal a grader looked for, can be a killed"
  echo "  child). Rerun with a lower GATE_MAX_PAR or GATE_MEM_BUDGET_MB, or on a quieter box."
fi

if [ $FAIL -ne 0 ]; then
  echo; echo "GATE FAILED — logs in $LOGS"; exit 1
fi
GATE_PASSED=1
if [ "$FAST" = 1 ]; then
  echo; echo "FAST TIER PASSED — not the merge gate; skipped: ${SKIPPED[*]}  (logs $([ "${GATE_KEEP_LOGS:-0}" = 1 ] && echo "kept in $LOGS" || echo removed))"
  exit 0
fi
echo; echo "ALL GATES PASS ✅  (logs $([ "${GATE_KEEP_LOGS:-0}" = 1 ] && echo "kept in $LOGS" || echo removed))"
