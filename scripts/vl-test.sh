#!/usr/bin/env bash
# The `vl test` suite: every `*.test.vl` under a root, run by the native binary on a given seed.
# Kind: harness
#
#   bash scripts/vl-test.sh [<vl> [<seed> [<root>...]]]   (defaults: the dev tree's binary and
#                                                           seed, root tests/vl; a root may be a file)
#
# tests/vl-scripts holds the suites of the repo's own scripts and ratchets, a checks step of its own;
# tests/vl-opt holds the -O builds and costly per-PR files, another;
# tests/vl-instruments the instruments' own suites, another.
# tests/vl-seed holds the seed-cache and recovery files, which the nightly runs.
#
# Each test file reads `$VL_BIN` (the binary, for the files that spawn it), `$VL_COMPILER_WASM`
# (the same seed, so a spawned `vl` grades the compiler under test), `$VL_TEST_TMP` (a
# scratch directory this script deletes), `$VL_BINARYEN` (binaryen's tools: the caller's, else
# the native release `scripts/fetch-binaryen.sh` pins, else npm's node-run copy in
# node_modules/.bin, which writes the same bytes at several times the CPU) and `$VL_WASM_TOOLS`
# (a `wasm-tools` binary: the one set, else the one on PATH, else scripts/fetch-wasm-tools.sh's;
# set it empty for a root that needs none).
#
# Where `$VL_NATIVE` names a native `vl` (build it first by scripts/build-native.vl), it runs the files and is the `$VL_BIN`
# that they start, but for those in scripts/rust-host-files.txt, which <vl> runs. The exit code is `vl test`'s, except
# that an empty walk, a missing summary line or zero passing tests is a failure here.
set -uo pipefail
cd "$(dirname "$0")/.."
VL="${1:-scripts/vl-host/target/release/vl}"
SEED="${2:-build/vl-compiler.wasm}"
ROOTS=("${@:3}")
[ "${#ROOTS[@]}" -eq 0 ] && ROOTS=(tests/vl)

n=$(find "${ROOTS[@]}" -name '*.test.vl' 2>/dev/null | wc -l)
if [ "$n" -eq 0 ]; then
  echo "vl-test.sh: no *.test.vl under ${ROOTS[*]}" >&2
  exit 1
fi

# The scratch directory is the same path on every run from this checkout, so a program a test
# writes there keys the compile cache the same way each run. flock keeps two runs out of one
# directory; the second, or a machine without flock, takes a fresh mktemp one instead.
TMP=""
BASE="${TMPDIR:-/tmp}/vl-test-$(id -u)-$(printf %s "$PWD" | cksum | cut -d' ' -f1)"
if command -v flock >/dev/null && mkdir -p -m 700 "$BASE" 2>/dev/null && [ -O "$BASE" ] \
  && exec 9>>"$BASE/lock" && flock -n 9 && [ "$BASE/lock" -ef /dev/fd/9 ]; then
  TMP="$BASE"
  rm -rf "$TMP/scratch" "$TMP/report.txt"
else
  exec 9>&-
  TMP=$(mktemp -d "${TMPDIR:-/tmp}/vl-test.XXXXXX")
fi
trap 'rm -rf "$TMP"' EXIT
LOG="$TMP/report.txt"

BINARYEN="${VL_BINARYEN:-}"
if [ -z "$BINARYEN" ] && ! BINARYEN=$(bash scripts/fetch-binaryen.sh); then
  echo "vl-test.sh: no native binaryen; the tests use npm's (slower)" >&2
  BINARYEN="$PWD/node_modules/.bin"
fi
WASM_TOOLS="${VL_WASM_TOOLS-$(command -v wasm-tools || bash scripts/fetch-wasm-tools.sh)}"
# A test that points `$VL_CACHE_DIR` at a fresh directory moves the seed's own compile cache with
# it, and compiles the seed cold (about 26 CPU-s). CI pins `$VL_SEED_CACHE_DIR` in every job, so an
# unset one is pinned here to the directory the host would pick (main.rs:user_cache_root, `seed/`).
if [ -z "${VL_SEED_CACHE_DIR:-}" ]; then
  if [ -n "${VL_CACHE_DIR:-}" ]; then SEED_ROOT="$VL_CACHE_DIR"
  elif [ -n "${XDG_CACHE_HOME:-}" ]; then SEED_ROOT="$XDG_CACHE_HOME/vl"
  elif [ -n "${HOME:-}" ]; then SEED_ROOT="$HOME/.cache/vl"
  else SEED_ROOT=""
  fi
  [ -n "$SEED_ROOT" ] && export VL_SEED_CACHE_DIR="$SEED_ROOT/seed"
fi
# A green run prints no line per passing test, so a lane reads the failures and the summary; CI and
# the kill matrix keep every line (`VL_TEST_VERBOSE=1` does too).
# A seed older than the flag keeps every line.
QUIET=
if [ -z "${CI:-}" ] && [ -z "${VL_TEST_VERBOSE:-}" ] \
  && grep -q -- '--quiet' < <("$VL" test --help --compiler "$SEED" 2>&1); then QUIET=--quiet; fi
export QUIET

# The command that runs the files, and the `vl` that they start.
RUNS=("$(realpath "$VL")" test --compiler "$(realpath "$SEED")")
STARTED="${RUNS[0]}"
RUST=("${ROOTS[@]}")
NATIVE=()
if [ -n "${VL_NATIVE:-}" ]; then
  RUST=()
  # Each file by its path from here, as the list has it, and once.
  found=$(for r in "${ROOTS[@]}"; do
    if [ -f "$r" ]; then printf '%s\n' "$r"; else find -H "$r" -name '*.test.vl' || exit 2; fi
  done) || exit 2
  while IFS= read -r f; do
    if awk -v f="$f" '$1 == f { hit = 1 } END { exit !hit }' scripts/rust-host-files.txt; then
      RUST+=("$f")
    else
      NATIVE+=("$f")
    fi
  done < <(printf '%s\n' "$found" | xargs -d '\n' realpath -s --relative-to=. | sort -u)
  # The native one is the compiler that a test's `--compiler $VL_COMPILER_WASM` names, and carries the `std` of this tree.
  cat > "$TMP/vl" <<'E'
#!/bin/bash
out=()
while [ $# -gt 0 ] && [ "$1" != -- ]; do
  if [ "$1" = --compiler ] && [ "${2:-}" -ef "$VL_COMPILER_WASM" ]; then shift 2; else out+=("$1"); shift; fi
done
# A planted fault is put in by a script that is found beside `std`.
[ "${VL_STD:-}" = "$VL_NATIVE_STD" ] && [ -z "${VL_FAULT_INJECT:-}" ] && unset VL_STD
exec "$VL_NATIVE" "${out[@]}" "$@"
E
  chmod +x "$TMP/vl"
  VL_NATIVE="$(realpath "$VL_NATIVE")"
  export VL_NATIVE VL_NATIVE_STD="$PWD/std"
fi

# Runs the files or directories "$@" by "${RUNS[@]}" and prints the report. It fails as `vl test` does, and
# where no test passed.
run_files() {
  # tests/vl/core/linked.test.vl links most of the compiler: with the default budget the collector runs
  # about twice as often while it compiles.
  VL_COMPILE_GC_BUDGET="${VL_COMPILE_GC_BUDGET:-3584M}" \
    VL_BIN="$STARTED" VL_COMPILER_WASM="$(realpath "$SEED")" VL_TEST_TMP="$TMP/scratch" \
    VL_BINARYEN="$BINARYEN" VL_WASM_TOOLS="$WASM_TOOLS" VL_STD="$PWD/std" NO_COLOR=1 RUST_BACKTRACE=0 \
    bash -c 'mkdir -p "$VL_TEST_TMP" && exec "$@" $QUIET' sh "${RUNS[@]}" "$@" \
    > "$LOG" 2>&1
  local rc=$? summary passed
  cat "$LOG"
  summary=$(grep -E '^[0-9]+ files? · [0-9]+ passed · [0-9]+ failed' "$LOG" | tail -1)
  if [ -z "$summary" ]; then
    echo "vl-test.sh: no summary line in vl test's report (rc $rc)" >&2
    [ "$rc" -ne 0 ] && return "$rc"; return 1
  fi
  passed=$(sed -E 's/.* ([0-9]+) passed .*/\1/' <<<"$summary")
  if [ "$passed" -eq 0 ]; then
    echo "vl-test.sh: no test passed" >&2
    [ "$rc" -ne 0 ] && return "$rc"; return 1
  fi
  return "$rc"
}

rc=0
if [ "${#RUST[@]}" -gt 0 ]; then run_files "${RUST[@]}" || rc=$?; fi
if [ "${#NATIVE[@]}" -gt 0 ]; then
  RUNS=("$VL_NATIVE" test)
  STARTED="$TMP/vl"
  run_files "${NATIVE[@]}" || rc=$?
fi
exit "$rc"
