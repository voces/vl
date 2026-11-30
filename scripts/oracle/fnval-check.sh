#!/usr/bin/env bash
# The function-value generator's run: scripts/oracle/gen_fnval.ts writes its set, `vl run --batch`
# compiles and runs it, the oracle grades it, and fnval_report.ts groups what does not agree by axis
# tuple. Report-only for now: exit 0 whatever the verdicts, 2 on setup failure.
#
#   scripts/oracle/fnval-check.sh [--set pairwise|all] [--keep DIR]
# Requires a fresh seed (scripts/refresh-compiler.sh) and deno.
set -uo pipefail
cd "$(dirname "$0")/../.."

SET=pairwise
KEEP=""
while [ $# -gt 0 ]; do
  case "$1" in
    --set) SET="$2"; shift 2 ;;
    --keep) KEEP="$2"; shift 2 ;;
    *) echo "unknown arg: $1"; exit 2 ;;
  esac
done

VL="${VL:-scripts/vl-host/target/release/vl}"
SEED_WASM="${SEED_WASM:-build/vl-compiler.wasm}"
[ -x "$VL" ] || { echo "fnval: no vl at $VL"; exit 2; }
[ -f "$SEED_WASM" ] || { echo "fnval: no seed at $SEED_WASM (scripts/refresh-compiler.sh)"; exit 2; }
command -v deno >/dev/null || { echo "fnval: deno is required"; exit 2; }

WORK="${KEEP:-$(mktemp -d)}"
[ -n "$KEEP" ] || trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/cases" "$WORK/out"

deno run -A scripts/oracle/gen_fnval.ts "$WORK/cases" --set "$SET" || exit 2
find "$WORK/cases" -maxdepth 1 -name '*.vl' -print0 | sort -z \
  | xargs -0 -n 2000 "$VL" run --batch --out-dir "$WORK/out" --compiler "$SEED_WASM" >/dev/null \
  || { echo "fnval: vl run --batch failed"; exit 2; }
deno run -A scripts/oracle/oracle.ts diff "$WORK/cases" "$WORK/out" --json "$WORK/verdicts.jsonl" >/dev/null
deno run -A scripts/oracle/fnval_report.ts "$WORK/cases" "$WORK/out" "$WORK/verdicts.jsonl" --tsv "$WORK/failing.tsv" || exit 2
exit 0
