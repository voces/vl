#!/usr/bin/env bash
# The typed generator's run: scripts/oracle/gen_typed.ts writes its cells, `vl run --batch`
# compiles and runs them, the oracle grades them, and typed_report.ts classes what does not agree.
# Kind: harness
#
#   scripts/oracle/typed-check.sh [--seed S] [--count N] [--keep DIR] [--gate] [--write-baseline]
#
# The pinned set is `--count` cells (default 200) of each seed in TYPED_SEEDS (default "1 2 3");
# `--seed S` writes `--count` cells of that seed alone (the nightly passes a frozen one). A failing cell
# reduces with scripts/oracle/minimise_typed.ts, which also gates the nightly by family (`--gate`).
#
# Without `--gate` it reports and exits 0. `--gate` is the gate.sh row, rep-fuzz-check.vl's
# contract over cells: the failing cells known/ does not track, as `CLASS<TAB>cell`, must EQUAL
# scripts/oracle/typed-baseline.txt. A NEW line is a regression, a STALE one a fix to graduate.
# Only REJECT (an emit refusal) may be baselined: a MISMATCH, TRAP or INVALID-WASM is a find, filed
# and tracked in known/; a PARSE or GENERATOR cell is a generator fault. A CHECK cell (a check
# refusal of a program the oracle runs) is not baselined; their share is capped at
# TYPED_CHECK_MAX_PCT. `--write-baseline` rewrites the baseline, refusing while an unsound line is new.
# `--gate` also runs typed_coverage.ts --check: every retired generator's axis value stays reached.
# Exit 0 green, 1 red, 2 on setup failure. Requires a fresh seed (scripts/refresh-compiler.sh).
set -uo pipefail
cd "$(dirname "$0")/../.."

KEEP=""
GATE=0
WRITE=0
GSEED=""
COUNT=200
while [ $# -gt 0 ]; do
  case "$1" in
    --keep) KEEP="$2"; shift 2 ;;
    --gate) GATE=1; shift ;;
    --write-baseline) GATE=1; WRITE=1; shift ;;
    --seed) GSEED="$2"; shift 2 ;;
    --count) COUNT="$2"; shift 2 ;;
    *) echo "unknown arg: $1"; exit 2 ;;
  esac
done

VL="${VL:-scripts/vl-host/target/release/vl}"
SEED_WASM="${SEED_WASM:-build/vl-compiler.wasm}"
BASELINE="${BASELINE:-scripts/oracle/typed-baseline.txt}"
CHECK_MAX_PCT="${TYPED_CHECK_MAX_PCT:-10}"
SEEDS="${GSEED:-${TYPED_SEEDS:-1 2 3}}"
[ -x "$VL" ] || { echo "typed: no vl at $VL"; exit 2; }
[ -f "$SEED_WASM" ] || { echo "typed: no seed at $SEED_WASM (scripts/refresh-compiler.sh)"; exit 2; }

if [ "$GATE" = 1 ] && [ -f "$BASELINE" ]; then
  unsound=$(grep -vE $'^(REJECT\t|#|$)' "$BASELINE" || true)
  if [ -n "$unsound" ]; then
    echo "typed: only REJECT lines may be baselined; a wrong value, trap or invalid module is filed and tracked in known/:"
    echo "$unsound" | sed 's/^/    ! /'
    exit 1
  fi
fi

WORK="${KEEP:-$(mktemp -d)}"
[ -n "$KEEP" ] || trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/cases" "$WORK/out"

for s in $SEEDS; do node scripts/oracle/gen_typed.ts "$WORK/cases" --seed "$s" --count "$COUNT" || exit 2; done
find "$WORK/cases" -maxdepth 1 -name '*.vl' -print0 | sort -z \
  | xargs -0 -n 2000 "$VL" run --batch --case-timeout 20 --out-dir "$WORK/out" --compiler "$SEED_WASM" >/dev/null \
  || { echo "typed: vl run --batch failed"; exit 2; }
node scripts/oracle/oracle.ts diff "$WORK/cases" "$WORK/out" --json "$WORK/verdicts.jsonl" >/dev/null
node scripts/oracle/typed_report.ts "$WORK/out" "$WORK/verdicts.jsonl" --classes "$WORK/classes.tsv" | tee "$WORK/report.txt"
[ "${PIPESTATUS[0]}" = 0 ] || exit 2
[ "$GATE" = 1 ] || exit 0

total=$(find "$WORK/cases" -maxdepth 1 -name 'gt_*.vl' | wc -l)
checks=$(grep -c $'^CHECK\t' "$WORK/classes.tsv" || true)
grep -v $'^CHECK\t' "$WORK/classes.tsv" > "$WORK/now.tsv" || true
if [ "$WRITE" = 1 ]; then
  bad=$(grep -vE $'^REJECT\t' "$WORK/now.tsv" || true)
  if [ -n "$bad" ]; then
    echo "typed: not writing the baseline: these are clause-1 finds, to file and list in known/:"
    echo "$bad" | sed 's/^/    ! /'
    exit 1
  fi
  { echo "# scripts/oracle/typed-check.sh (seeds $SEEDS, $COUNT each): every emit refusal the gate holds,"
    echo "# one CLASS<TAB>cell per line. Only REJECT lines; written by --write-baseline, burned down by fixes."
    cat "$WORK/now.tsv"; } > "$BASELINE"
  echo "typed: wrote $BASELINE ($(wc -l < "$WORK/now.tsv") lines)"
  exit 0
fi

grep -vE '^(#|$)' "$BASELINE" 2>/dev/null | sort > "$WORK/base.tsv" || true
new=$(comm -13 "$WORK/base.tsv" "$WORK/now.tsv")
stale=$(comm -23 "$WORK/base.tsv" "$WORK/now.tsv")
rc=0
if [ -n "$new" ]; then
  echo "typed: NEW failing cell(s) the baseline does not hold:"
  echo "$new" | sed 's/^/    + /'
  rc=1
fi
if [ -n "$stale" ]; then
  echo "typed: STALE baseline line(s), now passing: graduate them (--write-baseline):"
  echo "$stale" | sed 's/^/    - /'
  rc=1
fi
echo "typed: CHECK refusals $checks of $total (ceiling ${CHECK_MAX_PCT}%)"
if [ $((100 * checks)) -gt $((CHECK_MAX_PCT * total)) ]; then
  echo "typed: the check refuses more than ${CHECK_MAX_PCT}% of the set: the generator has drifted from the language"
  rc=1
fi
if ! node scripts/oracle/typed_coverage.ts --check | tail -1; then
  echo "typed: an axis value of the retired generators is reached under 5 times (typed_coverage.ts)"
  rc=1
fi
[ "$rc" = 0 ] && echo "typed: gate ok ($(wc -l < "$WORK/now.tsv") baselined REJECT cell(s), $total cells)"
exit "$rc"
