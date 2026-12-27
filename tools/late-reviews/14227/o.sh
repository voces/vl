# one.sh BUILD FILE : what a program says against its twin b_J with the bare argument
f=$2; P=${3:-p}; j=${f##*_}; w=$(cat $P/b_$j.w 2>/dev/null); g=$(NO_COLOR=1 timeout 60 /tmp/b/$1 run $P/$f.vl 2>&1)
if [ "$g" == "$w" ]; then echo "same $f"; elif grep -q "not built yet" <<<"$g"; then echo "unbuilt $f $(grep -m1 'not built' <<<"$g" | cut -c1-140)"; elif grep -q '^\[ERROR' <<<"$g"; then echo "error $f $(grep -m1 '^\[ERROR' <<<"$g" | cut -c1-200)"; else echo "WRONG $f got $(tr '\n' ' ' <<<"$g" | cut -c1-120) want $(tr '\n' ' ' <<<"$w" | cut -c1-60)"; fi
