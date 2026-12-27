#!/bin/bash
# hj.sh NAME BUILD… : hand program against its want (R: refused)
cd /tmp/f170/h/$1; w=$(cat want); l=$1; shift; for b in $*; do o=$(timeout 60 /tmp/b/$b run main.vl 2>&1 | sed 's/\x1b\[[0-9;]*m//g'); if grep -q '^\[ERROR\]' <<<"$o"; then e=$(grep -m1 ERROR <<<"$o" | cut -c9-130); [ "$w" == R ] && ! grep -q 'not built' <<<"$e" && l="$l | $b ok($e)" || l="$l | $b REFUSED $e"; else o=$(tr '\n' ' ' <<<"$o" | sed 's/ *$//'); [ "$o" == "$w" ] && l="$l | $b ok" || l="$l | $b GIVES ${o:0:120} WANT $w"; fi; done; echo "$l"
