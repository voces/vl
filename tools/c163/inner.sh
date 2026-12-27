#!/bin/bash
# inner.sh DIR W.wasm [JOBS]: runs what inner.vl wrote; names each program whose two forms print otherwise, then counts.
command -v vl > /dev/null || { echo "vl is not on the PATH"; exit 1; }
export VL_CORE=new D=$1 W=$2
one() { a=$(timeout 30 vl run $D/top/$1 --compiler $W 2>&1); b=$(timeout 30 vl run $D/in/$1 --compiler $W 2>&1)
  if grep -q "^\[ERROR\|^Error\|trapped" <<<"$a"; then echo "top-refused $1: $(grep -m1 -i "ERROR\|trap" <<<"$a" | cut -c1-140)"; elif [ "$a" == "$b" ]; then echo same; else echo "DIFFERS $1: $(grep -m1 -i "ERROR\|trap" <<<"$b" | cut -c1-140)"; fi; }
export -f one; ls $D/top | xargs -P ${3:-3} -I{} bash -c 'one {}' | sort | awk '$1=="same"{n++; next} {print} END {print n+0 " same"}'
