#!/bin/sh
# why.sh <manifest> <name>...: the marked lines of a program and what `vl check` says about it.
m=$1; shift
for n in "$@"; do
  row=$(grep "/$n" "$m" | head -1); f=$(echo "$row" | cut -f1)
  echo "== $f"; g=$(echo "$f" | sed 's/u\.vl$/.vl/')
  echo "$row" | cut -f3 | sed 's/;;/\n/g' | while IFS=: read -r _ l w x; do echo "  mark $l:$w [$x]  $(sed -n "${l%%-*}p" "$g" | cut -c1-110)"; done
  vl check --concise --severity error "$f" | grep error | sed 's/^[^ ]*: error/  said/' | cut -c1-190
done
