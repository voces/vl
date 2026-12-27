#!/bin/sh
# tree.sh <repo> <dir>: copies the programs mistakes are planted in, and lists those that check as they stand
# in <dir>/files.txt: every module of std, the benchmarks, the tests of 30 lines or more without a mistake, and
# the compiler's modules that check in under a second or so.
set -e
repo=$1; dir=$2
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$dir/tree/tests"
cd "$repo"
cp -r std bench compiler "$dir/tree/"
cp -r tests/cases "$dir/tree/tests/"
cd "$dir/tree"
{
  for m in lexer strutil srcmap parser symbols lint ast fmt cli_text; do [ -f compiler/$m.vl ] && echo compiler/$m.vl; done
  ls std/*.vl; find bench -name "*.vl"
  grep -rLE '^// @(error|warning|known|exit|trap|skip|node|flags)' tests/cases --include=*.vl | grep -v '/known/' | xargs wc -l | awk '$1 >= 30 && $2 != "total" && $1 < 2000 { print $2 }'
} | sed "s|^|$dir/tree/|" > "$dir/all.txt"
sort -u "$dir/all.txt" | sed 's/$/\tcontrol\t/' > "$dir/control.tsv"
vl run "$here/grade.vl" -- "$dir/control.tsv" --out "$dir/control" --show 0 > "$dir/control.txt" || true
# The rows of both files are in one order.
awk -F'\t' 'NR == FNR { ok[FNR] = ($2 == "ok"); next } { if (ok[FNR]) print $1 }' "$dir/control/verdicts.tsv" "$dir/control.tsv" > "$dir/good"
awk 'NR == FNR { g[$1] = 1; next } g[$1]' "$dir/good" "$dir/all.txt" > "$dir/files.txt"
echo "programs: $(sort -u "$dir/files.txt" | wc -l) of $(sort -u "$dir/all.txt" | wc -l) check as they stand"
