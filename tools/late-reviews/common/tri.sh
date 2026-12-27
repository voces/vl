#!/bin/bash
# tri.sh dir : today's compiler, base and head (new core) on each program. Env: BW BS BN HW HS HN (wasm, std, answer ext)
cd $1; export VL_NO_CACHE=1 NO_COLOR=1
for f in $(ls *.vl | sort -V); do VL_STD=$BS timeout 60 /tmp/w/tgt/release/vl run --compiler $BW $f > $f.t 2>&1; echo "rc $?" >> $f.t; /tmp/w/g95/run.sh $BN $BW $BS "" $f; /tmp/w/g95/run.sh $HN $HW $HS "" $f; done
sm(){ grep -a -v '^ *$\|^ *\^\|0x\|^ *at \|backtrace\|Caused\|Found\|note:\|^  \|source frames' $1 | head -${2:-3} | tr '\n' ' ' | cut -c1-${3:-120}; }
for f in $(ls *.vl | sort -V); do echo "$f T: $(sm $f.t 12 ${TW:-50}) | H: $(sm $f.$HN 14 ${HWD:-150})$(cmp -s $f.$BN $f.$HN && echo ' =base' || echo " | B: $(sm $f.$BN 12 ${BWD:-110})")"; done
