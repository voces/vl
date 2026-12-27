#!/bin/sh
# one.sh <seed> <steps>: ok / differ / old-refuses / new-refuses
. /tmp/c3env.sh; d=/tmp/lg/w; mkdir -p $d; f=$d/s$1.vl
VL_COMPILER_WASM=/home/user/w87/build/vl-compiler.wasm vl run /tmp/lg/gen.wasm -- $1 $2 > $f
VL_COMPILER_WASM=/home/user/w87/build/vl-compiler.wasm timeout 20 vl run $f > $d/$1.old 2> $d/$1.olde; a=$?
VL_COMPILER_WASM=/tmp/c3new.wasm VL_CORE=new timeout 20 vl run $f > $d/$1.new 2> $d/$1.newe; b=$?
if grep -q ERROR $d/$1.olde; then if grep -q ERROR $d/$1.newe; then echo "both-refuse $1"; else echo "old-refuses $1 $(grep -m1 ERROR $d/$1.olde | cut -c1-90)"; fi
elif grep -q ERROR $d/$1.newe; then echo "new-refuses $1 $(grep -m1 ERROR $d/$1.newe)"
elif [ $a = $b ] && cmp -s $d/$1.old $d/$1.new; then echo ok; else echo "differ $1 $a $b"; fi
