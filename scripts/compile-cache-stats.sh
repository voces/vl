#!/usr/bin/env bash
# Count the compile cache's trace log: what `VL_COMPILE_CACHE_TRACE=log` appended to
# <cache dir>/compile/trace.log (scripts/vl-host/src/compile_cache.rs), per action kind.
# Kind: report
#
#   scripts/compile-cache-stats.sh [<trace.log>]
#
# The cache dir is found as the host finds it: $VL_CACHE_DIR, $XDG_CACHE_HOME/vl, $HOME/.cache/vl.
# One line per kind (`compile`, `-O`, `args`) and event (`hit`, `miss`, `stored`, `verified`,
# `MISMATCH`, `off`, `rejected`, `verify-selects`, `verify-skips`, ...), then the window the log
# covers. A MISMATCH line is a cache defect: file an inventory row (DECISIONS.md, the trial week).
set -euo pipefail

log=${1:-}
if [ -z "$log" ]; then
  if [ -n "${VL_CACHE_DIR:-}" ]; then root=$VL_CACHE_DIR
  elif [ -n "${XDG_CACHE_HOME:-}" ]; then root=$XDG_CACHE_HOME/vl
  else root=${HOME:?no HOME}/.cache/vl; fi
  log=$root/compile/trace.log
fi
if [ ! -s "$log" ]; then
  echo "compile-cache-stats: no trace at $log (set VL_COMPILE_CACHE_TRACE=log)"
  exit 0
fi

awk -v path="$log" '
  {
    t = $1; $1 = ""; sub(/^ /, "")
    kind = "compile"
    if ($1 == "args" || $1 == "-O") { kind = $1; $1 = ""; sub(/^ /, "") }
    ev = $1
    if (ev == "verify") { ev = "verify-" $3 }
    n[kind " " ev]++
    if (first == "" || t < first) first = t
    if (t > last) last = t
    lines++
  }
  END {
    printf "compile cache trace: %s, %d lines, %s to %s (unix seconds)\n", path, lines, first, last
    for (k in n) printf "  %s %d\n", k, n[k] | "sort"
  }
' "$log"
