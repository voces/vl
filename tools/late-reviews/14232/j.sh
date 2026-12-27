# j.sh BUILD DIR : what program DIR says against its JavaScript twin
[ -f $2/w ] || node $2/m.mjs > $2/w 2>/dev/null
g=$(NO_COLOR=1 timeout 60 /tmp/b/$1 run $2/m.vl 2>&1 | grep -v 'waiting for another'); if [ "$g" == "$(cat $2/w)" ]; then echo "same $2"; elif grep -q '^\[ERROR' <<<"$g"; then echo "error $2 $(grep -m1 '^\[ERROR' <<<"$g" | cut -c1-170)"; else echo "WRONG $2 $(diff <(echo "$g") $2/w | head -4 | tr '\n' ' ' | cut -c1-200)"; fi
