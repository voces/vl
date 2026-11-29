#!/usr/bin/env bash
# The frame-time probe (compiler-review-2026-11-29.md §2.4, item 4): each probe on wasmtime under
# `auto` and `refcount`, and under V8 (`bench/v8-run.ts`), printing the mean and worst frame and
# the frames over a 16 ms budget. The owner's ruling on the native collector reads these numbers.
#
#   bench/frame-probe/run.sh            # both probes, every engine
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
VL="${VL:-$ROOT/scripts/vl-host/target/release/vl}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
for p in probe probe-static; do
  "$VL" build "bench/frame-probe/$p.vl" -o "$WORK/$p.wasm" > /dev/null
  for gc in auto refcount; do
    echo "== $p, wasmtime, VL_GC=$gc"
    VL_GC="$gc" "$VL" run "$WORK/$p.wasm"
  done
  if command -v deno > /dev/null 2>&1; then
    echo "== $p, V8 (deno)"
    deno run --quiet --allow-read "$ROOT/bench/v8-run.ts" "$WORK/$p.wasm"
  fi
done
