#!/bin/bash
# coreB.sh <name> <tree> files...: new core, plain build; the sha of the module, or the first error line, to file.<name>s
n=$1; T=$2; shift; shift
export VL_STD=$T/std VL_CORE=new VL_NO_CACHE=1 NO_COLOR=1
for f in "$@"; do o=/tmp/w/bt/$n.$$.wasm; /bin/rm -f $o; if timeout 20 /tmp/w/tgt/release/vl build --compiler /tmp/w/$n.wasm $f -o $o >$f.$n.be 2>&1 </dev/null && [ -e $o ]; then sha1sum < $o | cut -c1-40 > $f.${n}s; else (grep -a -h -m1 'ERROR\|trap\|invalid\|rror' $f.$n.be | sed 's/^/!/' | cut -c1-230) > $f.${n}s; fi; /bin/rm -f $f.$n.be; done
