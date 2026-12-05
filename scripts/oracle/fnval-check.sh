#!/usr/bin/env bash
# The function-value generator's run: scripts/oracle/gen_fnval.ts writes its set, `vl run --batch`
# compiles and runs it, the oracle grades it, and fnval_report.ts groups what does not agree by axis
# tuple.
# Kind: harness
#
#   scripts/oracle/fnval-check.sh [--gen fnval|inst] [--set pairwise|all|none] [--compose N]
#                                 [--seed S] [--keep DIR] [--gate] [--write-baseline] [--nightly]
#
# `--gen inst` runs scripts/oracle/gen_inst.ts (generic instances and union delivery) instead of
# gen_fnval.ts (function values), against its own baseline, scripts/oracle/inst-baseline.txt; it
# has no `--compose`. `--gen typed` runs scripts/oracle/gen_typed.ts (the recursive, type-directed
# generator): its pinned set is `--count` cells of each seed in TYPED_SEEDS (default "1 2 3",
# 200 each); with `--seed S` it writes `--count` cells of that seed alone. A failing typed cell
# reduces with scripts/oracle/minimise_typed.ts.
#
# Without `--gate` it reports and exits 0. `--gate` is the gate.sh row, rep-fuzz-check.sh's
# contract over the axis tuples: the failing cells known/ does not track, as `CLASS<TAB>tuple`,
# must EQUAL the generator's baseline. A NEW line is a regression, a STALE one a fix to
# graduate. Only REJECT (an emit refusal) may be baselined: a MISMATCH, TRAP or INVALID-WASM is a
# find, filed and tracked in known/ or fixed; a PARSE (a cell that does not parse) or GENERATOR
# (one both sides refuse) is a template fault, fixed in the generator. A CHECK cell (a check
# refusal of a program the oracle runs) is not baselined; their share is capped at
# FNVAL_CHECK_MAX_PCT.
# `--write-baseline` rewrites the baseline from this run, refusing while an unsound line is new.
# `--nightly` (fuzz-nightly.yml, with `--set all --compose N --seed S`) has no baseline: it fails on
# a MISMATCH, TRAP, INVALID-WASM, GENERATOR or PARSE cell known/ does not track, or on a shape rule
# matching past max(2n, n + 4) of its last reading `n`, and reports the rest.
# Exit 0 green, 1 red, 2 on setup failure. Requires a fresh seed (scripts/refresh-compiler.sh).
set -uo pipefail
cd "$(dirname "$0")/../.."

SET=pairwise
KEEP=""
GATE=0
WRITE=0
NIGHTLY=0
GEN=fnval
COMPOSE=0
GSEED=1
GSEED_SET=0
COUNT=200
while [ $# -gt 0 ]; do
  case "$1" in
    --set) SET="$2"; shift 2 ;;
    --keep) KEEP="$2"; shift 2 ;;
    --gate) GATE=1; shift ;;
    --write-baseline) GATE=1; WRITE=1; shift ;;
    --nightly) NIGHTLY=1; shift ;;
    --gen) GEN="$2"; shift 2 ;;
    --compose) COMPOSE="$2"; shift 2 ;;
    --seed) GSEED="$2"; GSEED_SET=1; shift 2 ;;
    --count) COUNT="$2"; shift 2 ;;
    *) echo "unknown arg: $1"; exit 2 ;;
  esac
done

VL="${VL:-scripts/vl-host/target/release/vl}"
SEED_WASM="${SEED_WASM:-build/vl-compiler.wasm}"
BASELINE="${BASELINE:-scripts/oracle/$GEN-baseline.txt}"
CHECK_MAX_PCT="${FNVAL_CHECK_MAX_PCT:-10}"
[ -x "$VL" ] || { echo "fnval: no vl at $VL"; exit 2; }
[ -f "$SEED_WASM" ] || { echo "fnval: no seed at $SEED_WASM (scripts/refresh-compiler.sh)"; exit 2; }
command -v deno >/dev/null || { echo "fnval: deno is required"; exit 2; }

if [ "$GATE" = 1 ] && [ -f "$BASELINE" ]; then
  unsound=$(grep -vE $'^(REJECT\t|#|$)' "$BASELINE" || true)
  if [ -n "$unsound" ]; then
    echo "fnval: only REJECT lines may be baselined; a wrong value, trap or invalid module is filed and tracked in known/:"
    echo "$unsound" | sed 's/^/    ! /'
    exit 1
  fi
fi

WORK="${KEEP:-$(mktemp -d)}"
[ -n "$KEEP" ] || trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/cases" "$WORK/out"

case "$GEN" in
  fnval) node scripts/oracle/gen_fnval.ts "$WORK/cases" --set "$SET" --compose "$COMPOSE" --seed "$GSEED" || exit 2 ;;
  inst) node scripts/oracle/gen_inst.ts "$WORK/cases" --set "$SET" || exit 2 ;;
  typed)
    if [ "$GSEED_SET" = 1 ]; then seeds="$GSEED"; else seeds="${TYPED_SEEDS:-1 2 3}"; fi
    for s in $seeds; do node scripts/oracle/gen_typed.ts "$WORK/cases" --seed "$s" --count "$COUNT" || exit 2; done ;;
  *) echo "fnval: --gen wants fnval, inst or typed, got $GEN"; exit 2 ;;
esac
find "$WORK/cases" -maxdepth 1 -name '*.vl' -print0 | sort -z \
  | xargs -0 -n 2000 "$VL" run --batch --case-timeout 20 --out-dir "$WORK/out" --compiler "$SEED_WASM" >/dev/null \
  || { echo "fnval: vl run --batch failed"; exit 2; }
node scripts/oracle/oracle.ts diff "$WORK/cases" "$WORK/out" --json "$WORK/verdicts.jsonl" >/dev/null
node scripts/oracle/fnval_report.ts "$WORK/cases" "$WORK/out" "$WORK/verdicts.jsonl" \
  --tsv "$WORK/failing.tsv" --classes "$WORK/classes.tsv" --gen "$GEN" | tee "$WORK/report.txt"
[ "${PIPESTATUS[0]}" = 0 ] || exit 2
if [ "$NIGHTLY" = 1 ]; then
  unsound=$(grep -E $'^(MISMATCH|TRAP|INVALID-WASM|GENERATOR|PARSE)\t' "$WORK/classes.tsv" || true)
  echo "fnval nightly: composition seed $GSEED, $(grep -c . "$WORK/classes.tsv" || true) failing cell(s) known/ does not track"
  rc=0
  if [ -n "$unsound" ]; then
    echo "fnval nightly: clause-1 cell(s) no row tracks: file each and list it in known/:"
    echo "$unsound" | sed 's/^/    ! /'
    rc=1
  fi
  # A shape rule that grew past its last reading may be absorbing a new mechanism: ablate its new
  # cells, then file them or raise the rule's reading in known/.
  if grep -q ' GREW$' "$WORK/report.txt"; then
    echo "fnval nightly: shape rule(s) grew past their last reading in known/:"
    grep ' GREW$' "$WORK/report.txt" | sed 's/^/    ! /'
    rc=1
  fi
  exit "$rc"
fi
[ "$GATE" = 1 ] || exit 0

total=$(find "$WORK/cases" -maxdepth 1 \( -name 'fv_*.vl' -o -name 'gi_*.vl' -o -name 'gt_*.vl' \) | wc -l)
checks=$(grep -c $'^CHECK\t' "$WORK/classes.tsv" || true)
grep -v $'^CHECK\t' "$WORK/classes.tsv" > "$WORK/now.tsv" || true
if [ "$WRITE" = 1 ]; then
  bad=$(grep -vE $'^REJECT\t' "$WORK/now.tsv" || true)
  if [ -n "$bad" ]; then
    echo "fnval: not writing the baseline: these are clause-1 finds, to file and list in known/:"
    echo "$bad" | sed 's/^/    ! /'
    exit 1
  fi
  if [ "$GEN" = typed ]; then what="--gen typed (seeds ${TYPED_SEEDS:-1 2 3}, $COUNT each)"; else what="--gen $GEN --set $SET"; fi
  { echo "# scripts/oracle/fnval-check.sh $what: every emit refusal the gate holds, one CLASS<TAB>tuple"
    echo "# per line. Only REJECT lines; written by --write-baseline, burned down by fixes."
    cat "$WORK/now.tsv"; } > "$BASELINE"
  echo "fnval: wrote $BASELINE ($(wc -l < "$WORK/now.tsv") lines)"
  exit 0
fi

grep -vE '^(#|$)' "$BASELINE" 2>/dev/null | sort > "$WORK/base.tsv" || true
new=$(comm -13 "$WORK/base.tsv" "$WORK/now.tsv")
stale=$(comm -23 "$WORK/base.tsv" "$WORK/now.tsv")
rc=0
if [ -n "$new" ]; then
  echo "fnval: NEW failing tuple(s) the baseline does not hold:"
  echo "$new" | sed 's/^/    + /'
  rc=1
fi
if [ -n "$stale" ]; then
  echo "fnval: STALE baseline line(s), now passing or no longer generated: graduate them (--write-baseline):"
  echo "$stale" | sed 's/^/    - /'
  rc=1
fi
echo "fnval: CHECK refusals $checks of $total (ceiling ${CHECK_MAX_PCT}%)"
if [ $((100 * checks)) -gt $((CHECK_MAX_PCT * total)) ]; then
  echo "fnval: the check refuses more than ${CHECK_MAX_PCT}% of the set: the generator's templates have drifted"
  rc=1
fi
[ "$rc" = 0 ] && echo "fnval: gate ok ($(wc -l < "$WORK/now.tsv") baselined REJECT tuple(s), $total cells)"
exit "$rc"
