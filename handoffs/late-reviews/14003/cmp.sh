# file: build's errors on the new core against check's
f=$1; b=$(basename $f .vl).$$
E1="env VL_CORE=new VL_STD=/tmp/w/14003/std /tmp/w/14003/scripts/vl-host/target/release/vl"
timeout 25 $E1 build $f --compiler /tmp/b/14003.wasm -o /tmp/k/$b.wasm > $b.o 2>&1; rb=$?
timeout 25 $E1 check $f --severity error --compiler /tmp/b/14003.wasm > $b.c 2>&1; rc=$?
[ $rb -ne 0 ] && rb=1; [ $rc -ne 0 ] && rc=1
x=$(grep -a "^\[ERROR\]\|^  at" $b.o | md5sum); y=$(grep -a "^\[ERROR\]\|^  at" $b.c | md5sum)
[ "$rb $x" = "$rc $y" ] || echo "$f build=$rb check=$rc :: $(grep -a -m2 "ERROR" $b.o | tr '\n' ' ' | cut -c1-160) || $(grep -a -m2 ERROR $b.c | tr '\n' ' '| cut -c1-160)"
rm -f $b.*
