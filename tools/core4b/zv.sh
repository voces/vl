# zv.sh <dir>: how the program of `dir` that reads as known does beside the one that asks again
[ -f "$VLC" ] || { echo "no compiler: set VLC"; exit 1; }
r() { VL_CORE=new timeout 60 vl run $1/main.vl --compiler $VLC 2>&1; }
a=$(r $1/a); if echo "$a" | grep -q '^\[ERROR'; then echo "refused	$(echo "$a" | grep '^\[ERROR' | head -1 | cut -c1-110)"; exit; fi
b=$(r $1/b); if [ "$a" = "$b" ]; then echo same; else echo "DIFF	$1"; fi
