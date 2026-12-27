#!/bin/sh
# two.sh <seed> <steps>: wide records in the new core against today's compiler on the program without the extra fields
. /tmp/c3env.sh; d=/tmp/rg/t; mkdir -p $d; f=$d/s$1.vl; g=$d/p$1.vl
export VL_COMPILER_WASM=/home/user/w87/build/vl-compiler.wasm
vl run /tmp/rg/gen.wasm -- $1 $2 > $f; vl run /tmp/rg/gen.wasm -- $1 $2 twin > $g
timeout 20 vl run $g > $d/$1.old 2> $d/$1.olde; a=$?
VL_COMPILER_WASM=/tmp/c3new.wasm VL_CORE=new timeout 20 vl run $f > $d/$1.new 2> $d/$1.newe; b=$?
if grep -q ERROR $d/$1.olde; then echo "old-refuses $1 $(grep -m1 ERROR $d/$1.olde | cut -c1-90)"
elif grep -q "would break" $d/$1.newe; then VL_COMPILER_WASM=/tmp/c3loose.wasm VL_CORE=new timeout 20 vl run $f > $d/$1.lo 2> $d/$1.loe; c=$?
 if [ $a = $c ] && cmp -s $d/$1.old $d/$1.lo; then echo "breaks-unseen $1"; else echo "breaks-seen $1 $a $c"; fi
elif grep -q ERROR $d/$1.newe; then echo "new-refuses $1 $(grep -m1 ERROR $d/$1.newe | cut -c1-120)"
elif [ $a = $b ] && cmp -s $d/$1.old $d/$1.new; then echo ok; else echo "differ $1 $a $b"; fi
