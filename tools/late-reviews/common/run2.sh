#!/bin/bash
# run2.sh name tree [name tree …]: flat repo copy and the newer programs on each core in turn
while [ $# -gt 1 ]; do for d in cases rest flat2; do cd /tmp/w/$d && ls /tmp/w/$d/*.vl | xargs -P3 -n80 /tmp/w/coreJ.sh $1 $2; done; echo done > /tmp/w/run2.$1.done; shift 2; done
