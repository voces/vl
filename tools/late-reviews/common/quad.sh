#!/bin/bash
# quad.sh dir: base and head builds, today's core and the new one, on each program; prints where base and head differ. Env BW BS HW HS; ALL=1 prints all
cd $1; export VL_NO_CACHE=1 NO_COLOR=1
r(){ VL_STD=$2 VL_CORE=$3 timeout 60 /tmp/w/tgt/release/vl run --compiler $1 $4 2>&1 </dev/null | grep -a -v '^ *$\|^ *\^\|^ *at \|Found\|^  ' | head -12 | tr '\n' ' ' | cut -c1-${WD:-170}; echo "rc ${PIPESTATUS[0]}"; }
n=0; d=0
for f in $(ls *.vl | sort -V); do case $f in lib*|util*) continue;; esac; n=$((n+1))
 bt=$(r $BW $BS "" $f); ht=$(r $HW $HS "" $f); bn=$(r $BW $BS new $f); hn=$(r $HW $HS new $f)
 if [ "$bt" != "$ht" ] || [ "$bn" != "$hn" ]; then d=$((d+1)); echo "DIFF $f"; echo "  today base: $bt"; echo "  today head: $ht"; echo "  new   base: $bn"; echo "  new   head: $hn";
 elif [ -n "$ALL" ]; then echo "same $f | today: $ht | new: $hn"; fi
done; echo "$n programs, $d differ between base and head"
