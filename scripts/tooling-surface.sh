#!/usr/bin/env bash
# Exit 0 when the change touches FAMILY's surface, so the tooling compiler (compiler/entry_tooling.vl)
# must be built and that family's rows graded; exit 1 when it does not. The change is the diff from
# the merge-base with $TOOLING_SURFACE_BASE (default origin/master; $FNREP_SURFACE_BASE is read too)
# plus the working tree. TOOLING_ALL=1 forces 0 for every family, FNREP_SHADOW=1 for `fnrep`.
# Kind: ci
#
#   bash scripts/tooling-surface.sh fnrep && echo touched
#   bash scripts/tooling-surface.sh parse-image && echo touched
#   bash scripts/tooling-surface.sh --families      # every family, one a line
#   bash scripts/tooling-surface.sh --suite <family> # the suite that grades it, if any
#   bash scripts/tooling-surface.sh --run <family>   # run that suite on its runner
cd "$(dirname "$0")/.."
FAMILIES="fnrep parse-image inst-census"
case "${1:-}" in
  --families) printf '%s\n' $FAMILIES; exit 0 ;;
  --suite)
    case "${2:-}" in
      parse-image) echo tests/node/parse_image_stable.ts ;;
      inst-census) echo tests/vl/inst_ty_census_frame.test.vl ;;
    esac
    exit 0 ;;
  --run)
    suite=$(bash "$0" --suite "${2:-}")
    [ -n "$suite" ] || { echo "tooling-surface: no suite for '${2:-}'" >&2; exit 2; }
    case "$suite" in
      tests/node/*) exec node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test "$suite" ;;
      # A `vl test` file runs alone through the suite's runner; it needs no wasm-tools.
      *.test.vl) VL_WASM_TOOLS="" exec bash scripts/vl-test.sh scripts/vl-host/target/release/vl build/vl-compiler.wasm "$suite" ;;
      *) echo "tooling-surface: no runner for $suite (want tests/node/*.ts or *.test.vl)" >&2; exit 2 ;;
    esac ;;
esac
family="${1:-}"
# Every family's surface holds the tooling entry and this script.
common='compiler/entry_tooling\.vl|scripts/tooling-surface\.sh'
case "$family" in
  # The FNREP files, the shadow's own and the libraries it imports, its vl-heavy tests and their
  # runner, and the frozen function-storage files (recFreshConvert* is in ir_build.vl), per
  # CLAUDE.md's function-storage freeze (D18226).
  fnrep)
    [ "${FNREP_SHADOW:-0}" = 1 ] && exit 0
    files='compiler/ir_fnrep[^/]*\.vl|compiler/fnrep_[^/]*\.vl|compiler/inst_shadow\.vl|compiler/check_fn_tag(_[^/]*)?\.vl|compiler/place_class\.vl|compiler/emit_sections\.vl|compiler/emit_elab\.vl|compiler/emit_mono\.vl|compiler/ir_build\.vl|scripts/fnrep-shadow[^/]*|scripts/fnrep-holds-check\.vl|scripts/fnrep-shadow/.*|scripts/lib/(common|corpus)\.vl|scripts/vl-test\.sh|tests/vl-heavy/.*|tests/vl/support/harness\.vl'
    # The nested-slot assertions also depend on the storage in these programs.
    files="$files"'|tests/cases/closures/(list-literal-of-a-parameter-function-set-into-a-map-beside-a-two-member-list-runs|list-of-maps-joined-in-record-param-write-read-through-loop-variable)\.vl' ;;
  # The parse: what writes the arenas a parse image prints, the driver's parse loop, and the image.
  parse-image)
    files='compiler/(lexer|parser|ast|parse_bank|parse_image|parse_image_hook|driver)\.vl|compiler/parse_[^/]*\.vl|tests/node/parse_image_stable\.ts' ;;
  # INST's substitution census reads the elaboration's record and mono's clone of each instance.
  inst-census)
    files='compiler/inst_[^/]*\.vl|compiler/check_inst_keys\.vl|compiler/emit_inst_key\.vl|compiler/emit_elab\.vl|compiler/emit_mono\.vl|tests/vl/inst_ty_census_frame\.test\.vl' ;;
  *)
    echo "tooling-surface: unknown family '$family' (want one of: $FAMILIES)" >&2
    exit 2 ;;
esac
[ "${TOOLING_ALL:-0}" = 1 ] && exit 0
SURFACE="^($common|$files)\$"
ref="${TOOLING_SURFACE_BASE:-${FNREP_SURFACE_BASE:-origin/master}}"
base=$(git merge-base HEAD "$ref" 2>/dev/null) || {
  echo "tooling-surface: no merge-base with $ref; treating the $family surface as touched" >&2
  exit 0
}
{ git diff --name-only "$base"; git ls-files --others --exclude-standard; } | grep -Eq "$SURFACE"
