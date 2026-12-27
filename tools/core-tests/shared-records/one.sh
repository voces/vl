. /tmp/c3cenv.sh; export VL_CACHE_DIR=/tmp/vlrandc VL_CACHE_MAX_MB=3000
d=/tmp/mg/w/$1; mkdir -p $d; vl run /tmp/mg/gen.wasm -- $1 $d >/dev/null 2>&1 || { echo NO-PROGRAM; exit; }; [ -s $d/flat.vl ] || { echo NO-PROGRAM; exit; }
VL_CORE= timeout 20 vl run $d/flat.vl > $d/old 2>$d/olde
export VL_COMPILER_WASM=/tmp/c3cnew.wasm VL_CORE=new
timeout 20 vl run $d/flat.vl > $d/flat 2>$d/flate; timeout 20 vl run $d/main.vl > $d/split 2>$d/splite
e() { grep -m1 ERROR $1 | sed 's/{[^`]*}//g' | cut -c1-90; }
O=$(e $d/olde); F=$(e $d/flate); S=$(e $d/splite)
if [ -n "$S" ]; then if [ -n "$F" ]; then echo "both-refuse $S"; else echo "SPLIT-REFUSES $1 $S"; fi
elif [ -n "$F" ]; then echo "FLAT-REFUSES $1 $F"
elif ! cmp -s $d/flat $d/split; then echo "DIFFER $1"
elif [ -n "$O" ]; then echo "ok, old refuses"
elif cmp -s $d/old $d/split; then echo "ok, all three"; else echo "OLD-DIFFERS $1"; fi
