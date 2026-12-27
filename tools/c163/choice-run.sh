# mmrun.sh NEW: /tmp/mm on both; writes /tmp/mm.NEW
export N=$1
one() { f=$1; a=$(/tmp/b/$N.n run $f 2>&1 | head -12 | tr '\n' '~' | cut -c1-220); b=$(/tmp/b/i3.o run $f 2>&1 | head -12 | tr '\n' '~'| cut -c1-220); [ "$a" = "$b" ] && echo "$(basename $f) same $a" || echo "$(basename $f) DIFF new: $a | old: $b"; }
export -f one
ls /tmp/mm/*.vl | sort -V | xargs -P 2 -I{} bash -c 'one {}' > /tmp/mm.$1
