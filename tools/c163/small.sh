#!/bin/bash
# small.sh DIR W.wasm : runs the pairs that small.vl wrote on the new core, plain and with -O, and names those that differ.
command -v vl > /dev/null || { echo "vl is not on the PATH"; exit 1; }
export VL_CORE=new W=$2; n=0
for f in $1/*.want.vl; do
  s=${f%.want.vl}.vl; n=$((n+1))
  want=$(timeout 20 vl run $f --compiler $W 2>&1)
  [ "$want" == "$(timeout 20 vl run $s --compiler $W 2>&1)" ] || echo "plain differs: $s"
  [ "$want" == "$(timeout 20 vl run -O $s --compiler $W 2>&1)" ] || echo "-O differs: $s"
  grep -q "ERROR\|rror:" <<<"$want" && echo "fails: $f"
done
echo "$n pairs"
