#!/usr/bin/env bash
# Landing gate: prints LAND-OK <sha> only when the PR head is green, mergeable, and the tree
# master+PR would produce typechecks and, where master's compiler/ moved since the PR's merge base,
# builds and keeps every distilled cell running (that build is also the merged tree's typecheck, so
# `vl check` runs only where compiler/ did not move). Its last line is then the `READY #<pr> <sha>` a
# lane sends the coordinator, who merges. Usage: scripts/land-check.sh <pr-number>
# Kind: ci
set -euo pipefail
pr=$1
here=$(cd "$(dirname "$0")" && pwd)
root=$(git rev-parse --show-toplevel); cd "$root"
# The host from this checkout or, in a worktree that has none, the main checkout. The seed only
# from this checkout: another checkout's may predate this tree's compiler/, and a seed that cannot
# build master would read as the PR's build failure.
main=$(cd "$(git rev-parse --git-common-dir)/.." && pwd)
pick() { for r in "$root" "$main"; do [ -e "$r/$1" ] && { echo "$r/$1"; return; }; done; }
vl=$(pick scripts/vl-host/target/release/vl || true)
[ -n "$vl" ] || { echo "LAND-NO: missing scripts/vl-host/target/release/vl (in $root or $main)"; exit 1; }
seed="$root/build/vl-compiler.wasm"
[ -e "$seed" ] || { echo "LAND-NO: no seed for this tree (run refresh-compiler.sh)"; exit 1; }
# A host built from other host sources than this tree's reads as a compiler regression further down (a
# bare backtrace on a distilled run), so name it first.
. "$here/lib/host-stamp.sh"
# The host is fresh when built from this checkout's host sources or from origin/master's.
hm=$(mktemp -d)
hostfiles=$(git ls-tree -r --name-only origin/master -- scripts/vl-host scripts/fetch-host.sh compiler/check_intrinsics.vl 2>/dev/null || true)
# shellcheck disable=SC2086
[ -z "$hostfiles" ] || git archive origin/master -- $hostfiles 2>/dev/null | tar -x -C "$hm" 2>/dev/null || true
if stamps=$(host_stamp_mismatch "$vl" "$root" "$hm"); then
  rm -rf "$hm"
  echo "LAND-NO: the host $vl was built from other host sources than this tree's or master's (stamp ${stamps% *}, tree ${stamps#* }); run scripts/fetch-host.sh, then land-check again"
  exit 1
fi
rm -rf "$hm"
# Run from copies taken now: a ready-check rebuilding the seed mid-run would otherwise be read
# half-written. The verdict waits on the originals still matching them.
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
mkdir -p "$d/host"
cp "$vl" "$d/host/vl"
cp "$seed" "$d/host/seed.wasm"
# A copied host has no checkout to find its command-line seed in; `--compiler` does not reach it
# (D18409), so name it here.
export VL_COMPILER_WASM="$d/host/seed.wasm"
# GitHub answers `unknown` for a minute or two after master moves: ask again, 15 s apart.
for try in 1 2 3 4 5 6; do
  read -r sha state < <(gh api "repos/voces/vl/pulls/$pr" -q '.head.sha + " " + .mergeable_state')
  [ "$state" != unknown ] || [ "$try" = 6 ] && break
  sleep 15
done
# A PR lands on CI's full tier: its last planned push carries the `full` label (lane-brief.md,
# Landing), and the label stays on every later push, so the newest CI run below is a full one.
labels=$(gh api "repos/voces/vl/pulls/$pr" -q '[.labels[].name] | join(" ")')
[[ " $labels " == *" full "* ]] || { echo "LAND-NO: add the \`full\` label (CI's full tier) and land-check again once its run is green"; exit 1; }
# Each check by its newest run alone (land-check-newest.jq): a Sweep re-run by a later label
# cancels its first run, and that cancelled copy is superseded, not red.
bad=$(gh api "repos/voces/vl/commits/$sha/check-runs" --paginate -q '.check_runs[]' \
  | jq -rs -f "$here/land-check-newest.jq")
# CI has run to its end on this head: the jobs its paths trigger are the ones its workflow run
# holds, so the run, not a fixed count, says whether CI is partial or not yet started. The newest
# run decides: a label re-runs CI on the same head, and the `full` label's run cancels the fast run
# before it (ci.yml's tier), while any other label's run skips every job, so a `skipped` run is no
# reading and a cancelled one is superseded.
runs=$(gh api "repos/voces/vl/actions/runs?head_sha=$sha&event=pull_request" --paginate \
  -q '.workflow_runs[] | select(.name == "CI" and .conclusion != "skipped") | .created_at + " " + .status + " " + (.conclusion // "none")' \
  | sort)
[ -n "$runs" ] || { echo "LAND-NO: no CI workflow run on $sha (not started, or a merge conflict)"; exit 1; }
newest=$(printf '%s\n' "$runs" | tail -n 1 | cut -d' ' -f2-)
[ "$newest" = "completed success" ] \
  || { echo "LAND-NO: CI on $sha is not a completed success (newest run last):"; printf '%s\n' "$runs"; exit 1; }
[ -z "$bad" ] || { echo "LAND-NO: checks not green on $sha:"; echo "$bad"; exit 1; }
[ "$state" = clean ] || [ "$state" = unstable ] || { echo "LAND-NO: mergeable_state=$state"; exit 1; }
git fetch -q origin master "refs/pull/$pr/head"
tree=$(git merge-tree --write-tree origin/master "$sha") || { echo "LAND-NO: conflicts with master"; exit 1; }
git archive "$tree" compiler std | tar -x -C "$d"
base=$(git merge-base origin/master "$sha")
moved=0; git diff --quiet "$base" origin/master -- compiler/ || moved=1
typecheck() { VL_STD="$d/std" "$d/host/vl" check "$d/compiler/entry.vl" --compiler "$d/host/seed.wasm" 2>&1 || true; }
out=""; [ "$moved" = 1 ] || out=$(typecheck)
if ! cmp -s "$vl" "$d/host/vl" || ! cmp -s "$seed" "$d/host/seed.wasm"; then
  echo "LAND-RETRY: $seed or $vl changed during the check; re-run"
  exit 2
fi
# The lines of log `$2` matching `$1`, or its tail when none does (a step that died before its rows).
excerpt() { { grep -E "$1" "$2" || tail -n 10 "$2"; } | head -10 | sed 's/^/  /'; }
# The LAND-NO block for a merged tree that does not typecheck, from `vl check`'s output `$1`.
typecheck_no() {
  # A seed that cannot check master either is stale, not evidence against the PR.
  local m="$d/master-src"; mkdir -p "$m"; git archive origin/master compiler std | tar -x -C "$m"
  if ! VL_STD="$m/std" "$d/host/vl" check "$m/compiler/entry.vl" --compiler "$d/host/seed.wasm" 2>&1 \
      | grep -q "Found 0 errors"; then
    echo "LAND-NO: the seed checks neither master nor the merged tree (stale seed: run refresh-compiler.sh)"
    exit 1
  fi
  echo "LAND-NO: master+PR does not typecheck:"
  # Each error block (its message and source lines, not the warnings), then the summary line.
  printf '%s\n' "$1" | awk '/^\[ERROR\]/ { e = 1 } /^\[WARNING\]/ { e = 0 } e' | head -20 | sed 's/^/  /'
  printf '%s\n' "$1" | grep -E '^Found [0-9]+ error|^Error: ' | tail -2 | sed 's/^/  /'
  exit 1
}
if [ "$moved" = 1 ] || printf '%s\n' "$out" | grep -q "Found 0 errors"; then
  # Two PRs green against an older master can still meet in the merged compiler. Where master's
  # compiler/ moved after the PR's merge base, the merged tree's compiler is built with this seed
  # and graded on the distilled corpus, which reds on a lost run or a holdout no longer refused.
  if [ "$moved" = 1 ]; then
    # A worktree, so the corpus and its baseline are the merged tree's; removed on exit.
    t="$d/tree"
    git worktree add -q --detach "$t" "$(git commit-tree "$tree" -p origin/master -m land-check)"
    trap 'git worktree remove --force "$t" 2>/dev/null; rm -rf "$d"' EXIT
    mkdir -p "$t/build" "$t/scripts/vl-host/target/release"
    cp "$d/host/vl" "$t/scripts/vl-host/target/release/vl"
    [ -e "$main/node_modules" ] && ln -s "$main/node_modules" "$t/node_modules"
    if ! (cd "$t" && VL_STD="$t/std" timeout 600 "$d/host/vl" build compiler/entry.vl \
        -o build/vl-compiler.wasm --compiler "$d/host/seed.wasm" > "$d/build.log" 2>&1); then
      # A seed that cannot build master either is stale, not evidence against the PR.
      m="$d/master"; mkdir -p "$m"; git archive origin/master compiler std | tar -x -C "$m"
      if ! (cd "$m" && VL_STD="$m/std" timeout 600 "$d/host/vl" build compiler/entry.vl \
          -o "$d/master.wasm" --compiler "$d/host/seed.wasm" > /dev/null 2>&1); then
        echo "LAND-NO: the seed builds neither master nor the merged tree (stale seed: run refresh-compiler.sh)"
        exit 1
      fi
      if he=$(host_load_error "$d/build.log"); then
        echo "LAND-NO: the host could not build the merged tree's compiler (a host older than this tree's? run scripts/fetch-host.sh): $he"
        exit 1
      fi
      out=$(typecheck)
      printf '%s\n' "$out" | grep -q "Found 0 errors" || typecheck_no "$out"
      echo "LAND-NO: the merged tree's compiler does not build:"; tail -5 "$d/build.log" | sed 's/^/  /'
      exit 1
    fi
    rc=0
    (cd "$t" && VL_STD="$t/std" timeout 900 scripts/vl-host/target/release/vl run \
        scripts/silent-sweep/distilled/regress.vl --compiler build/vl-compiler.wasm -- \
        build/vl-compiler.wasm > "$d/distilled.log" 2>&1) || rc=$?
    if [ "$rc" != 0 ]; then
      if he=$(host_load_error "$d/distilled.log"); then
        echo "LAND-NO: the host could not run the merged tree's compiler (a host older than this tree's? run scripts/fetch-host.sh): $he"
        exit 1
      fi
      # A run that printed no summary table (a timeout, a crash) graded nothing: the instrument
      # failed, which says nothing of the PR.
      if ! grep -q 'runs -> NOT-RUNS' "$d/distilled.log"; then
        echo "LAND-NO: INSTRUMENT failure, not a verdict on #$pr: the distilled run printed no verdict (rc $rc$([ "$rc" = 124 ] && echo ', timed out after 900 s'))"
        excerpt 'Error|panicked|error' "$d/distilled.log"
        exit 1
      fi
      echo "LAND-NO: the merged tree's compiler loses a distilled run:"
      excerpt 'REGRESSION|HOLDOUT|->' "$d/distilled.log"
      exit 1
    fi
  fi
  echo "LAND-OK $sha"
  echo "READY #$pr $sha"
else
  typecheck_no "$out"
fi
