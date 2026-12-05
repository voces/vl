#!/usr/bin/env bash
# Which of a pull request's live Sweep runs to cancel (sweep.yml `supersede`). Pure: it reads the
# rows and prints the decision, and the workflow makes the cancel calls.
# Kind: ci
#
#   CURRENT=<the PR's head now> HEAD=<this run's head> RUN=<this run's id> \
#   ACTION=<event action> LABEL=<event label> scripts/sweep-supersede.sh < rows
#
# A row is `<run id>:<head sha>`, one per live run of this PR other than this one. It prints one
# `cancel <id>` line per run to cancel, `cancel <RUN>` first when this run is the stale one.
#
# CURRENT is read from the pull request when the job runs, not from this run's event payload: a
# run queued on an older head starts after the newer head's run, and comparing against its own
# head made it cancel the current run and survive (2026-12-04, #11817 and #11801).
set -euo pipefail
: "${CURRENT:?}" "${HEAD:?}" "${RUN:?}"
ACTION=${ACTION:-} LABEL=${LABEL:-}

# Removing the `sweep` label ends every other sweep of the PR (this run's `plan` skips the rest).
if [ "$ACTION" = unlabeled ] && [ "$LABEL" = sweep ]; then
  while IFS=: read -r id sha; do [ -n "$id" ] && echo "cancel $id"; done
  exit 0
fi
# A run whose head is no longer the PR's cancels itself and nothing else.
if [ "$HEAD" != "$CURRENT" ]; then
  echo "cancel $RUN"
  exit 0
fi
# The current head's run cancels every run on another head; `matrix-full` also replaces the
# runs on this head, since it grades more than they do.
while IFS=: read -r id sha; do
  [ -n "$id" ] || continue
  if [ "$sha" != "$CURRENT" ] || { [ "$ACTION" = labeled ] && [ "$LABEL" = matrix-full ]; }; then
    echo "cancel $id"
  fi
done
