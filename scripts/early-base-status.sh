#!/usr/bin/env bash
# The L2 readings of a squashed pull request's tree, posted as commit status `self-compile-base` the
# moment the squash lands, when its own run already measured that very tree.
# Kind: ci
# Siblings: scripts/fuel-record.vl (posts a master commit's self-compile-fuel after the merge, from its own measurement; this posts the L2 readings at once, from a pull request's), scripts/ci-verdict.sh (decides what a run repeats from the same tested tree; this reads it only to post a status)
#
#   scripts/early-base-status.sh annotate <readings-file> <bin-key>   (ci-cost part 2, full tier, a pull request)
#   scripts/early-base-status.sh post <sha>                           (master-fast, a push)
#
# Why: ci-cost part 2 grades a pull request against its base master's readings, recorded as that
# commit's `self-compile-base` status by master-fast, about 8 minutes after the merge (its seed
# ladder, then the measurement). A pull request pushed in that window measured the base itself, 290 s
# more on the run's last job. The readings are counts the plain fixpoint of a tree and the host fix,
# so the pull request's run, which measured this tree at its plain fixpoint, has them already.
#
# `annotate` records them on the job: `<tree> <readings> host=<bin key hash>`, the tree being the
# tested merge tree (HEAD^{tree}, as the seed job's `tested-tree`). `post` takes the commit's tree
# and its pull request from the subject's `(#N)`, finds a green `ci-cost (2)` run of that pull request's
# head whose annotation names the same tree, and posts that status; any other case posts nothing and
# master-fast's own status follows. Never an exit status: this is a shortcut, never a gate.
set -uo pipefail
mode="${1:-}"
case "$mode" in
  annotate)
    f="${2:?annotate takes the readings file}"; key="${3:?annotate takes the host binary cache key}"
    [ -s "$f" ] || { echo "early-base-status: no readings in $f"; exit 0; }
    echo "::notice title=l2-readings::$(git rev-parse 'HEAD^{tree}') $(cat "$f") host=$(printf '%s' "$key" | sha256sum | cut -c1-16)"
    ;;
  post)
    sha="${2:?post takes a commit}"
    : "${REPO:?REPO is owner/name}"
    none() { echo "early-base-status: $1; master-fast posts the status"; exit 0; }
    subj=$(git log -1 --format=%s "$sha" 2>/dev/null) || none "no commit $sha"
    [[ "$subj" =~ \(#([0-9]+)\)$ ]] || none "subject names no pull request"
    pr=${BASH_REMATCH[1]}
    tree=$(git rev-parse "$sha^{tree}") || none "no tree"
    head=$(gh api "repos/$REPO/pulls/$pr" --jq .head.sha 2>/dev/null) || none "pull request #$pr unreadable"
    ids=$(gh api "repos/$REPO/actions/runs?head_sha=$head&event=pull_request&per_page=50" --jq '
      [.workflow_runs[] | select(.path | startswith(".github/workflows/ci.yml")) | select(.conclusion == "success")]
      | sort_by(.created_at) | reverse | .[].id' 2>/dev/null) || none "runs of #$pr unreadable"
    for id in $ids; do
      job=$(gh api "repos/$REPO/actions/runs/$id/jobs?filter=latest&per_page=100" \
        --jq '[.jobs[] | select(.name == "ci-cost (2)" and .conclusion == "success")][0].id // empty' 2>/dev/null) || continue
      [ -n "$job" ] || continue
      note=$(gh api "repos/$REPO/check-runs/$job/annotations" \
        --jq '[.[] | select(.title == "l2-readings") | .message] | first // ""' 2>/dev/null) || continue
      [ -n "$note" ] || continue
      read -r ttree desc <<< "$note"
      if [ "$ttree" = "$tree" ] && [ -n "$desc" ]; then
        gh api -X POST "repos/$REPO/statuses/$sha" -f state=success -f context=self-compile-base \
          -f description="$desc" > /dev/null && echo "early-base-status: $sha has #$pr's run $id readings: $desc" && exit 0
        none "the status post failed"
      fi
    done
    none "no green ci-cost (2) run of #$pr measured tree ${tree:0:9}"
    ;;
  *) echo "usage: early-base-status.sh annotate <readings-file> <bin-key> | post <sha>" >&2; exit 2 ;;
esac
