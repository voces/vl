#!/bin/bash
# check.sh DIR NEW.wasm : runs each program of DIR on the new core, plain and with -O, and on today's compiler.
export NEW=$2
command -v vl > /dev/null || { echo "vl is not on the PATH"; exit 1; }
one() {
  n=$(basename $1 .vl); q() { grep -v "waiting"; }
  a=$(VL_CORE= timeout 20 vl run $1 2>&1 | q); b=$(VL_CORE=new timeout 20 vl run $1 --compiler $NEW 2>&1 | q); o=$(VL_CORE=new timeout 20 vl run -O $1 --compiler $NEW 2>&1 | q)
  ea=$(grep -m1 "ERROR\|trapped\|rror:\|rror while" <<<"$a"); eb=$(grep -m1 "ERROR\|trapped\|rror:\|rror while" <<<"$b")
  t=runs; [ -n "$ea" ] && t=refuses; k=runs; [ -n "$eb" ] && k=refuses
  s=same; [ "$a" != "$b" ] && s=other; [ "$t$k" == refusesrefuses ] && s=same
  p=""; [ "$b" != "$o" ] && [ $k == runs ] && p=" O-DIFFERS"
  echo "today $t, new $k, $s$p	$n	$eb	$ea"
}
export -f one
ls $1/*.vl | xargs -P 2 -I{} bash -c 'one {}' | sort > $1.tsv
cut -f1 $1.tsv | uniq -c
