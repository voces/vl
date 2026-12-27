# ai.sh TOOL.wasm ENTRY : who makes how much
export PATH=/root/.cache/vl/wasm-tools-1.258.0-x86_64-linux:$PATH; b=/tmp/p/fa/$(basename $1 .wasm)
wasm-tools print $1 -o $b.wat && python3 -I /tmp/p/fa/inst.py $b.wat $b.i.wat && wasm-tools parse $b.i.wat -o $b.i.wasm || exit 1
cd /tmp/p/shp;  NAMES=$b.i.wat.names CORE=new node --stack-size=60000 --max-old-space-size=8000 /tmp/p/fa/vlci.mjs $b.i.wasm std $2 $b.o.wasm 2>&1 | tail -3 | cut -c1-400
rm $b.wat $b.i.wat; f=$b.i.wat.names.out; awk '{s+=$2} END{print "GB",s/1e9}' $f; echo OWN; sort -k2,2nr $f | head -70 | awk '{printf "%.2f %d %s\n",$2/1e9,$4,$1}' | sed 's/\$m[0-9]*//'; echo INCL; sort -k3,3nr $f | head -120 | awk '{printf "%.2f %d %s\n",$3/1e9,$4,$1}'| sed 's/\$m[0-9]*//'
