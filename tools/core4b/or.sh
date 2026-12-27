#!/bin/bash
# or.sh <file>: the new core's output beside the interpreter's
f=$1; t=$(mktemp -d)
timeout 20 node --experimental-strip-types /home/user/vl/scripts/oracle/oracle.ts run $f > $t/o 2>$t/oe; c=$?
VL_CORE=new timeout 20 vl run $f --compiler $VLC > $t/n 2>&1
if [ $c = 5 ]; then echo "outside	$f	$(head -c 90 $t/oe | tr '\n' ' ')"; elif cmp -s $t/o $t/n; then echo "same	$f"; else echo "DIFF	$f	$c $(diff $t/o $t/n | head -3 | tr '\n' ' ' | cut -c1-120)"; fi
