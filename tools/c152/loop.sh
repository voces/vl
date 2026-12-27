# loop.sh <list> <seed>: runs pairs over the list, going on after a program that crashes the core
cd /tmp/c152; export PATH="/home/user/vl/scripts/vl-host/target/release:$PATH"
l=$1; cp $l $l.rest; n=0
while [ -s $l.rest ]; do
  vl run fz-pairs.wasm -- $l.rest $2$n 6 x > $l.out$n 2>&1 && break
  f=$(grep '^at ' $l.out$n | tail -1 | cut -c4-); echo "$f" >> crashers.txt
  # what ran before the crash runs again, without it
  grep -vxF "$f" $l.rest > $l.t; mv $l.t $l.rest; n=$((n+1)); [ $n -gt 12 ] && break
done
tail -1 $l.out$n
