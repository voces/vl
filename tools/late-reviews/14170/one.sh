#!/bin/bash
# one.sh DIR BUILD… : the program of DIR against its JavaScript twin
cd $1; [ -f .js ] || { timeout 10 node js/main.mjs > .js 2>.jserr; echo $? > .jsc; }
[ "$(cat .jsc)" == 0 ] || { echo "$1 JSFAIL $(cat .jsc) $(head -c 200 .jserr | tr '\n' ' ')"; exit; }
shift; for b in $*; do o=$(timeout 60 /tmp/b/$b run main.vl 2>&1); if [ "$o" == "$(cat .js)" ]; then echo "$PWD $b right"; elif grep -q 'ERROR' <<<"$o"; then echo "$PWD $b refused $(grep -A1 ERROR <<<"$o" | head -2 | tr '\n' ' ' | cut -c1-200)"; else echo "$PWD $b WRONG $(tr '\n' ' ' <<<"$o" | cut -c1-160) | $(tr '\n' ' ' < .js | cut -c1-100)"; fi; done
