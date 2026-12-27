f=$1; b=$(basename $f .vl)
A=$(timeout 30 /tmp/b/14010 build $f -o /tmp/cb/o/$b.n.wasm 2>&1); ra=$?; B=$(timeout 30 /tmp/b/14010.old build $f -o /tmp/cb/o/$b.o.wasm 2>&1); rb=$?
m=""; case "$A" in *"not built"*) m=$(echo "$A" | grep -m1 -o "not built yet: .*");; *ERROR*) m=$(echo "$A" | grep -m1 ERROR | sed 's/`[^`]*`/_/g' | cut -c1-90);; esac
[ $ra != 0 ] && [ $rb = 0 ] || [ $ra = 0 ] || m="both"
echo "$ra$rb $m| $f"
