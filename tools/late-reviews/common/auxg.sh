#!/bin/bash
# auxg.sh files... (relative to tests/cases of $HT): base $BW with std $BS against head $HW, in place. Env: BW BS HW HT
export VL_CORE=new VL_NO_CACHE=1 NO_COLOR=1
cd $HT/tests/cases
for f in "$@"; do
 a=$(VL_STD=$BS timeout 30 /tmp/w/tgt/release/vl run --compiler $BW $f 2>&1 </dev/null | grep -a -v "^ *$" | head -30)
 b=$(VL_STD=$HT/std timeout 30 /tmp/w/tgt/release/vl run --compiler $HW $f 2>&1 </dev/null | grep -a -v "^ *$" | head -30)
 if [ "$a" = "$b" ]; then echo "same $f"; else echo "DIFF $f"; echo "  base: $(echo "$a" | grep -a 'ERROR\|^[^ ]' | head -3 | tr '\n' ' ' | cut -c1-200)"; echo "  head: $(echo "$b" | grep -a 'ERROR\|^[^ ]' | head -14 | tr '\n' ' ' | cut -c1-260)"; fi
done
