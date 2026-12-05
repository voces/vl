#!/usr/bin/env bash
# Which READY pull requests form the next Sweep train, and what a train's result means for each
# member (S3, scripts/sweep.md "Trains"). Pure: it reads rows and prints decisions; the workflow
# builds the branch, dispatches the Sweep and posts the `sweep-train` statuses.
# Kind: ci
#
#   LIVE=<0|1> CAP=<n> scripts/sweep-train.sh admit < rows
#   scripts/sweep-train.sh outcome <green|red> <pr:sha>...
#   scripts/sweep-train.sh interaction <whole> <left half> <right half> <pr:sha>...
#
# `admit` rows are `<pr> <head sha> <ci> <needed> <solo>`, one per open PR carrying `sweep`:
# `ci` is `success` when the PR's own CI is green on that head, `needed` is ci-needs.sh's sweep
# answer, `solo` is true for a PR that must ride alone (it edits the Sweep, or an interaction red
# re-queued it). It prints `pass <pr> <sha>` for a PR the Sweep does not read, `wait <pr> <why>`
# for one not admitted, and at most one `train <pr:sha>...` line, in PR-number order.
set -euo pipefail

admit() {
  local cap=${CAP:-6} live=${LIVE:-0} pr sha ci needed solo
  local -a rows=() members=()
  local first_solo=""
  while read -r pr sha ci needed solo; do
    [ -n "${pr:-}" ] || continue
    if [ "$ci" != success ]; then echo "wait $pr its own CI is not green on $sha"; continue; fi
    if [ "$needed" = false ]; then echo "pass $pr $sha"; continue; fi
    rows+=("$pr $sha $solo")
  done
  [ ${#rows[@]} -gt 0 ] || return 0
  mapfile -t rows < <(printf '%s\n' "${rows[@]}" | sort -n -k1,1)
  if [ "$live" = 1 ]; then
    for r in "${rows[@]}"; do echo "wait ${r%% *} a train is in flight"; done
    return 0
  fi
  # The lowest-numbered PR rides alone when it is solo; otherwise solo PRs wait their turn.
  read -r pr sha solo <<< "${rows[0]}"
  if [ "$solo" = true ]; then first_solo=$pr; members=("$pr:$sha"); fi
  for r in "${rows[@]}"; do
    read -r pr sha solo <<< "$r"
    [ "$pr" = "$first_solo" ] && continue
    if [ -n "$first_solo" ]; then echo "wait $pr #$first_solo rides alone"; continue; fi
    if [ "$solo" = true ]; then echo "wait $pr rides alone, after the PRs before it"; continue; fi
    if [ ${#members[@]} -ge "$cap" ]; then echo "wait $pr the train is full ($cap)"; continue; fi
    members+=("$pr:$sha")
  done
  echo "train ${members[*]}"
}

# A green train proves every member; a red train of one fails it; a red train of more splits
# into halves, the left one the larger, each run as its own train on the same base.
outcome() {
  local result=$1; shift
  local n=$# m
  [ "$n" -gt 0 ] || { echo "outcome: no members" >&2; exit 2; }
  case "$result" in
    green) for m in "$@"; do echo "success ${m%%:*} ${m#*:}"; done ;;
    red)
      if [ "$n" = 1 ]; then echo "failure ${1%%:*} ${1#*:} isolated"; return 0; fi
      local half=$(((n + 1) / 2))
      echo "split ${*:1:half}"
      echo "split ${*:half+1}"
      ;;
    *) echo "outcome: result must be green or red, not $result" >&2; exit 2 ;;
  esac
}

# A red whole whose halves both passed is an interaction: no member is proved, and each
# re-queues alone. Any other combination is settled by the halves' own outcomes.
interaction() {
  local whole=$1 left=$2 right=$3; shift 3
  local m o others
  [ "$whole" = red ] && [ "$left" = green ] && [ "$right" = green ] || return 0
  for m in "$@"; do
    others=""
    for o in "$@"; do [ "$o" = "$m" ] || others+=" #${o%%:*}"; done
    echo "failure ${m%%:*} ${m#*:} interaction with${others}"
  done
}

case "${1:-}" in
  admit) admit ;;
  outcome) [ $# -ge 3 ] || { echo "usage: outcome <green|red> <pr:sha>..." >&2; exit 2; }; shift; outcome "$@" ;;
  interaction) [ $# -ge 5 ] || { echo "usage: interaction <whole> <left> <right> <pr:sha>..." >&2; exit 2; }; shift; interaction "$@" ;;
  *) echo "usage: sweep-train.sh admit | outcome <green|red> <pr:sha>... | interaction <whole> <left> <right> <pr:sha>..." >&2; exit 2 ;;
esac
