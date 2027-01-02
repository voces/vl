#!/usr/bin/env bash
# Builds the `vl` without a Rust host that people download for Linux, `dist/vl-<target>`, from this tree. One that
# scripts/build-binary.sh left there before becomes `dist/vl-<target>-rust`.
# `$VL_EMBED_SEED` names the compiler that builds it, as for build-binary.sh.
# Kind: seed
# Siblings: scripts/build-binary.sh builds the Rust host for every target; scripts/build-native.vl builds the native `vl` for
# work on this tree, which this strips and gives its commit
#
#   scripts/native-binary.sh x86_64-unknown-linux-gnu|aarch64-unknown-linux-gnu
set -euo pipefail
cd "$(dirname "$0")/.."
target="${1:-}"
case "$target" in
  x86_64-unknown-linux-gnu) made=build/vl-native flag=--fresh tool=strip ;;
  aarch64-unknown-linux-gnu) made=build/vl-native-arm64 flag=--arm64 tool=aarch64-linux-gnu-strip ;;
  *) echo "usage: scripts/native-binary.sh x86_64-unknown-linux-gnu|aarch64-unknown-linux-gnu" >&2; exit 2 ;;
esac
command -v "$tool" > /dev/null || { sudo apt-get update -q && sudo apt-get install -y -q --no-install-recommends binutils-aarch64-linux-gnu; } >&2
bash scripts/fetch-host.sh
version=tools/vl/version.vl
cp "$version" build/version.before
trap 'mv build/version.before "$version"' EXIT
sed -i "s/^export const COMMIT = .*/export const COMMIT = \"$(git rev-parse --short=12 HEAD)\"/" "$version"
export VL_COMPILER_WASM="${VL_EMBED_SEED:-build/vl-compiler.wasm}"
scripts/vl-host/target/release/vl run --compiler "$VL_COMPILER_WASM" scripts/build-native.vl -- --fresh "$flag"
mkdir -p dist
[ ! -f "dist/vl-$target" ] || mv "dist/vl-$target" "dist/vl-$target-rust"
"$tool" -o "dist/vl-$target" "$made"
if [ "$(uname -m)" = "${target%%-*}" ]; then
  out="$(cd "$(mktemp -d)" && echo 'print(6 * 7)' | env -i "$OLDPWD/dist/vl-$target" run)"
  [ "$out" = 42 ] || { echo "native-binary: it printed: $out" >&2; exit 1; }
fi
