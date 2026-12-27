#!/bin/bash
[ -s "${CW:-/tmp/c2c/i3.wasm}" ] || { echo "no compiler at $CW"; exit 1; }
# seq.sh <scenario dir> : files are name.vl.N (version from step N on), entry.N names the entry of step N (default main.vl).
# Every step: check and run with the cache carried over, the same from nothing, and today's compiler. Prints differences.
S=$(realpath $1); n=$(basename $S); W=/tmp/w/sq510/work/$n; C=/tmp/w/sq510/cc; F=/tmp/w/sq510/cf; HOST=${HOST:-/home/user/vl/scripts/vl-host/target/release/vl}; CW=${CW:-/tmp/c2b/t43.wasm}
mkdir -p /tmp/w/sq510/work /tmp/w/sq510/cache; [ -d $W ] && rm -rf /tmp/w/sq510/work/$n; rm -rf /tmp/w/sq510/cc/records /tmp/w/sq510/cc/compile; mkdir -p $W $C $F
max=$(ls $S | sed 's/.*\.//' | sort -n | tail -1); entry=main.vl; bad=0
cd $W
go(){ # mode cmd
  local m=$1; shift
  case $m in
   c) VL_STD=/home/user/vl/std VL_CORE=new VL_CACHE_DIR=$C VL_WALK_LOG=$W/.walk NO_COLOR=1 timeout 90 $HOST "$@" --compiler $CW 2>&1 </dev/null;;
   f) rm -rf /tmp/w/sq510/cf/records /tmp/w/sq510/cf/compile; VL_STD=/home/user/vl/std VL_CORE=new VL_CACHE_DIR=$F NO_COLOR=1 timeout 90 $HOST "$@" --compiler $CW 2>&1 </dev/null;;
   t) VL_STD=/home/user/vl/std VL_CORE= VL_NO_CACHE=1 NO_COLOR=1 timeout 90 $HOST "$@" --compiler $CW 2>&1 </dev/null;;
  esac; echo "rc=$?"; }
for i in $(seq 1 $max); do
  for f in $S/*.$i; do [ -e $f ] || continue; b=$(basename $f .$i); if [ $b = entry ]; then entry=$(cat $f); elif [ $b = cmd ]; then (cd $C && bash $f); else mkdir -p $(dirname $W/${b//__//}); cp $f $W/${b//__//}; fi; done
  for cmd in ${CMDS:-check run}; do
    if [ $cmd = bytes ]; then rm -f $W/.c.wasm $W/.f.wasm; go c build $entry -o $W/.c.wasm >/dev/null; go f build $entry -o $W/.f.wasm > /dev/null; [ ! -e $W/.c.wasm -a ! -e $W/.f.wasm ] || cmp -s $W/.c.wasm $W/.f.wasm || { echo "$n step $i build bytes differ"; bad=1; }; continue; fi; if [ $cmd = opt ]; then go c build -O $entry -o $W/.c.wasm >/dev/null; go f build -O $entry -o $W/.f.wasm > /dev/null; cmp -s $W/.c.wasm $W/.f.wasm || { echo "$n step $i -O bytes differ"; bad=1; }; continue; fi
    a=$(go c $cmd $entry); wl=$(cat $W/.walk 2>/dev/null | tr '\n' ' '); b=$(go f $cmd $entry)
    if [ "$a" != "$b" ]; then bad=1; echo "### $n step $i $cmd ($entry): CACHED differs from FRESH"; echo "--- cached:"; echo "$a" | head -${LINES_:-12} | cut -c1-220; echo "--- fresh:"; echo "$b" | head -${LINES_:-12} | cut -c1-220; fi
    if [ -n "$V" ]; then t=$b; echo "[$n $i $cmd] walked: $wl | fresh: $(echo "$b" | grep -a -v '^ *$' | grep -a 'ERROR\|WARN\|rc=\|^[^ ]' | head -6 | tr '\n' ' ' | cut -c1-230)"; [ "$(echo "$t" | tail -1)" != "$(echo "$b" | tail -1)" ] && echo "    today's: $(echo "$t" | grep -a 'ERROR\|rc=' | head -3 | tr '\n' ' ' | cut -c1-200)"; fi
  done
done
[ $bad = 0 ] && echo "$n: $max steps, cached as fresh"
