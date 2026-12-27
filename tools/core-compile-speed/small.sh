# small.sh TOOL...: seconds to build three ordinary programs and one module, best of 5
cd /tmp/p/shp; export VL_STD=$PWD/std VL_NO_CACHE=1 VL_CORE=new; V=scripts/vl-host/target/release/vl
for f in bench/apps/tiny-db/main.vl bench/apps/roguelike/main.vl compiler/parser.vl compiler/check_match.vl; do [ -f $f ] || continue; for T in "$@"; do b=99; for i in 1 2 3 4 5; do s=$(date +%s.%N); $V build --compiler $T $f -o /tmp/p/fa/s.wasm >/dev/null 2>&1; b=$(awk "BEGIN{d=$(date +%s.%N)-$s; print (d<$b)?d:$b}"); done; echo "$f $(basename $T) $b"; done; done
