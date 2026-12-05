#!/usr/bin/env bash
# The PR gate, as ONE command, fanned out.
# Kind: ci
#
# Every gate below is independent once the seed is built, so they run concurrently and the
# wall clock is the slowest one rather than the sum. That matters: a merge gate that takes
# longer than a coffee stops being run, and the census after-pass this replaces took ~35
# MINUTES — it was re-deriving, on every merge, a population whose behavioural content
# compresses 169x (250,238 cells -> 1,477 behavioural classes; see
# scripts/silent-sweep/distilled/README.md). The distilled corpus asks the same question in
# under ten seconds, so it is IN the gate rather than beside it.
#
# Each gate's exit code is captured and reported in a table. That is deliberate: the rule
# "read a gate by its exit code, never by `tail -1`" is a rule people forget, so this makes
# it structural — `lint-self.sh` interleaves two halves and only its own summary line means
# both passed, and a pipeline's rc is the LAST command's, which has silently masked a
# failure in this repo before.
#
#   scripts/gate.sh              # everything
#   scripts/gate.sh --no-build   # reuse build/vl-compiler.wasm as it stands
set -u
# Everything this gate starts is a preferred OOM victim, ahead of the session that ran it.
[ "$(cat /proc/self/oom_score_adj 2>/dev/null || echo 1000)" -lt 300 ] && echo 300 >/proc/self/oom_score_adj 2>/dev/null
cd "$(dirname "$0")/.."
# A builder worktree runs `--fast`, not the full gate: the merge queue gates every PR on the
# merged tree, so a builder's own full run is spent twice. GATE_IN_WORKTREE=1 overrides.
case "$PWD" in */.claude/worktrees/*) [ "${GATE_IN_WORKTREE:-0}" = 1 ] || [[ " $* " == *" --fast "* ]] || {
  echo "gate.sh: refusing the full gate in a builder worktree ($PWD); run scripts/gate.sh --fast, or set GATE_IN_WORKTREE=1" >&2; exit 2; } ;; esac
# Pin std: to THE TREE BEING GRADED. The host resolves std: from the BINARY's
# checkout, and a worktree's binary is a symlink to the main repo's — so without
# this, every gate that shells the CLI grades a std-touching branch against the
# WRONG std (measured 2026-09-01: the toString rename's lint-self failed on
# "toString is not exported" read from the main repo's pre-rename std, while the
# same command with VL_STD pinned passed). Callers may still override.
export VL_STD="${VL_STD:-$PWD/std}"
# An invalid IR-claimed module is a loud rc 70 in every row, never legacy's fallback bytes.
export VL_IR_STRICT=1
# Every row compiles cold: a compile-cache defect must not hide a compiler regression, nor a
# regression be served from the cache (incremental-compilation-design.md §4.2, gate 4). The
# cache's own tests turn it back on per spawn.
export VL_NO_COMPILE_CACHE=1
# scripts/compat/ stands in for a GNU tool a host lacks (macOS has no `timeout`). It goes LAST
# on PATH, so wherever the real tool exists (Linux, CI) it still wins and nothing changes.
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
# The logs are removed when every row passed (177 dirs had piled up in a day). A failure keeps
# them: callers copy the failed rows' logs out of $LOGS. GATE_PASSED is set only on the two
# passing exits below; GATE_KEEP_LOGS=1 keeps them regardless.
GATE_PASSED=0
trap '[ "$GATE_PASSED" = 1 ] && [ "${GATE_KEEP_LOGS:-0}" != 1 ] && rm -rf "$LOGS"' EXIT
: "${JOBS:=4}"; : "${DENO_JOBS:=4}"; export JOBS DENO_JOBS
# The native binary and the seed, for the rows written in VL. One row is today
# (`seed size`, ported from Python); the paths are the ones every suite derives.
VL="${VL:-$PWD/scripts/vl-host/target/release/vl}"
SEED="${SEED:-$PWD/build/vl-compiler.wasm}"
# The suites' binaryen: the native release at package.json's version, which writes the same
# bytes as npm's JS build at a fraction of the CPU (npm's was ~60% of ci-native's, 2026-10-17).
# Where it cannot be fetched the suites fall back to npm's, slower and still correct.
if [ -z "${VL_BINARYEN:-}" ]; then
  if VL_BINARYEN=$(bash scripts/fetch-binaryen.sh); then export VL_BINARYEN
  else unset VL_BINARYEN; echo "gate.sh: no native binaryen; the suites use npm's (slower)" >&2; fi
fi

# THE BUILD IS THE SELF-COMPILE PAIR when it can be. The pair built from the seed on disk is
# `names` (that seed's `--names` build of the source) and `stage4` (what `names` compiles).
# When `stage4` equals `names`' plain bytes, the seed the source builds reproduces itself:
# `stage4` ships, and the `self-compile pair` row grades this pair (SELF_COMPILE_PAIR) instead of
# compiling two more. Two self-compiles in series, where refresh plus the row's pair was three.
# Anything else (no seed, a build that fails, a codegen change that is not yet a fixpoint)
# takes scripts/refresh-compiler.sh as before, and the row builds its own pair.
build_from_pair() {
  local pair="$LOGS/pair" s4
  [ -s "$SEED" ] || return 1
  mkdir -p "$pair"
  SEED="$SEED" bash scripts/self-compile-pair.sh --build "$pair" || return 1
  s4=$(wc -c < "$pair/stage4.wasm")
  cmp -s -n "$s4" "$pair/names.wasm" "$pair/stage4.wasm" || { echo "not a first-level fixpoint"; return 1; }
  printf 'print(6 * 7)\n' > "$pair/hello.vl"
  [ "$("$VL" run "$pair/hello.vl" --compiler "$pair/stage4.wasm" 2>&1)" = 42 ] || { echo "stage4 fails the sanity run"; return 1; }
  cp "$pair/stage4.wasm" "$SEED.gate-tmp" && mv "$SEED.gate-tmp" "$SEED" || return 1
  rm -f "$SEED".*.cwasm
  VL="$VL" scripts/warm-seed.sh "$SEED" && VL="$VL" scripts/record-seed-provenance.sh "$SEED" || return 1
  echo "built $SEED ($(wc -c < "$SEED") bytes) as the self-compile pair's stage 4"
}
if [ "${1:-}" != "--no-build" ]; then
  echo "== building the seed (everything below reads it) =="
  if build_from_pair > "$LOGS/build.log" 2>&1; then
    export SELF_COMPILE_PAIR="$LOGS/pair"
  elif ! bash scripts/refresh-compiler.sh >> "$LOGS/build.log" 2>&1; then
    echo "SEED BUILD FAILED — nothing else can be trusted; see $LOGS/build.log"; tail -20 "$LOGS/build.log"; exit 1
  fi
  grep -E 'refreshed|bytes' "$LOGS/build.log" | tail -1
fi

# THE TOOLING COMPILER (compiler/entry_tooling.vl): the default seed leaves the tooling out, so a
# row that grades a tool needs this build. It is built once, before any row, and only when some
# family's surface is touched (scripts/tooling-surface.sh); every such row shares it.
TOOLING=""; TOOLING_FAMILIES=()
for fam in $(bash scripts/tooling-surface.sh --families); do
  if bash scripts/tooling-surface.sh "$fam"; then TOOLING_FAMILIES+=("$fam"); fi
done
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
# twice the core count, which is every row on a 24-thread box; on Windows it is 6, where
# running every row at once loses to contention (README, "Developing on Windows").
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) : "${GATE_MAX_PAR:=6}" ;; esac
NPROC=$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || echo 0)
GATE_MAX_PAR="${GATE_MAX_PAR:-$((2 * NPROC))}"; GATE_MAX_PAR="${GATE_MAX_PAR//[!0-9]/}"; GATE_MAX_PAR="${GATE_MAX_PAR:-0}"
# THE MEMORY BUDGET. Rows are admitted while the peak-RSS estimates (`row_mem`, MiB) of the
# rows running fit in what the box had free at launch, less earlyoom's 10% and 1 GiB. A row
# that alone exceeds the budget still runs once nothing else does. On a 15 GiB box all at
# once peaked past 20 GiB in estimates and OOM-killed `self-compile pair` (2026-11-07); a
# box with the memory for every row launches every row, as before. `GATE_MEM_BUDGET_MB`
# overrides the budget, and 0 turns it off. No reading (macOS, Windows) is no budget.
mem_budget_mb() {
  local avail total cg
  avail=$(awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo 2>/dev/null)
  total=$(awk '/^MemTotal:/ { print int($2 / 1024) }' /proc/meminfo 2>/dev/null)
  [ -n "$avail" ] && [ -n "$total" ] || { echo 0; return; }
  if [ -r /sys/fs/cgroup/memory.max ] && cg=$(cat /sys/fs/cgroup/memory.max) && [ "$cg" != max ]; then
    cg=$(( (cg - $(cat /sys/fs/cgroup/memory.current)) / 1048576 )); [ "$cg" -lt "$avail" ] && avail=$cg
  fi
  local b=$(( avail - total / 10 - 1024 )); [ "$b" -gt 0 ] || b=1
  echo "$b"
}
# Peak RSS of each row's whole process tree with the row running alone, on 4 cores and 15 GiB,
# rounded up (refactor-notes/2026-11-24-ir-claims-heavy-witnesses.md). `filed witnesses` is a cold
# run; `self-compile pair` builds two self-compiles at ~4 GiB each unless the build handed it one.
row_mem() {
  case "$1" in
    "filed witnesses") echo 9600 ;;
    "ci-native") echo 4800 ;;
    "self-compile pair") [ -n "${SELF_COMPILE_PAIR:-}" ] && echo 1400 || echo 4700 ;;
    "lint-self + fmt") echo 3600 ;;
    "distilled corpus") echo 4800 ;;
    "rep-fuzz") echo 1600 ;;
    "fnval generator") echo 1200 ;;
    "oracle adoptions") echo 1200 ;;
    "inst generator") echo 1200 ;;
    "typed generator") echo 1200 ;;
    "deno task test") echo 4300 ;;
    "plumb-shape cost") echo 1400 ;;
    "scaling shape") echo 1000 ;;
    "capability probes"|"kind-ladder sets") echo 800 ;;
    "dead-export budget"|"render-parse budget") echo 600 ;;
    "late demands"|"phase state") echo 500 ;;
    "row fit") echo 1500 ;;
    "lsp typecheck"|"inventory refs") echo 400 ;;
    *) echo 200 ;;
  esac
}
GATE_MEM_BUDGET_MB="${GATE_MEM_BUDGET_MB:-$(mem_budget_mb)}"; GATE_MEM_BUDGET_MB="${GATE_MEM_BUDGET_MB//[!0-9]/}"
GATE_MEM_BUDGET_MB="${GATE_MEM_BUDGET_MB:-0}"
# `--fast`: a local pre-push check, NOT the merge gate. It skips the rows whose cost is the
# slow tail of the gate (whole-corpus grades, timing measurements, the fixpoints, the full
# native suite) and ends with a line no merge tooling reads as a pass.
FAST=0
for a in "$@"; do [ "$a" = --fast ] && FAST=1; done
SLOW_ROWS="|ci-native|scaling shape|filed witnesses|distilled corpus|baseline freshness|self-compile pair|rep-fuzz|plumb-shape cost|vl instruments tests|vl seed tests|"
SKIPPED=()
# A queued row polls the finish stamps rather than `wait -n`, which bash 3.2 (macOS) lacks and
# which, on bash 5.2, blocks for the NEXT exit when a row exited between the scan and the call.
wait_any() { sleep 0.5; }
# A BSD `date` older than macOS 26 prints `%N` literally; perl's clock stands in there.
if [ "$(date +%N)" != N ]; then now() { date +%s.%N; }
else now() { perl -MTime::HiRes=time -e 'printf "%.6f\n", time'; }; fi
run() { if [ "$FAST" = 1 ] && [[ "$SLOW_ROWS" == *"|$1|"* ]]; then SKIPPED+=("$1"); return 0; fi
        NAMES+=("$1"); MEMS+=("$(row_mem "$1")"); shift; CMDS+=("$(printf '%q ' "$@")"); }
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

# THE SUITE ROWS' FILE SETS, derived here so each file runs in exactly ONE row: 46 ran
# twice and 2 ran three times, which is that much extra contention on the two rows whose
# verdict IS a measurement (`scaling shape`, `self-compile time`). gate.sh only — deno.json
# and ci.yml keep the full set, CI running them as separate jobs (pass-2 survey §7).
#
# A file the three single-file rows below own leaves both lists, so the dedicated row is
# the only place it runs. vl_scaling_shape_test.ts is the one that must: its runtime pairs
# grade a CPU RATIO, and measured concurrently with itself that grades the box (its compile
# pairs grade guest fuel, which load cannot move). The other two are pure
# file scans — no seed, no SELFHOST_NATIVE_ALIGN — so they run identically wherever they land.
OWN_ROW=$'tests/vl_scaling_shape_test.ts\ntests/vl_inventory_refs_test.ts\ntests/vl_no_conflict_markers_test.ts'
# Filtered in bash, not with `--ignore`: `--ignore` next to an explicit multi-glob file
# LIST is order-sensitive (measured: the same flag, same files, excluded the file with one
# argument order and not another).
CI_NATIVE=$(ls tests/selfhost_native_*_test.ts tests/vl_*_test.ts | grep -vxF "$OWN_ROW")
DEDUPE=$(printf '%s\n%s\n' "$CI_NATIVE" "$OWN_ROW" | sort -u | paste -sd, -)

# ROW 1 TAKES THE COMPLEMENT. `deno task test` is the row that gives way, not ci-native:
# every `ignore:` in the 57 files reading SELFHOST_NATIVE_ALIGN is a NEGATIVE gate, so
# ci-native's face is a strict SUPERSET, and the other 46 run identically either way.
#
# $CI_NATIVE is deliberately UNQUOTED — the word split on its newlines is what
# turns the list into argv, and they hold `tests/<name>.ts` and nothing else. Through a
# `bash -c` instead, every newline would be a COMMAND separator (measured: 78 of
# ci-native's 79 files ran as commands, rc=126).
# THE CORPUS ORACLE (tests/cases_wasm_{0..3}_test.ts) is the V8 face of the ~5,300-fixture
# tests/cases corpus, and it carries the corpus's content here: @error message text and spans,
# @warning/@hint/@info, and an error-tier lint on a case that declares none. Neither face covers
# the other: ci-native's selfhost_native_align_test.ts alone grades the CLI's diagnostic STAGE
# and the whole-graph `vl check` of a multi-file case (a mutation of each reds one face only).
# GATE_V8_CORPUS=0 drops the oracle from row 1 (checks-suites runs it in CI).
ORACLE=$(ls tests/cases_wasm_*_test.ts | paste -sd, -)
[ "${GATE_V8_CORPUS:-1}" = 1 ] && ROW1_IGNORE="$DEDUPE" || ROW1_IGNORE="$DEDUPE,$ORACLE"
# shellcheck disable=SC2086
run "deno task test"           deno test --preload tests/support/signal_guard.ts -A --no-check --parallel --ignore="$ROW1_IGNORE" tests/
# shellcheck disable=SC2086
run "ci-native"                env SELFHOST_NATIVE_ALIGN=1 deno test --preload tests/support/signal_guard.ts -A --no-check --parallel $CI_NATIVE
# Root deno.json excludes lsp/ and every suite runs --no-check, so a type error
# in lsp/src/*.ts is invisible to all the other gates (esbuild strips types
# without checking). Mirrors ci.yml's "Type-check (lsp)" step.
# --node-modules-dir=none: resolve the mapped npm deps from deno's own cache,
# never from node_modules — the check then grades identically in CI (npm ci
# layout), the main checkout, and agent worktrees (node_modules symlinked or
# absent). Measured 2026-09-01: byonm graded three different answers across
# those three layouts under deno 2.9.6's nearest-manifest rule.
run "lsp typecheck"            deno check --node-modules-dir=none --config lsp/deno.json lsp/src/*.ts
# Same hole, for lint: root deno.json's top-level `exclude` drops lsp/ from the
# "deno lint" row below too, silently — even a path passed explicitly on the
# CLI is skipped. lsp/deno.json carries no exclude, so linting through it sees
# lsp/src/ and lsp/scripts/. Mirrors ci.yml's "Lint (lsp)" step.
run "lsp lint"                 deno lint --config lsp/deno.json lsp/src/ lsp/scripts/
# THE SELF-COMPILE PAIR: the native fixpoint, the L2 fuel and heap tripwire, and the survey's
# share rows, read off ONE pair of self-compiles — the seed's `--names` build, then that build
# compiling the compiler under fuel, GC stats and the guest profiler. Each verdict is still its
# own script's (`--pair`), and the summary names which of the three failed.
#
# THE SURVEY'S NUMBERS, re-read. `code-quality-survey-2026-09/` schedules work by share and
# by count, and nothing re-ran one of them: row 8 said "campaign" for work #2607
# had shipped, and row 7 named two functions #2567 merged away. survey-profile.sh runs each
# row's own `Measure:` block, and REDS only on a number that cannot be re-read at all — a row
# that moved is printed, since movement is the finding. `--require-profile` makes a missing
# profile a failure: without one the share rows report `skipped`, which exits 0.
#
# NOT SKIPPED UNDER GATE_FIXPOINT_PROVEN. The fuel and the profile need the pair's builds
# anyway, and the fixpoint is a `cmp` of two files they leave, so re-proving it costs nothing.
# A caller that built the pair as its own fixpoint rungs passes `SELF_COMPILE_PAIR=<dir>`, and
# the row grades that pair instead of compiling it again, when its stage 4 is this seed.
run "self-compile pair"        bash scripts/self-compile-pair.sh
run "lint-self + fmt"          bash scripts/lint-self.sh
# The comment-budget, kind-ladder, sentinel-index, arena-scan and prefer-interpolation
# RATCHETS are held inside "lint-self + fmt": each counts the findings that row's
# compiler-graph, std/ and scripts/ lints already produced (`vl check --budget
# --findings`) instead of walking its targets again. `arena-scan-outside-pass` is the
# guard that stops a whole-program scan being added outside a pass (#2419's class).
# The seed-size RATCHET: the compiler's own bytes, against a committed baseline, so a
# jump names the landing that bought it rather than being found weeks later. It reads
# the seed built above — ONE self-compile, which off a stale seed is the OLD codegen's
# output; ci-native runs it straight after `--prove-fixpoint`, and that reading is the
# deciding one.
# WRITTEN IN VL, and it measures the seed it is compiled by, so this row now needs the
# binary and a working seed where the Python needed neither. That is the point — the
# first orchestrator script the language runs on itself — and it is why the row sits
# after the build rather than beside the file scans.
run "seed size"                "$VL" run scripts/seed-size.vl --compiler "$SEED" -- --check
# The late-demand RATCHET: elaboration keys minted after `elabRun` returned, per file,
# against scripts/late-demands-baseline.txt. `$VL_BIN` makes the sweep use this host.
run "late demands"             env VL_BIN="$VL" "$VL" run scripts/late-demands.vl --compiler "$SEED" -- --check --seed "$(scripts/fixpoint-seed.sh "$SEED")"
# The phase-state RATCHET (L5): hidden-argument globals, cross-phase tables and the checker
# symbols other phases import, per module, against scripts/phase-state-baseline.txt.
run "phase state"              "$VL" run scripts/phase-state-census.vl --compiler "$SEED" -- --check
# The IR lowering's row checks (V1): a `row invalid` row, a value built at a row its consumer
# or its local does not hold, fails; `row fit` rows (D18077) may only fall against
# scripts/row-fit-baseline.txt. The sweep runs it over the census population (`--all`).
run "row fit"                  env VL="$VL" scripts/row-fit-check.sh --compiler "$SEED"
# The architecture RATCHETS (review P2): five counts of code the lanes retire, against
# scripts/arch-ratchets-baseline.txt; any count that rises fails. `$VL_BIN` is the host it spawns.
run "arch ratchets"            env VL_BIN="$VL" "$VL" run scripts/arch-ratchets.vl --compiler "$SEED" -- --check
# No Python anywhere in the tree: a tracked .py file or a python invocation in a script fails.
run "no-python"                "$VL" run scripts/no-python.vl
# No `emitter state` row: lane L7's invariant (`emitter-state-audit.vl --check`, 0 never-cleared)
# is held by ci.yml's `checks` step running --check on the tree, and by
# tests/vl-instruments/emitter_state_audit.test.vl, which reds when one reset's clears are ignored.
# THE COST OF GENERATED CODE: guest fuel and peak RSS of one `-O` build of each of two 2 MB
# plumb-shaped units (a median one, and a one-function tail one), against a committed
# baseline, plus two exact facts about the rung input. Fuel, RSS and the facts come from one
# metered build per unit; fuel is a count, so the fan-out's contention cannot move it. CPU
# is graded only from runs a control says were quiet, which inside this fan-out is usually
# none, and a build after a loud control is not run at all: ~11 s and ~10 CPU-s busy, ~30
# CPU-s quiet, plus ~25 CPU-s once per new seed while the sidecars compile. #3108, #3112,
# D2335 and D2336 are what it holds.
run "plumb-shape cost"         "$VL" run scripts/plumb-shape-cost.vl --compiler "$SEED" -- --check
# THE SPEED OF GENERATED CODE: each benchmark's `main.vl` at the small sizes
# scripts/bench-fuel-sizes.json substitutes, built by $SEED and run under VL_FUEL=1; its
# `[fuel] program`, and the count and bytes of its allocations, against
# scripts/bench-fuel-baseline.jsonl, each red past 5% either way per benchmark, its output exact (compiler review
# 2026-11-29, item 1). Counts, so the fan-out cannot move them: ~15 CPU-s.
run "bench fuel"               env VL="$VL" BENCH_FUEL_SEED="$SEED" "$VL" run scripts/bench-fuel.vl --compiler "$SEED" -- --check
# The kind-ladder RATCHET rides "lint-self + fmt"; this row re-derives the lint's copy of
# every closed set from the `export type` that declares it and FAILS on drift.
run "kind-ladder sets"         "$VL" run scripts/ladder-sets.vl --compiler "$SEED"
# The dead-export RATCHET, of the same shape: `unused-function` exempts an exported
# declaration ("public surface"), so for a tree whose only consumer is itself the export
# list is a blind spot — 19 exports were in it when this landed. Its baseline is at ZERO
# because the tree reached zero in the PR that added it. No lint sees a reference from
# another tree, so scripts/dead-exports.vl writes the report and
# `vl check --budget --findings` counts it.
dead_export_budget() {
  "$VL" run scripts/dead-exports.vl --compiler "$SEED" -- --out "$LOGS/dead-exports.json" &&
    "$VL" check --budget scripts/export-budget-baseline.json \
      --findings "$LOGS/dead-exports.json" --compiler "$SEED"
}
run "dead-export budget"       dead_export_budget
# The render-parse RATCHET, of the same shape: `tyToEmitName(` calls and the ten
# type-string parsers in the emitter. A rep is decided from the checked type, not from
# a rendered spelling parsed back (code-quality-2026-10.md L2). scripts/render-parse-census.vl
# writes the report, `vl check --budget --findings` counts it.
render_parse_budget() {
  "$VL" run scripts/render-parse-census.vl --compiler "$SEED" -- --out "$LOGS/render-parse.json" &&
    "$VL" check --budget scripts/render-parse-budget-baseline.json \
      --findings "$LOGS/render-parse.json" --compiler "$SEED"
}
run "render-parse budget"      render_parse_budget
# THE SHAPE FAMILY: pairs of the same work, one axis reshaped, graded on the ratio of
# the compiler's guest FUEL (a count, so load cannot move it; the runtime pairs on CPU).
# ~40 s, and it reds on the pre-#2419 compiler.
run "scaling shape"            deno test --preload tests/support/signal_guard.ts -A --no-check tests/vl_scaling_shape_test.ts
run "deno lint"                deno lint
# The `node --test` files under tests/node/ (ci.yml's "JS-side tests" step).
run "node tests"               env SELFHOST_NATIVE_ALIGN=1 npm run test:node
# The seedless repo-meta checks under tests/node/meta/ (ci.yml's "Repo-meta tests" step).
run "node meta tests"          npm run test:meta
# The `vl test` suite, tests/vl/*.test.vl (ci.yml's "vl test suite" step in `checks`).
run "vl tests"                 bash scripts/vl-test.sh "$VL" "$SEED"
# tests/vl-scripts/*.test.vl: the repo's own scripts and ratchets (ci.yml's tests/vl-scripts step).
run "vl scripts tests"         bash scripts/vl-test.sh "$VL" "$SEED" tests/vl-scripts
# tests/vl-opt/*.test.vl: the -O builds and costly per-PR files (ci.yml's tests/vl-opt step).
run "vl opt tests"             bash scripts/vl-test.sh "$VL" "$SEED" tests/vl-opt
# tests/vl-instruments/*.test.vl: the instruments' own suites (ci.yml's tests/vl-instruments step).
run "vl instruments tests"     bash scripts/vl-test.sh "$VL" "$SEED" tests/vl-instruments
# tests/vl-seed/*.test.vl: the seed cache and seed recovery, only when the change touches the seed
# surface (scripts/seed-surface.sh), as ci.yml's `vl-seed` job runs them.
run "vl seed tests"            bash -c 'bash scripts/seed-surface.sh || { echo "no seed surface change"; exit 0; }; bash scripts/vl-test.sh "$0" "$1" tests/vl-seed' "$VL" "$SEED"
run "rep-fuzz"                 bash scripts/rep-fuzz-check.sh
# THE FUNCTION-VALUE GENERATOR (review 2026-11-30 §4.5): `vl check` accepts ⇒ it builds and prints
# what the oracle prints, over gen_fnval.ts's pairwise set of function-holding places (~2 CPU-s).
# rep-fuzz's contract by axis tuple: only an emit refusal is baselined; a wrong value is filed and
# listed in scripts/oracle/known/.
run "fnval generator"          bash scripts/oracle/fnval-check.sh --gate
# The oracle's two checker-sourced facts, whether a literal binding's adoption stood (D2996) and
# the type a function with an unwritten parameter or result checked at: scripts/oracle/adoptions.txt
# and fntys.txt against the compiler, over the @run cases that read them.
run "oracle adoptions"         node scripts/oracle/oracle.ts cases --check-adoptions
# Its twin over generic instances and union delivery (gen_inst.ts), against its own baseline; the
# pairwise set reaches each census group substitution cannot express (A1, C2, C5, C6, C7).
run "inst generator"           bash scripts/oracle/fnval-check.sh --gen inst --gate
# The recursive, type-directed generator (gen_typed.ts) that replaces the two above: 600 pinned
# programs whose function values and generic instances reach every holder by recursion, by the
# same contract against scripts/oracle/typed-baseline.txt (~18 CPU-s).
run "typed generator"          bash scripts/oracle/fnval-check.sh --gen typed --gate
# FNREP R1's shadow gate, fast subset (fnrep-r1-plan §7): the three controls, then `lost` = 0 at
# calls over a fixed 40-program sample covering every place kind. It builds the shadow compiler
# (compiler/entry_tooling.vl, D18226), so it runs only when the diff from origin/master touches the
# FNREP surface (scripts/tooling-surface.sh fnrep) and says so when it does not. The full corpus and
# the self-compile run in the Sweep workflow's `fnrep-shadow` job, and nightly.
if tooling_touched fnrep; then
  run "fnrep shadow"           env VL_BIN="$VL" FNREP_SHADOW_SEED="$SEED" FNREP_SHADOW_COMPILER="$TOOLING" "$VL" run scripts/fnrep-shadow.vl --compiler "$SEED" -- --fast
else
  echo "gate.sh: fnrep shadow skipped (no fnrep surface change)"; SKIPPED+=("fnrep shadow (no fnrep surface change)")
fi
# Each tooling family's suite (`scripts/tooling-surface.sh --suite`) on the tooling compiler, which
# alone carries the tool: the parse image (S5) and INST's substitution census. A row runs when the
# diff touches its family's surface; one literal row each, so tests/node/meta/ci_proof.ts sees them.
tooling_skip() { echo "gate.sh: $1 skipped (no $1 surface change)"; SKIPPED+=("$1 (no $1 surface change)"); }
tooling_suite() { env VL_TOOLING_COMPILER="$TOOLING" bash scripts/tooling-surface.sh --run "$1"; }
if tooling_touched parse-image; then
  run "parse-image"            tooling_suite parse-image
else
  tooling_skip parse-image
fi
if tooling_touched inst-census; then
  run "inst-census"            tooling_suite inst-census
else
  tooling_skip inst-census
fi
# THE DIRECTORY, not the monolith: the inventory is one file per row
# (`docs/internals/inventory/D1042.md`). The checker reads either form and a directory
# holding no rows yet falls back to the monolith named in its own README, so this line is
# the same before and after the split lands and does not need touching on merge day.
#
# BOTH INVENTORIES. `inventory-2/` holds the coverage gaps of inventory #1 and numbers
# independently — D1-D14 exist in both as different defects, which is why it is a second
# directory and not a merge. Its 17 rows were re-run by NOTHING: both TS halves of the row
# discipline already list both paths, and this line named one. They graded `17 as filed`
# the day they were added here, so the gap was latent rather than a live wrong claim —
# which is exactly the state a filed row is supposed to decay into unnoticed.
#
# `--self-test` first: the grader's outcome vocabulary and its `Want:` output rule are each
# seen to fire on specimens before the rows are graded by them. The grader is the VL port;
# tests/vl-instruments/check_filed_witnesses.test.vl pins its report.
run "filed witnesses"          bash -c "\"$VL\" run scripts/check-filed-witnesses.vl --compiler \"$SEED\" -- --self-test >/dev/null && \"$VL\" run scripts/check-filed-witnesses.vl --compiler \"$SEED\" -- --strict --gate docs/internals/inventory docs/internals/inventory-2"
# THE OTHER HALF: a row that stopped EXISTING. #2405 resolved a conflict in the inventory's
# tail and deleted a ROW, with its citations left standing, and every gate was green —
# the instruments above all read the rows that are there. ~0.2s, and it also runs inside
# `deno task test` and the ci-native `vl_*_test.ts` glob; its own row here so the table
# names it rather than burying it in a suite of hundreds.
run "inventory refs"           deno test --preload tests/support/signal_guard.ts -A --no-check tests/vl_inventory_refs_test.ts
# THE PROBES' BEHAVIOURAL HALF. `tests/vl-scripts/live_sites.test.vl` checks the list's STRUCTURE
# and says the compiling half is `capability-probes.vl --live-sites`, which no gate ran: on 2026-09-24 four
# of its rows had moved (one a compiler trap, one invalid wasm) and nothing was red (D2301).
# `--floor` holds every probe to clause 1; a refusal passes, a trap or bad module does not.
# Both run on `scripts/capability-probes.vl`.
run "capability probes"        bash -c "\"$VL\" run scripts/capability-probes.vl --compiler \"$SEED\" -- --live-sites --compiler \"$SEED\" && \"$VL\" run scripts/capability-probes.vl --compiler \"$SEED\" -- --floor --compiler \"$SEED\""
run "conflict markers"        deno test --preload tests/support/signal_guard.ts -A --no-check tests/vl_no_conflict_markers_test.ts
run "splice scan"              bash -c "\"$VL\" run scripts/inventory/splice-scan.vl --compiler \"$SEED\" -- --self-test >/dev/null && \"$VL\" run scripts/inventory/splice-scan.vl --compiler \"$SEED\""
# THE IR'S DEBT: the AST-backed `Rhs` kinds and the builder/lowering miss sites may only fall
# (engineering review 2026-11-27); a fall passes and the PR that earned it runs --write-baseline.
run "ir debt"                  "$VL" run scripts/ir-debt.vl --compiler "$SEED" -- --check
# ON MASTER the same run also requires the committed baseline to describe the committed seed
# exactly (`--verify-fresh`: exit 1 when any cell moved, after the runs-lost check). A branch
# is SUPPOSED to disagree with it — that disagreement is the change being measured. On master
# it is the check that a merge did not forget `--write-baseline`: six cells shipped
# mis-recorded on 2026-08-31 and the scoreboard, which reads the baseline, under-reported
# `runs` by six until an agent noticed while diffing its own corpus run. One run grades the
# cells once for both questions.
if [ "$(git rev-parse --abbrev-ref HEAD 2>/dev/null)" = "master" ]; then
  run "distilled corpus"       "$VL" run scripts/silent-sweep/distilled/regress.vl --compiler "$SEED" -- build/vl-compiler.wasm --verify-fresh
else
  run "distilled corpus"       "$VL" run scripts/silent-sweep/distilled/regress.vl --compiler "$SEED" -- build/vl-compiler.wasm
fi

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
