# rv.sh: builds the second harness and runs four seeds, <base seed> <edits>
cd /home/user/vl; . /tmp/env.sh
[ "$3" = norun ] || { timeout 115 vl build tools/zz/reuse2.vl -o /tmp/c2/reuse2.wasm 2>&1 | tail -20; }
for k in 1 2 3 4; do s=$(($1+k)); x=; [ $k -gt 9 ] && x=fx; (timeout 100 vl run /tmp/c2/reuse2.wasm -- $s $2 $x > /tmp/c2/rv$k.txt 2>&1) & done; wait
