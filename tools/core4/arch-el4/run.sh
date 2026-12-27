#!/bin/bash
# usage: run.sh file.vl ... ; prints today's / ta65 / ta70 output for each
. /tmp/w2/c97/env.sh >/dev/null
for g in "$@"; do f=/tmp/arch-el4/$(basename $g)
  echo "=== $f"
  echo "--- today:"; timeout 60 vl run "$f" 2>&1 | head -${LINES_MAX:-6}
  if [ -n "$BASE" ]; then echo "--- ta65:"; VL_CORE=new VL_COMPILER_WASM=/tmp/w8/ta65.wasm timeout 60 vl run "$f" 2>&1 | head -${LINES_MAX:-6}; fi
  echo "--- ta70:"; VL_CORE=new VL_COMPILER_WASM=/tmp/w8/ta70.wasm timeout 60 vl run "$f" 2>&1 | head -${LINES_MAX:-6}
done
