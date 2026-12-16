#!/usr/bin/env bash
# Exit 0 when the change touches the seed surface, so tests/vl-seed must run; exit 1 when it does
# not. The surface is everything those tests execute or read: the host, the seed scripts and what
# they source, the seed's half of the host-ABI handshake (`hostAbi()` in compiler/driver.vl and
# the two entries that export it), the suite, its harness, the std it imports, its runner and the
# workflow (coordinator ruling, 2026-12-04). The change is the diff from the merge-base with
# $SEED_SURFACE_BASE (default origin/master) plus the working tree; SEED_SURFACE_ALL=1 forces 0.
# Kind: ci
#
#   bash scripts/seed-surface.sh && echo touched
cd "$(dirname "$0")/.."
[ "${SEED_SURFACE_ALL:-0}" = 1 ] && exit 0
files='scripts/vl-host/.*'
files+='|scripts/(refresh-compiler|fetch-seed|warm-seed|seed-v0|self-compile-gc|fixpoint-seed|lint-self|fetch-binaryen|seed-surface|vl-test)\.sh'
files+='|scripts/(optimize-seed|native-fixpoint|record-seed-provenance)\.vl'
files+='|scripts/lib/fixpoint-seed\.sh|scripts/seed-provenance\.vl'
files+='|compiler/(driver|entry|entry_tooling)\.vl'
files+='|tests/vl-seed/.*|tests/vl/support/harness\.vl|std/.*\.vl|\.github/workflows/ci\.yml'
ref="${SEED_SURFACE_BASE:-origin/master}"
base=$(git merge-base HEAD "$ref" 2>/dev/null) || {
  echo "seed-surface: no merge-base with $ref; treating the seed surface as touched" >&2
  exit 0
}
{ git diff --name-only "$base"; git ls-files --others --exclude-standard; } | grep -Eq "^($files)\$"
