#!/bin/sh
f=$1; r=""
for b in h149.n z27.n h149.o; do o=$(timeout 25 /tmp/b/$b run $f 2>&1); case "$o" in *"[ERROR]"*) k=$(echo "$o" | grep -m1 ERROR | cut -c1-110);; *) k=$(echo "$o" | tr '\n' ' ');; esac; r="$r
   $b: $k"; done
u=$(echo "$r" | sed 's/.*: //' | sed '1d' | sort -u | wc -l)
echo "$f u$u$r"
