#!/bin/bash
# fills.sh DIR RUNNER: for each pair of fills.vl, says whether the program without the type prints what the one with it does.
export R=$2
one() {
  a=$($R run ${1%.typed.vl}.vl 2>&1); b=$($R run $1 2>&1); n=$(basename $1 .typed.vl)
  if [ "$a" == "$b" ]; then grep -q "ERROR\|rror:" <<<"$b" && echo "both-refuse $n" || echo "same $n"; else echo "DIFFER $n $(grep -m1 'ERROR\|rror' <<<"$a" | cut -c1-140)"; fi
}
export -f one
ls $1/*.typed.vl | xargs -P 2 -I{} bash -c 'one {}' | sort > $1.txt
cut -d' ' -f1 $1.txt | uniq -c; grep DIFFER $1.txt | cut -d' ' -f3- | sort | uniq -c | sort -rn | head -12
