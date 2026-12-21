#!/usr/bin/env bash
# Attribute a red master push of a workflow (ci.yml or master-gates.yml) to one commit. A newer
# push replaces a waiting master run, so a red run proves a batch: every
# commit since that workflow's last green master run. Called by ci-bisect.yml when a run of either
# completes; stateless, it re-derives the bisection from the runs that exist, per workflow.
# Kind: ci
#
#   a red master push      bisect its batch, unless an earlier red push in the same batch owns it.
#   a `CI bisect` run      continue the bisection of the red push its title names.
#
# A commit counts as green when a master push or bisect run of the same workflow passed on it, or,
# for ci.yml alone, when its squashed PR's run tested its exact tree (scripts/ci-verdict.sh
# `tree`); red when such a run failed. master-gates.yml grades what no PR run grades in full, so a
# PR's run proves nothing for it. With the last green and first red after it adjacent, the red one
# is the culprit: it gets a failing `<workflow>/bisect` commit status (`ci/bisect` for ci.yml) and
# an error annotation. Otherwise the workflow is dispatched on the middle unknown commit (one run
# at a time), and that run's completion calls this again.
#
# Usage: scripts/ci-bisect.sh <run-id>   Env: GH_TOKEN, REPO (owner/name), DRY_RUN=1 to only print.
set -uo pipefail
run_id=$1
REPO=${REPO:?}
MAX=${CI_BISECT_MAX:-40}
say() { echo "ci-bisect: $*"; }

read -r event concl head path title < <(gh api "repos/$REPO/actions/runs/$run_id" \
  --jq '"\(.event) \(.conclusion) \(.head_sha) \(.path) \(.display_title)"') || { say "run $run_id unreadable"; exit 1; }
wf=$(basename "${path%%@*}")
case "$wf" in
  ci.yml) context=ci/bisect ;;
  master-gates.yml) context=master-gates/bisect ;;
  *) say "run $run_id is $wf: not a workflow this bisects"; exit 0 ;;
esac
say "$wf run $run_id"
case "$event" in
  push)
    [ "$concl" = failure ] || { say "push run $run_id is $concl: nothing to bisect"; exit 0; }
    bad=$head ;;
  schedule)
    # master-gates.yml grades hourly: its scheduled run is a master grade (ci.yml's nightly run
    # is not bisected).
    [ "$wf" = master-gates.yml ] || { say "schedule run of $wf: nothing to bisect"; exit 0; }
    [ "$concl" = failure ] || { say "schedule run $run_id is $concl: nothing to bisect"; exit 0; }
    bad=$head ;;
  workflow_dispatch)
    if [ "$title" = "CI master grade" ]; then
      [ "$concl" = failure ] || { say "master grade $run_id is $concl: nothing to bisect"; exit 0; }
      bad=$head
    else
      [[ "$title" =~ ^CI\ bisect\ ([0-9a-f]{40})\ for\ ([0-9a-f]{40})$ ]] || { say "dispatch run $run_id is not a bisect"; exit 0; }
      bad=${BASH_REMATCH[2]}
    fi ;;
  *) say "$event run: nothing to bisect"; exit 0 ;;
esac

git fetch -q origin master 2>/dev/null || true
git cat-file -e "$bad^{commit}" 2>/dev/null || { say "red push ${bad:0:9} is not in this clone"; exit 1; }

# sha<TAB>status<TAB>conclusion for every master push run and every bisect run, newest first.
runs() { # <query> <jq filter>: three pages, newest first (a master run per push is ~150 a day)
  local p
  for p in 1 2 3; do gh api "repos/$REPO/actions/workflows/$wf/runs?$1&per_page=100&page=$p" --jq "$2" || return; done
}
# master-gates.yml's scheduled runs grade master too.
# Master grades: master-gates.yml's scheduled runs, ci.yml's `CI master grade` dispatches, and the
# push runs from before ci.yml moved to them.
push_runs=$(runs "branch=master" '.workflow_runs[] | select(.event == "push" or (.event == "schedule" and (.path | endswith("master-gates.yml"))) or .display_title == "CI master grade") | "\(.head_sha)\t\(.status)\t\(.conclusion)"')
bisect_runs=$(gh api "repos/$REPO/actions/workflows/$wf/runs?event=workflow_dispatch&per_page=100" \
  --jq '.workflow_runs[] | select(.display_title | startswith("CI bisect ")) | "\(.display_title | split(" ")[2])\t\(.status)\t\(.conclusion)"')

anc() { git merge-base --is-ancestor "$1" "$2" 2>/dev/null; }
good=""
while IFS=$'\t' read -r sha status c; do
  [ "$status" = completed ] && [ "$c" = success ] && [ "$sha" != "$bad" ] && anc "$sha" "$bad" && { good=$sha; break; }
done <<< "$push_runs"
[ -n "$good" ] || { say "no green master push run before ${bad:0:9} in the last 300: not bisecting"; exit 0; }

mapfile -t cands < <(git rev-list --first-parent --reverse "$good..$bad")
n=${#cands[@]}
[ "$n" -ge 1 ] && [ "${cands[n-1]}" = "$bad" ] || { say "${bad:0:9} is not on master's first-parent line after ${good:0:9}"; exit 1; }
[ "$n" -le "$MAX" ] || { say "batch ${good:0:9}..${bad:0:9} has $n commits (over $MAX): not bisecting"; exit 0; }

# An earlier red push inside this batch owns the bisection; a later red is taken as the same breakage.
for ((i = 0; i < n - 1; i++)); do
  if printf '%s\n' "$push_runs" | grep -q "^${cands[i]}"$'\t'"completed"$'\t'"failure$"; then
    say "the earlier red push ${cands[i]:0:9} in this batch owns its bisection"; exit 0
  fi
done

# green, red, pending or unknown for commit $1.
verdict() {
  local v
  v=$(printf '%s\n%s\n' "$bisect_runs" "$push_runs" | awk -F'\t' -v s="$1" '
    $1 == s && $2 != "completed" { p = 1 }
    $1 == s && $2 == "completed" && $3 == "success" { g = 1 }
    $1 == s && $2 == "completed" && $3 == "failure" { r = 1 }
    END { print (r ? "red" : g ? "green" : p ? "pending" : "unknown") }')
  if [ "$v" = unknown ] && [ "$wf" = ci.yml ] &&
      EVENT=push REF=refs/heads/master SHA=$1 MODES=tree VERDICT_WAIT=0 VERDICT_POLL=1 GITHUB_OUTPUT= \
      REPO=$REPO bash "$(dirname "$0")/ci-verdict.sh" 2>/dev/null | grep -q '^ci-verdict: mode=tree'; then
    v=green
  fi
  echo "$v"
}

# Revert-on-red, mechanically: the culprit's revert as branch `revert/<sha>` and a pull request
# into master, with the full tier dispatched on it (a pull request this token opens starts no
# `pull_request` run; a dispatch does), so the coordinator merges it on CI without waiting on a
# turn. Once per culprit: an existing branch or pull request for it stops here. A revert that does
# not apply to master's head is an annotation for the coordinator.
open_revert() { # <sha> <subject> <message>
  local c=$1 subj=$2 msg=$3 br="revert/${1:0:12}" owner=${REPO%%/*}
  if [ -n "${DRY_RUN:-}" ]; then say "would open the revert of ${c:0:9} as $br"; return 0; fi
  if git ls-remote --exit-code origin "refs/heads/$br" > /dev/null 2>&1 \
    || [ "$(gh api "repos/$REPO/pulls?head=$owner:$br&state=all" --jq length 2>/dev/null || echo 1)" != 0 ]; then
    say "revert of ${c:0:9} already opened ($br)"; return 0
  fi
  git fetch -q origin master || { echo "::warning title=CI bisect::fetching master failed; revert ${c:0:9} by hand"; return 0; }
  git -c user.name="vl ci-bisect" -c user.email="ci-bisect@users.noreply.github.com" checkout -q -B "$br" FETCH_HEAD
  if ! git -c user.name="vl ci-bisect" -c user.email="ci-bisect@users.noreply.github.com" revert --no-edit "$c" > /dev/null; then
    git revert --abort 2> /dev/null || true
    echo "::warning title=CI bisect::the revert of ${c:0:9} does not apply to master's head; revert it by hand"
    return 0
  fi
  git push -q origin "HEAD:refs/heads/$br" || { echo "::warning title=CI bisect::pushing $br failed"; return 0; }
  gh api "repos/$REPO/pulls" -f title="Revert \"$subj\"" -f head="$br" -f base=master \
    -f body="Opened by ci-bisect: $msg. Run: https://github.com/$REPO/actions/runs/$run_id. The lane re-lands with the fix (docs/internals/integrator.md, Merging)." \
    --jq '"opened revert pull request #\(.number)"' || echo "::warning title=CI bisect::opening the revert pull request for $br failed"
  gh api -X POST "repos/$REPO/actions/workflows/ci.yml/dispatches" -f ref="$br" > /dev/null \
    || echo "::warning title=CI bisect::dispatching CI on $br failed"
}

declare -a v
v[n - 1]=red
for ((i = 0; i < n - 1; i++)); do v[i]=$(verdict "${cands[i]}"); done
lo=-1
for ((i = 0; i < n - 1; i++)); do [ "${v[i]}" = green ] && lo=$i; done
hi=$((n - 1))
for ((i = lo + 1; i < n; i++)); do [ "${v[i]}" = red ] && { hi=$i; break; }; done
line=""
for ((i = 0; i < n; i++)); do line+=" ${cands[i]:0:9}=${v[i]}"; done
say "batch ${good:0:9}..${bad:0:9}:$line"

if [ "$hi" -eq $((lo + 1)) ]; then
  c=${cands[hi]}
  subj=$(git log -1 --format=%s "$c")
  if [ "$lo" -ge 0 ]; then last=${cands[lo]}; else last=$good; fi
  msg="$wf: first red commit ${c:0:9} ($subj); last green before it ${last:0:9}; red push ${bad:0:9}"
  say "CULPRIT $c"
  echo "::error title=CI bisect::$msg"
  [ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "**CI bisect:** $msg" >> "$GITHUB_STEP_SUMMARY"
  [ -n "${DRY_RUN:-}" ] || gh api -X POST "repos/$REPO/statuses/$c" -f state=failure -f "context=$context" \
    -f description="first red commit of the batch ending ${bad:0:9}" \
    -f target_url="https://github.com/$REPO/actions/runs/$run_id" > /dev/null
  open_revert "$c" "$subj" "$msg"
  exit 0
fi

for ((i = lo + 1; i < hi; i++)); do
  [ "${v[i]}" = pending ] && { say "waiting on the bisect run of ${cands[i]:0:9}"; exit 0; }
done
mid=${cands[(lo + hi) / 2]}
say "dispatching $wf on ${mid:0:9} ($((hi - lo - 1)) unknown between ${lo} and ${hi})"
[ -n "${DRY_RUN:-}" ] || gh api -X POST "repos/$REPO/actions/workflows/$wf/dispatches" \
  -f ref=master -f "inputs[sha]=$mid" -f "inputs[bisect]=$bad"
