d=$1; rm -f $d/n.wasm $d/o.wasm
A=$(timeout 30 /tmp/b/14010f build $d/main.vl -o $d/n.wasm 2>&1); a=$?; B=$(timeout 30 /tmp/b/14010f.old build $d/main.vl -o $d/o.wasm 2>&1); b=$?
s(){ printf '%s' "$1" | grep -m1 'rror' | sed 's/`[^`]*`/_/g' | cut -c1-110; }
echo "$a$b $(basename $d) | $(s "$A") | $(s "$B")"
