#!/usr/bin/env bash
# Dogfood: lint the compiler's OWN VL source with `vl check` — `vl` polices the
# code it's compiled from (the kill-TS endgame). Gated at `info`, so a
# `prefer-const` opportunity, an unused binding/function, or any warning/error in
# our source fails CI.
# Kind: harness
#
# The compiler is a real module graph (entry.vl → driver → the pipeline), and a
# single-file `vl check` lints EVERY module of the resolved graph (the
# per-module lint tier), each finding attributed to its own file — so checking
# the entry covers all of compiler/*.vl with source-file positions (a relative
# import is linted by default; `--skip-imports` would lint the entry alone).
# `prefer-const` stays safe on cross-module reassignment because EXPORTED
# bindings are exempt (another module may rebind them). `std/` is linted as
# ordinary modules EXCEPT for the four comment codes, which implement the
# compiler's rubric and skip a std module — `std-comment-audience` grades std's
# comments instead (D1601). `tests/` — the corpus of deliberately-malformed
# fixtures — is excluded by construction (never passed in).
#
# fmt IS gated here too (below), and its scope is STATED, not inherited: every `.vl`
# under `compiler/`, `std/`, `scripts/`, `tests/` and `bench/`, minus two named prunes.
# Only `.vl` files are gathered, so the `.ts`/`.sh` alongside scripts/ are ignored.
#
# `tests/` and `bench/` joined the sweep in D1653's PR. They had been outside it —
# `tests/` deliberately ("the fixture corpus is never fmt-clean"), `bench/` by omission —
# and the claim was true of 58 files, not of the other 3,000: what the corpus really holds
# is deliberately-INVALID fixtures, which `vl fmt --check` reports as rc 2, and rc 2 is
# handled below as out of scope rather than as failure. The price of the exclusion was a
# formatter defect nothing could see: `vl fmt` DELETED an `extern function` declaration
# (D1653), and the fixtures that would have caught it were exactly the ones not swept.
#
# The two prunes, each for its own reason:
#   * `scripts/silent-sweep/distilled/` — a corpus of deliberately odd programs; being
#     un-idiomatic is what each cell is FOR. Graded by `distilled/regress.vl`, not shipped.
#     The prune covers the whole directory, not just `cells/`, because `named/` holds
#     curated cells of the same kind and a per-subdirectory prune silently stops covering
#     the next one added.
#   * `scripts/capability-probes/matrix/` — a `*.matrix.vl` is a TEMPLATE, not a program:
#     `// @@SECTION@@` blocks holding a prelude, a bare type spelling and free-text reasons,
#     from which `capability-matrix.vl` GENERATES the programs a compiler sees. The hand-written probes
#     beside it are still checked.
#
# Unlike the lint above, fmt is PER-FILE (it needs no cross-file resolution), so the files
# fan out over the cores (`xargs -P`) — the formatter is the dominant cost of this gate and
# every file is independent — while the module-graph check runs concurrently in the
# background. Same files, same checks, same gates as running everything sequentially; only
# the schedule differs.
set -euo pipefail
cd "$(dirname "$0")/.."
# `vl` resolves `std:` from the binary's checkout, and a worktree shares that binary;
# without this a worktree lints its own std/ as a non-std module and fails on it.
export VL_STD="${VL_STD:-$PWD/std}"

VL="${VL:-scripts/vl-host/target/release/vl}"
[ -x "$VL" ] || { echo "missing vl binary: $VL (cd scripts/vl-host && cargo build --release)"; exit 1; }
[ -f build/vl-compiler.wasm ] || { echo "missing seed: build/vl-compiler.wasm (scripts/refresh-compiler.sh)"; exit 1; }
# The lint rules and every budget count are the SEED's compiler: a seed built from other
# compiler/*.vl grades another tree's rules and reds on a tree CI passes.
prov="$("$VL" run scripts/seed-provenance.vl 2>&1 || true)"
case "$prov" in
  *DIFFER*) echo "$prov"; echo "stale seed: lint-self grades the seed's rules, not this tree's (scripts/refresh-compiler.sh)"; exit 1 ;;
esac

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# Build the repo-internal self-lint runner once for this run (all VL-repo-only rules
# live in scripts/self-lint-rules.vl, outside user-facing `vl check`).
"$VL" build scripts/self-lint.vl -o "$WORK/self-lint.wasm" >/dev/null

join_reports() { # <out> <report>...
  local out=$1 sep="" body
  shift
  {
    printf '['
    for f in "$@"; do
      body=$(sed -e '1s/^[[:space:]]*\[//' -e '$s/\][[:space:]]*$//' "$f")
      if [ -n "$body" ]; then printf '%s%s' "$sep" "$body"; sep=","; fi
    done
    printf ']\n'
  } > "$out"
}

# THE RATCHET EXEMPTIONS. The four comment codes (`comment-block-too-long`,
# `comment-measurement-uncited`, `comment-shouting`, `comment-history`),
# `arena-scan-outside-pass`, `kind-ladder-incomplete` / `kind-ladder-split`,
# `sentinel-index-unguarded` / `sentinel-index-strict-untested` and
# `literal-byte-write` are `warning`s this tree
# still violates in bulk, so they are held out of the `info` gate — but ONLY while their
# baselines still owe them. Each allow-list is READ FROM its own baseline, so it empties
# itself the day a trim, a banked scan, a named default or a bound test reaches zero;
# meanwhile the ratchet rows block any file going UP. (`comment-measurement-uncited`
# and `sentinel-index-strict-untested` are already at zero and so are already gated, which
# is the exemption's whole design working one code at a time.) `vl check` has no per-code
# gate, hence `--json` graded through one filter carrying every list.
#
# `std-comment-audience` is deliberately NOT on that list. It is the std half of the
# comment rules (std-api-review.md §4) and it landed at zero, so it has no baseline to
# exempt it from: a header over 10 lines, a doc comment over 4 lines on an export, or a
# line citing a row id / PR number / date / compiler vocabulary under `std/` fails this
# gate outright. The `std/` run below is where it fires.
#
# `prefer-interpolation` is an `info` suggestion held the same way, by
# `vl check --budget scripts/interp-budget-baseline.json`: std/'s and scripts/' standing
# `+` chains are baselined rather than rewritten, and a new one fails this script.
lint_graded() { # <target> <json path>
  local rc=0 rrc=0
  "$VL" check "$1" --severity info --json > "$2.lang" 2> "$2.err" || rc=$?
  cat "$2.err"
  if [ "$rc" -gt 1 ]; then cat "$2.lang"; return "$rc"; fi
  "$VL" run "$WORK/self-lint.wasm" -- "$1" > "$2.repo" 2> "$2.repo.err" || rrc=$?
  cat "$2.repo.err"
  if [ "$rrc" -gt 1 ]; then cat "$2.repo"; return "$rrc"; fi
  join_reports "$2" "$2.lang" "$2.repo"
  # shellcheck disable=SC2046  # the word split is the point: zero or more codes
  "$VL" run scripts/lint-filter.vl -- "$2" \
    $("$VL" check --budget scripts/comment-budget-baseline.json --exempt-codes) \
    $("$VL" check --budget scripts/interp-budget-baseline.json --exempt-codes) \
    $("$VL" check --budget scripts/scan-budget-baseline.json --exempt-codes) \
    $("$VL" check --budget scripts/ladder-budget-baseline.json --exempt-codes) \
    $("$VL" check --budget scripts/sentinel-budget-baseline.json --exempt-codes) \
    $("$VL" check --budget scripts/byte-budget-baseline.json --exempt-codes) \
    $("$VL" check --budget scripts/arena-write-budget-baseline.json --exempt-codes) \
    $("$VL" check --budget scripts/walk-limit-budget-baseline.json --exempt-codes) \
    $("$VL" check --budget scripts/unused-budget-baseline.json --exempt-codes)
}

# std/ goes first: it is near-instant AND its module load warms the seed's
# `.cwasm` sidecar, so the parallel workers below all deserialize instead of
# racing to Cranelift-compile (and write the same sidecar) at once. It is also the
# only run `std-comment-audience` can fire in — the rule is scoped by module path.
echo "== self-lint: std/ =="
# A run that only KEPT findings (rc 1) still wrote a whole report, so the ratchets below
# count it before the script fails; a higher rc means there is no report to count.
STD_RC=0
lint_graded std/ "$WORK/std.json" || STD_RC=$?
[ "$STD_RC" -le 1 ] || exit "$STD_RC"

# The compiler is a real module graph — lint it through its entry, so the
# checker resolves `import`/`export` across the modules exactly as a build does.
# Backgrounded across the fmt sweep: it shares no state with fmt (diagnostics
# buffer to a log, replayed below, so output stays unscrambled).
echo "== self-lint: the compiler module graph (concurrent with fmt) =="
lint_graded compiler/entry_tooling.vl "$WORK/graph.json" > "$WORK/graph.log" 2>&1 &
GRAPH_PID=$!

# scripts/ is linted for the interp ratchet only (its baseline's third target), with the
# baseline's own `exclude` globs; it is not graded at `info` like the two runs above.
# The globs are read from the line `--write-baseline` writes, so a new one reaches here.
SCRIPTS_EXCLUDES=()
while IFS= read -r g; do
  [ -n "$g" ] && SCRIPTS_EXCLUDES+=(--exclude "$g")
done < <(sed -n 's/^"exclude": \[\(.*\)\],\{0,1\}$/\1/p' scripts/interp-budget-baseline.json |
  tr ',' '\n' | sed 's/^ *"//; s/" *$//')
if [ "${#SCRIPTS_EXCLUDES[@]}" = 0 ]; then
  echo "self-lint: read no \`exclude\` globs from scripts/interp-budget-baseline.json"
  exit 1
fi
( rc=0
  "$VL" check scripts --severity info --json "${SCRIPTS_EXCLUDES[@]}" \
    > "$WORK/scripts.json" 2> "$WORK/scripts.err" || rc=$?
  [ "$rc" -le 1 ] || { cat "$WORK/scripts.err" "$WORK/scripts.json"; exit "$rc"; } ) &
SCRIPTS_PID=$!

# fmt gate: the source tree must be `vl fmt`-clean. `--check` exits non-zero on
# any drift, naming the offending file on stderr; xargs propagates any failure
# (exit 123) and set -e fails the run. tests/ is NOT passed in.
# The fmt result is CAPTURED rather than allowed to propagate, so `set -e` cannot exit
# before the lint log below is replayed. It used to: the log lives under `$WORK`, which the
# EXIT trap deletes, so any formatting drift silently discarded every lint finding the
# backgrounded graph check had already produced. The job then reported "fmt drift" alone
# and the prefer-const/unused findings surfaced only on the next run. Both gates still fail
# the script; only the order of reporting changed.
echo "== fmt-check: compiler/ std/ scripts/ tests/ bench/ (parallel per file) =="
FMT_RC=0
FMT_LOG="$WORK/fmt.log"
: > "$FMT_LOG"
# Each worker writes its own part (a chunk's lines can exceed what one append keeps whole).
export FMT_PARTS="$WORK/fmt.parts"
mkdir -p "$FMT_PARTS"
# One `vl fmt --check` per file, classified by EXIT CODE: 0 clean, 1 drift, 2 the file does
# not parse. rc 2 is out of scope, not a failure — `tests/cases/` holds deliberately-invalid
# fixtures (a missing brace, an unterminated string) that exist to be refused, and the count
# is printed so a file becoming unparseable by accident is still visible. Anything else is a
# formatter crash and fails outright. Each worker prints one short line, which is under
# PIPE_BUF and so lands whole under `-P`.
find compiler std scripts tests bench \
    -path scripts/silent-sweep/distilled -prune -o \
    -path scripts/capability-probes/matrix -prune -o \
    -name '*.vl' -print0 \
  | xargs -0 -n 200 -P "$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN)" bash -c '
      # One `vl fmt --check` per 200 files: it names each drifting file
      # (`<f>: not formatted`) and each unparseable one (`fmt: <f>: parse error …`).
      # A chunk with any other line, or another exit code, is redone one file at a
      # time, so the classification is always the per-file one.
      one() {
        rc=0
        "$VL" fmt --check "$1" >/dev/null 2>&1 || rc=$?
        case "$rc" in
          0) ;;
          1) printf "drift\t%s\n" "$1" ;;
          2) printf "unparsed\t%s\n" "$1" ;;
          *) printf "crash%s\t%s\n" "$rc" "$1" ;;
        esac
      }
      VL=$0
      rc=0
      out=$("$VL" fmt --check "$@" 2>&1) || rc=$?
      res=""
      ok=1
      case "$rc" in 0|1|2) ;; *) ok=0 ;; esac
      if [ "$ok" = 1 ] && [ -n "$out" ]; then
        while IFS= read -r l; do
          case "$l" in
            "fmt: "*": parse error"*) f=${l#fmt: }; res="$res$(printf "unparsed\t%s" "${f%%: parse error*}")
" ;;
            *": not formatted") res="$res$(printf "drift\t%s" "${l%: not formatted}")
" ;;
            *) ok=0 ;;
          esac
        done <<< "$out"
      fi
      part=$(mktemp "$FMT_PARTS/part.XXXXXX")
      if [ "$ok" = 1 ]; then printf "%s" "$res" > "$part"; else for f in "$@"; do one "$f"; done > "$part"; fi' "$VL"
cat "$FMT_PARTS"/part.* >> "$FMT_LOG" 2>/dev/null || true
FMT_DRIFT=$(grep -c '^drift' "$FMT_LOG" || true)
FMT_UNPARSED=$(grep -c '^unparsed' "$FMT_LOG" || true)
FMT_CRASH=$(grep -c '^crash' "$FMT_LOG" || true)
echo "fmt: $FMT_DRIFT drifting, $FMT_UNPARSED unparseable (out of scope), $FMT_CRASH crashed"
if [ "$FMT_DRIFT" != 0 ] || [ "$FMT_CRASH" != 0 ]; then
  grep -E '^(drift|crash)' "$FMT_LOG" | sort | sed 's/^/  /'
  echo "  run: vl fmt -w <path>   (or several paths)"
  FMT_RC=1
fi

echo "== self-lint: the compiler module graph (result) =="
GRAPH_RC=0
wait "$GRAPH_PID" || GRAPH_RC=$?
cat "$WORK/graph.log"
[ "$GRAPH_RC" -le 1 ] || exit "$GRAPH_RC"
# Coverage guard: the graph run must attribute findings to more than the entry. Under
# `--skip-imports` no import is linted and this run would pass on zero findings having
# linted nothing but entry.vl.
GRAPH_FILES=$(grep -o '"file": *"[^"]*"' "$WORK/graph.json" | sort -u | wc -l || true)
if [ "$GRAPH_FILES" -lt 2 ]; then
  echo "self-lint: the compiler graph run named $GRAPH_FILES file(s); expected the whole module graph — are relative imports still linted?"
  exit 1
fi
SCRIPTS_RC=0
wait "$SCRIPTS_PID" || SCRIPTS_RC=$?
[ "$SCRIPTS_RC" = 0 ] || exit "$SCRIPTS_RC"
# The ratchets count the findings these runs already produced (`--findings`, the same
# whole-graph reports), rather than each walking its targets again. The comment,
# kind-ladder, sentinel-index and literal-byte baselines target `compiler/entry_tooling.vl`, whose import closure
# is every compiler/*.vl; arena-scan's and unused-state's add `std`, interp's `std` and `scripts`
# (tests/vl-scripts/budget_targets.test.vl holds both facts). `--findings` takes one report, so the
# runs' arrays are joined; a position two reports share counts once.
join_reports "$WORK/scan.json" "$WORK/graph.json" "$WORK/std.json"
join_reports "$WORK/interp.json" "$WORK/graph.json" "$WORK/std.json" "$WORK/scripts.json"
# The report is a temp file gone at exit, and a lint report names no source lines, so the
# printed remedy is the baseline's own walk (same population, same counts).
budget_over() { # <budget> <report>
  local out rc=0
  out=$("$VL" check --budget "scripts/$1-budget-baseline.json" --findings "$2" 2>&1) || rc=$?
  printf '%s\n' "${out//" --findings $2"/}"
  return "$rc"
}
BUDGET_RC=0
for budget in comment ladder sentinel byte arena-write walk-limit; do
  budget_over "$budget" "$WORK/graph.json" || { rc=$?; [ "$BUDGET_RC" != 0 ] || BUDGET_RC=$rc; }
done
budget_over scan "$WORK/scan.json" || { rc=$?; [ "$BUDGET_RC" != 0 ] || BUDGET_RC=$rc; }
budget_over unused "$WORK/scan.json" || { rc=$?; [ "$BUDGET_RC" != 0 ] || BUDGET_RC=$rc; }
budget_over interp "$WORK/interp.json" || { rc=$?; [ "$BUDGET_RC" != 0 ] || BUDGET_RC=$rc; }
for rc in "$STD_RC" "$GRAPH_RC" "$BUDGET_RC" "$FMT_RC"; do
  [ "$rc" = 0 ] || exit "$rc"
done

echo "self-lint + fmt-check clean ✅"
