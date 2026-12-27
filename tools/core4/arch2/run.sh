#!/bin/bash
# usage: run.sh name... (files in /tmp/w9/arch2); prints both compilers' output
. /tmp/w2/c97/env.sh >/dev/null
for f in "$@"; do
  p=/tmp/w9/arch2/$f
  echo "=== $f"
  echo "--- today:"; timeout 60 vl run "$p" 2>&1 | head -${LINES_MAX:-5}
  echo "--- new:"; VL_CORE=new VL_COMPILER_WASM=/tmp/w8/ta53.wasm timeout 60 vl run "$p" 2>&1 | head -${LINES_MAX:-5}
done
