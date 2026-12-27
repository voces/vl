# traps.sh WASM LIST OUT: the files on which `vl type` of the new core stops, with what it says.
export W=$1
VL_CORE=new xargs -P 4 -n 1 sh -c 'e=$(vl type "$0" --compiler $W 2>&1 >/dev/null | grep -i "trap\|exhausted\|unreachable" | head -2 | tr "\n" " "); [ -n "$e" ] && echo "$0: $e"; true' < $2 > $3
