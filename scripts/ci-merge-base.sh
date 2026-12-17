#!/usr/bin/env bash
# The base a gate compares this tree against: `git merge-base HEAD origin/<ref>` (ref `master` by
# default; a stacked pull request's ratchets pass its base branch), printed as a full sha, or nothing
# when there is none. The ratchets and scripts/self-compile-time.sh read it here: one resolution.
#
#     scripts/ci-merge-base.sh [<ref>]
#
# In a shallow checkout that needs it (below), it first fetches the ref and HEAD's own history to
# depth 100, narrowly: a bare `git fetch --deepen` fetches every branch (83 s against 2.5 s, #11851),
# and `--deepen` on a HEAD already local leaves it without its parents (a depth-1 merge commit).
# Locally a stale origin/<ref> is still a valid base, only an older one: `git fetch origin <ref>`
# first for today's. A fetch is retried once; a failure prints the command and git's stderr, so an
# empty base is explained.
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
# A shallow checkout skips the fetch when the local base is already the right one: the merge base
# resolves, and either origin/<ref>'s tip is not in HEAD (then no newer tip can move the merge base,
# since HEAD holds no later commit of <ref>) or this HEAD already fetched that tip (the marker).
# Otherwise a stale origin/<ref> that HEAD has merged past would charge <ref>'s later commits here.
MARK="$(git rev-parse --git-dir 2>/dev/null)/ci-merge-base.$(printf '%s' "$REF" | tr '/' '_')"
need_fetch() {
  git merge-base HEAD "origin/$REF" > /dev/null 2>&1 || return 0
  git merge-base --is-ancestor "origin/$REF" HEAD 2>/dev/null || return 1
  [ "$(cat "$MARK" 2>/dev/null)" = "$(git rev-parse HEAD "origin/$REF" 2>/dev/null | paste -sd' ')" ] && return 1
  return 0
}
if [ "$(git rev-parse --is-shallow-repository 2>/dev/null)" = true ] && need_fetch; then
  fetch --no-tags --depth=100 origin "+$REF:refs/remotes/origin/$REF"
  fetch --no-tags --depth=100 origin "+$(git rev-parse HEAD):refs/remotes/ci/head"
  git rev-parse HEAD "origin/$REF" 2>/dev/null | paste -sd' ' > "$MARK" 2>/dev/null || true
fi
if ! out=$(git merge-base HEAD "origin/$REF" 2>&1); then
  printf 'ci-merge-base: no merge-base of HEAD and origin/%s in this checkout%s\n' "$REF" "${out:+: $out}" >&2
  exit 0
fi
printf '%s\n' "$out"
