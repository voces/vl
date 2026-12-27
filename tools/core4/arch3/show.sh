. /tmp/w2/c97/env.sh >/dev/null
for f in "$@"; do echo "--- $f"; echo "[old]"; timeout 60 vl run $f 2>&1 | head -4 | cut -c1-160; echo "[new]"; VL_CORE=new VL_COMPILER_WASM=/tmp/w8/ta59.wasm timeout 60 vl run $f 2>&1 | grep -v waiting | head -5 | cut -c1-200; done
