#!/usr/bin/env bash
# The one command a lane runs on the head it will send READY for (docs/internals/lane-brief.md).
# Kind: ci
# Use scripts/ready-check.vl instead; this copy remains until the switch is proven.
#
#     scripts/ready-check.sh [--sweep <path>...]
#
# It refuses a dirty tree (the proof must name a commit) and runs the preflight, about 9 min on
# 4 cores: refresh-compiler, the corpus oracle, regress.vl against the committed baseline, the
# filed witnesses `--strict` over both inventories, the TS oracle's case check, and
# scripts/bookkeeping-preflight.vl. CI is the proof of everything else. With `--sweep` it also
# checks the armed position sweep (Q58): a program under tests/cases/ must be committed (Q66) and
# in run mode, any other is built and run.
# It ends with a block to paste into the READY message, and exits non-zero when any step failed.
set -uo pipefail
cd "$(dirname "$0")/.."
VL=${VL:-$PWD/scripts/vl-host/target/release/vl}
SEED=build/vl-compiler.wasm
export VL_STD="${VL_STD:-$PWD/std}" VL_IR_STRICT=1

SWEEP=()
while [ $# -gt 0 ]; do
  case "$1" in
    --sweep) shift; while [ $# -gt 0 ] && [ "${1#--}" = "$1" ]; do SWEEP+=("$1"); shift; done ;;
    *) echo "usage: scripts/ready-check.sh [--sweep <path>...]" >&2; exit 2 ;;
  esac
done

dirty=$(git status --porcelain --untracked-files=no | head -3)
[ -z "$dirty" ] || { echo "ready-check: commit first; the tree differs from HEAD: $(tr '\n' ' ' <<< "$dirty")" >&2; exit 2; }
SHA=$(git rev-parse HEAD)
BRANCH=$(git rev-parse --abbrev-ref HEAD)
BASE=$(git merge-base HEAD origin/master 2>/dev/null) || { echo "ready-check: no merge-base with origin/master; git fetch origin master" >&2; exit 2; }
CHANGED=$(git diff --name-only "$BASE" HEAD)
LOG=$(mktemp -d)
trap 'rm -rf "$LOG"' EXIT
fail=0
LINES=()

# 1. The preflight, each step read by its exit code. The seed is rebuilt first, so no step grades
# a stale compiler.
step() {
  local name="$1"; shift
  echo "== $name =="
  local t0=$SECONDS
  "$@" > "$LOG/step" 2>&1
  local rc=$?
  if [ "$rc" -ne 0 ]; then tail -40 "$LOG/step"; fail=1; fi
  echo "$name: exit $rc ($(( SECONDS - t0 )) s)"
  LINES+=("$name: exit $rc ($(( SECONDS - t0 )) s)")
}
export JOBS="${JOBS:-6}"
step "refresh-compiler" scripts/refresh-compiler.sh
step "corpus oracle" env VL_WASM_TOOLS= bash scripts/vl-test.sh "$VL" "$SEED" tests/vl-oracle
step "regress.vl" "$VL" run scripts/silent-sweep/distilled/regress.vl --compiler "$SEED" -- "$SEED"
step "witnesses --strict" "$VL" run scripts/check-filed-witnesses.vl --compiler "$SEED" -- --strict --gate \
  docs/internals/inventory docs/internals/inventory-2
step "TS oracle cases" node scripts/oracle/oracle.ts cases
step "bookkeeping preflight" "$VL" run scripts/bookkeeping-preflight.vl --compiler "$SEED" -- --compiler "$SEED"

# 2. The armed position sweep (Q58), when a claim was added or widened.
if [ ${#SWEEP[@]} -gt 0 ]; then
  echo "== Q58 armed position sweep (${#SWEEP[@]} programs) =="
  bad=() other=()
  for p in "${SWEEP[@]}"; do
    if ! git ls-files --error-unmatch "$p" > /dev/null 2>&1; then bad+=("$p (not committed, Q66)")
    elif [ "${p#tests/cases/}" = "$p" ]; then other+=("$p")
    elif ! grep -qE '^\s*// @(run|trap|no-instantiate)\b' "$p"; then
      bad+=("$p is a check-mode case, which the corpus oracle never builds: add @run and its @log lines")
    fi
  done
  if [ ${#other[@]} -gt 0 ]; then
    for p in "${other[@]}"; do
      "$VL" run "$p" --compiler "$SEED" > /dev/null 2> "$LOG/run" || bad+=("$p does not run: $(head -1 "$LOG/run")")
    done
  fi
  for b in "${bad[@]+"${bad[@]}"}"; do echo "  SWEEP RED: $b"; done
  if [ ${#bad[@]} -eq 0 ]; then
    LINES+=("Q58 sweep: ${#SWEEP[@]} programs clean ($(( ${#SWEEP[@]} - ${#other[@]} )) under tests/cases graded by CI, ${#other[@]} built and run): ${SWEEP[*]}")
  else
    fail=1; LINES+=("Q58 sweep: RED, ${#bad[@]} of ${#SWEEP[@]}")
  fi
elif grep -q '^compiler/ir_' <<< "$CHANGED"; then
  LINES+=("Q58 sweep: none given (compiler/ir_* changed; a PR that adds or widens a claim passes --sweep)")
fi

# 3. What a lane must still attach by hand.
if grep -q '^std/.*\.vl$' <<< "$CHANGED" && git diff "$BASE" HEAD -- 'std/*.vl' | grep -qE '^[-+]\s*export '; then
  LINES+=("std exports changed: attach the std-api-reviewer agent's verdict")
fi
# A changelog entry is optional (CLAUDE.md); its name is the branch's with each `/` as `-`, since
# changelog-fold reads only the folder's top level.
ENTRY="changelog.d/${BRANCH//\//-}.md"
if grep -qx "$ENTRY" <<< "$CHANGED"; then LINES+=("$ENTRY: present")
else LINES+=("$ENTRY: none (optional)"); fi

echo
echo "== paste into the READY message =="
echo "READY #<pr> $SHA"
printf '%s\n' "${LINES[@]}"
[ "$fail" -eq 0 ] && echo "ready-check: passed" || echo "ready-check: FAILED"
exit "$fail"
