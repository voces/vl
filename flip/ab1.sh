#!/bin/bash
# $1 file: prints file<TAB>same|DIFF<TAB>base-summary<TAB>flip-summary
f=$1; W=${VL_COMPILER:-build/vl-compiler.wasm}
a=$(timeout 10 vl run --compiler $W "$f" 2>&1; echo "rc=$?")
b=$(VL_TEST_FAULT=notag=1 timeout 10 vl run --compiler $W "$f" 2>&1; echo "rc=$?")
if [ "$a" == "$b" ]; then printf '%s\tsame\n' "$f"; else printf '%s\tDIFF\t%s\t%s\n' "$f" "$(echo "$a" | tail -c 300 | tr '\n\t' '| ')" "$(echo "$b" | tail -c 300 | tr '\n\t' '| ')"; fi
