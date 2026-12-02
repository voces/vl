#!/usr/bin/env bash
# Exit 0 when the change touches the FNREP surface, so the shadow compiler must be built and its
# rows graded (D18226); exit 1 when it does not. The change is the diff from the merge-base with
# $FNREP_SURFACE_BASE (default origin/master) plus the working tree. FNREP_SHADOW=1 forces 0.
#
#   bash scripts/fnrep-shadow-surface.sh && echo touched
cd "$(dirname "$0")/.."
[ "${FNREP_SHADOW:-0}" = 1 ] && exit 0
# The FNREP files, the shadow's own, and the frozen function-storage files (recFreshConvert* is in
# ir_build.vl), per CLAUDE.md's function-storage freeze.
SURFACE='^(compiler/ir_fnrep[^/]*\.vl|compiler/fnrep_shadow\.vl|compiler/inst_shadow\.vl|compiler/entry_shadow\.vl|compiler/check_fn_tag\.vl|compiler/emit_elab\.vl|compiler/emit_mono\.vl|compiler/ir_build\.vl|scripts/fnrep-shadow[^/]*)$'
base=$(git merge-base HEAD "${FNREP_SURFACE_BASE:-origin/master}" 2>/dev/null) || {
  echo "fnrep-shadow-surface: no merge-base with ${FNREP_SURFACE_BASE:-origin/master}; treating the surface as touched" >&2
  exit 0
}
{ git diff --name-only "$base"; git ls-files --others --exclude-standard; } | grep -Eq "$SURFACE"
