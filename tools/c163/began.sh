# began.sh DIR W.wasm: runs the programs of began.vl on the new core; one that is refused is counted, one that runs has to be right
r() { n=$(VL_CORE=new timeout 60 vl run $1 --compiler $2 2>&1 | grep -v waiting); if [ "$n" == "$(cat ${1%.vl}.want)" ]; then echo right; elif grep -q "is not defined for i32 | null and i32\|may be .null\|expected J, got" <<<"$n"; then echo refused; else echo "$1 $(diff <(echo "$n") ${1%.vl}.want | head -4 | tr '\n' '|' | cut -c1-240)"; fi; }
export -f r; ls $1/*.vl | xargs -P3 -I{} bash -c "r {} $2" | sort | uniq -c
