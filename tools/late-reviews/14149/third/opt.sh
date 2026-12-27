#!/bin/bash
# opt.sh BUILD FILE : -O against plain
a=$(timeout 60 /tmp/b/$1 run $2 2>&1); grep -q '\[ERROR\]' <<<"$a" && { echo refused; exit; }; b=$(timeout 90 /tmp/b/$1 run -O $2 2>&1); [ "$a" == "$b" ] && echo same || echo "DIFF $2 $(tr '\n' ' ' <<<"$a" | cut -c1-90) || $(tr '\n' ' ' <<<"$b" | cut -c1-150)"
