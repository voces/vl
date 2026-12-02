#!/usr/bin/env bash
# Exit 0 when the change touches FAMILY's surface, so the tooling compiler (compiler/entry_tooling.vl)
# must be built and that family's rows graded; exit 1 when it does not. The change is the diff from
# the merge-base with $TOOLING_SURFACE_BASE (default origin/master; $FNREP_SURFACE_BASE is read too)
# plus the working tree. TOOLING_ALL=1 forces 0 for every family, FNREP_SHADOW=1 for `fnrep`.
#
#   bash scripts/tooling-surface.sh fnrep && echo touched
#   bash scripts/tooling-surface.sh parse-image && echo touched
cd "$(dirname "$0")/.."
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
  *)
    echo "tooling-surface: unknown family '$family' (want fnrep or parse-image)" >&2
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
