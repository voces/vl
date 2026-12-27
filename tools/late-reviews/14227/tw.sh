f=$1; for b in h227.n b27.n; do NO_COLOR=1 timeout 50 /tmp/b/$b run $f > $f.$b 2>&1; done
s(){ grep -v '^$\|waiting for' $1 | head -${2:-2} | tr "\n" " " | cut -c1-$3; }
cmp -s $f.h227.n $f.b27.n && echo same || { if grep -q ERROR $f.b27.n; then grep -q ERROR $f.h227.n && echo "text $f" || echo "newly $f $(s $f.h227.n 6 60)"; elif grep -q ERROR $f.h227.n; then echo "LOST $f $(s $f.h227.n 2 200) B $(s $f.b27.n 4 60)"; else echo "OTHER $f N $(s $f.h227.n 6 80) B $(s $f.b27.n 6 80)"; fi; }
