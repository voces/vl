#!/bin/sh
# Everything chapter 6 has to pass, from one command: programs without a mistake, one mistake of a known kind, two and five, mistakes in
# functions called at several types, nothing written beside a refusal, `--fix`, and the time a mistake costs.
#     sh chapter-6.sh [seed] [programs]                       today's vl
#     CHECK="env VL_CORE=new vl check" RUN="env VL_CORE=new vl run" BUILD="env VL_CORE=new vl build" sh chapter-6.sh
# PARTS="valid one several calls never fix time" picks some. OUT (/tmp/core6) keeps every program and answer.
# VL_REPO (/home/user/vl) is where the programs come from. BASE takes the OUT of an earlier run with the same
# seed and count, and lists only the programs that moved: today's vl does not pass everything.
here=$(cd "$(dirname "$0")" && pwd)/mistakes
seed=${1:-1}
n=${2:-1540}
out=${OUT:-/tmp/core6}
parts=" ${PARTS:-valid one several calls never fix time} "
check=${CHECK:-vl check}
run=${RUN:-vl run}
build=${BUILD:-vl build}
bad=0
mkdir -p "$out"
for t in grade mistakes calls after; do vl build "$here/$t.vl" -o "$out/$t.wasm" >/dev/null || exit 2; done
has() { case "$parts" in *" $1 "*) return 0 ;; esac; return 1; }
[ -s "$out/files.txt" ] || sh "$here/tree.sh" "${VL_REPO:-/home/user/vl}" "$out" || exit 2
find "$out/tree" -name '*_zq*' -delete
grade() {
  if [ -n "$BASE" ]; then set -- "$@" --base "$BASE/$1.tsv.out/verdicts.tsv"; fi
  name=$1; shift
  vl run "$out/grade.wasm" -- "$out/$name.tsv" --check "$check" "$@" >"$out/$name.txt" 2>&1 || bad=1
  if [ -n "$BASE" ]; then grep '^moved' "$out/$name.txt"; fi
  echo "$name: $(grep '^all  ' "$out/$name.txt" | sed 's/^all *//')"
}
plant() { vl run "$out/mistakes.wasm" -- "$out/files.txt" --seed "$seed" "$@" >/dev/null || exit 2; }
if has one || has never; then plant --out "$out/one.tsv" --count "$n"; fi
if has calls || has never; then vl run "$out/calls.wasm" -- --out "$out/calls" --seed "$seed" --count "$n" >/dev/null; cp "$out/calls/manifest.tsv" "$out/calls.tsv"; fi
if has valid; then
  sed "s/$/\tvalid\t/" "$out/files.txt" >"$out/valid.tsv"
  grade valid
fi
if has one; then grade one; fi
if has several; then
  plant --out "$out/two.tsv" --count $((n / 4)) --each 2
  plant --out "$out/five.tsv" --count $((n / 4)) --each 5
  grade two
  grade five
fi
if has calls; then grade calls; fi
if has never; then
  grep -v '/tree/compiler/' "$out/one.tsv" >"$out/never.tsv"
  vl run "$out/after.wasm" -- never "$out/never.tsv" "$out/calls.tsv" --run "$run" --build "$build" --check "$check" --out "$out/never" >"$out/never.txt" 2>&1 || bad=1
  tail -1 "$out/never.txt"
fi
if has fix; then
  vl run "$out/after.wasm" -- fix "$out/files.txt" --seed "$seed" --count 350 --run "$run" --check "$check" --out "$out/fix" >"$out/fix.txt" 2>&1 || bad=1
  tail -1 "$out/fix.txt"
fi
if has time; then
  # In a folder of their own: a check with an undeclared name reads every file beside the program.
  rm -rf "$out/timed" && mkdir -p "$out/timed/tree" && cp -r "${VL_REPO:-/home/user/vl}/compiler" "$out/timed/tree/"
  for f in lint parser symbols ast; do echo "$out/timed/tree/compiler/$f.vl"; done >"$out/big.txt"
  vl run "$out/mistakes.wasm" -- "$out/big.txt" --seed "$seed" --count 32 --out "$out/time.tsv" --kinds field,argument,extra-argument,callee,operand,result,type-name,no-return,may-be-null,arm-missing,element,unknown-type,lambda-body,callback-result,undefined,close-paren >/dev/null
  vl run "$out/after.wasm" -- time "$out/time.tsv" --check "$check" --out "$out/time" >"$out/time.txt" 2>&1 || bad=1
  tail -2 "$out/time.txt"
fi
exit $bad
