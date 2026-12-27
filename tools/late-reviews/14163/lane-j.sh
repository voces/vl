#!/bin/bash
# lane.sh TREE LANE DIR FROM TO [bytes] : series of kept builds FROM..TO in DIR, one cache for the whole lane; prints only differences and a count
T=$1; L=/tmp/f149d/lane/$1_$2_$$; C=/tmp/f149d/lanecache/c_$1_$2; H=/tmp/w/$T/scripts/vl-host/target/release/vl; ok=0; bad=0; ref=0; mkdir -p $C
go(){ VL_STD=/tmp/w/$T/std VL_CORE=new NO_COLOR=1 VL_CACHE_DIR=$C timeout 120 "$@" --compiler /tmp/b/$T.wasm </dev/null 2>&1; }
for s in $(seq $4 $5); do W=$L/$s; mkdir -p $W; cd $W; max=$(ls $3/$s | sed 's/.*\.//' | sort -n | tail -1)
 for i in $(seq 1 $max); do for f in $3/$s/*.$i; do cp $f $W/$(basename $f .$i); done
  a=$(go $H check --json --severity hint main.vl); b=$(VL_NO_CACHE=compile go $H check --json --severity hint main.vl)
  if [ -n "$6" ]; then go $H build main.vl -o $L/k.wasm >/dev/null; VL_NO_CACHE=compile go $H build main.vl -o $L/f.wasm >/dev/null; cmp -s $L/k.wasm $L/f.wasm || { grep -q ERROR <<<"$b" || { echo "BYTES $s step $i"; bad=$((bad+1)); }; }; fi
  grep -q ERROR <<<"$b" && ref=$((ref+1)); if [ "$a" == "$b" ]; then ok=$((ok+1)); else bad=$((bad+1)); echo "WRONG $s step $i | $(tr '\n' ' ' <<<"$a" | cut -c1-140) | $(tr '\n' ' ' <<<"$b" | cut -c1-140)"; fi; done; done
echo "lane $1 $2: $ok ok ($ref refused), $bad bad"
