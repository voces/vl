#!/bin/bash
# Puts the toolchain that the Nightly's `seed` job packed, `side.tar.zst` in this folder, where a checkout has it: the Rust
# host, the compiler's seed, the native `vl` for Linux on 64-bit ARM and for macOS, and the seed's compiled forms where `$VL_SEED_CACHE_DIR` is set.
# Kind: ci
# Siblings: scripts/ci-proven-seed.sh names the seed that ci.yml may reuse; this takes the one that
# .github/workflows/nightly.yml packed, whose other jobs start with it.
set -eu
mkdir -p side scripts/vl-host/target/release build
zstd -dc side.tar.zst | tar -xf - -C side --strip-components=1
cp side/vl scripts/vl-host/target/release/
cp side/vl-compiler.wasm side/vl-native-* build/
if [ -n "${VL_SEED_CACHE_DIR:-}" ]; then
  mkdir -p "$VL_SEED_CACHE_DIR"
  cp side/seed-*.cwasm "$VL_SEED_CACHE_DIR"/ 2>/dev/null || true
fi
