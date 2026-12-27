#!/bin/bash
# runall.sh dir…: one scenario each, output to dir.out
for d in "$@"; do V=1 CMDS="check run bytes opt" HOST=/tmp/w/tgt103/release/vl CW=/tmp/w/r63.wasm bash /tmp/w/seq63.sh $d > $d.out 2>&1; done
