#!/usr/bin/env bash
# Exit 0 when the change touches FAMILY's surface, so the tooling compiler (compiler/entry_tooling.vl)
# must be built and that family's rows graded; exit 1 when it does not. The change is the diff from
# the merge-base with $TOOLING_SURFACE_BASE (default origin/master; $FNREP_SURFACE_BASE is read too)
# plus the working tree. TOOLING_ALL=1 forces 0 for every family, FNREP_SHADOW=1 for `fnrep`.
#
#   bash scripts/tooling-surface.sh fnrep && echo touched
#   bash scripts/tooling-surface.sh parse-image && echo touched
#   bash scripts/tooling-surface.sh --families      # every family, one a line
#   bash scripts/tooling-surface.sh --suite <family> # the deno suite that grades it, if any
cd "$(dirname "$0")/.."
FAMILIES="fnrep parse-image inst-census"
case "${1:-}" in
  --families) printf '%s\n' $FAMILIES; exit 0 ;;
  --suite)
    case "${2:-}" in
      parse-image) echo tests/vl_parse_image_stable_test.ts ;;
      inst-census) echo tests/vl_inst_ty_census_frame_test.ts ;;
    esac
    exit 0 ;;
esac
family="${1:-}"
# Every family's surface holds the tooling entry and this script.
common='compiler/entry_tooling\.vl|scripts/tooling-surface\.sh'
case "$family" in
  # The FNREP files, the shadow's own, and the frozen function-storage files (recFreshConvert* is in
  # ir_build.vl), per CLAUDE.md's function-storage freeze (D18226).
  fnrep)
    [ "${FNREP_SHADOW:-0}" = 1 ] && exit 0
    files='compiler/ir_fnrep[^/]*\.vl|compiler/fnrep_shadow\.vl|compiler/inst_shadow\.vl|compiler/check_fn_tag\.vl|compiler/emit_elab\.vl|compiler/emit_mono\.vl|compiler/ir_build\.vl|scripts/fnrep-shadow[^/]*' ;;
  # The parse: what writes the arenas a parse image prints, the driver's parse loop, and the image.
  parse-image)
    files='compiler/(lexer|parser|ast|parse_bank|parse_image|parse_image_hook|driver)\.vl|compiler/parse_[^/]*\.vl|tests/vl_parse_image_stable_test\.ts' ;;
  # INST's substitution census reads the elaboration's record and mono's clone of each instance.
  inst-census)
    files='compiler/inst_[^/]*\.vl|compiler/check_inst_keys\.vl|compiler/emit_inst_key\.vl|compiler/emit_elab\.vl|compiler/emit_mono\.vl|tests/vl_inst_ty_census_frame_test\.ts' ;;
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
