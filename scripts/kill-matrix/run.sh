#!/usr/bin/env bash
# The kill matrix: build broken compilers and record which gate checks catch each one.
# docs/internals/testing-strategy.md is what it is for and how to read it.
# Kind: harness
#
#   scripts/kill-matrix/run.sh [--out DIR] [--first-red] [--rows 'row|row'] [MUTANT...]
#
# A MUTANT is a patch under scripts/kill-matrix/mutants/ (`<name>.diff`, applied to
# compiler/), or `revert:<sha>`, the compiler/*.vl half of a commit applied in reverse. With
# none, every patch there and every sha in mutants/reverts.txt. For each one, in turn: apply
# it, build the seed with scripts/refresh-compiler.sh off the pristine seed, run every
# gate.sh row with each deno suite writing junit (a `vl test` row's log keeps its own per-file
# report), then restore compiler/ and the pristine seed. `<out>/<mutant>/status` is
# `seed-build-failed`, `apply-failed` or `gate-rc=N secs=S`;
# `<out>/pristine/` is the same run on the unmutated tree. `<out>/<mutant>/logs/` holds
# the rows' logs, `<i>.name` and `j*.xml`. A mutant already holding a status is skipped, so an
# interrupted run resumes. Read it with report.vl.
#
# `--rows 'late demands|oracle cases'` runs only the named gate.sh rows (`pristine` too), the
# way to weigh a few checks against many mutants without the whole gate each time.
#
# `--first-red` stops a mutant's gate at the first row that fails and passed in `pristine`, and
# records `first-red row=<name>`: enough to tell a survivor, not to weigh checks. Several
# checkouts may run at once on one `--out`: each claims a mutant by `mkdir`, keeps its own seed
# copy and seed cache under `--out`, and waits for `pristine` before grading a mutant against it.
#
# It edits compiler/ and build/vl-compiler.wasm in THIS checkout, so it refuses a dirty
# compiler/, and nothing else may build or gate here while it runs. Never commit a mutant.
set -u
cd "$(dirname "$0")/../.."
ROOT=$PWD
OUT="${TMPDIR:-/tmp}/vl-kill-matrix"
FIRST_RED=0
ROWS=""
while :; do
  case "${1:-}" in
    --out) OUT=$2; shift 2 ;;
    --rows) ROWS=$2; shift 2 ;;
    --first-red) FIRST_RED=1; shift ;;
    *) break ;;
  esac
done
mkdir -p "$OUT"
# This checkout's own seed copy and seed cache, so checkouts sharing `--out` never prune or
# replace each other's.
ME=$(printf '%s' "$ROOT" | cksum | cut -d' ' -f1)
export VL_SEED_CACHE_DIR="${VL_SEED_CACHE_DIR:-$OUT/.cache-$ME}"
[ -z "$(git status --porcelain -- compiler/)" ] || { echo "kill-matrix: compiler/ is dirty; commit or restore it first" >&2; exit 2; }
[ -f build/vl-compiler.wasm ] || { echo "kill-matrix: no seed; run scripts/refresh-compiler.sh" >&2; exit 2; }
# A suite whose tool is absent registers ignored and passes, so the matrix would read every
# mutant only it can see as SURVIVED: the release-shape files need wasm-tools and binaryen, and
# the timing pairs /usr/bin/time. CI's release job installs wasm-tools 1.258.0.
for t in wasm-tools /usr/bin/time /usr/bin/true node_modules/.bin/wasm-opt node_modules/.bin/wasm-dis; do
  command -v "$t" >/dev/null || { echo "kill-matrix: missing $t, and the suites that need it would skip; install it first" >&2; exit 2; }
done
PRISTINE="$OUT/.seed-$ME.wasm"
cp build/vl-compiler.wasm "$PRISTINE"
# The seed's provenance (`.src`, `.key`) travels with it: a stale `.src` makes the witness
# grader refuse the pristine tree (rc 2), which reads as a catch on every row that checks it.
for x in src key; do [ -f "build/vl-compiler.wasm.$x" ] && cp "build/vl-compiler.wasm.$x" "$PRISTINE.$x"; done

# gate.sh, with each `deno test` row writing junit next to its log and the logs kept.
GATE="$OUT/.gate-$ME.sh"
awk '{ if ($0 ~ /^run "/ && $0 ~ /deno test .*-A --no-check/) { n++
         sub(/-A --no-check/, "-A --no-check --junit-path=$LOGS/j" n ".xml") }
       print }' scripts/gate.sh |
  sed "s|^cd \"\$(dirname \"\$0\")/..\"|cd \"$ROOT\"|; s|^LOGS=.*|LOGS=\"\${KM_LOGS:?}\"; mkdir -p \"\$LOGS\"|" |
  sed 's|^run() { |run() { if [ -n "${KM_ROWS:-}" ] \&\& [[ "\|$KM_ROWS\|" != *"\|$1\|"* ]]; then return 0; fi; |' |
  sed 's|STARTS\[\$i\]=\$(now)|STARTS[$i]=$(now); printf "%s\\n" "${NAMES[$i]}" > "$LOGS/$i.name"|' > "$GATE"
grep -q '\.name"' "$GATE" || { echo "kill-matrix: gate.sh's launch() was not found" >&2; exit 2; }
if grep -q '^run ".*deno test .*-A --no-check' scripts/gate.sh; then
  grep -q 'junit-path' "$GATE" || { echo "kill-matrix: gate.sh's deno rows were not rewritten" >&2; exit 2; }
fi

# A claim is a directory holding its owner's pid; a dead owner's claim is taken over.
claim() {
  local c="$OUT/.claim-$1"
  mkdir "$c" 2>/dev/null || { kill -0 "$(cat "$c/pid" 2>/dev/null)" 2>/dev/null && return 1; }
  echo $$ > "$c/pid"
}
# The first row that failed here and passed in `pristine`, or nothing.
first_red() {
  local f i
  for f in "$1"/*.rc; do
    [ -e "$f" ] || continue
    [ "$(cat "$f")" = 0 ] && continue
    i=$(basename "$f" .rc)
    grep -qx "$(cat "$1/$i.name")" "$OUT/pristine/red" 2>/dev/null || { cat "$1/$i.name"; return; }
  done
}
# One gate run into `$dir`: whole, or under --first-red stopped at the first new red row.
gate() {
  local start=$(date +%s) rc red=""
  if [ "$FIRST_RED" = 1 ] && [ "$1" != pristine ]; then
    KM_ROWS="$ROWS" KM_LOGS="$dir/logs" GATE_KEEP_LOGS=1 GATE_MAX_PAR="${GATE_MAX_PAR:-3}" GATE_IN_WORKTREE=1 \
      setsid bash "$GATE" --no-build > "$dir/gate.log" 2>&1 &
    local gp=$!
    while kill -0 "$gp" 2>/dev/null; do
      red=$(first_red "$dir/logs")
      [ -n "$red" ] && { kill -TERM -- "-$gp" 2>/dev/null; break; }
      sleep 5
    done
    wait "$gp"; rc=$?
    [ -n "$red" ] || red=$(first_red "$dir/logs")
    if [ -n "$red" ]; then echo "first-red row=$red secs=$(( $(date +%s) - start ))" > "$dir/status"
    else echo "gate-rc=$rc secs=$(( $(date +%s) - start ))" > "$dir/status"; fi
    return
  fi
  KM_ROWS="$ROWS" KM_LOGS="$dir/logs" GATE_KEEP_LOGS=1 GATE_MAX_PAR="${GATE_MAX_PAR:-3}" GATE_IN_WORKTREE=1 \
    bash "$GATE" --no-build > "$dir/gate.log" 2>&1
  rc=$?
  # The rows red on the unmutated tree, which --first-red does not count as a catch.
  [ "$1" = pristine ] && for f in "$dir"/logs/*.rc; do
    [ "$(cat "$f")" = 0 ] || cat "${f%.rc}.name"
  done > "$dir/red"
  echo "gate-rc=$rc secs=$(( $(date +%s) - start ))" > "$dir/status"
}

restore() {
  git checkout -q -- compiler/
  cp "$PRISTINE" build/vl-compiler.wasm
  for x in src key; do [ -f "$PRISTINE.$x" ] && cp "$PRISTINE.$x" "build/vl-compiler.wasm.$x"; done
  # A mutant seed's engine sidecars are ~220 MB each; drop every seed cache entry made since
  # the run began except the pristine seed's.
  local vl=scripts/vl-host/target/release/vl cache keep
  cache=$("$vl" seed --cache-dir 2>/dev/null) || return 0
  keep=$("$vl" seed --cache-files --compiler "$PRISTINE" 2>/dev/null || true)
  find "$cache" -name 'seed-*.cwasm' -newer "$PRISTINE" 2>/dev/null | grep -vxF "${keep:-/}" | xargs -r rm -f
}
trap restore EXIT

if [ $# -eq 0 ]; then
  set -- $(ls scripts/kill-matrix/mutants/*.diff 2>/dev/null | xargs -n1 basename | sed 's/\.diff$//') \
         $(grep -v '^#' scripts/kill-matrix/mutants/reverts.txt 2>/dev/null | awk 'NF {print "revert:" $1}')
fi
# `pristine` first: the unmutated tree, every row expected green, and the per-check cost
# report.vl weighs a deletion by.
for m in pristine "$@"; do
  id=${m/revert:/r-}; dir="$OUT/$id"
  [ -f "$dir/status" ] && continue
  claim "$id" || continue
  # A mutant is graded against `pristine`, which another checkout may still be running.
  [ "$m" = pristine ] || until [ -f "$OUT/pristine/status" ]; do sleep 10; done
  rm -rf "$dir"; mkdir -p "$dir"; restore
  case "$m" in
    pristine) true ;;
    revert:*) git show --format= "${m#revert:}" -- 'compiler/*.vl' | git apply -R ;;
    *) git apply "scripts/kill-matrix/mutants/$m.diff" ;;
  esac || { echo apply-failed > "$dir/status"; continue; }
  git diff --stat -- compiler/ > "$dir/diffstat"
  echo "$(date +%T) $id: building"
  if [ "$m" != pristine ] && ! timeout 900 bash scripts/refresh-compiler.sh > "$dir/build.log" 2>&1; then
    echo seed-build-failed > "$dir/status"; continue
  fi
  gate "$m"
  echo "$(date +%T) $id: $(cat "$dir/status")"
done
