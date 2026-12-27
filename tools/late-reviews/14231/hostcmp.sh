#!/bin/bash
# hostcmp.sh files...: each program on the current host and the new one, small heap, tracing collector; prints differences
export VL_STD=/tmp/w/p9/std VL_NO_CACHE=1 NO_COLOR=1 VL_GC_HEAP=${HEAP:-64K} VL_GC=tracing VL_CORE=$CORE
for f in "$@"; do a=$(timeout 30 /tmp/w/tgt/release/vl run --compiler /tmp/w/j43.wasm $f 2>&1 </dev/null; echo "rc $?"); b=$(timeout 30 /tmp/w/tgt31/release/vl run --compiler /tmp/w/j43.wasm $f 2>&1 </dev/null; echo "rc $?"); if [ "$a" = "$b" ]; then echo "same" >> /tmp/w/hostcmp.$TAG.same; else echo "DIFF $f" >> /tmp/w/hostcmp.$TAG.diff; fi; done
