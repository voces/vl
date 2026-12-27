#!/bin/bash
# runB.sh name tree procs
for d in cases rest flat2; do cd /tmp/w/$d && ls /tmp/w/$d/*.vl | xargs -P$3 -n80 /tmp/w/coreB.sh $1 $2; done; echo done > /tmp/w/runB.$1.done
