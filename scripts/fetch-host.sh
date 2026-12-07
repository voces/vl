#!/usr/bin/env bash
# Install the native host `scripts/vl-host/target/release/vl`: the prebuilt one publish-seed put on
# `seed-latest` when it was built from these exact host sources, else a local `cargo build`.
# Kind: seed
# Siblings: scripts/fetch-seed.sh fetches the compiler seed (wasm) from the same release; this one fetches
# the native host binary, whose freshness is a source hash, not a fixpoint.
#
#     scripts/fetch-host.sh            install (download when the source hash matches, else build)
#     scripts/fetch-host.sh --hash     print the host source hash publish-seed publishes
#     scripts/fetch-host.sh --build    always build
#
# The source hash covers every file build.rs reads into the host: scripts/vl-host/{Cargo.toml,
# Cargo.lock,build.rs}, scripts/vl-host/src/**, compiler/check_intrinsics.vl, js/loader/loader.js (the
# shim's loader, embedded). A host already in place
# whose stamp (`vl.src-sha256` beside it) names this hash is left alone. The download fails closed:
# the binary is installed only when its SHA-256 is the manifest's and `vl --version` runs.
# Repo/tag knobs mirror fetch-seed.sh (VL_SEED_REPO, VL_SEED_TAG, VL_SEED_BASE).
set -euo pipefail
cd "$(dirname "$0")/.."

REPO="${VL_SEED_REPO:-voces/vl}"
TAG="${VL_SEED_TAG:-seed-latest}"
BIN_ASSET="vl-host-linux-x86_64"
MANIFEST_ASSET="vl-host-manifest.txt"
OUT=scripts/vl-host/target/release/vl
STAMP="$OUT.src-sha256"

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

# Each input's path and content hash, sorted by path, hashed once more.
src_hash() {
  local f
  {
    for f in scripts/vl-host/Cargo.toml scripts/vl-host/Cargo.lock scripts/vl-host/build.rs compiler/check_intrinsics.vl js/loader/loader.js \
      $(find scripts/vl-host/src -type f | LC_ALL=C sort); do
      printf '%s %s\n' "$f" "$(sha256_of "$f")"
    done
  } | LC_ALL=C sort | { if command -v sha256sum >/dev/null 2>&1; then sha256sum; else shasum -a 256; fi; } | cut -d' ' -f1
}

build() {
  echo "fetch-host: building the host (cargo build --release)" >&2
  (cd scripts/vl-host && cargo build --release -j "${JOBS:-4}")
  echo "$1" > "$STAMP"
}

case "${1:-}" in
  --hash) src_hash; exit 0 ;;
  --build) build "$(src_hash)"; exit 0 ;;
  "") ;;
  *) echo "usage: scripts/fetch-host.sh [--hash | --build]" >&2; exit 2 ;;
esac

want=$(src_hash)
if [ -x "$OUT" ] && [ "$(cat "$STAMP" 2>/dev/null || true)" = "$want" ]; then
  echo "fetch-host: $OUT is already built from these sources (${want:0:12})"
  exit 0
fi

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
fetch() {
  if [ -n "${VL_SEED_BASE:-}" ]; then
    curl -fsSL "$VL_SEED_BASE/$1" -o "$WORK/$1"
    return
  fi
  if command -v gh >/dev/null 2>&1 && \
     gh release download "$TAG" --repo "$REPO" --pattern "$1" --dir "$WORK" --clobber 2>/dev/null; then
    return 0
  fi
  curl -fsSL "https://github.com/$REPO/releases/download/$TAG/$1" -o "$WORK/$1"
}

if [ "$(uname -s)-$(uname -m)" != Linux-x86_64 ]; then
  echo "fetch-host: no prebuilt host for $(uname -s)-$(uname -m)" >&2
  build "$want"
  exit 0
fi
if ! fetch "$MANIFEST_ASSET" 2>/dev/null; then
  echo "fetch-host: no $MANIFEST_ASSET on $TAG" >&2
  build "$want"
  exit 0
fi
have=$(awk '$1 == "src-sha256:" { print $2 }' "$WORK/$MANIFEST_ASSET")
bin_sha=$(awk '$1 == "bin-sha256:" { print $2 }' "$WORK/$MANIFEST_ASSET")
if [ "$have" != "$want" ]; then
  echo "fetch-host: the published host is from other sources (${have:0:12}, want ${want:0:12})" >&2
  build "$want"
  exit 0
fi
if ! fetch "$BIN_ASSET" || [ "$(sha256_of "$WORK/$BIN_ASSET")" != "$bin_sha" ]; then
  echo "fetch-host: the published host failed its download or its checksum" >&2
  build "$want"
  exit 0
fi
chmod +x "$WORK/$BIN_ASSET"
if ! "$WORK/$BIN_ASSET" --version >/dev/null 2>&1; then
  echo "fetch-host: the published host does not run here" >&2
  build "$want"
  exit 0
fi
mkdir -p "$(dirname "$OUT")"
mv -f "$WORK/$BIN_ASSET" "$OUT"
echo "$want" > "$STAMP"
echo "fetch-host: installed the published host (${want:0:12}, $(awk '$1 == "commit:" { print $2 }' "$WORK/$MANIFEST_ASSET"))"
