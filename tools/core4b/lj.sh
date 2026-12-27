#!/bin/bash
# lj.sh <file>: the new core beside today's compiler. `more`: only the new core runs it, and the interpreter's answer with it.
f=$1; t=$(mktemp -d)
timeout 20 vl run $f > $t/o 2>&1; VL_CORE=new timeout 20 vl run $f --compiler $VLC > $t/n 2>&1
R='^\[ERROR\]'
if grep -q "$R" $t/n; then if grep -q "$R" $t/o; then echo "both refuse	$f"; else echo "refused	$f	$(grep -m1 "$R" $t/n | cut -c1-120)"; fi
elif grep -q "$R" $t/o; then node --experimental-strip-types /home/user/vl/scripts/oracle/oracle.ts run $f > $t/i 2>&1; cmp -s $t/i $t/n && echo "more	$f	same as interpreter" || echo "MORE	$f	$(grep -m1 "$R" $t/o | cut -c1-90) $(diff $t/i $t/n | head -2 | tr '\n' ' ' | cut -c1-80)"
elif cmp -s $t/o $t/n; then echo "same	$f"; else echo "DIFF	$f	$(diff $t/o $t/n | head -3 | tr '\n' ' ' | cut -c1-120)"; fi; rm -r $t
