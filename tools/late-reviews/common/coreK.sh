#!/bin/bash
# coreK (today's core).sh <name> <tree> files...
n=$1; T=$2; shift; shift
export VL_STD=$T/std VL_NO_CACHE=1 NO_COLOR=1
for f in "$@"; do timeout 20 /tmp/w/tgt/release/vl run --compiler /tmp/w/$n.wasm $f >$f.$n.o 2>$f.$n.e </dev/null; if [ $? -eq 0 ]; then mv $f.$n.o $f.${n}t; else (grep -a -h -m1 'ERROR\|trap\|invalid\|rror' $f.$n.o $f.$n.e | sed 's/^/!/' | cut -c1-230 | head -1) >$f.${n}t; fi; rm -f $f.$n.o $f.$n.e; done
