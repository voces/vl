f=$1; g(){ NO_COLOR=1 timeout 30 /tmp/b/$1 run $f 2>&1 | grep -v 'waiting\|^$'; }; a=$(g j47.n); b=$(g b45.n); c=$(g b148.o)
k(){ if grep -q ERROR <<<"$1"; then echo E; else tr '\n' ' ' <<<"$1" | cut -c1-40; fi; }
echo "$f N[$(k "$a")] B[$(k "$b")] T[$(k "$c")] $(grep -m1 ERROR <<<"$a" | cut -c1-120)"
