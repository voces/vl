#!/usr/bin/env bash
# The Sweep train driver (sweep-train.yml; scripts/sweep.md "Trains"). It settles every train whose
# Sweep has finished, then forms the next train when none is in flight. Every decision is
# scripts/sweep-train.sh's; this script only reads GitHub, builds branches, dispatches and posts.
# Kind: ci
#
#   REPO=<owner/repo> GH_TOKEN=... CONTEXT=<status context> RUN_ID=<id> scripts/sweep-train-run.sh
#
# A train is branch vl-train/<name> (`<run id>`, a half `<parent>-a` or `-b`) whose tip commit's
# message reads `sweep-train <name>`, then `base`, `members` and, for a half, `whole` and `sibling`
# lines. Its Sweep is the dispatched run titled `Sweep train vl-train/<name>`. GAP_MIN spaces new
# trains (the shadow forms one every 30 minutes); CAP is the train size. Trains are built in a scratch
# worktree, so no member's tree is ever the checkout these scripts run from.
set -euo pipefail
: "${REPO:?}" "${CONTEXT:?}" "${RUN_ID:?}"
GAP_MIN=${GAP_MIN:-0}
CAP=${CAP:-6}
BOT_NAME="github-actions[bot]"
BOT_MAIL="41898282+github-actions[bot]@users.noreply.github.com"
ROOT=$PWD
DECIDE="bash $ROOT/scripts/sweep-train.sh"

WT=""
cleanup() { if [ -n "$WT" ]; then git -C "$ROOT" worktree remove --force "$WT" 2>/dev/null || true; fi; }
trap cleanup EXIT

say() { echo "sweep-train: $*"; }

# The branch names this workflow makes; `delete_train` refuses any other.
valid_name() { [[ "$1" =~ ^[0-9]+(-[ab])*(-p)?$ ]]; }

# Deletes vl-train/<name> only when it is a train branch this workflow built: the name has the
# train shape and the tip is the bot's commit titled with that name.
delete_train() {
  local name=$1 subject author
  valid_name "$name" || { say "refusing to delete vl-train/$name: not a train name"; return 0; }
  subject=$(git log -1 --format=%s "origin/vl-train/$name")
  author=$(git log -1 --format=%an "origin/vl-train/$name")
  if [ "$subject" != "sweep-train $name" ] || [ "$author" != "$BOT_NAME" ]; then
    say "refusing to delete vl-train/$name: its tip is not this workflow's train commit"
    return 0
  fi
  git push -q origin --delete "vl-train/$name"
}

meta() { # <name> <field>: one line of the train's tip message
  git log -1 --format=%B "origin/vl-train/$1" | sed -n "s/^$2 //p" | head -1
}

# Sets RESULT (green, red, pending, or void: cancelled, or never dispatched after 30 minutes) and
# RESULT_URL and RESULT_ID for the train's Sweep run.
result_of() {
  local name=$1 row status concl age
  row=$(gh api "repos/$REPO/actions/workflows/sweep.yml/runs?event=workflow_dispatch&per_page=100" \
    --jq "[.workflow_runs[] | select(.display_title == \"Sweep train vl-train/$name\")][0] | \"\(.status) \(.conclusion) \(.html_url) \(.id)\"")
  read -r status concl RESULT_URL RESULT_ID <<< "$row"
  case "$status:$concl" in
    completed:success) RESULT=green ;;
    completed:failure) RESULT=red ;;
    completed:*) RESULT=void ;;
    null:null)
      RESULT=void
      if git rev-parse -q --verify "origin/vl-train/$name" >/dev/null; then
        age=$(( $(date +%s) - $(git log -1 --format=%ct "origin/vl-train/$name") ))
        [ "$age" -gt 1800 ] || RESULT=pending
      fi
      ;;
    *) RESULT=pending ;;
  esac
}

status() { # <sha> <state> <description> [url]
  gh api -X POST "repos/$REPO/statuses/$1" -f state="$2" -f context="$CONTEXT" \
    -f description="${3:0:139}" ${4:+-f target_url="$4"} >/dev/null
}

# Builds vl-train/<name> on <base> from <pr:sha>... in the scratch worktree and dispatches its
# Sweep. Sets MERGED to the members it merged; a member that moved or conflicts is left out.
build_train() {
  local name=$1 base=$2 extra=$3; shift 3
  local m pr sha
  MERGED=""
  if [ -z "$WT" ]; then WT=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/vl-train.XXXXXX"); rmdir "$WT"; git worktree add -q --detach "$WT" "$base"; fi
  git -C "$WT" checkout -q --detach "$base"
  for m in "$@"; do
    pr=${m%%:*} sha=${m#*:}
    git -C "$WT" fetch -q origin "+refs/pull/$pr/head:refs/train/$pr"
    if [ "$(git -C "$WT" rev-parse "refs/train/$pr")" != "$sha" ]; then say "#$pr moved past $sha; left out"; continue; fi
    if git -C "$WT" -c user.name="$BOT_NAME" -c user.email="$BOT_MAIL" merge -q --no-ff --no-edit -m "train: #$pr" "$sha" >/dev/null 2>&1; then
      MERGED="${MERGED:+$MERGED }$m"
    else
      git -C "$WT" merge --abort
      say "#$pr conflicts with the train; left out"
    fi
  done
  [ -n "$MERGED" ] || return 0
  git -C "$WT" -c user.name="$BOT_NAME" -c user.email="$BOT_MAIL" commit -q --allow-empty \
    -m "sweep-train $name" -m "base $base
members $MERGED$extra"
  git -C "$WT" push -q origin "HEAD:refs/heads/vl-train/$name"
  gh api -X POST "repos/$REPO/actions/workflows/sweep.yml/dispatches" -f ref=master \
    -f "inputs[base_ref]=$base" -f "inputs[head_ref]=vl-train/$name" -f "inputs[train]=true" >/dev/null
}

# A red train's base probe: vl-train/<name>-p is the bot's empty commit on <base>, so its tree is
# the base's, and its Sweep (`probe`, which grades an empty diff) shows what the base alone fails.
build_probe() {
  local name=$1 base=$2
  if [ -z "$WT" ]; then WT=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/vl-train.XXXXXX"); rmdir "$WT"; git worktree add -q --detach "$WT" "$base"; fi
  git -C "$WT" checkout -q --detach "$base"
  git -C "$WT" -c user.name="$BOT_NAME" -c user.email="$BOT_MAIL" commit -q --allow-empty \
    -m "sweep-train $name-p" -m "base $base
probe-of $name"
  git -C "$WT" push -q origin "HEAD:refs/heads/vl-train/$name-p"
  gh api -X POST "repos/$REPO/actions/workflows/sweep.yml/dispatches" -f ref=master \
    -f "inputs[base_ref]=$base" -f "inputs[head_ref]=vl-train/$name-p" -f "inputs[train]=true" \
    -f "inputs[probe]=true" >/dev/null
}

# The failed jobs of run <id>, matrix suffix dropped, comma-separated and sorted.
failed_jobs() {
  gh api "repos/$REPO/actions/runs/$1/jobs?per_page=100" \
    --jq '[.jobs[] | select(.conclusion == "failure") | .name | sub(" \\(.*"; "")] | unique | join(",")'
}

# Applies the decider's lines for train <name>, whose run is at <url>. Returns 1 when it waits.
apply() {
  local name=$1 base=$2 whole=$3 url=$4 lines=$5 kind rest pr sha halves=()
  while read -r kind rest; do
    [ -n "$kind" ] || continue
    read -r pr sha rest <<< "$rest"
    case "$kind" in
      success) status "$sha" success "proved in train $name" "$url"; say "#$pr proved ($name)" ;;
      failure) status "$sha" failure "train $name: $rest" "$url"; say "#$pr failed ($name): $rest" ;;
      base-red) status "$sha" error "train $name: base-red, not attributable ($rest)" "$url"; say "#$pr not graded ($name): $rest" ;;
      split) halves+=("$pr${sha:+ $sha}${rest:+ $rest}") ;;
      wait) say "train $name: $pr $sha $rest"; return 1 ;;
    esac
  done <<< "$lines"
  if [ ${#halves[@]} = 2 ]; then
    # shellcheck disable=SC2086 # a half is a space-separated member list
    build_train "$name-a" "$base" $'\nwhole '"$whole"$'\nsibling '"$name-b" ${halves[0]}
    # shellcheck disable=SC2086
    build_train "$name-b" "$base" $'\nwhole '"$whole"$'\nsibling '"$name-a" ${halves[1]}
    say "train $name red: split into $name-a [${halves[0]}] and $name-b [${halves[1]}]"
  fi
}

settle() {
  local name base members whole sib mine url lines tid
  for name in $(git for-each-ref --format='%(refname:strip=4)' 'refs/remotes/origin/vl-train/'); do
    valid_name "$name" || continue
    # A probe is settled by its train, never on its own.
    case "$name" in *-p) continue ;; esac
    result_of "$name"; mine=$RESULT url=$RESULT_URL tid=$RESULT_ID
    [ "$mine" != pending ] || { say "train $name still running"; continue; }
    base=$(meta "$name" base) members=$(meta "$name" members)
    whole=$(meta "$name" whole) sib=$(meta "$name" sibling)
    if [ "$mine" = void ]; then
      say "train $name void (cancelled or never ran); its members re-queue"
      delete_train "$name"; continue
    fi
    if [ -z "$sib" ] && [ "$mine" = red ]; then
      # A red root train first asks whether its base alone fails the same jobs.
      if ! git rev-parse -q --verify "origin/vl-train/$name-p" >/dev/null; then
        build_probe "$name" "$base"
        say "train $name red: probing its base $base before any split"
        continue
      fi
      result_of "$name-p"
      case "$RESULT" in
        pending) say "train $name: base probe still running"; continue ;;
        void)
          say "train $name: base probe void; splitting without it"
          # shellcheck disable=SC2086
          lines=$($DECIDE outcome red $members)
          ;;
        *)
          # shellcheck disable=SC2086
          lines=$($DECIDE basecheck "$RESULT" "$(failed_jobs "$tid")" "$(failed_jobs "$RESULT_ID")" $members)
          ;;
      esac
      if apply "$name" "$base" "$members" "$url" "$lines"; then delete_train "$name-p"; delete_train "$name"; fi
      continue
    elif [ -z "$sib" ]; then
      # shellcheck disable=SC2086
      lines=$($DECIDE outcome "$mine" $members)
    else
      result_of "$sib"
      if [ "$RESULT" = void ]; then say "train $name: sibling $sib void; members re-queue"; delete_train "$name"; continue; fi
      # shellcheck disable=SC2086
      lines=$(WHOLE=$whole $DECIDE half "$mine" "$RESULT" $members)
    fi
    if apply "$name" "$base" "${whole:-$members}" "$url" "$lines"; then delete_train "$name"; fi
  done
}

# One `admit` row per open PR carrying `sweep` that has no final status at its head. A `pending`
# status is stale here: a train forms only when none is in flight.
rows() {
  local pr sha st desc ci needed solo files out
  gh api "repos/$REPO/pulls?state=open&per_page=100" \
    --jq '.[] | select([.labels[].name] | index("sweep")) | "\(.number) \(.head.sha)"' |
  while read -r pr sha; do
    read -r st desc <<< "$(gh api "repos/$REPO/commits/$sha/statuses?per_page=100" \
      --jq "[.[] | select(.context == \"$CONTEXT\")][0] | \"\(.state) \(.description)\"")"
    solo=false
    case "$st" in
      success) continue ;;
      failure) case "$desc" in *interaction*) solo=true ;; *) continue ;; esac ;;
    esac
    ci=$(gh api "repos/$REPO/actions/workflows/ci.yml/runs?head_sha=$sha&event=pull_request&per_page=20" \
      --jq '[.workflow_runs[] | select(.status == "completed")][0].conclusion // "none"')
    files=$(gh api "repos/$REPO/pulls/$pr/files?per_page=100" --jq '.[].filename')
    needed=true
    if out=$(printf '%s\n' "$files" | bash "$ROOT/scripts/ci-needs.sh" sweep 2>/dev/null); then needed=$out; fi
    if printf '%s\n' "$files" | grep -qE '^(\.github/workflows/sweep(-train)?\.yml|scripts/sweep(\.vl|-train))'; then solo=true; fi
    echo "$pr $sha $ci $needed $solo"
  done
}

form() {
  local live=0 last line base
  if [ -n "$(git for-each-ref 'refs/remotes/origin/vl-train/')" ]; then live=1; fi
  if [ "$live" = 0 ] && [ "$GAP_MIN" -gt 0 ]; then
    last=$(gh api "repos/$REPO/actions/workflows/sweep.yml/runs?event=workflow_dispatch&per_page=100" \
      --jq '[.workflow_runs[] | select(.display_title | test("^Sweep train vl-train/[0-9]+$"))][0].created_at // ""')
    if [ -n "$last" ] && [ $(( $(date +%s) - $(date -d "$last" +%s) )) -lt $((GAP_MIN * 60)) ]; then
      say "the last train began at $last; the next waits $GAP_MIN minutes"; return 0
    fi
  fi
  while read -r line; do
    case "$line" in
      pass\ *) read -r _ pr sha <<< "$line"; status "$sha" success "reaches nothing the Sweep reads"; say "#$pr passes: nothing to sweep" ;;
      wait\ *) say "${line#wait }" ;;
      train\ *)
        base=$(git rev-parse origin/master)
        # shellcheck disable=SC2086
        build_train "$RUN_ID" "$base" "" ${line#train }
        if [ -z "$MERGED" ]; then say "no member merged cleanly; no train"; continue; fi
        for m in $MERGED; do status "${m#*:}" pending "in train $RUN_ID"; done
        say "train $RUN_ID on $base: $MERGED"
        ;;
    esac
  done < <(rows | LIVE=$live CAP=$CAP $DECIDE admit)
}

git fetch -q --prune origin master '+refs/heads/vl-train/*:refs/remotes/origin/vl-train/*'
settle
git fetch -q --prune origin '+refs/heads/vl-train/*:refs/remotes/origin/vl-train/*'
form
