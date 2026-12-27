#!/bin/bash
# three.sh dir : today's, base zf, r12 on each program of dir
cd $1; export VL_NO_CACHE=1 NO_COLOR=1
for f in $(ls *.vl | sort -V); do VL_STD=/tmp/w/p10/std timeout 60 /tmp/w/tgt/release/vl run --compiler /tmp/w/zf.wasm $f > $f.t 2>&1; echo "rc $?" >> $f.t; /tmp/w/g95/run.sh zb /tmp/w/zf.wasm /tmp/w/p10/std "" $f; /tmp/w/g95/run.sh r12 ${HW:-/tmp/w/r12.wasm} /tmp/w/p13/std "" $f; done
