f=$1; a=$(VL_CORE=new timeout 20 vl run $f --compiler $VLC 2>&1); b=$(timeout 20 vl run $f --compiler $VLC 2>&1)
if echo "$a" | grep -q "compiler itself"; then v=CRASH
elif [ "$a" = "$b" ]; then v=same; echo "$a" | grep -q "^\[ERROR" && v=both-refuse
elif echo "$a" | grep -q "not built yet"; then v="unbuilt $(echo "$a" | grep -m1 'not built' | cut -c1-90)"
elif echo "$a" | grep -q "^\[ERROR" && echo "$b" | grep -q "^\[ERROR"; then v=both-refuse
elif echo "$a" | grep -q "^\[ERROR"; then v="NEW-REFUSES $(echo "$a" | grep -m1 ERROR | cut -c1-80)"
elif echo "$b" | grep -q "^\[ERROR"; then v="new-accepts $(echo "$b" | grep -m1 ERROR | cut -c1-80)"
else v=DIFF; fi
echo "$v	$f"
