#!/usr/bin/env bash
# The fault-injection controls for the IR lowering's `row invalid` relations (V1): each patches a
# throwaway copy of compiler/ so a relation sees a row one heap type off, builds it with <seed>,
# and requires that relation's row on its witness, which must still run as written. A control
# that stays silent means the relation checks nothing.
# Kind: harness
#
#     scripts/row-fit-controls.sh [<seed>]
#
# Run from the checkout root. A few minutes: one compiler build per control.
set -euo pipefail
VL=${VL:-$PWD/scripts/vl-host/target/release/vl}
SEED=${1:-build/vl-compiler.wasm}
D=scripts/row-fit-controls
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
fails=0

# control <name> <witness> <row> <file> <from> <to>: `<from>` in compiler/<file> becomes `<to>`.
control() {
  local name=$1 wit=$2 want=$3 file=$4 from=$5 to=$6
  rm -rf "$T/tree" && mkdir -p "$T/tree" && cp -r compiler "$T/tree/"
  local f="$T/tree/compiler/$file"
  if ! grep -qF -- "$from" "$f"; then
    echo "control $name: the patch site is gone from compiler/$file: $from"
    fails=1
    return
  fi
  awk -v a="$from" -v b="$to" '{ i = index($0, a); if (i > 0) { $0 = substr($0, 1, i - 1) b substr($0, i + length(a)) } print }' "$f" > "$f.new"
  mv "$f.new" "$f"
  "$VL" build "$T/tree/compiler/entry.vl" --compiler "$SEED" -o "$T/probe.wasm" > /dev/null
  local rows
  rows=$(VL_IR_SHADOW=5 "$VL" check --codegen --compiler "$T/probe.wasm" "$D/$wit" 2>&1 > /dev/null | grep -aF "$want" || true)
  local out
  out=$("$VL" run --compiler "$T/probe.wasm" "$D/$wit" 2>&1 || true)
  if [ -z "$rows" ]; then
    echo "control $name: no \`$want\` row on $wit: the relation is silent"
    fails=1
  elif [ "$out" != "$(sed -n 's|^// PRINTS ||p' "$D/$wit")" ]; then
    echo "control $name: $wit printed \`$out\`, not its PRINTS line"
    fails=1
  else
    echo "control $name: fired ($want) and $wit still runs"
  fi
}

control local-set local-set.vl "row invalid: local.set" ir_lower.vl \
  "  if n > 0 && lwBuiltNow[n - 1] < 0 { lwBuiltNow[n - 1] = heap }" \
  "  if n > 0 && lwBuiltNow[n - 1] < 0 { lwBuiltNow[n - 1] = heap + 1 }"
control receiver receiver.vl "row invalid: " ir_lower.vl \
  "  lwRowValid(opndBuilt(o), heap, who)" \
  "  lwRowValid(opndBuilt(o), heap + 1, who)"
# The relation's own input, so the control holds whichever arm declares the parameter (a kept
# unit's IR rep, or its legacy kind and row).
control call-arg call-arg.vl "row invalid: call arg" ir_lower.vl \
  "      lwCalleeParamHeap(c.caCallee, i)," \
  "      lwCalleeParamHeap(c.caCallee, i) + 1,"
exit $fails
