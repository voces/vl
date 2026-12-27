# t.sh TOOL ENTRY OUT [flags]: build with the new core on wasmtime, seconds, gc
cd /tmp/p/shp; . scripts/self-compile-gc.sh; export VL_STD=$PWD/std VL_NO_CACHE=1 VL_CORE=new VL_GC_STATS=1
s=$(date +%s.%N); T=$1; E=$2; O=$3; shift 3
/tmp/p/gch-tree/scripts/vl-host/target/release/vl build "$@" --compiler $T $E -o $O > $O.log 2>&1; r=$?
awk "BEGIN{printf \"%s rc $r %.1f s \", \"$(basename $T)\", $(date +%s.%N)-$s}"; grep -o "gc seconds.*\|gc collections.*" $O.log | tr '\n' ' '; echo; grep -i error $O.log | head -3
