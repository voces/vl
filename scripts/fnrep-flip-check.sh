#!/usr/bin/env bash
# FNREP R2a's override, held honest beside the legacy decision (coordinator ruling (c), 2026-12-01):
# every `@run` program under tests/cases runs twice on one seed, once with `$VL_TEST_FNREP_FAULT=6`
# (the override off, whatever the build's default) and once with `$VL_TEST_FNREP_FAULT=1` (on), and
# any difference in output or exit code fails,
# a verifier rule 11 or call-type assert hit among them. The rows it prints are the programs that
# differ, with the first line the override's run wrote.
#
#   scripts/fnrep-flip-check.sh [seed]    # default build/vl-compiler.wasm; JOBS (default 4),
#                                         # FNREP_CASES (default tests/cases)
set -euo pipefail
cd "$(dirname "$0")/.."
SEED=${1:-build/vl-compiler.wasm}
VL=${VL_BIN:-scripts/vl-host/target/release/vl}
JOBS=${JOBS:-4}
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT

# A trap's wasm backtrace frames name code offsets, which move whenever the module's size does; the
# trap's message and the exit code are compared, its frames are not.
one() {
  local f=$1 a b
  a=$({ VL_NO_CACHE=1 VL_TEST_FNREP_FAULT=6 timeout 120 "$VL" run --compiler "$SEED" "$f" 2>&1; echo "rc=$?"; } \
    | sed -E '/^ *[0-9]+: +0x[0-9a-f]+ - /d')
  b=$({ VL_NO_CACHE=1 VL_TEST_FNREP_FAULT=1 timeout 120 "$VL" run --compiler "$SEED" "$f" 2>&1; echo "rc=$?"; } \
    | sed -E '/^ *[0-9]+: +0x[0-9a-f]+ - /d')
  if [ "$a" != "$b" ]; then
    printf 'DIFF %s :: %s\n' "$f" "$(printf '%s\n' "$b" | grep -v '^ *[0-9]*: \|^ *at ' | head -2 | tr '\n' ' ')"
  fi
}
export -f one
export SEED VL

# The control: a program whose two-member class the override dispatches, under fault 3 (an arm
# built at another member's unit), must be refused; a host or seed that ignores the knob would
# otherwise pass every program as the same.
cat > "$OUT/control.vl" <<'VL'
function note(x: i32): i32 { return x }
function inc(x: i32): i32 { return x + 1 }
function both(g: (i32) => i32, x: i32) { print(g(x)) }
both(note, 4)
both(inc, 4)
VL
if VL_NO_CACHE=1 VL_TEST_FNREP_FAULT=3 "$VL" run --compiler "$SEED" "$OUT/control.vl" > /dev/null 2>&1; then
  echo "fnrep flip check: the control ran under fault 3; the knob is not honoured, nothing measured"
  exit 2
fi
# The off switch's control: fault 6 must run the same program, which a seed taking 6 for one of
# the arm faults would refuse.
if ! VL_NO_CACHE=1 VL_TEST_FNREP_FAULT=6 "$VL" run --compiler "$SEED" "$OUT/control.vl" > /dev/null 2>&1; then
  echo "fnrep flip check: the control failed under fault 6; the off switch is not honoured"
  exit 2
fi

grep -rl '^// @run' "${FNREP_CASES:-tests/cases}" --include='*.vl' | sort > "$OUT/files"
xargs -P "$JOBS" -I{} bash -c 'one "$1"' _ {} < "$OUT/files" > "$OUT/diff" || true
n=$(wc -l < "$OUT/files")
d=$(wc -l < "$OUT/diff")
cat "$OUT/diff"
echo "fnrep flip check: $d of $n @run programs differ with the override on"
[ "$d" -eq 0 ]
