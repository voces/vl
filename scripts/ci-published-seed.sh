#!/usr/bin/env bash
# Hand a green master CI run's proven seed to publish-seed.yml, so the publish does not rebuild,
# re-optimize and re-grade bytes that CI already proved and graded on the same commit.
# Kind: ci
#
#   scripts/ci-published-seed.sh pack                    (ci.yml `seed`, master push, after the ladder)
#   scripts/ci-published-seed.sh fetch <run id> <name>   (publish-seed.yml, the run that triggered it)
#   scripts/ci-published-seed.sh install <bundle>        (fetch's second half; the test drives it)
#
# `pack` writes build/published-seed.tar: the plain fixpoint (`fixpoint.wasm`), the working
# seed `refresh-compiler.sh --optimized` derived from it (`published.wasm`, the release asset's
# form), and a sha256 manifest of the two. `install` checks the manifest, then puts the fixpoint at
# build/vl-compiler.wasm and the published form at $PUBLISH_DIR/vl-compiler.wasm. Every refusal
# leaves both untouched, prints why, writes `reused=false` and exits 0: the caller then runs its
# full path. Scope: ci-proven-seed.sh carries a PULL REQUEST's seed to a master ladder as a start;
# this carries a MASTER run's seed to its own publish as the artifact, so its provenance is exact.
# It reads and writes build/ under the cwd (the checkout root in CI).
set -euo pipefail
. "$(dirname "$0")/lib/fixpoint-seed.sh"

MANIFEST=published-seed.sha256
BUNDLE=published-seed.tar
FILES="fixpoint.wasm
published.wasm"

TMPS=()
trap 'for t in "${TMPS[@]+"${TMPS[@]}"}"; do rm -rf -- "$t"; done' EXIT
# Sets the variable it names to a new temp dir that the EXIT trap removes.
tmpdir() { local d; d=$(mktemp -d); TMPS+=("$d"); printf -v "$1" '%s' "$d"; }

out() { [ -n "${GITHUB_OUTPUT:-}" ] && echo "$1" >> "$GITHUB_OUTPUT"; echo "$1"; }
refuse() { echo "ci-published-seed: not reused: $1"; out "reused=false"; exit 0; }

pack() {
  [ -f build/vl-compiler.wasm.optimized ] || { echo "pack: build/vl-compiler.wasm is not an --optimized working seed" >&2; exit 1; }
  local fix
  fix=$(fixpoint_seed build/vl-compiler.wasm)
  tmpdir STAGE
  cp "$fix" "$STAGE/fixpoint.wasm"
  cp build/vl-compiler.wasm "$STAGE/published.wasm"
  (cd "$STAGE" && sha256sum fixpoint.wasm published.wasm > "$MANIFEST" && cat "$MANIFEST" \
    && tar -cf "$BUNDLE" "$MANIFEST" fixpoint.wasm published.wasm)
  mv "$STAGE/$BUNDLE" build/
  echo "packed build/$BUNDLE ($(wc -c < "build/$BUNDLE") bytes)"
}

install() { # <bundle>
  local bundle=$1 x present
  : "${PUBLISH_DIR:?install needs PUBLISH_DIR}"
  [ -s "$bundle" ] || refuse "no bundle at $bundle"
  tmpdir x
  tar -xf "$bundle" -C "$x" 2>/dev/null || refuse "the bundle does not unpack"
  present=$(cd "$x" && ls | grep -vx "$MANIFEST" | sort || true)
  [ "$present" = "$FILES" ] || refuse "the bundle holds [$(echo $present)], not [$(echo $FILES)]"
  [ "$(cut -c67- "$x/$MANIFEST" | sort)" = "$FILES" ] || refuse "the manifest does not list exactly the two seeds"
  (cd "$x" && sha256sum --strict --quiet -c "$MANIFEST") 2>/dev/null || refuse "checksum mismatch"
  mkdir -p build "$PUBLISH_DIR"
  rm -f build/vl-compiler.wasm build/vl-compiler.wasm.optimized build/vl-compiler.fixpoint.wasm build/vl-compiler.wasm.key
  mv "$x/fixpoint.wasm" build/vl-compiler.wasm
  mv "$x/published.wasm" "$PUBLISH_DIR/vl-compiler.wasm"
  echo "ci-published-seed: reused fixpoint $(sha256sum build/vl-compiler.wasm | cut -c1-64)"
  echo "ci-published-seed: reused published $(sha256sum "$PUBLISH_DIR/vl-compiler.wasm" | cut -c1-64)"
  out "reused=true"
}

fetch() { # <run id> <artifact name>
  local run=$1 name=$2 info
  [[ "$run" =~ ^[0-9]+$ ]] || refuse "no CI run id (a dispatch publishes through the full path)"
  : "${REPO:=${GITHUB_REPOSITORY:?fetch needs GITHUB_REPOSITORY}}"
  : "${PUBLISH_SHA:?fetch needs PUBLISH_SHA}"
  # The run must be the green master grade (a push before) of this very commit: the
  # workflow_run event names it, and this re-reads it rather than trusting the payload.
  info=$(gh api "repos/$REPO/actions/runs/$run" \
    --jq '"\(.path) \(.event) \(.head_branch) \(.head_sha) \(.conclusion)"') || refuse "run $run unreadable"
  read -r path event branch sha concl <<< "$info"
  [ "$path" = .github/workflows/ci.yml ] || refuse "run $run is $path"
  { [ "$event" = push ] || [ "$event" = workflow_dispatch ]; } && [ "$branch" = master ] || refuse "run $run is a $event on $branch"
  [ "$sha" = "$PUBLISH_SHA" ] || refuse "run $run tested $sha, not $PUBLISH_SHA"
  [ "$concl" = success ] || refuse "run $run concluded $concl"
  tmpdir D
  gh run download "$run" -R "$REPO" -n "$name" -D "$D" >/dev/null 2>&1 || refuse "run $run has no artifact $name"
  install "$D/$BUNDLE"
}

case "${1:-}" in
  pack) pack ;;
  fetch) [ $# -eq 3 ] || { echo "usage: fetch <run id> <name>" >&2; exit 2; }; fetch "$2" "$3" ;;
  install) install "${2:?usage: install <bundle>}" ;;
  *) echo "usage: ci-published-seed.sh pack | fetch <run id> <name> | install <bundle>" >&2; exit 2 ;;
esac
