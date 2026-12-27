#!/bin/bash
# run.sh ext wasm std flags files...: new core, answers (stdout+stderr, rc) to file.ext
x=$1; w=$2; std=$3; fl=$4; shift 4
export VL_STD=$std VL_CORE=new VL_NO_CACHE=1 NO_COLOR=1
for f in "$@"; do timeout 90 /tmp/w/tgt/release/vl run $fl --compiler $w $f > $f.$x 2>&1 </dev/null; echo "rc $?" >> $f.$x; done
