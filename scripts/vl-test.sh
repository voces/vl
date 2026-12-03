#!/usr/bin/env bash
# The `vl test` suite: every `*.test.vl` under a root, run by the native binary on a given seed.
#
#   bash scripts/vl-test.sh [<vl> [<seed> [<root>]]]   (defaults: the dev tree's binary and seed,
#                                                        root tests/vl)
#
# tests/vl-heavy holds the files too costly for the checks job; sweep.yml's fnrep-shadow job runs
# it, and nothing else walks it.
#
# Each test file reads `$VL_BIN` (the binary, for the files that spawn it), `$VL_COMPILER_WASM`
# (the same seed, so a spawned `vl` grades the compiler under test), `$VL_TEST_TMP` (a
# scratch directory this script deletes), `$VL_BINARYEN` (binaryen's tools: the native
# release when set, else node_modules/.bin) and `$VL_WASM_TOOLS` (a `wasm-tools` binary: the
# one set, else the one on PATH, else scripts/fetch-wasm-tools.sh's; set it empty for a root
# that needs none). The exit code is `vl test`'s, except that an empty walk, a missing summary
# line or zero passing tests is a failure here (D18367).
set -uo pipefail
cd "$(dirname "$0")/.."
VL="${1:-scripts/vl-host/target/release/vl}"
SEED="${2:-build/vl-compiler.wasm}"
ROOT="${3:-tests/vl}"

n=$(find "$ROOT" -name '*.test.vl' 2>/dev/null | wc -l)
if [ "$n" -eq 0 ]; then
  echo "vl-test.sh: no *.test.vl under $ROOT" >&2
  exit 1
fi

TMP=$(mktemp -d "${TMPDIR:-/tmp}/vl-test.XXXXXX")
trap 'rm -rf "$TMP"' EXIT
LOG="$TMP/report.txt"

BINARYEN="${VL_BINARYEN:-$PWD/node_modules/.bin}"
WASM_TOOLS="${VL_WASM_TOOLS-$(command -v wasm-tools || bash scripts/fetch-wasm-tools.sh)}"
VL_BIN="$(realpath "$VL")" VL_COMPILER_WASM="$(realpath "$SEED")" VL_TEST_TMP="$TMP/scratch" \
  VL_BINARYEN="$BINARYEN" VL_WASM_TOOLS="$WASM_TOOLS" VL_STD="$PWD/std" NO_COLOR=1 RUST_BACKTRACE=0 \
  bash -c 'mkdir -p "$VL_TEST_TMP" && exec "$VL_BIN" test "$0" --compiler "$VL_COMPILER_WASM"' "$ROOT" \
  > "$LOG" 2>&1
rc=$?
cat "$LOG"

summary=$(grep -E '^[0-9]+ files? · [0-9]+ passed · [0-9]+ failed' "$LOG" | tail -1)
if [ -z "$summary" ]; then
  echo "vl-test.sh: no summary line in vl test's report (rc $rc)" >&2
  [ "$rc" -ne 0 ] && exit "$rc"; exit 1
fi
passed=$(sed -E 's/.* ([0-9]+) passed .*/\1/' <<<"$summary")
if [ "$passed" -eq 0 ]; then
  echo "vl-test.sh: $n file(s) and 0 tests passed" >&2
  [ "$rc" -ne 0 ] && exit "$rc"; exit 1
fi
exit "$rc"
