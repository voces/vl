# two.sh NAME files...: runs each on NAME and today's
[ -f /tmp/$1.wasm ] || { echo "no /tmp/$1.wasm yet"; exit 1; }
n=$1; shift; set -- $(realpath "$@")
for f in "$@"; do a=$(/tmp/b/$n.n run $f 2>&1 | tr '\n' ' ' | cut -c1-260); b=$(/tmp/b/i3.o run $f 2>&1 | tr '\n' ' ' | cut -c1-260); if [ "$a" == "$b" ]; then echo "= $(basename $f) ${a:0:80}"; else echo "! $(basename $f) NEW: $a"; echo "      OLD: $b"; fi; done
