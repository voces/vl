#!/bin/bash
# run.sh COMPILER.wasm DIR: runs each program of DIR on the new core and compares with `want`
one(){ g=$(VL_CORE=new timeout 60 vl run $2/main.vl --compiler $1 2>&1); w=$(cat $2/want)
if [ "$g" = "$w" ]; then echo same; elif grep -q "not built yet" <<<"$g"; then if [ "$w" = REFUSED ]; then echo refused-right; else echo "unbuilt $2 $(grep -m1 'not built' <<<"$g")"; fi; elif grep -q ERROR <<<"$g"; then echo "error $2 $(grep -m1 ERROR <<<"$g")"; else echo "WRONG $2"; fi; }
export -f one; ls -d $2/*/ | xargs -P4 -I{} bash -c "one $1 {}" > $2.res; cut -d' ' -f1 $2.res | sort | uniq -c; grep -v "^same\|^refused" $2.res | cut -c1-200 | head -${3:-15}
