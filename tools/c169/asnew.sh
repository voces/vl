# asnew.sh WASM FILES...: today's editor tests with the new core in place of the default compiler.
cd /home/user/vl; . /tmp/env.sh; W=$1; shift
cp build/vl-compiler.wasm /tmp/c157/keep.wasm; cp $W build/vl-compiler.wasm
VL_CORE=new node --test --test-reporter=tap "$@" > /tmp/c157/asnew.log 2>&1
cp /tmp/c157/keep.wasm build/vl-compiler.wasm
grep "^ *not ok\|^# pass\|^# fail" /tmp/c157/asnew.log
