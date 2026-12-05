# The plain fixpoint of a working seed, for every tool that measures the seed's own bytes, size or
# fuel (sourced: `. scripts/lib/fixpoint-seed.sh; FIX=$(fixpoint_seed build/vl-compiler.wasm)`).
# Kind: lib
#
# `refresh-compiler.sh --optimized` leaves the working seed as the published form (binaryen `-O`,
# no inlining) and the plain fixpoint beside it, with a marker `<working>.optimized` holding the
# fixpoint's file name and sha256. Both forms emit the same bytes, so compiling with either is the
# same; only a tool that measures the seed itself must read the fixpoint. A working seed with no
# marker is the plain fixpoint. A marker whose fixpoint is missing or whose hash differs is a loud
# error, never a silent fall back to the working seed (DECISIONS.md, "The published seed is
# binaryen `-O` without inlining").
fixpoint_seed() {
  local work="$1" mark="$1.optimized" name sum fix got
  if [ ! -f "$mark" ]; then
    printf '%s\n' "$work"
    return 0
  fi
  read -r name sum < "$mark" || true
  fix="$(dirname "$work")/$name"
  if [ -z "$name" ] || [ ! -s "$fix" ]; then
    echo "fixpoint-seed: $mark names '$name', which is missing; re-run scripts/refresh-compiler.sh" >&2
    return 1
  fi
  got="$(sha256sum "$fix" | cut -d' ' -f1)"
  if [ "$got" != "$sum" ]; then
    echo "fixpoint-seed: $fix does not match the hash $mark records; re-run scripts/refresh-compiler.sh" >&2
    return 1
  fi
  printf '%s\n' "$fix"
}
