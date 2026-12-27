# two.sh <dir>: today's answer beside the new core's
[ -f "$VLC" ] || { echo "no compiler: set VLC"; exit 1; }
a=$(timeout 30 vl run $1/main.vl --compiler /home/user/vl/build/vl-compiler.wasm 2>&1); b=$(VL_CORE=new timeout 30 vl run $1/main.vl --compiler $VLC 2>&1)
if [ "$a" = "$b" ]; then if echo "$a" | grep -q "^.ERROR"; then echo "same error	$1"; else echo "same	$1"; fi; elif echo "$b" | grep -q '^\[ERROR'; then echo "refused	$1	$(echo "$b" | head -2 | tr '\n' ' ' | cut -c1-150)	today: $(echo "$a" | head -1 | cut -c1-80)"; else echo "DIFF	$1	$(echo "$a" | head -2 | tr '\n' ' ' | cut -c1-120)"; fi
