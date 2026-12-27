#!/bin/sh
# Everything chapter 5 has to pass, from one command: start order, std, the wider types, the host,
# edits that change what a function touches, and mistakes between modules.
#     sh chapter-5.sh [seed] [programs]                                       today's vl
#     RUN="env VL_CORE=new vl run" BUILD="env VL_CORE=new vl build" sh chapter-5.sh
# PARTS="order std types host edits" picks some. OUT (/tmp/core5) keeps every program and answer.
# VL_REPO (/home/user/vl) is where runtime/loader.js is read from.
here=$(cd "$(dirname "$0")" && pwd)
seed=${1:-1}
n=${2:-2000}
q=$((n / 4))
out=${OUT:-/tmp/core5}
parts=" ${PARTS:-order std types host edits} "
build=${BUILD:-vl build}
bad=0
mkdir -p "$out"
cd "$here" || exit 2
vl build coretests.vl -o "$out/ct.wasm" >/dev/null || exit 2
vl build stdcalls.vl -o "$out/sc.wasm" >/dev/null || exit 2
(cd chapter-2 && vl build edits.vl -o "$out/ed.wasm" >/dev/null) || exit 2
has() { case "$parts" in *" $1 "*) return 0 ;; esac; return 1; }
# Four seeds at a time, then the four counts of each kind of verdict added up.
random() {
  name=$1; shift
  for k in 0 1 2 3; do
    if [ -n "$RUN" ]; then vl run "$out/ct.wasm" -- run --seed $((seed + k)) --count $q --out "$out/$name$k" --cmd "$RUN" "$@" >"$out/$name$k.txt" 2>&1 &
    else vl run "$out/ct.wasm" -- run --seed $((seed + k)) --count $q --out "$out/$name$k" "$@" >"$out/$name$k.txt" 2>&1 & fi
  done
  wait
  for k in 0 1 2 3; do [ -s "$out/$name$k/verdicts.tsv" ] || { echo "$name: seed $((seed + k)) did not finish, see $out/$name$k.txt"; bad=1; }; done
  echo "$name: $(cat "$out/$name"[0-3]/verdicts.tsv | cut -f2 | sort | uniq -c | sort -rn | awk '{printf "%s %s  ", $2, $1}')"
  cat "$out/$name"[0-3]/verdicts.tsv | cut -f2 | grep -qv '^ok$' && bad=1
}
if has order; then random order --order --shrink 0; fi
if has types; then random types --with wide,sets,small --shrink 0; fi
if has std; then
  vl run "$out/sc.wasm" -- run --out "$here/std-calls" --work "$out/std" ${RUN:+--cmd "$RUN"} >"$out/std.txt" 2>&1 || bad=1
  echo "std: $(tail -1 "$out/std.txt")"
fi
if has host; then
  node host/run.mjs --build "$build" --out "$out/host" >"$out/host.txt" 2>&1 || bad=1
  tail -1 "$out/host.txt"
fi
if has edits; then
  for k in 0 1 2 3; do vl run "$out/ed.wasm" -- --effects --edits 150 --seed $((seed + k)) --new "$build" --work "$out/edits$k" >"$out/edits$k.txt" 2>&1 || touch "$out/edits$k.bad" & done
  wait
  for k in 0 1 2 3; do echo "$(tail -1 "$out/edits$k.txt")"; [ -f "$out/edits$k.bad" ] && bad=1; done
  rm -f "$out"/edits?.bad
fi
exit $bad
