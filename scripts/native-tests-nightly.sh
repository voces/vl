#!/bin/bash
# Runs the native `vl`'s tests on a GitHub machine for which the Nightly's `seed` job built one: Linux on 64-bit ARM, or a Mac
# with Apple silicon. `side.tar.zst` of that job is in this folder.
# Kind: ci
# Siblings: scripts/vl-test.sh runs the tests, here as anywhere; this gives a fresh machine the tools that they call.
set -eu
run() { bash scripts/vl-test.sh "$PWD/scripts/native-vl.sh" build/vl-compiler.wasm "$@" < /dev/null; }

if [ "$(uname)" = Linux ]; then
  sudo apt-get update -q && sudo apt-get install -y -q --no-install-recommends time binutils-multiarch
  scripts/unpack-side.sh && mv build/vl-native-arm64 build/vl-native
  # shellcheck disable=SC2046
  run tests/vl-opt tests/vl-scripts tests/vl-seed/native_target.test.vl \
    $(find tests/vl -name '*.test.vl' ! -path tests/vl/core/storage.test.vl ! -path 'tests/vl/ir_unit*' ! -path tests/vl/native/elf.test.vl | sort)
  exit
fi

brew install -q coreutils findutils bash gawk util-linux binutils gnu-time binaryen wasm-tools zstd > brew.log 2>&1 || tail -20 brew.log
at=$(brew --prefix)
PATH=$at/opt/util-linux/bin:$at/opt/binutils/bin:$at/bin:$PATH
for t in coreutils findutils gawk; do PATH=$at/opt/$t/libexec/gnubin:$PATH; done
export PATH
export VL_GNU_TIME=gtime VL_BINARYEN=$at/bin VL_WASM_TOOLS=$at/bin/wasm-tools TMPDIR=/private/tmp/t
mkdir -p "$TMPDIR"
scripts/unpack-side.sh && mv build/vl-native-macos build/vl-native
# The files of `core` compile one after another, since two of them together need more memory than such a Mac has.
failed=0
# shellcheck disable=SC2046
VL_JOBS=1 run $(find tests/vl/core -name '*.test.vl' | sort) || failed=1
# shellcheck disable=SC2046
run tests/vl-seed/native_target.test.vl $(find tests/vl -name '*.test.vl' ! -path 'tests/vl/core/*' | sort) || failed=1
exit $failed
