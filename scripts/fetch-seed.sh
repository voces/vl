#!/usr/bin/env bash
# Obtain a `build/vl-compiler.wasm` seed by downloading the rolling `seed-latest`
# release asset (a seed published by the previous master push; see
# docs/genesis-design.md). The fetched seed need only be new enough to compile
# current compiler/*.vl — refresh-compiler.sh self-compiles current source with it
# and native-fixpoint.sh re-proves it — so a one-push-stale `seed-latest` is fine.
# Kind: seed
#
# The published release IS the seed's source of truth: there is no TypeScript
# genesis path. `seed-v0` (the immutable tagged release) anchors the auditable
# lineage; every later seed self-compiles from the one before, gated by the
# fixpoint. (The TS stage-0 bootstrap was retired — the project does not maintain
# a second compiler.)
set -euo pipefail
cd "$(dirname "$0")/.."

REPO="${VL_SEED_REPO:-voces/vl}"
TAG="${VL_SEED_TAG:-seed-latest}"
# `$VL_SEED_ASSET` names another asset of the release: the release workflow fetches
# `vl-compiler.native.wasm`, the native form its binary embeds, into the `$SEED` it names.
ASSET="${VL_SEED_ASSET:-vl-compiler.wasm}"
OUT="${SEED:-build/vl-compiler.wasm}"

mkdir -p "$(dirname "$OUT")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# `$VL_SEED_BASE` (a URL prefix, `file://` included) replaces the release download, for
# a mirror and for tests/vl-scripts/fetch_seed.test.vl. The checksum rules below apply to it too.
fetch() {
  if [ -n "${VL_SEED_BASE:-}" ]; then
    curl -fsSL "$VL_SEED_BASE/$1" -o "$WORK/$1"
    return
  fi
  # Prefer gh (honors auth / private repos / rate limits), but FALL BACK to curl
  # when gh is absent OR fails — an unauthenticated gh on PATH errors out, and the
  # release asset is public, so the curl path still succeeds.
  if command -v gh >/dev/null 2>&1 && \
     gh release download "$TAG" --repo "$REPO" --pattern "$1" --dir "$WORK" --clobber 2>/dev/null; then
    return 0
  fi
  curl -fsSL "https://github.com/$REPO/releases/download/$TAG/$1" -o "$WORK/$1"
}

# Integrity fails closed: the seed is installed only when its SHA-256 equals the
# published `.sha256` sidecar's, and, for `seed-v0`, also the hash committed in
# scripts/seed-v0.sha256. A rolling release's sidecar sits beside the bytes it vouches
# for, so it catches a corrupt download, not a replaced release; the pinned hash does.
sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}
# The first field of a `sha256sum` line, lower-cased; empty unless it is 64 hex digits.
hash_field() {
  tr 'A-F' 'a-f' < "$1" | awk 'NR == 1 && $1 ~ /^[0-9a-f]{64}$/ { print $1 }'
}
# A seed already present is checked, not trusted. One `refresh-compiler.sh` built carries a
# `.src` provenance sidecar and is left alone: it is newer than any release. Any other is kept
# only when its SHA-256 is the expected one (the pinned hash for `seed-v0`, else the release's
# `.sha256`), and refetched otherwise. When the expected hash cannot be read, it fails rather
# than run a seed nothing vouches for, unless `$VL_SEED_OFFLINE=1` accepts the present one.
HAVE=""
if [ -s "$OUT" ]; then
  HAVE="$(sha256_of "$OUT")"
  if [ -e "$OUT.src" ]; then
    echo "seed is a local build: $OUT (sha256 $HAVE, provenance $OUT.src); not refetched"
    exit 0
  fi
  if [ "$TAG" = "seed-v0" ]; then
    EXPECT="$(hash_field scripts/seed-v0.sha256)"
  elif fetch "$ASSET.sha256"; then
    EXPECT="$(hash_field "$WORK/$ASSET.sha256")"
  else
    EXPECT=""
  fi
  if [ -z "$EXPECT" ]; then
    if [ "${VL_SEED_OFFLINE:-}" = "1" ]; then
      echo "WARNING: cannot read the expected hash of '$TAG'; using $OUT (sha256 $HAVE) as is (VL_SEED_OFFLINE=1)" >&2
      exit 0
    fi
    echo "ERROR: $OUT is present (sha256 $HAVE), but the expected hash of '$TAG' cannot be read," >&2
    echo "  so it may be stale. Restore network access, or set VL_SEED_OFFLINE=1 to use it as is." >&2
    exit 1
  fi
  if [ "$HAVE" = "$EXPECT" ]; then
    echo "seed up to date: $OUT (sha256 $HAVE, '$TAG')"
    exit 0
  fi
  echo "refetching: $OUT has sha256 $HAVE, but '$TAG' is $EXPECT"
fi

echo "== fetch $ASSET from $REPO release '$TAG' =="
if ! fetch "$ASSET"; then
  echo "ERROR: ${HAVE:+a stale seed (sha256 $HAVE) and }no current seed in $OUT; could not fetch '$TAG/$ASSET' from $REPO." >&2
  echo "  Ensure network access to github.com (or 'gh auth login'); the seed is" >&2
  echo "  republished on every master push, so '$TAG' tracks current master." >&2
  exit 1
fi

GOT="$(sha256_of "$WORK/$ASSET")"
if ! fetch "$ASSET.sha256"; then
  echo "ERROR: release '$TAG' publishes no $ASSET.sha256; refusing to install an unverified seed." >&2
  exit 1
fi
WANT="$(hash_field "$WORK/$ASSET.sha256")"
if [ -z "$WANT" ]; then
  echo "ERROR: $ASSET.sha256 from '$TAG' holds no SHA-256; refusing to install." >&2
  exit 1
fi
if [ "$GOT" != "$WANT" ]; then
  echo "ERROR: checksum mismatch on $ASSET from '$TAG' (got $GOT, published $WANT); refusing to install." >&2
  exit 1
fi
if [ "$TAG" = "seed-v0" ]; then
  PINNED="$(hash_field scripts/seed-v0.sha256)"
  if [ -z "$PINNED" ] || [ "$GOT" != "$PINNED" ]; then
    echo "ERROR: seed-v0's $ASSET is $GOT, but scripts/seed-v0.sha256 pins ${PINNED:-nothing}; refusing to install." >&2
    exit 1
  fi
fi

# A sibling temp renamed over the path, so a reader of a seed being replaced sees one whole file.
cp "$WORK/$ASSET" "$OUT.fetch-tmp" && mv "$OUT.fetch-tmp" "$OUT"
echo "fetched $OUT ($(wc -c < "$OUT") bytes, sha256 $GOT) from $REPO '$TAG'"
