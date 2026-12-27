#!/bin/sh
# ans.sh BUILD FILE : answer into out/BUILD/...
d=out/$1; mkdir -p $d; q=$d/$(echo $2 | tr / _)
o=$(timeout 40 /tmp/b/$1 run $2 2>&1)
case "$o" in *"[ERROR]"*) echo "$o" | grep -m1 ERROR | cut -c1-150;; *) echo "$o" | tr '\n' ' '; echo;; esac > $q
