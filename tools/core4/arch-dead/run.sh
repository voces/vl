#!/bin/bash
. /tmp/w2/c97/env.sh >/dev/null
for f in "$@"; do
  a=$(timeout 60 vl run "$f" 2>&1 | head -${LINES_MAX:-6})
  b=$(VL_CORE=new VL_COMPILER_WASM=/tmp/w8/ta75.wasm timeout 60 vl run "$f" 2>&1 | head -${LINES_MAX:-6})
  c=$(VL_CORE=new VL_COMPILER_WASM=/tmp/w8/ta73.wasm timeout 60 vl run "$f" 2>&1 | head -${LINES_MAX:-6})
  tag=SAME; [ "$a" != "$b" ] && tag=DIFF
  [ "$b" != "$c" ] && tag="$tag,CHANGED-BY-DIFF"
  echo "=== $(basename $f) [$tag] $(head -1 $f)"
  echo "--today: $a"
  [ "$a" != "$b" ] && echo "--ta75:  $b"
  [ "$b" != "$c" ] && echo "--ta73:  $c"
done
