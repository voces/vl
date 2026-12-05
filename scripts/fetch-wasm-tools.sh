#!/usr/bin/env bash
# Print the path of a `wasm-tools` binary at the version ci.yml pins, downloading the release
# once into a cache; exit 1 when it cannot (offline, an unpinned platform, a checksum or version
# mismatch). scripts/vl-test.sh falls back to it when `$VL_WASM_TOOLS` is unset and no
# `wasm-tools` is on PATH; CI installs the same release with its cached steps.
# Kind: ci
#
#   scripts/fetch-wasm-tools.sh          # the binary, fetched if needed
#   VL_WASM_TOOLS_CACHE=<dir>            # where versions are kept (default ~/.cache/vl)
set -u
V=1.258.0
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) P=x86_64-linux SUM=b52d14eb74a4852cc249369bd4480c2b2fdd876145f41db51ff52269ded240ce ;;
  Linux-aarch64) P=aarch64-linux SUM=86714f59d76218c22a1aa7e14bdc19e22facaec5c4a12a1f0be2f1594ce1ad26 ;;
  Darwin-arm64) P=aarch64-macos SUM=64370d279234669fca407383fae96ce518c6628e0a4ab186dba590f8678c3646 ;;
  *) echo "fetch-wasm-tools: no pinned build for $(uname -s)-$(uname -m)" >&2; exit 1 ;;
esac
D="${VL_WASM_TOOLS_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/vl}/wasm-tools-$V-$P"
if [ ! -x "$D/wasm-tools" ]; then
  T=$(mktemp -d) || exit 1
  trap 'rm -rf "$T"' EXIT
  url="https://github.com/bytecodealliance/wasm-tools/releases/download/v$V/wasm-tools-$V-$P.tar.gz"
  curl -fsSL --retry 2 -o "$T/w.tgz" "$url" || { echo "fetch-wasm-tools: download failed: $url" >&2; exit 1; }
  got=$( (sha256sum "$T/w.tgz" 2>/dev/null || shasum -a 256 "$T/w.tgz") | cut -c1-64)
  [ "$got" = "$SUM" ] || { echo "fetch-wasm-tools: checksum mismatch for $url" >&2; exit 1; }
  tar xzf "$T/w.tgz" -C "$T" || exit 1
  mkdir -p "$D.tmp" && cp "$T/wasm-tools-$V-$P/wasm-tools" "$D.tmp/" || exit 1
  rm -rf "$D" && mv "$D.tmp" "$D" || exit 1
fi
"$D/wasm-tools" --version 2>/dev/null | grep -q "^wasm-tools $V " || {
  echo "fetch-wasm-tools: $D/wasm-tools does not run as version $V" >&2; exit 1; }
echo "$D/wasm-tools"
