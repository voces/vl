#!/bin/bash
# The native `vl` of this tree (`scripts/build-native.vl`; `$VL_NATIVE` names another) for a command line that is written for
# the Rust host: a `--compiler` that names this tree's seed, or `$VL_COMPILER_WASM`, is left out, since the native `vl` is
# the compiler itself.
# It starts nothing else, since a test may leave it no `$PATH`.
# Kind: harness
# Siblings: scripts/vl-test.sh runs the test files with it; this only starts the program that scripts/build-native.vl makes.
#
#   VL=$PWD/scripts/native-vl.sh scripts/gate.sh --row "bench fuel"
ROOT="$(cd "${0%/*}/.." && pwd)"
export VL_NATIVE="${VL_NATIVE:-$ROOT/build/vl-native}"
args=()
while [ $# -gt 0 ] && [ "$1" != -- ]; do
  if [ "$1" = --compiler ] && { [ "${2:-}" -ef "$ROOT/build/vl-compiler.wasm" ] || [ "${2:-}" -ef "${VL_COMPILER_WASM:-}" ]; }; then
    shift 2
  else
    args+=("$1")
    shift
  fi
done
# It carries the `std` of this tree, and says so where `$VL_STD` names one, which a test that reads stderr doesn't expect.
# A planted fault is put in by a script that is found beside `std`.
[ -n "${VL_NATIVE_STD:-}" ] && [ "${VL_STD:-}" = "$VL_NATIVE_STD" ] && [ -z "${VL_FAULT_INJECT:-}" ] && unset VL_STD
exec "$VL_NATIVE" "${args[@]}" "$@"
