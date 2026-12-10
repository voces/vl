#!/bin/bash
S=/tmp/claude-0/s/724271033862/scratchpad
V=/home/user/vl/scripts/vl-host/target/release/vl
for f in "$@"; do
  b=$(VL_STD=$S/base/std timeout 120 $V run "$f" --compiler $S/base.wasm 2>&1 | grep -v '^vl: note' | head -6 | tr '\n' '|' | cut -c1-140)
  h=$(VL_STD=/home/user/vl/.claude/worktrees/m3/std timeout 120 $V run "$f" --compiler $S/head.wasm 2>&1 | grep -v '^vl: note' | head -6 | tr '\n' '|' | cut -c1-140)
  m=" "; [ "$b" != "$h" ] && m="*"
  echo "$m $(basename $f) | B: $b | H: $h"
done
