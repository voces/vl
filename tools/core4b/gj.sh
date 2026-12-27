# gj.sh <file>: the new core's output against the program's own @log lines
f=$1; r=$(VL_CORE=new timeout 20 vl run $f --compiler $VLC 2>&1); w=$(grep '^// @log ' $f | sed 's#^// @log ##')
if [ "$r" = "$w" ]; then echo "right	$f"; elif echo "$r" | grep -q '^\[ERROR'; then echo "refused	$f	$(echo "$r" | grep -m1 '^\[ERROR' | cut -c1-110)	$(echo "$r" | grep -A1 -m1 '^\[ERROR' | tail -1 | cut -c1-80)"; else echo "WRONG	$f	$(echo "$r" | head -2 | tr '\n' ' ' | cut -c1-100)"; fi
