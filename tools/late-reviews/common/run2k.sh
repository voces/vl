#!/bin/bash
# run2k.sh script name tree [script name tree …]: flat repo copy on each build in turn; script is coreJ.sh (new core, .<name>c) or coreK.sh (today's, .<name>t)
while [ $# -gt 2 ]; do for d in cases rest flat2; do cd /tmp/w/$d && ls /tmp/w/$d/*.vl | xargs -P3 -n80 /tmp/w/$1 $2 $3; done; echo done > /tmp/w/run2.$2.$1.done; shift 3; done
