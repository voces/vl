# check output of today's core (kb/k2) and the new core (toolb/toolk), every 5th program
. /tmp/w/env; cd /home/user/vl; export V=/home/user/vl/scripts/vl-host/target/release/vl VL_NO_CACHE=1 NO_COLOR=1 VL_JOBS=1 VL_STD=$PWD/std
one(){ g(){ timeout 60 $V check $2 --json --severity info --compiler /tmp/w/$1.wasm 2>&1 | grep -v 0x; }
 [ "$(g kb $1)" == "$(g k2 $1)" ] && a=ok || a=DIFF; export VL_CORE=new; [ "$(g toolb $1)" == "$(g toolk $1)" ] && b=ok || b=DIFF; echo "$a $b $1"; }; export -f one
find tests/cases -name '*.vl' | sort | awk 'NR%5==0' | xargs -P4 -I{} bash -c 'one {}' > /tmp/w/c168/ck.res 2>&1; echo done >> /tmp/w/c168/ck.res
