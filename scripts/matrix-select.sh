#!/usr/bin/env bash
# The capability-matrix shards and extra templates a sweep grades (sweep.yml `plan`), printed as
# `shards=<json list>` and `also=<comma list of template stems>`:
#   scripts/matrix-select.sh <mode> <base> <head>
# Every shard unless <mode> is `pr`; on a PR, every shard when `$MATRIX_FULL` is 1 (the
# `matrix-full` label) or the grader changed, else one rotating eighth (by UTC day, or
# `$MATRIX_DAY`), the shards `$MATRIX_RETRY` lists (comma-separated: those the PR's previous sweep
# failed), plus the templates the PR touches and those `matrix-areas.txt` maps its change to.
# Run from the checkout root; `$MATRIX_AREAS` and `$MATRIX_DIR` override the map and the templates.
# Kind: ci
set -euo pipefail
mode=$1 base=$2 head=$3
root=$(cd "$(dirname "$0")/.." && pwd)
areas=${MATRIX_AREAS:-$root/scripts/capability-probes/matrix-areas.txt}
dir=${MATRIX_DIR:-$root/scripts/capability-probes/matrix}
all='[1,2,3,4,5,6,7,8]'
if [ "$mode" != pr ] || [ "${MATRIX_FULL:-0}" = 1 ] \
  || ! git diff --quiet "$base" "$head" -- scripts/capability-matrix.vl scripts/capability-matrix-shard.vl scripts/lib/probe-grade.vl; then
  echo "shards=$all"
  echo "also="
  exit 0
fi
day=${MATRIX_DAY:-$(date -u +%j)}
shards=$(printf '%s\n' "$(( (10#$day % 8) + 1 ))" ${MATRIX_RETRY:+${MATRIX_RETRY//,/ }} | grep -xE '[1-8]' | sort -nu | paste -sd, -)
echo "shards=[$shards]"
stems=$(git diff --name-only "$base" "$head" -- scripts/capability-probes/matrix scripts/capability-probes/matrix-holdouts \
  | sed -nE 's#^scripts/capability-probes/matrix/([^/]+)\.matrix\.vl$#\1#p; s#^scripts/capability-probes/matrix-holdouts/([^/]+)/.*#\1#p')
holdout_stems=$(git diff -U0 "$base" "$head" -- scripts/capability-probes/matrix-holdouts.jsonl \
  | sed -nE 's#^[+-]\{"cell": "([^/"]+)/.*#\1#p' || true)
if [ -n "$holdout_stems" ]; then
  stems=$(printf '%s\n%s' "$stems" "$holdout_stems")
fi
paths=$(git diff --name-only "$base" "$head")
hunks=$(git diff -U0 "$base" "$head" -- 'compiler/*.vl' | grep -E '^[-+]' | grep -vE '^(\+\+\+|---) ' || true)
while IFS=$'\t' read -r pre hre glob; do
  case "$pre" in ''|'#'*) continue ;; esac
  hit=0
  # A here-string, not a pipe: under pipefail `grep -q` quitting early SIGPIPEs the writer and
  # reads as a miss.
  if [ "$pre" != - ] && grep -qE "$pre" <<<"$paths"; then hit=1; fi
  if [ "$hre" != - ] && [ -n "$hunks" ] && grep -qE "$hre" <<<"$hunks"; then hit=1; fi
  [ "$hit" = 1 ] || continue
  for t in "$dir"/$glob.matrix.vl; do
    [ -e "$t" ] && stems=$(printf '%s\n%s' "$stems" "$(basename "$t" .matrix.vl)")
  done
done < "$areas"
echo "also=$(printf '%s\n' "$stems" | grep -v '^$' | sort -u | paste -sd, -)"
