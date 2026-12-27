cd /tmp/c152; export PATH="/home/user/vl/scripts/vl-host/target/release:$PATH"
for i in 0 1 2; do bash loop.sh q0$i 6$i & done
for s in 31 32 33; do vl run fz-reuse.wasm -- $s 1700 > fr$s.out 2>&1; tail -1 fr$s.out; done
cat crashers.txt; grep -h 'SAME KEY\|DIFFERS' q0?.out* | head
