#!/bin/bash
# bz.sh tree name : build the tooling wasm of a tree with zf.wasm as the starting compiler
cd $1 && VL_STD=$1/std VL_NO_CACHE=1 VL_COMPILE_GC_BUDGET=3584M /tmp/w/tgt/release/vl build --compiler /tmp/w/zf.wasm compiler/entry_tooling.vl -o /tmp/w/$2.wasm > /tmp/w/$2.log 2>&1
echo "rc $?" > /tmp/w/build$2.done
