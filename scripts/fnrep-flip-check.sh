#!/usr/bin/env bash
# FNREP R2a's override, held honest beside the legacy decision (coordinator ruling (c), 2026-12-01):
# every `@run` program under tests/cases runs twice on one seed, once with `$VL_TEST_FAULT=fnrep=6`
# (the override off, whatever the build's default) and once with `$VL_TEST_FAULT=fnrep=1` (on), and
# any difference in output or exit code fails,
# a verifier rule 11 or call-type assert hit among them. The rows it prints are the programs that
# differ, with the first line the override's run wrote.
# A program the decision runs right and legacy wrong (a clause-1 fix only the override makes) is
# listed in scripts/fnrep-shadow/flip-allow.txt as `D<id> <program>` (coordinator ruled 2026-12-04):
# the row must be closed, the program `@run`, and its override-on output its `@log` lines; a line
# that fails one of these, or whose program no longer differs, reds. Allowed diffs are printed.
# The list grows by one line per such fix and goes with legacy at FNREP R2.
# Kind: harness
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
  a=$({ VL_NO_CACHE=1 VL_TEST_FAULT=fnrep=6 timeout 120 "$VL" run --compiler "$SEED" "$f" 2>&1; echo "rc=$?"; } \
    | sed -E '/^ *[0-9]+: +0x[0-9a-f]+ - /d')
  b=$({ VL_NO_CACHE=1 VL_TEST_FAULT=fnrep=1 timeout 120 "$VL" run --compiler "$SEED" "$f" 2>&1; echo "rc=$?"; } \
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
if VL_NO_CACHE=1 VL_TEST_FAULT=fnrep=3 "$VL" run --compiler "$SEED" "$OUT/control.vl" > /dev/null 2>&1; then
  echo "fnrep flip check: the control ran under fault 3; the knob is not honoured, nothing measured"
  exit 2
fi
# The off switch's control: fault 6 must run the same program, which a seed taking 6 for one of
# the arm faults would refuse.
if ! VL_NO_CACHE=1 VL_TEST_FAULT=fnrep=6 "$VL" run --compiler "$SEED" "$OUT/control.vl" > /dev/null 2>&1; then
  echo "fnrep flip check: the control failed under fault 6; the off switch is not honoured"
  exit 2
fi

grep -rl '^// @run' "${FNREP_CASES:-tests/cases}" --include='*.vl' | sort > "$OUT/files"
xargs -P "$JOBS" -I{} bash -c 'one "$1"' _ {} < "$OUT/files" > "$OUT/diff" || true
n=$(wc -l < "$OUT/files")
d=$(wc -l < "$OUT/diff")

# Each allow line is checked whether or not its program differs, so a stale or unsound line reds.
ALLOW=scripts/fnrep-shadow/flip-allow.txt
bad=0
allowed=0
: > "$OUT/allowed"
if [ -f "$ALLOW" ]; then
  while read -r id prog; do
    case "$id" in ''|'#'*) continue ;; esac
    grep -qxF "$prog" "$OUT/files" || continue
    row=""
    for dir in docs/internals/inventory docs/internals/inventory-2; do
      [ -f "$dir/$id.md" ] && row="$dir/$id.md"
    done
    if [ -z "$row" ] || ! grep -m1 '^\*\*' "$row" | grep -q '^\*\*closed'; then
      echo "flip-allow: $id $prog: the row is not filed or not closed"
      bad=$((bad + 1))
      continue
    fi
    if [ ! -f "$prog" ] || ! grep -q '^// @run' "$prog"; then
      echo "flip-allow: $id $prog: not an @run program"
      bad=$((bad + 1))
      continue
    fi
    if ! grep -q "^DIFF $prog :: " "$OUT/diff"; then
      echo "flip-allow: $id $prog: stale, the program no longer differs (delete the line)"
      bad=$((bad + 1))
      continue
    fi
    want=$(sed -n 's|^// @log ||p' "$prog")
    got=$(VL_NO_CACHE=1 VL_TEST_FAULT=fnrep=1 timeout 120 "$VL" run --compiler "$SEED" "$prog" 2>&1) || true
    if [ "$got" != "$want" ]; then
      echo "flip-allow: $id $prog: the override's output is not the program's @log lines"
      bad=$((bad + 1))
      continue
    fi
    echo "$prog" >> "$OUT/allowed"
    allowed=$((allowed + 1))
  done < "$ALLOW"
fi
while read -r line; do
  f=${line#DIFF }
  f=${f%% :: *}
  if grep -qxF "$f" "$OUT/allowed"; then echo "ALLOWED $line"; else echo "$line"; fi
done < "$OUT/diff"
u=$((d - allowed))
echo "fnrep flip check: $d of $n @run programs differ with the override on ($allowed allowed by flip-allow.txt, $u not; $bad bad allow line(s))"
[ "$u" -eq 0 ] && [ "$bad" -eq 0 ]
