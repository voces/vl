#!/usr/bin/env bash
# The self-compile fuel that master.yml records, read back: one row per first-parent commit in
# <from>..<to> that carries a `self-compile-base` status, oldest first, as `fuel<TAB>commit<TAB>subject`.
# A commit with no reading prints `-`.
#
#     scripts/fuel-series.sh <from> [to=HEAD]
#
# `$REPO` is owner/name; it needs `gh` and the range's history.
# Kind: report
# Run by hand: to read the self-compile fuel trend over a commit range.
# Siblings: scripts/self-compile-time.sh (measures; this reads what was posted)
set -uo pipefail
REPO="${REPO:?REPO is owner/name}"
FROM="${1:?usage: fuel-series.sh <from> [to]}"
TO="${2:-HEAD}"
for c in $(git rev-list --first-parent --reverse "$FROM..$TO"); do
  d=$(gh api "repos/$REPO/commits/$c/statuses?per_page=100" \
    --jq '[.[] | select(.context == "self-compile-base")][0].description // empty' 2>/dev/null || true)
  f=$(printf '%s\n' "$d" | tr ' ' '\n' | sed -n 's/^fuel=\([0-9]*\)$/\1/p')
  printf '%s\t%s\t%s\n' "${f:--}" "${c:0:10}" "$(git log -1 --format=%s "$c" | cut -c1-80)"
done
