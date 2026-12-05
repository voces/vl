#!/usr/bin/env bash
# The seed lineage: one line per published seed, kept on the `seed-lineage` branch, never master.
# Kind: seed
#
#   scripts/seed-lineage.sh --link <parent.wasm> <fixpoint.wasm>
#   scripts/seed-lineage.sh --append <file> <published.wasm> <fixpoint.wasm> <parent.wasm> <commit> [--break <why>]
#   scripts/seed-lineage.sh --check <file>
#   scripts/seed-lineage.sh --verify-last [--file <file>] [--seed <published.wasm>]
#
# A line is `<published sha256> <fixpoint sha256> <parent sha256> <commit>`: the `-O` release
# asset, the unoptimized fixpoint it compiles the compiler back to, the published seed it
# replaced, and the commit. A link holds when a line's parent is the previous line's published
# hash. `--link` is the proof the workflow runs before publishing: compiler/, built from the
# parent to its fixpoint, is <fixpoint> byte for byte.
#
# `--append` writes a line whose link is broken, or whose `--link` proof failed (`--break`), after
# a `# break: <why>` comment and exits 1, so a red run names it and the next one still links. `--check` counts each recorded break as a new
# chain and fails on an unrecorded one. `--verify-last` replays the newest link from the bytes of
# `seed-latest` alone (docs/internals/genesis-design.md, "The seed lineage"). Exit 0 verified,
# 1 a mismatch or a broken chain, 2 usage, 3 the head seed cannot build the previous commit's
# compiler/, which is no verdict on the link.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VL="${VL:-$ROOT/scripts/vl-host/target/release/vl}"
BRANCH="${VL_LINEAGE_BRANCH:-seed-lineage}"
LINEAGE_PATH="lineage.txt"
HEADER="# One line per published seed: <published sha256> <fixpoint sha256> <parent sha256> <commit>.
# Appended by .github/workflows/publish-seed.yml; read with scripts/seed-lineage.sh."

die() { echo "seed-lineage: $1" >&2; exit "${2:-1}"; }
sha_of() { sha256sum "$1" | cut -d' ' -f1; }
is_hash() { [[ "$1" =~ ^[0-9a-f]{64}$ ]]; }

# Prints the file's chain: one `L <line>` per line, a `B` where a recorded break restarts it.
# Fails with the reason on a malformed line or an unrecorded break.
walk() {
  local file="$1" n=0 prev="" raw pub fix par commit extra
  while IFS= read -r raw || [ -n "$raw" ]; do
    case "$raw" in
      "# break:"*) prev=""; echo "B"; continue ;;
      "#"* | "") continue ;;
    esac
    n=$((n + 1))
    read -r pub fix par commit extra <<< "$raw"
    [ -z "${extra:-}" ] && [ -n "${commit:-}" ] || { echo "line $n: want 4 fields: $raw"; return 1; }
    is_hash "$pub" && is_hash "$fix" && is_hash "$par" || { echo "line $n: a field is not a sha256"; return 1; }
    [[ "$commit" =~ ^[0-9a-f]{40}$ ]] || { echo "line $n: the commit is not a 40-hex sha: $commit"; return 1; }
    if [ -n "$prev" ] && [ "$par" != "$prev" ]; then
      echo "line $n: broken link: its parent $par is not line $((n - 1))'s published seed $prev"
      return 1
    fi
    prev=$pub
    echo "L $raw"
  done < "$file"
  [ "$n" -gt 0 ] || { echo "no lines"; return 1; }
}

check_file() {
  local out; out="$(walk "$1")" || { echo "$out" | tail -1; return 1; }
  echo "$(grep -c '^L' <<< "$out") line(s), $(grep -c '^B' <<< "$out") recorded break(s), every other link holds"
}

# Build compiler/ of the tree at <dir> from <seed> to its fixpoint, written to <out>. Its log is
# printed only when the build fails.
fixpoint_in() {
  local dir="$1" seed="$2" out="$3" b; b="$(mktemp -d)"
  cp "$seed" "$b/seed.wasm"
  if ! ( cd "$dir" && VL="$VL" VL_STD="$dir/std" SEED="$b/seed.wasm" OUT="$b/out.wasm" \
      scripts/refresh-compiler.sh --prove-fixpoint --no-fallback --no-fuel-sidecars ) > "$b/log" 2>&1; then
    tail -20 "$b/log" >&2
    rm -rf "${b:?}"
    return 1
  fi
  cp "$b/out.wasm" "$out"
  rm -rf "${b:?}"
}

link() {
  [ $# -eq 2 ] || die "usage: --link <parent.wasm> <fixpoint.wasm>" 2
  local s; s="$(mktemp -d)"
  fixpoint_in "$ROOT" "$1" "$s/fix.wasm" || { rm -rf "${s:?}"; die "the parent cannot build compiler/"; }
  if ! cmp -s "$s/fix.wasm" "$2"; then
    local got; got="$(sha_of "$s/fix.wasm")"; rm -rf "${s:?}"
    die "built from the parent, compiler/'s fixpoint is $got, not $(sha_of "$2")"
  fi
  rm -rf "${s:?}"
  echo "link: the parent $(sha_of "$1") builds compiler/ to the fixpoint $(sha_of "$2")"
}

append() {
  local forced=""
  if [ $# -eq 7 ] && [ "$6" = --break ]; then forced="$7"; fi
  [ $# -eq 5 ] || [ -n "$forced" ] || die "usage: --append <file> <published.wasm> <fixpoint.wasm> <parent.wasm> <commit> [--break <why>]" 2
  local file="$1" line tmp why rc=0 f
  for f in "$2" "$3" "$4"; do [ -s "$f" ] || die "no such seed file: $f" 2; done
  line="$(sha_of "$2") $(sha_of "$3") $(sha_of "$4") $5"
  tmp="$(mktemp)"
  if [ -s "$file" ]; then cat "$file" > "$tmp"; else echo "$HEADER" > "$tmp"; fi
  echo "$line" >> "$tmp"
  if ! why="$(walk "$tmp" | tail -1)" || [ "${why:0:2}" != "L " ] || [ -n "$forced" ]; then
    [ -z "$forced" ] || why="$forced"
    if [ -s "$file" ]; then cat "$file" > "$tmp"; else echo "$HEADER" > "$tmp"; fi
    { echo "# break: $why"; echo "$line"; } >> "$tmp"
    echo "seed-lineage: recorded a break: $why" >&2
    rc=1
  fi
  mv "$tmp" "$file"
  echo "appended: $line"
  return "$rc"
}

verify_last() {
  local file="" seed=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --file) file="$2"; shift 2 ;;
      --seed) seed="$2"; shift 2 ;;
      *) die "usage: --verify-last [--file <file>] [--seed <published.wasm>]" 2 ;;
    esac
  done
  S="$(mktemp -d)"
  trap 'rm -rf "${S:?}"' EXIT
  # The replay's candidate seeds warm their compiled forms in a cache of its own, removed with it.
  export VL_SEED_CACHE_DIR="$S/cache"
  mkdir -p -m 700 "$VL_SEED_CACHE_DIR"
  if [ -z "$file" ]; then
    git -C "$ROOT" fetch -q origin "$BRANCH" || die "cannot fetch the $BRANCH branch"
    file="$S/lineage.txt"
    git -C "$ROOT" show "FETCH_HEAD:$LINEAGE_PATH" > "$file"
  fi
  if [ -z "$seed" ]; then
    seed="$S/seed-latest.wasm"
    SEED="$seed" "$ROOT/scripts/fetch-seed.sh" > /dev/null
  fi
  local chain; chain="$(walk "$file")" || die "$(echo "$chain" | tail -1)"
  local head prev
  head="$(tail -1 <<< "$chain")"; head="${head#L }"
  prev="$(tail -2 <<< "$chain" | head -1)"
  read -r h_pub h_fix h_par h_commit <<< "$head"
  local got; got="$(sha_of "$seed")"
  [ "$got" = "$h_pub" ] || die "the seed's sha256 is $got, but the head line publishes $h_pub"
  echo "1. the seed is the head line's published seed ($h_pub)"
  if [ "${prev:0:2}" != "L " ] || [ "${prev#L }" = "$head" ]; then
    echo "the head line starts its chain: its parent $h_par has no line, so no link to replay"
    return 0
  fi
  read -r p_pub p_fix _ p_commit <<< "${prev#L }"
  mkdir -p "$S/prev" "$S/head"
  git -C "$ROOT" archive "$p_commit" | tar -x -C "$S/prev"
  git -C "$ROOT" archive "$h_commit" | tar -x -C "$S/head"
  ln -s "$ROOT/node_modules" "$S/prev/node_modules"
  ln -s "$ROOT/node_modules" "$S/head/node_modules"
  fixpoint_in "$S/prev" "$seed" "$S/p-fix.wasm" \
    || die "2. the head seed cannot build $p_commit's compiler/: no verdict on the link" 3
  [ "$(sha_of "$S/p-fix.wasm")" = "$p_fix" ] \
    || die "2. built from the head seed, $p_commit's fixpoint is $(sha_of "$S/p-fix.wasm"); its line says $p_fix"
  ( cd "$S/prev" && VL="$VL" VL_STD="$S/prev/std" scripts/optimize-seed.sh "$S/p-fix.wasm" "$S/p-pub.wasm" > "$S/opt.log" 2>&1 ) \
    || die "2. $p_commit's fixpoint does not optimize to a seed"
  [ "$(sha_of "$S/p-pub.wasm")" = "$p_pub" ] \
    || die "2. $p_commit's published seed rebuilds as $(sha_of "$S/p-pub.wasm"); its line says $p_pub"
  echo "2. $p_commit rebuilt from the head seed: fixpoint $p_fix, published $p_pub"
  fixpoint_in "$S/head" "$S/p-pub.wasm" "$S/h-fix.wasm" || die "3. the parent cannot build $h_commit's compiler/"
  [ "$(sha_of "$S/h-fix.wasm")" = "$h_fix" ] \
    || die "3. built from its parent, $h_commit's fixpoint is $(sha_of "$S/h-fix.wasm"); its line says $h_fix"
  ( cd "$S/head" && VL="$VL" VL_STD="$S/head/std" scripts/optimize-seed.sh "$S/h-fix.wasm" "$S/h-pub.wasm" > "$S/opt.log" 2>&1 ) \
    || die "3. $h_commit's fixpoint does not optimize to a seed"
  [ "$(sha_of "$S/h-pub.wasm")" = "$h_pub" ] \
    || die "3. $h_commit's published seed rebuilds as $(sha_of "$S/h-pub.wasm"); its line says $h_pub"
  echo "3. $h_commit built from its parent $h_par: fixpoint $h_fix, published $h_pub"
  echo "seed-lineage: the newest link replays"
}

case "${1:-}" in
  --link) shift; link "$@" ;;
  --append) shift; append "$@" ;;
  --check) [ $# -eq 2 ] || die "usage: --check <file>" 2; check_file "$2" || exit 1 ;;
  --verify-last) shift; verify_last "$@" ;;
  *) die "usage: --link | --append | --check | --verify-last (see the header)" 2 ;;
esac
