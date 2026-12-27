# out8.sh <seed> <count>: valid programs of three modules, printed by both compilers
cd /home/user/vl; . /tmp/env.sh; vl build tools/zz/out8.vl -o /tmp/c2/out8.wasm | grep -v wrote && exit 1
rm -rf /tmp/c2/o8; for i in $(seq 0 $(($2-1))); do mkdir -p /tmp/c2/o8/$i; done; vl run /tmp/c2/out8.wasm -- /tmp/c2/o8 $1 $2
one() { d=/tmp/c2/o8/$1; vl run $d/new.wasm > $d/new.txt 2>&1; vl run $d/c.vl > $d/old.txt 2>&1
 if cmp -s $d/new.txt $d/old.txt; then echo same; elif grep -q "ERROR\|bug in vl\|IR claim" $d/old.txt; then echo "old refuses: $(grep -m1 "ERROR\|bug in vl\|IR claim" $d/old.txt | cut -c1-110)"; else echo "DIFF $1"; fi; }
export -f one; seq 0 $(($2-1)) | xargs -P4 -I{} bash -c 'one {}' | sort > /tmp/c2/o8.txt; sed 's/[0-9]\+/N/g' /tmp/c2/o8.txt | sort | uniq -c | sort -rn | head -14; grep DIFF /tmp/c2/o8.txt | head
