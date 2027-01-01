#!/bin/bash
# Runs program $1 on this machine and compares it with the files beside it.
p=$1; f=$(cut -d' ' -f1 "$p.code"); want=$(cut -d' ' -f2 "$p.code")
perl -e 'alarm 20; exec @ARGV' "$p" > "$p.o" 2> "$p.e"; code=$?
why=
[ "$code" = "$want" ] || why="$why code $code not $want;"
cmp -s "$p.o" "$p.out" || why="$why output;"
cmp -s "$p.e" "$p.err" || why="$why errors;"
if [ -n "$why" ]; then echo "differs $f:$why"; diff "$p.out" "$p.o" | head -4; diff "$p.err" "$p.e" | head -6; else echo same; fi
rm -f "$p.o" "$p.e"
