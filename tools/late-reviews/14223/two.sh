# two.sh FILE A B : bytes, messages, plain and VL_NO_HOST_IMPORTS, of two builds
f=$1; d=/dev/shm/f223/t; mkdir -p $d; k=$(echo $f | tr / _)
for v in "" 1; do for b in $2 $3; do NO_COLOR=1 VL_NO_HOST_IMPORTS=$v timeout 25 /tmp/b/$b build $f -o $d/$k.$b.wasm 2>&1 | sed "s#$d/$k.$b.wasm#OUT#; s#/tmp/w/[a-z0-9]*/#T/#g" > $d/$k.$b.txt; [ -f $d/$k.$b.wasm ] && md5sum < $d/$k.$b.wasm >> $d/$k.$b.txt && : > $d/$k.$b.wasm; done; cmp -s $d/$k.$2.txt $d/$k.$3.txt && echo same || echo "DIFF $f [$v]"; done
