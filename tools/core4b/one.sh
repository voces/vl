f=$1; w=${f%.vl}.want; out=$(VL_CORE=new timeout 20 vl run $f --compiler $VLC 2>&1); rc=$?
want=$(cat $w 2>/dev/null)
if echo "$out" | grep -q "compiler itself"; then v=CRASH
elif [ $rc = 124 ]; then v=NOEND
elif echo "$out" | grep -q "^\[ERROR\]"; then e=$(echo "$out" | grep "^\[ERROR\]" | head -1 | cut -c1-90); if [ "$want" = refused ]; then v=ok-refused; elif echo "$out" | grep -q "not built yet"; then v="unbuilt $e"; else v="REFUSED $e"; fi
elif [ "$out" = "$want" ]; then v=ok
elif [ "$want" = refused ]; then v=ACCEPTED
elif [ -z "$want" ]; then v=nowant
else v=WRONG; fi
echo "$(dirname $f | xargs basename)	$v	$f"
