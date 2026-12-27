#!/bin/bash
# wv.sh DIR: the start that calls stored functions beside the one that calls them by name (VLC names the compiler)
[ -f "$VLC" ] || { echo "no compiler: set VLC"; exit 1; }
a=$(VL_CORE=new timeout 20 vl run $1/f.vl --compiler $VLC 2>&1); b=$(VL_CORE=new timeout 20 vl run $1/n.vl --compiler $VLC 2>&1)
x=ok; y=ok; echo "$a" | grep -q "^\[ERROR" && x=refused; echo "$b" | grep -q "^\[ERROR" && y=refused
v="$x/$y"; [ $v = ok/ok ] && { [ "$a" = "$b" ] && v=same || v=DIFF; }
echo "$v	$1	$([ $x = refused ] && echo "$a" | grep -m1 ERROR | cut -c1-260)"
