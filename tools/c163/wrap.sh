#!/bin/bash
# wrap.sh DIR OUT W.wasm [JOBS]: runs what wrap.vl wrote and names each program that prints otherwise than the one in DIR.
command -v vl > /dev/null || { echo "vl is not on the PATH"; exit 1; }
export VL_CORE=new D=$1 W=$3
one() { a=$(timeout 20 vl run $D/$(basename $1) --compiler $W 2>&1); b=$(timeout 20 vl run $1 --compiler $W 2>&1)
  grep -q "^\[ERROR\|trapped while" <<<"$a" && exit; [ "$a" == "$b" ] && exit
  if grep -q "trapped while\|compiler bug\|rule [0-9]\|unmapped" <<<"$b"; then echo "INTERNAL $1"; elif grep -q "^\[ERROR" <<<"$b"; then echo "refused $1: $(grep -m1 '^\[ERROR' <<<"$b" | cut -c1-150)"; else echo "WRONG $1"; fi; }
export -f one; ls $2/*.vl | xargs -P ${4:-2} -I{} bash -c 'one {}'
