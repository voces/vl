#!/bin/bash
# usage: split.sh batch.txt  -- probes separated by lines "#### name"
. /tmp/w2/c97/env.sh >/dev/null
d=/tmp/arch-el4
awk -v d=$d '/^#### /{f=d"/"$2".vl"; printf "" > f; next} {print >> f}' $d/$1
for n in $(grep '^#### ' $d/$1 | cut -d' ' -f2); do
  f=$d/$n.vl
  t=$(timeout 60 vl run $f 2>&1 | grep -v '^ *$' | head -${N:-2} | tr '\n' '|' | cut -c1-${W:-150})
  c=$(VL_CORE=new VL_COMPILER_WASM=/tmp/w8/ta70.wasm timeout 60 vl run $f 2>&1 | grep -v '^ *$' | head -${N:-2} | tr '\n' '|' | cut -c1-${W:-150})
  echo "$n"; echo "   today: $t"; echo "   ta70 : $c"
done
