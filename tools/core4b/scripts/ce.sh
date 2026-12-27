#!/bin/bash
# prints only the errors of core
cd /home/user/vl; . /tmp/env.sh; vl check ${2:-compiler/entry_tooling.vl} 2>&1 | grep -A4 "^\[ERROR" | grep -v "^--\|\^~*$" | head -${1:-120}
