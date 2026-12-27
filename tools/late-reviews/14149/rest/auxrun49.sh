#!/bin/bash
# auxrun.sh files (relative to tests/cases of p8): batch 26 against #14096's new part, in place
export VL_CORE=new VL_NO_CACHE=1 NO_COLOR=1
cd /tmp/w/p12/tests/cases
for f in "$@"; do
 a=$(VL_STD=/tmp/w/p12/std timeout 30 /tmp/w/tgt/release/vl run --compiler /tmp/w/r39.wasm $f 2>&1 </dev/null | grep -a -v "^ *$" | head -30)
 b=$(VL_STD=/tmp/w/p12/std timeout 30 /tmp/w/tgt/release/vl run --compiler /tmp/w/r49.wasm $f 2>&1 </dev/null | grep -a -v "^ *$" | head -30)
 if [ "$a" = "$b" ]; then echo "same $f"; else echo "DIFF $f"; echo "  26: $(echo "$a" | grep -a 'ERROR\|^[^ ]' | head -3 | tr '\n' ' ' | cut -c1-200)"; echo "  new: $(echo "$b" | grep -a 'ERROR\|^[^ ]' | head -14 | tr '\n' ' ' | cut -c1-260)"; fi
done
