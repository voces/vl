# o.sh FILE : PR (h232), base (b45), today's (b148.o)
f=$1; for b in h232.n b45.n b148.o; do NO_COLOR=1 timeout 15 /tmp/b/$b run $f 2>&1 | grep -v '^$\|waiting for' > $f.$b; done
s(){ grep -v '^ ' $1 | head -$2 | tr "\n" " " | cut -c1-$3; }
if cmp -s $f.h232.n $f.b148.o; then echo "same $f"; else echo "$f"; for b in h232.n b45.n b148.o; do echo "   $b: $(s $f.$b 30 230)"; done; fi
