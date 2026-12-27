# oracle.sh <dir>: the core's output against the same program at i64 throughout
. /tmp/env.sh; f=$1; d=$(mktemp -d); trap 'rm -r $d' EXIT
sed -E 's/\(x, n: i32\) \{/(x: i64, n: i32): i64 {/; s/: i32 = /: i64 = /; s/ let (v[0-9]) =/ let \1: i64 =/' $f > $d/w.vl
timeout 10 vl run $d/w.vl > $d/a 2>&1; VL_CORE=new timeout 10 vl run $f --compiler /tmp/c2/vlc.wasm > $d/b 2>&1
if cmp -s $d/a $d/b; then echo same; elif grep -q ERROR $d/b; then echo "REFUSED $f $(grep -m1 ERROR $d/b | cut -c1-100)"; elif grep -q ERROR $d/a; then echo "oracle $f $(grep -m1 ERROR $d/a)"; else echo "WRONG $f"; fi
