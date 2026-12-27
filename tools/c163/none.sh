# none.sh DIR W.wasm: runs the programs of none.vl on the new core and counts right, refused and wrong ones; wrong ones are named
r() { n=$(VL_CORE=new timeout 60 vl run $1 --compiler $2 2>&1 | grep -v waiting); if [ "$n" == "$(cat ${1%.vl}.want)" ]; then echo right; elif grep -q "ERROR" <<<"$n"; then echo "refused $(grep -m1 ERROR <<<"$n" | sed 's/[0-9]\+/N/g' | cut -c1-150)"; else echo "WRONG $1"; fi; }
command -v vl > /dev/null || { echo "no vl on the PATH"; exit 1; }
export -f r; ls $1/*.vl | xargs -P3 -I{} bash -c "r {} $2" | sort | uniq -c | sort -rn
