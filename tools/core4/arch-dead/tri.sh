# tri.sh <tag> <wasm|today>: first 2 lines of output for each arch-dead probe
. /tmp/w2/c97/env.sh >/dev/null
for f in /tmp/arch-dead/*/*.vl; do
  if [ "$2" = today ]; then o=$(timeout 30 vl run $f 2>&1 | head -2); else o=$(VL_CORE=new VL_COMPILER_WASM=$2 timeout 30 vl run $f 2>&1 | head -2); fi
  echo "$(echo $f | sed 's|/tmp/arch-dead/||') $(echo "$o" | tr '\n' '|' | cut -c1-120)"
done > /tmp/w9/tri_$1.txt
