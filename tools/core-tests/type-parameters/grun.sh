#!/bin/sh
# grun.sh <vl command> <dir>: compares each program of dir/list
export V="$1" D="$2"
one() { o=$(timeout 20 $V run $D/$1.vl 2>&1); w=$(cat $D/$1.out)
 if [ "$w" = REFUSED ]; then case "$o" in *"not built"*) echo "unbuilt $1";; *"[ERROR]"*) echo "ok $1";; *) echo "ACCEPTED $1";; esac; exit; fi
 if [ "$o" = "$w" ]; then echo "ok $1"; else case "$o" in *"not built"*) echo "unbuilt $1";; *"[ERROR]"*) echo "REFUSED $1 $(echo "$o" | grep -m1 ERROR | cut -c1-140)";; *) echo "WRONG $1";; esac; fi; }
if [ -n "$3" ]; then one $3; else xargs -P 4 -n 1 sh $0 "$V" "$D" < $D/list > $D/res; cut -d' ' -f1 $D/res | sort | uniq -c; grep -v "^ok" $D/res | head -${N:-12}; fi
