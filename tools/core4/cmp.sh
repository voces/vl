# cmp.sh <wasm> files...: today's first line against the new core's
. /tmp/w2/c97/env.sh >/dev/null
W=$1; shift
for f in "$@"; do
  case "$f" in /*) ;; *) echo "give absolute paths: $f"; continue;; esac
  a=$(timeout 60 vl run $f 2>&1 | head -6 | cut -c1-70 | tr '\n' '|')
  b=$(VL_CORE=new VL_COMPILER_WASM=/tmp/w8/$W.wasm timeout 60 vl run $f 2>&1 | grep -v waiting | head -6 | cut -c1-70 | tr '\n' '|')
  ae=0; be=0; case "$a" in *ERROR*|Error*) ae=1;; esac; case "$b" in *ERROR*|Error*) be=1;; esac
  if [ "$a" = "$b" ]; then echo "same $(basename $f)"; elif [ $ae = 1 ] && [ $be = 1 ]; then echo "bothref $(basename $f)"; elif [ $ae = 1 ]; then echo "ACCEPTED $(basename $f): $b"; elif [ $be = 1 ]; then echo "refused $(basename $f): ${b:0:110}"; else echo "WRONG $(basename $f): $a // $b"; fi
done
