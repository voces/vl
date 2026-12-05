#!/usr/bin/env bash
# The IR lowering's row checks (V1, ir_lower.vl's `lwRow*` accessors), read off `$VL_IR_SHADOW`
# rows. A `row invalid` row is a value built at a row its consumer or its local does not hold, a
# module the validator refuses: any one a filed row does not name (scripts/row-invalid-filed.txt)
# fails. A `row fit` row is a row a plan chose that the IR
# rep does not name (D18077): their count per accessor and program may only fall against
# scripts/row-fit-baseline.txt. `$VL_IR_SHADOW` is also what turns the `row fit` comparison on
# (the host's `setIrShadow`): a build without it computes none.
# Kind: harness
#
#     scripts/row-fit-check.sh [--compiler <seed>] [--all <programs.txt>] [--write-baseline]
#
# Default population: the self-compile and every program the baseline names but its filed
# witnesses (`witness:<inventory>/D<id>`), which only `--all` reaches. `--all` reads a
# program list (census.sh's programs.txt) instead, for the sweep. Run from the checkout root.
set -euo pipefail
VL=${VL:-$PWD/scripts/vl-host/target/release/vl}
SEED=build/vl-compiler.wasm
ALL=""
WRITE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --compiler) SEED=$2; shift 2 ;;
    --all) ALL=$2; shift 2 ;;
    --write-baseline) WRITE=1; shift ;;
    *) echo "row-fit-check: unknown argument $1" >&2; exit 2 ;;
  esac
done
BASE=scripts/row-fit-baseline.txt
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
if [ -n "$ALL" ]; then
  grep -v '^compiler/entry.vl$' "$ALL" > "$T/progs"
else
  awk -F'\t' '!/^#/ && $3 != "compiler/entry.vl" && $3 !~ /^witness:/ { print $3 }' "$BASE" | sort -u > "$T/progs"
fi
# Rows as `<n>\t<accessor>\t<program>`, summed per accessor and program.
rows() {
  awk -F'\t' '/^\[ir\] / && $2 ~ /^row (fit|invalid): / {
    p = $1; sub(/^\[ir\] /, "", p); n = p; sub(/: [0-9]+$/, "", p); sub(/.*: /, "", n)
    # A filed witness the census extracted is keyed by its row, not its scratch path.
    if (match(p, /\/wit\/inv[0-9]*\/D[0-9]+\//)) { p = "witness:" substr(p, RSTART + 5, RLENGTH - 6) }
    k = $2; print n "\t" k "\t" p }'
}
VL_IR_SHADOW=5 "$VL" build compiler/entry.vl --compiler "$SEED" -o "$T/self.wasm" 2>&1 > /dev/null \
  | rows > "$T/rows" || true
if [ -s "$T/progs" ]; then
  xargs -P "${JOBS:-4}" -n 40 bash -c 'VL_IR_SHADOW=5 "$0" check --codegen --compiler "$1" "${@:2}" 2>&1 > /dev/null' \
    "$VL" "$SEED" < "$T/progs" | rows >> "$T/rows" || true
fi
awk -F'\t' -v OFS='\t' '{ s[$2 "\t" $3] += $1 } END { for (k in s) print s[k], k }' "$T/rows" \
  | LC_ALL=C sort -t "$(printf '\t')" -k2,2 -k3,3 > "$T/now"
# A `row invalid` row a filed inventory row names (scripts/row-invalid-filed.txt) is accepted.
FILED=scripts/row-invalid-filed.txt
bad=$(awk -F'\t' 'NR == FNR { if ($0 !~ /^#/) ok[$1 "\t" $2] = 1; next }
  $2 ~ /^row invalid/ && !(($2 "\t" $3) in ok)' "$FILED" "$T/now")
if [ -n "$bad" ]; then
  echo "row-fit-check: a value built at a row its consumer does not hold (row invalid):"
  echo "$bad"
  exit 1
fi
awk -F'\t' '$2 !~ /^row invalid/' "$T/now" > "$T/fit"
if [ "$WRITE" = 1 ]; then
  { echo "# count<TAB>accessor<TAB>program: \`row fit\` rows (D18077), scripts/row-fit-check.sh --write-baseline"
    cat "$T/fit"; } > "$BASE"
  echo "row-fit-check: wrote $BASE: $(awk -F'\t' '{ s += $1 } END { print s + 0 }' "$T/fit") rows"
  exit 0
fi
# A key the baseline does not name, or a count above its line, rose.
rose=$(awk -F'\t' 'NR == FNR { if ($0 !~ /^#/) b[$2 "\t" $3] = $1; next }
  { if (!($2 "\t" $3 in b) || $1 > b[$2 "\t" $3]) print "  ROSE " $0 " (baseline " ($2 "\t" $3 in b ? b[$2 "\t" $3] : 0) ")" }' "$BASE" "$T/fit")
fell=$(awk -F'\t' -v all="$ALL" 'NR == FNR { n[$2 "\t" $3] = $1; next } !/^#/ && (all != "" || $3 !~ /^witness:/) { if (!($2 "\t" $3 in n) || n[$2 "\t" $3] < $1) print "  fell " $0 }' "$T/fit" "$BASE")
total=$(awk -F'\t' '{ s += $1 } END { print s + 0 }' "$T/fit")
[ -n "$fell" ] && { echo "row-fit-check: rows fell (run --write-baseline in this PR):"; echo "$fell"; }
if [ -n "$rose" ]; then
  echo "row-fit-check: row fit rows ROSE:"
  echo "$rose"
  exit 1
fi
filed=$(awk -F'\t' '$2 ~ /^row invalid/ { s += $1 } END { print s + 0 }' "$T/now")
echo "row-fit-check: 0 unfiled row invalid ($filed filed); $total row fit rows, none rose"
