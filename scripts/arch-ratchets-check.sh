#!/usr/bin/env bash
# The architecture and phase-state ratchets against this tree's base (rules-ratchets.md): HEAD's
# counters (scripts/arch-ratchets.vl, scripts/phase-state-census.vl) read the base's tree and this
# one, and a row that rose must be named, with its exact rise, by an entry this change adds under
# scripts/ratchet-ledger.d/. No committed
# baseline: the base is measured, so two changes never edit one shared line.
#
#     scripts/arch-ratchets-check.sh [vl run flags, e.g. --compiler build/vl-compiler.wasm]
#     RATCHET_BASE=HEAD^1 scripts/arch-ratchets-check.sh ...   # a master push: its own first parent
#     RATCHET_BASE_REF=<branch> scripts/arch-ratchets-check.sh  # a stacked PR: its base branch
#     scripts/arch-ratchets-check.sh --base-ref                 # print the base branch it would use
#     scripts/arch-ratchets-check.sh --guard-ok <dir>           # exit 0 when the cleanup may remove <dir>
#     scripts/arch-ratchets-check.sh --entries <base>           # the ledger entries a change adds over <base>
#     scripts/arch-ratchets-check.sh --resolve [--compiler P]   # print the base and compiler, then stop
#
# The base is scripts/ci-merge-base.sh's merge-base with `$RATCHET_BASE_REF` (default master; a
# stacked PR names its parent, so the parent's entries and rises are the parent's); run `git fetch
# origin <ref>` first locally (a stale ref is a valid base, only an older one). Run it from the checkout root.
# Kind: ratchet
set -euo pipefail

# The cleanup removes only a directory this script made with mktemp -d (SAFETY RULE, 2026-12-04).
guard_ok() {
  local d="$1" t="${TMPDIR:-/tmp}"
  t="${t%/}"
  case "$d" in
    "$t"/vl-ratchet.*) ;;
    *) return 1 ;;
  esac
  case "${d#"$t"/vl-ratchet.}" in
    "" | */* | *..*) return 1 ;;
  esac
  [ -d "$d" ]
}
# The ledger entries this tree adds over `$1`: files present here and absent there.
entries_added() {
  [ -d scripts/ratchet-ledger.d ] || return 0
  local f
  for f in scripts/ratchet-ledger.d/*.txt; do
    [ -e "$f" ] || continue
    git cat-file -e "$1:$f" 2>/dev/null || echo "$f"
  done
}
# The branch the base is measured from, as CI picks it: `$RATCHET_BASE_REF` (CI passes the PR's
# base branch), else `git config branch.<branch>.vl-base`, else the open PR's base branch (`gh`,
# when installed), else master. A stacked branch so grades against its parent locally too.
base_ref() {
  if [ -n "${RATCHET_BASE_REF:-}" ]; then echo "$RATCHET_BASE_REF"; return; fi
  local br cfg slug pr
  br=$(git symbolic-ref --quiet --short HEAD 2>/dev/null) || { echo master; return; }
  cfg=$(git config --get "branch.$br.vl-base" 2>/dev/null || true)
  if [ -n "$cfg" ]; then echo "$cfg"; return; fi
  slug=$(git remote get-url origin 2>/dev/null | sed -nE 's#.*github\.com[:/]([^/]+/[^/]+)$#\1#p')
  slug="${slug%.git}"
  if [ -n "$slug" ] && command -v gh >/dev/null 2>&1; then
    pr=$(timeout 20 gh api "repos/$slug/pulls?head=${slug%%/*}:$br&state=open" \
      --jq '.[0].base.ref // empty' 2>/dev/null || true)
    if [ -n "$pr" ]; then echo "$pr"; return; fi
  fi
  echo master
}
if [ "${1:-}" = --guard-ok ]; then
  guard_ok "${2:?--guard-ok takes a directory}"
  exit $?
fi
if [ "${1:-}" = --base-ref ]; then
  base_ref
  exit 0
fi
if [ "${1:-}" = --entries ]; then
  entries_added "$(git rev-parse --verify "${2:?--entries takes a commit}^{commit}")"
  exit 0
fi

ROOT=$(pwd)
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
VL="${VL_BIN:-$ROOT/scripts/vl-host/target/release/vl}"
case "$VL" in /*) ;; *) VL="$ROOT/$VL" ;; esac
# The flags pass to both readings. The base one runs from a tree with no build/, so the compiler
# is made absolute and exported: every nested `vl` (the template count, the census) resolves it.
ARGS=()
COMPILER="${VL_COMPILER_WASM:-$ROOT/build/vl-compiler.wasm}"
while [ $# -gt 0 ]; do
  if [ "$1" = --compiler ] && [ $# -gt 1 ]; then
    COMPILER="$2"
    shift 2
  else
    ARGS+=("$1")
    shift
  fi
done
case "$COMPILER" in /*) ;; *) COMPILER="$ROOT/$COMPILER" ;; esac
export VL_COMPILER_WASM="$COMPILER"
ARGS+=(--compiler "$COMPILER")
REF=$(base_ref)
# A base branch this clone has not fetched yet (a stacked PR's parent) is fetched, narrowly.
if [ -z "${RATCHET_BASE:-}" ] && ! git rev-parse --verify --quiet "origin/$REF^{commit}" >/dev/null; then
  git fetch --no-tags origin "+$REF:refs/remotes/origin/$REF" >/dev/null 2>&1 || true
fi
BASE="${RATCHET_BASE:-$("$HERE/ci-merge-base.sh" "$REF")}"
[ -n "$BASE" ] || { echo "arch-ratchets: no base (no merge-base with origin/$REF; any fetch failure is printed above); set RATCHET_BASE"; exit 2; }
# A named base (a master push's HEAD^1) a shallow checkout lacks is fetched, narrowly.
if ! git rev-parse --verify --quiet "$BASE^{commit}" >/dev/null \
  && [ "$(git rev-parse --is-shallow-repository)" = true ]; then
  git fetch --no-tags --deepen=1 origin "+$(git rev-parse HEAD):refs/remotes/ci/head" >/dev/null 2>&1 || true
fi
BASE=$(git rev-parse --verify "$BASE^{commit}")
if [ "${ARGS[0]:-}" = --resolve ]; then
  printf 'base %s\nref %s\ncompiler %s\n' "$BASE" "$REF" "$COMPILER"
  exit 0
fi

WORK=$(mktemp -d "${TMPDIR:-/tmp}/vl-ratchet.XXXXXX")
cleanup() { if guard_ok "$WORK"; then rm -rf -- "$WORK"; fi; }
trap cleanup EXIT

# HEAD's scripts (the counters and every helper they import) over the base's measured inputs, so
# both readings run one counter.
mkdir -p "$WORK/tree"
git archive HEAD scripts ':(exclude)scripts/silent-sweep' ':(exclude)scripts/capability-probes' \
  | tar -x -C "$WORK/tree"
git archive "$BASE" compiler scripts/late-tags-baseline.txt | tar -x -C "$WORK/tree"
# One reading of a tree: the arch counters (run from the tree) and the phase-state census.
reading() {
  (cd "$1" && VL_BIN="$VL" "$VL" run "$HERE/arch-ratchets.vl" "${ARGS[@]}" -- --tsv) \
    && "$VL" run "$HERE/phase-state-census.vl" "${ARGS[@]}" -- --tsv --root "$1"
}
reading "$WORK/tree" > "$WORK/base.tsv" \
  || { echo "arch-ratchets: the base reading ($BASE) failed"; cat "$WORK/base.tsv"; exit 1; }
reading "$ROOT" > "$WORK/head.tsv" \
  || { echo "arch-ratchets: the head reading failed"; cat "$WORK/head.tsv"; exit 1; }

# The entries this change adds: ledger files present here and absent at the base.
ENTRIES=()
while IFS= read -r f; do [ -n "$f" ] && ENTRIES+=("$f"); done < <(entries_added "$BASE")
echo "arch-ratchets: base $BASE (origin/$REF); entries this change adds: ${#ENTRIES[@]}"
# The file a rise is named in: this branch's, `/` read as `-`; with no branch, the placeholder.
BR=$(git symbolic-ref --quiet --short HEAD 2>/dev/null || echo "${GITHUB_HEAD_REF:-<branch>}")
LEDGER="scripts/ratchet-ledger.d/${BR//\//-}.txt"
"$VL" run "$HERE/arch-ratchets.vl" "${ARGS[@]}" -- --compare "$WORK/base.tsv" "$WORK/head.tsv" \
  --ledger "$LEDGER" "${ENTRIES[@]}"
