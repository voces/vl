#!/usr/bin/env bash
# The base a gate compares this tree against: `git merge-base HEAD origin/<ref>` (ref `master` by
# default; a stacked pull request's ratchets pass its base branch), printed as a full sha, or nothing
# when there is none. The ratchets and scripts/self-compile-time.sh read it here: one resolution.
#
#     scripts/ci-merge-base.sh [<ref>]
#
# In a shallow checkout it first fetches the ref and deepens HEAD's own history, narrowly: a bare
# `git fetch --deepen` fetches every branch (83 s against 2.5 s, #11851). Locally a stale
# origin/<ref> is still a valid base, only an older one: `git fetch origin <ref>` first for today's.
# Kind: ci
set -uo pipefail
REF="${1:-master}"
if [ "$(git rev-parse --is-shallow-repository 2>/dev/null)" = true ]; then
  git fetch --no-tags --depth=100 origin "+$REF:refs/remotes/origin/$REF" >/dev/null 2>&1 || true
  git fetch --no-tags --deepen=100 origin "+$(git rev-parse HEAD):refs/remotes/ci/head" >/dev/null 2>&1 || true
fi
git merge-base HEAD "origin/$REF" 2>/dev/null || true
