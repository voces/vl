#!/usr/bin/env bash
# Dispatch Release and Nightly from the first master push after their slots (UTC): the seed at
# 02:17 and 14:17, the vl-latest binaries at 14:17, Nightly at 04:17. Needs GH_TOKEN, REPO and SHA.
# Kind: ci
set -euo pipefail
now=$(date -u +%s); today=$(date -u +%F)
slot() {
  local best=0 t s
  for t in "$@"; do
    s=$(date -u -d "$today $t" +%s); [ "$s" -gt "$now" ] && s=$((s - 86400))
    [ "$s" -gt "$best" ] && best=$s
  done
  echo "$best"
}
last_run() { # of workflow $1, among runs whose title matches $2
  local at; at=$(gh api "repos/$REPO/actions/workflows/$1/runs?branch=master&per_page=100" --jq "[.workflow_runs[] | select(.display_title | test(\"$2\"))][0].created_at // \"\"")
  if [ -n "$at" ]; then date -u -d "$at" +%s; else echo 0; fi
}
have=$(gh release download seed-latest -R "$REPO" -p seed-fingerprint.txt -O - 2>/dev/null | sed -n 's/^commit: *//p' || true)
target=
if [ "$have" != "$SHA" ] && [ "$(last_run release.yml 'seed|all')" -lt "$(slot 02:17 14:17)" ]; then target=seed; fi
if [ "$(last_run release.yml 'binaries|all')" -lt "$(slot 14:17)" ]; then target=all; [ "$have" != "$SHA" ] || target=binaries; fi
[ -z "$target" ] || gh api -X POST "repos/$REPO/actions/workflows/release.yml/dispatches" -f ref=master -f "inputs[target]=$target" -f "inputs[sha]=$SHA"
echo "Release: ${target:-nothing} dispatched for $SHA"
# GitHub cancels a Mac job that gets no machine in 15 minutes, so a push re-runs what the last binaries run missed.
retry=$(gh api "repos/$REPO/actions/workflows/release.yml/runs?branch=master&per_page=100" --jq '[.workflow_runs[] | select(.display_title | test("binaries|all"))][0] | select(.conclusion == "failure" and .run_attempt < 6) | .id')
[ -n "$target" ] || [ -z "$retry" ] || gh api -X POST "repos/$REPO/actions/runs/$retry/rerun-failed-jobs"
if [ "$(last_run nightly.yml .)" -lt "$(slot 04:17)" ]; then
  dry=true; [ "$(date -u +%u)" = 1 ] && dry=false
  gh api -X POST "repos/$REPO/actions/workflows/nightly.yml/dispatches" -f ref=master -f "inputs[branch_sweep_dry_run]=$dry"; echo "Nightly: dispatched (branch sweep dry run: $dry)"
else echo "Nightly: slot already served"; fi
