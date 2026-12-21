#!/usr/bin/env bash
# The self-compile fuel ledger master-fast records, read back: one row per first-parent commit in
# <from>..<to> that carries a `self-compile-fuel` status (scripts/fuel-record.vl), oldest first, as
# `fuel<TAB>commit<TAB>subject<TAB>the status's delta`. A commit with no reading prints `-`.
#
#     scripts/fuel-series.sh <from> [to=HEAD]
#
# `$REPO` is owner/name; it needs `gh` and the range's history.
# Kind: report
# Run by hand: to read the self-compile fuel trend over a commit range.
# Siblings: scripts/goal-scoreboard.vl (a measurement of the tree it runs on; this reads the fuel master-fast already posted, measuring nothing)
set -uo pipefail
REPO="${REPO:?REPO is owner/name}"
FROM="${1:?usage: fuel-series.sh <from> [to]}"
TO="${2:-HEAD}"
for c in $(git rev-list --first-parent --reverse "$FROM..$TO"); do
  d=$(gh api "repos/$REPO/commits/$c/statuses?per_page=100" \
    --jq '[.[] | select(.context == "self-compile-fuel")][0].description // empty' 2>/dev/null || true)
  f=$(printf '%s\n' "$d" | sed -nE 's/^([0-9]+)( .*)?$/\1/p')
  rest=$(printf '%s\n' "$d" | sed -nE 's/^[0-9]+ ?//p')
  printf '%s\t%s\t%s\t%s\n' "${f:--}" "${c:0:10}" "$(git log -1 --format=%s "$c" | cut -c1-80)" "${rest:-}"
done
