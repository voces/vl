# fz.sh <base> <runs> [norun]: random edits over three modules, four seeds
cd /home/user/vl; . /tmp/env.sh
[ "$3" = nobuild ] || vl build tools/zz/fz8.vl -o /tmp/c2/fz8.wasm 2>&1 | grep -v "^wrote" | head -40
rm -f /tmp/c2/fq*.txt
for k in ${KS:-1 2 3 4}; do (timeout 110 vl run /tmp/c2/fz8.wasm -- $(($1+k)) $2 0 > /tmp/c2/fq$k.txt 2>&1) & done; wait
tail -qn1 /tmp/c2/fq?.txt; grep -h "^-- taken" -A1 /tmp/c2/fq?.txt | cut -c1-300; grep -H "^==== DIFF" /tmp/c2/fq?.txt
