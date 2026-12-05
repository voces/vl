#!/usr/bin/env bash
# The orchestrator's fold of scripts/ratchet-ledger.d/: each merged entry file's lines, prefixed
# with its branch name, appended to scripts/compiler-lines-ledger.txt (the archive no check reads),
# and the file removed with `git rm`. A lane never runs it; see scripts/ratchet-ledger.d/README.md.
#
#     scripts/ratchet-ledger-fold.sh            # fold, then commit the result
# Kind: ci
set -euo pipefail
LEDGER=scripts/compiler-lines-ledger.txt
DIR=scripts/ratchet-ledger.d
n=0
for f in "$DIR"/*.txt; do
  [ -e "$f" ] || continue
  b=$(basename "$f" .txt)
  while IFS= read -r ln || [ -n "$ln" ]; do
    case "$ln" in "" | \#*) continue ;; esac
    printf '%s\t%s\n' "$b" "$ln" >> "$LEDGER"
  done < "$f"
  git rm -q -- "$f"
  n=$((n + 1))
done
echo "ratchet-ledger-fold: folded $n entry file(s) into $LEDGER"
