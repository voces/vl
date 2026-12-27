#!/bin/bash
# coreBO.sh <name> <tree> files...: new core, -O build; sha of the module or first error line to file.<name>o
n=$1; T=$2; shift; shift
export VL_STD=$T/std VL_CORE=new VL_NO_CACHE=1 NO_COLOR=1 VL_WASM_OPT=/root/.cache/vl/binaryen-130-x86_64-linux/bin/wasm-opt
for f in "$@"; do o=/tmp/w/bt/$n.$$.O.wasm; /bin/rm -f $o; if timeout 40 /tmp/w/tgt/release/vl build -O --compiler /tmp/w/$n.wasm $f -o $o >$f.$n.oe 2>&1 </dev/null && [ -e $o ]; then sha1sum < $o | cut -c1-40 > $f.${n}o; else (grep -a -h -m1 'ERROR\|trap\|invalid\|rror' $f.$n.oe | sed 's/^/!/' | cut -c1-230) > $f.${n}o; fi; /bin/rm -f $f.$n.oe; done
