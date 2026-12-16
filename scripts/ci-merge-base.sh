#!/usr/bin/env bash
# The base a gate compares this tree against: `git merge-base HEAD origin/<ref>` (ref `master` by
# default; a stacked pull request's ratchets pass its base branch), printed as a full sha, or nothing
# when there is none. The ratchets and scripts/self-compile-time.sh read it here: one resolution.
#
#     scripts/ci-merge-base.sh [<ref>]
#
# In a shallow checkout where the merge base does not resolve yet, it first fetches the ref and
# deepens HEAD's own history, narrowly: a bare `git fetch --deepen` fetches every branch (83 s
# against 2.5 s, #11851). Locally a stale origin/<ref> is still a valid base, only an older one:
# `git fetch origin <ref>` first for today's. A fetch is retried once; a failure prints the command
# and git's stderr, so an empty base is explained.
# Kind: ci
set -uo pipefail
REF="${1:-master}"
fetch() {
  local err
  err=$(git fetch "$@" 2>&1 >/dev/null) && return 0
  sleep 2
  err=$(git fetch "$@" 2>&1 >/dev/null) && return 0
  printf 'ci-merge-base: `git fetch %s` failed twice: %s\n' "$*" "$err" >&2
}
# A shallow checkout whose merge base already resolves fetches nothing: each gate in a run would
# otherwise wait on the network again for the base the first one fetched.
if [ "$(git rev-parse --is-shallow-repository 2>/dev/null)" = true ] \
  && ! git merge-base HEAD "origin/$REF" > /dev/null 2>&1; then
  fetch --no-tags --depth=100 origin "+$REF:refs/remotes/origin/$REF"
  fetch --no-tags --deepen=100 origin "+$(git rev-parse HEAD):refs/remotes/ci/head"
fi
if ! out=$(git merge-base HEAD "origin/$REF" 2>&1); then
  [ -z "$out" ] || printf 'ci-merge-base: `git merge-base HEAD origin/%s` failed: %s\n' "$REF" "$out" >&2
  exit 0
fi
printf '%s\n' "$out"
