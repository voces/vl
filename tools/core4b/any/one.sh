f=$1; g=$(NO_COLOR=1 VL_CORE=new timeout 50 vl run $f --compiler /tmp/c2/vlc.n174.wasm 2>&1 | grep -v "waiting for" | head -8 | tr '\n' '|' | cut -c1-200); echo "$f	$g"
