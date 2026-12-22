#!/usr/bin/env bash
# Seed refresh — rebuild `build/vl-compiler.wasm` from the CURRENT
# compiler/*.vl source by SELF-COMPILING with the existing healthy seed (~40s).
# The native-fixpoint gate (stage3 == stage4) proves the refreshed seed is a
# faithful fixed point, so it is a drop-in for every consumer (`vl … --compiler`,
# the native test suites, native-fixpoint.vl).
# Kind: seed
#
# Iteration loop this enables: edit compiler/*.vl → `scripts/refresh-compiler.sh`
# → `vl check/run/build` against the refreshed seed reflects the edit, seconds
# later. (A stale seed silently tests an outdated compiler: `vl check`/`vl run`
# behavior reflects the seed's pinned source, not the current compiler/*.vl.)
#
# MISSING-SEED FALLBACK: with no seed present, this fetches the rolling
# `seed-latest` release (scripts/fetch-seed.sh) and falls THROUGH to the
# self-compile step. The fetched seed may be one master push stale — fine: it
# need only be new enough to compile current source, and native-fixpoint.vl
# re-proves the refreshed result. (Pass --no-fallback to fail on a missing seed
# too, e.g. in an environment with no network.)
#
# STALE WARM SEED: a seed that cannot compile current source is a loud failure, exit 1, the
# seed untouched. Only --allow-refetch (CI's restored caches, agent setup) replaces it with a
# fetched `seed-latest` and retries once: a silent swap built the source with another compiler
# and looked like a fixpoint.
#
# STALE-SEED FAILURE: a seed (cached or fetched) that predates a language
# construct newly used BY THE COMPILER ITSELF cannot compile current source (e.g.
# "unsupported statement in body" after the compiler starts using a feature only
# newer emitters lower). That is a LOUD failure — the fix is to re-fetch
# `seed-latest` (republished on every master push, so it tracks current master).
#
# The new seed replaces build/vl-compiler.wasm ATOMICALLY (temp + mv) and only
# after a sanity run, so an interrupted/broken build never clobbers a good seed.
#
# --prove-fixpoint: additionally prove the SHIPPED seed is a self-compilation
# fixed point (the same witness native-fixpoint.vl produces: an observed
# `compile(X, source) == X` byte-equality), climbing a ladder that stops at the
# first self-reproducing stage:
#
#   A = compile(seed, source);  A == seed  → seed is the fixpoint   (1 compile)
#   B = compile(A, source);     B == A     → A is the fixpoint      (2 compiles)
#   C = compile(B, source);     C == B     → B is the fixpoint      (3 compiles)
#   else fail loud (no fixpoint within the classic stage budget).
#
# The common case (the seed was already built from current source, e.g. a CI
# seed-cache hit) is the ONE-compile rung — the seed reproduces itself and the
# separate stage3/stage4 rebuilds would recompile byte-identical inputs. A stale
# seed climbs exactly as far as the classic ladder needed. Whatever rung proves
# out is what ships, so the artifact downstream consumers use IS the proven
# fixed point.
#
# --optimized: after the fixpoint is placed, keep it at build/vl-compiler.fixpoint.wasm and make
# the WORKING seed its published form (scripts/optimize-seed.vl: binaryen 130 `-O`, inlining off,
# refused unless it compiles the compiler back to the fixpoint byte for byte). With
# --prove-fixpoint each rung past the first compiles with the optimized form of its input, so the
# rung that closes the ladder is that back-compile; CI's `seed-fixpoint` job proves the plain
# `compile(fixpoint) == fixpoint` beside the run (proof-latency-2026-12.md §7 item 5). A marker
# `<seed>.optimized` names the fixpoint and its hash; every tool that measures the seed itself
# reads the fixpoint through scripts/fixpoint-seed.sh. CI and the gate jobs refresh this way, where
# many compiles follow one refresh; the local edit-refresh-run loop stays plain. VL_SEED_PLAIN=1 refuses the flag's work
# loudly on a machine without binaryen and keeps the plain seed, never silently.
#
# --native: also derive build/vl-compiler.native.<sha>.wasm, the NATIVE form of the fixpoint the
# working seed stands for (scripts/optimize-seed.vl --native: binaryen 130 `-O3` with inlining,
# refused unless it compiles the compiler back to that fixpoint byte for byte: `--prove-fixpoint`
# after a codegen change), named by the SHA-256 of the working seed it replaces. The native host
# compiles with it while that is the working seed's SHA-256 (docs/architecture/README.md §6);
# `vl seed` and every V8 consumer keep the working seed. It costs about 90 s of binaryen, so the
# local loop leaves it off; every refresh removes the native forms of earlier seeds.
#
# --quick: warm only the copying engine tag (scripts/warm-seed.sh --copying), the one the edit loop
# (`vl check`/`run`/`build`/`test`) uses; the null and fuel tags JIT on first use, which a gate or a cost
# row pays once. For a refresh a gate does not follow; CI and `--prove-fixpoint` keep the full set.
# It compiles with the BUILDER, build/vl-compiler.builder.wasm: the published native form of
# `seed-latest`, fetched when missing and then kept, which compiles faster than the plain working
# seed. A source the builder cannot compile is compiled again by the working seed, as every other
# mode does, and the message says so; a builder the working seed outdoes is dropped, so the next
# --quick fetches the current one. Once the builder has compiled this tree at the present merge
# base (named in `<builder>.ok`), a refusal is taken as the source's own error and is final, since a
# second opinion costs another check of the whole compiler. $BUILDER_SEED names another builder; a
# $SEED of the caller's own is the only seed used.
#
# --fuel-stash=<dir>: also warm the two `$VL_FUEL=1` sidecars of the seed that SHIPS, and leave
# them in <dir> rather than in the seed cache, so a cache of the seed alone stays lean. Each rung's
# candidate is warmed in the background while the next compile runs (single-threaded past its
# own JIT), and only the shipped rung's pair is kept; the others cost CPU, never a sidecar.
set -euo pipefail
cd "$(dirname "$0")/.."

# Quiet by default: one line on success after any `refresh-compiler:` notice, the last 20 lines and
# the log's path on failure. `-v` (or CI=true, whose logs are the record) keeps the full output.
if [ -z "${REFRESH_INNER:-}" ]; then
  quiet=1; fwd=()
  for a in "$@"; do if [ "$a" = -v ]; then quiet=0; else fwd+=("$a"); fi; done
  if [ -n "${CI:-}" ]; then quiet=0; fi
  export REFRESH_INNER=1
  if [ "$quiet" = 0 ]; then exec "$0" ${fwd[@]+"${fwd[@]}"}; fi
  rlog="$(mktemp "${TMPDIR:-/tmp}/refresh-compiler.XXXXXX.log")"
  t0=$SECONDS
  if "$0" ${fwd[@]+"${fwd[@]}"} > "$rlog" 2>&1; then
    grep '^refresh-compiler: ' "$rlog" >&2 || true
    echo "$(grep '^refreshed ' "$rlog" | tail -1 | sed -E 's/^(refreshed [^ ]+ \([0-9]+ bytes\)).*/\1/') in $((SECONDS - t0)) s (log $rlog)"
    exit 0
  else
    rc=$?
    tail -20 "$rlog"
    echo "refresh-compiler: FAILED rc=$rc after $((SECONDS - t0)) s; full log $rlog" >&2
    exit "$rc"
  fi
fi

VL="${VL:-scripts/vl-host/target/release/vl}"
# A host older than this tree's host sources fails the ladder or the provenance step on a missing
# import, which would read as the seed's fault (scripts/lib/host-stamp.sh).
. scripts/lib/host-stamp.sh
if stamps=$(host_stamp_mismatch "$VL" .); then
  echo "refresh-compiler: stale host: $VL was built from host sources ${stamps% *}, this tree's are ${stamps#* }; run scripts/fetch-host.sh" >&2
  exit 1
fi
# The self-compile's collector is a CHOICE, not the default's accident: copying from a 2 GiB
# first heap, owned by scripts/self-compile-gc.sh (docs/internals/profiling-the-compiler.md).
. scripts/self-compile-gc.sh
OWN_SEED="${SEED:-}"
SEED="${SEED:-build/vl-compiler.wasm}"
OUT="${OUT:-build/vl-compiler.wasm}"
FALLBACK=1
ALLOW_REFETCH=0
PROVE=0
WARM_FUEL=--fuel
WARM_ONLY=""
FUEL_STASH=""
OPTIMIZED=0
NATIVE=0
QUICK=0
for arg in "$@"; do
  case "$arg" in
    --no-fallback) FALLBACK=0 ;;
    --allow-refetch) ALLOW_REFETCH=1 ;;
    --prove-fixpoint) PROVE=1 ;;
    --no-fuel-sidecars) WARM_FUEL="" ;;
    --quick) QUICK=1; WARM_FUEL=""; WARM_ONLY=--copying ;;
    --fuel-stash=*) FUEL_STASH="${arg#--fuel-stash=}" ;;
    --optimized) OPTIMIZED=1 ;;
    --native) NATIVE=1 ;;
    *) echo "usage: refresh-compiler.sh [--no-fallback] [--allow-refetch] [--prove-fixpoint] [--no-fuel-sidecars] [--quick] [--fuel-stash=<dir>] [--optimized] [--native]" >&2; exit 2 ;;
  esac
done
# The fixpoint ladder observes each compile, so none is served from the compile cache.
if [ "$PROVE" = 1 ]; then export VL_NO_CACHE=compile; fi

WORK="$(mktemp -d)"
# A background warm (the fixpoint ladder's, below) is WAITED for, never killed: killing the
# shell would orphan the `vl` it launched, still writing into $WORK.
EARLY_WARM=""
FUEL_WARMS=""
# A candidate that does not ship leaves its compiled forms in the seed cache, keyed by content;
# they are dropped on exit, except any it shares with $OUT (a fixpoint's rungs are identical) or
# with the native form that ships beside it.
drop_candidates() {
  local keep c f
  keep="$("$VL" seed --cache-files --compiler "$OUT" 2>/dev/null || true)"
  if [ -f "${NATIVE_OUT:-}" ]; then
    keep="$keep
$("$VL" seed --cache-files --compiler "$NATIVE_OUT" 2>/dev/null || true)"
  fi
  for c in "$WORK"/*.wasm; do
    [ -f "$c" ] || continue
    for f in $("$VL" seed --cache-files --compiler "$c" 2>/dev/null || true); do
      printf '%s\n' "$keep" | grep -qxF "$f" || rm -f "$f"
    done
  done
}
trap '[ -z "$EARLY_WARM$FUEL_WARMS" ] || wait $EARLY_WARM $FUEL_WARMS 2>/dev/null; drop_candidates; rm -rf "$WORK"' EXIT

# --fuel-stash: warm the fuel pair of candidate <wasm> as rung <n> into a seed cache of its own,
# so only the shipped rung's pair reaches the stash. Sidecars are content-keyed, so the pair a
# candidate warms is the pair of $OUT once that candidate ships.
fuel_warm() {
  [ -n "$FUEL_STASH" ] || return 0
  local dir="$WORK/fuel-$2"
  mkdir -p -m 700 "$dir"
  VL_SEED_CACHE_DIR="$dir" VL="$VL" nice -n 10 scripts/warm-seed.sh --fuel-only "$1" &
  FUEL_WARMS="$FUEL_WARMS $!"
}
FUEL_RUNG=next

[ -x "$VL" ] || { echo "missing vl binary: $VL (cd scripts/vl-host && cargo build --release)"; exit 1; }
FIX="$(dirname "$OUT")/$(basename "$OUT" .wasm).fixpoint.wasm"
if [ "$OPTIMIZED" = 1 ] && [ "${VL_SEED_PLAIN:-0}" = 1 ]; then
  echo "refresh-compiler: --optimized with VL_SEED_PLAIN=1: keeping the PLAIN working seed" >&2
  OPTIMIZED=0
fi
if [ "$NATIVE" = 1 ] && [ "${VL_SEED_PLAIN:-0}" = 1 ]; then
  echo "refresh-compiler: --native with VL_SEED_PLAIN=1: deriving no native form" >&2
  NATIVE=0
fi
NATIVE_STEM="$(dirname "$OUT")/$(basename "$OUT" .wasm).native"
NATIVE_OUT=""
if [ "$OPTIMIZED" = 1 ] || [ "$NATIVE" = 1 ]; then
  scripts/fetch-binaryen.sh > /dev/null || {
    echo "ERROR: --optimized needs binaryen 130 (scripts/fetch-binaryen.sh failed)." >&2
    echo "  Set VL_SEED_PLAIN=1 to refresh the plain seed instead; nothing falls back silently." >&2
    exit 1
  }
fi
# Missing seed: fetch the rolling `seed-latest` release, then fall through to the
# self-compile below — the fetched seed need only compile current source.
fetched=0
if [ ! -f "$SEED" ]; then
  if [ "$FALLBACK" = 0 ]; then
    echo "missing seed: $SEED (run scripts/fetch-seed.sh)"; exit 1
  fi
  SEED="$SEED" scripts/fetch-seed.sh
  fetched=1
fi

# The compiler is built from REAL `import`/`export` modules: `compiler/entry.vl`
# re-exports the host ABI under bare names and the vl host's module fetch loop
# resolves the graph (entry → driver → the pipeline). No sed/cat/rename glue.
# The seed loads with no host imports, so every build of it sets VL_NO_HOST_IMPORTS=1: a
# construct that demands one is refused by name and position (compiler/host_demand.vl).
echo "== self-compile current compiler source with the seed =="
# A seed that cannot compile current source is too stale (the compiler started
# using a construct its emitter cannot lower). Fail LOUD — do not silently
# re-enter the TS stage-0 path. The fix is an explicit break-glass re-mint.
selfcompile() { VL_NO_HOST_IMPORTS=1 "$VL" build compiler/entry.vl -o "$WORK/next.wasm" --compiler "${1:-$SEED}"; }

# --quick's fixed compiler, or none when it cannot be fetched.
BUILDER=""
if [ "$QUICK" = 1 ] && [ "$PROVE" = 0 ] && [ -z "$OWN_SEED" ]; then
  BUILDER="${BUILDER_SEED:-build/vl-compiler.builder.wasm}"
  if [ ! -s "$BUILDER" ] && ! VL_SEED_ASSET=vl-compiler.native.wasm SEED="$BUILDER" scripts/fetch-seed.sh; then
    echo "refresh-compiler: no builder could be fetched; compiling with the working seed $SEED" >&2
    BUILDER=""
  fi
fi

# The seed's own plain fixpoint: the seed itself, or, for a working seed `--optimized` derived,
# the fixpoint beside it. Every derived form compiles to the same bytes, so the ladder compares
# against this file. A marker that no longer matches only costs the ladder a rung.
. scripts/lib/fixpoint-seed.sh
SEEDFIX="$SEED"
if [ -f "$SEED.optimized" ]; then
  SEEDFIX="$(fixpoint_seed "$SEED")" || SEEDFIX="$SEED"
fi

# With --prove-fixpoint the seed itself is the one-compile rung's ship; with --optimized that
# rung ships the derived seed, which is $SEED.
if [ "$PROVE" = 1 ] && [ -s "$SEEDFIX" ]; then
  if [ "$OPTIMIZED" = 1 ]; then fuel_warm "$SEED" seed; else fuel_warm "$SEEDFIX" seed; fi
fi
ok=0
if [ -n "$BUILDER" ]; then
  base="$(git merge-base HEAD origin/master 2>/dev/null || echo none)"
  if selfcompile "$BUILDER"; then
    ok=1
    echo "$base" > "$BUILDER.ok"
  elif [ "$(cat "$BUILDER.ok" 2>/dev/null)" = "$base" ]; then
    echo "refresh-compiler: the source does not compile (read the diagnostics above); build/ is unchanged." >&2
    echo "  A source that uses what only this branch's compiler accepts needs the working seed:" >&2
    echo "  run scripts/refresh-compiler.sh without --quick." >&2
    exit 1
  else
    echo "refresh-compiler: $BUILDER cannot compile this source; trying the working seed $SEED" >&2
    if selfcompile; then
      ok=1
      echo "refresh-compiler: the working seed compiled it, so the builder is out of date; dropped" >&2
      rm -f "$BUILDER" "$BUILDER.ok"
    fi
  fi
elif selfcompile; then
  ok=1
fi
# STALE CACHED SEED: a WARM seed (a pre-existing build/vl-compiler.wasm, e.g. a CI
# cache restored by a prefix `restore-keys` match) can be arbitrarily stale — older
# than the rolling `seed-latest` that DOES compile current source. If the warm seed
# fails and we have not already fetched fresh this run, re-fetch `seed-latest`
# (republished on every master push) and retry the self-compile ONCE before failing
# loud. This makes the refresh robust to the CI seed-cache staleness race.
if [ "$ok" = 0 ] && [ "$fetched" = 0 ] && [ "$ALLOW_REFETCH" = 0 ]; then
  echo "ERROR: the seed $SEED cannot compile compiler/*.vl (read the diagnostics above)." >&2
  echo "  It is unchanged. A source that does not compile is the common cause; a stale cached" >&2
  echo "  seed is the other, and scripts/fetch-seed.sh (or --allow-refetch) replaces it." >&2
  exit 1
fi
if [ "$ok" = 0 ] && [ "$FALLBACK" = 1 ] && [ "$fetched" = 0 ]; then
  echo "  seed cannot compile current source — may be a stale CACHED seed;" >&2
  echo "  re-fetching the rolling seed-latest and retrying once..." >&2
  # THE LIVE SEED IS NEVER REMOVED. `fetch-seed.sh` keeps a seed this script built at
  # its destination, so the download goes to a temp destination instead of clearing `$SEED` first —
  # a self-compile fails for reasons other than staleness (a compile error in
  # `compiler/*.vl` is the common one), and clearing first destroyed a good seed whenever
  # the fetch could not reach GitHub. Every write below lands by renaming a SIBLING temp
  # over the path, so a concurrent reader — another agent's gate row on the same `build/` —
  # always sees one complete file and never an absent one.
  entry_seed=""
  if [ -s "$SEED" ]; then
    entry_seed="$WORK/entry-seed.wasm"
    cp "$SEED" "$entry_seed"
  fi
  publish_seed() { # <src>: replace $SEED atomically, same filesystem
    cp "$1" "$SEED.refresh-tmp" && mv "$SEED.refresh-tmp" "$SEED"
  }
  fresh="$WORK/seed-latest.wasm"
  SEED="$fresh" scripts/fetch-seed.sh || true
  fetched=1
  if [ -s "$fresh" ]; then publish_seed "$fresh"; fi
  if selfcompile; then ok=1; fi
  # Neither seed compiles the source: leave the tree exactly as it was found, so a failed
  # run changes nothing a later one depends on.
  if [ "$ok" = 0 ] && [ -n "$entry_seed" ]; then publish_seed "$entry_seed"; fi
fi
if [ "$ok" = 0 ]; then
  echo "ERROR: the seed could not compile compiler/*.vl." >&2
  echo "  Two causes look identical from here. Either the SOURCE does not compile —" >&2
  echo "  read the diagnostics above, this is the common one — or the seed predates a" >&2
  echo "  construct the source now uses and the rolling seed-latest could not compile" >&2
  echo "  it either. For the latter, land the enabling change in smaller steps so each" >&2
  echo "  seed self-compiles the next (there is no TS re-mint — the project keeps no" >&2
  echo "  second compiler)." >&2
  if [ -s "$SEED" ]; then
    echo "  $SEED is unchanged; nothing was destroyed." >&2
  fi
  exit 1
fi

# SHIP is the artifact that becomes $OUT. Without --prove-fixpoint it is the
# self-compile output; with it, the ladder below may climb further (and the
# one-compile rung ships the on-disk seed itself).
SHIP="$WORK/next.wasm"
if [ "$PROVE" = 0 ]; then fuel_warm "$SHIP" next; fi

# With --optimized, the seed a rung compiles with: the optimized form of <wasm>, kept in $WORK and
# printed, so the rung that closes the ladder has also compiled the compiler back from it. The
# script runs on <wasm> itself, a compiler of the current source: the seed may predate the std the
# script imports.
rung_seed() {
  if [ "$OPTIMIZED" = 1 ]; then
    local o="$WORK/opt-$(basename "$1")"
    if [ ! -s "$o" ]; then
      VL_WASM_OPT="$(scripts/fetch-binaryen.sh)/wasm-opt" VL="$VL" \
        "$VL" run scripts/optimize-seed.vl --compiler "$1" -- --opt-only "$1" "$o" >&2 || return 1
    fi
    echo "$o"
  else
    echo "$1"
  fi
}
# Record that the optimized form of fixpoint <wasm> compiled the compiler back to it.
PROVEN_OPT=""
proven_opt() {
  if [ "$OPTIMIZED" = 1 ]; then PROVEN_OPT="$WORK/opt-$(basename "$1")"; fi
}

if [ "$PROVE" = 1 ]; then
  echo "== fixpoint ladder: find the first self-reproducing stage =="
  if cmp -s "$WORK/next.wasm" "$SEEDFIX"; then
    echo "compile(seed) == seed — the seed IS the fixpoint (1 compile)"
    # A derived seed that compiled to its own fixpoint is that fixpoint's back-compile, when
    # optimizing the fixpoint again gives the seed's bytes.
    if [ "$OPTIMIZED" = 1 ] && [ "$SEEDFIX" != "$SEED" ]; then
      rung_seed "$SEEDFIX" > /dev/null || exit 1
      if cmp -s "$WORK/opt-$(basename "$SEEDFIX")" "$SEED"; then proven_opt "$SEEDFIX"; fi
    fi
    SHIP="$SEEDFIX"
    FUEL_RUNG=seed
  else
    # The likely ship is `next` (the two-compile rung), so its other engine tags are warmed
    # NOW, at low priority, while it compiles the compiler: the build is single-threaded
    # after its own JIT, which leaves the remaining cores to the warm. A wasted warm (the
    # ladder climbs past `next`) costs CPU, never a wrong sidecar: each is keyed on its seed.
    # Under --optimized the rung compiles with a different wasm (the optimized form), whose own
    # JIT would queue behind this warm's on the seed-compile lock, so the warm starts after it.
    if [ "$OPTIMIZED" = 0 ]; then
      # shellcheck disable=SC2086  # an empty $WARM_FUEL is no argument
      VL="$VL" nice -n 10 scripts/warm-seed.sh $WARM_FUEL "$WORK/next.wasm" &
      EARLY_WARM=$!
    fi
    echo "== next compiles the compiler =="
    rs="$(rung_seed "$WORK/next.wasm")"
    fuel_warm "$rs" next
    VL_NO_HOST_IMPORTS=1 "$VL" build compiler/entry.vl -o "$WORK/next2.wasm" --compiler "$rs"
    if [ "$OPTIMIZED" = 1 ]; then
      # shellcheck disable=SC2086  # an empty $WARM_FUEL is no argument
      VL="$VL" nice -n 10 scripts/warm-seed.sh $WARM_FUEL "$WORK/next.wasm" &
      EARLY_WARM=$!
    fi
    if cmp -s "$WORK/next2.wasm" "$WORK/next.wasm"; then
      echo "compile(next) == next — next is the fixpoint (2 compiles)"
      proven_opt "$WORK/next.wasm"
    else
      # The ship is now `next2` at best, so its tags are warmed beside the third compile.
      wait "$EARLY_WARM" || true
      EARLY_WARM=""
      if [ "$OPTIMIZED" = 0 ]; then
        # shellcheck disable=SC2086  # an empty $WARM_FUEL is no argument
        VL="$VL" nice -n 10 scripts/warm-seed.sh $WARM_FUEL "$WORK/next2.wasm" &
        EARLY_WARM=$!
      fi
      echo "== next2 compiles the compiler =="
      rs="$(rung_seed "$WORK/next2.wasm")"
      fuel_warm "$rs" next2
      VL_NO_HOST_IMPORTS=1 "$VL" build compiler/entry.vl -o "$WORK/next3.wasm" --compiler "$rs"
      if [ "$OPTIMIZED" = 1 ]; then
        # shellcheck disable=SC2086  # an empty $WARM_FUEL is no argument
        VL="$VL" nice -n 10 scripts/warm-seed.sh $WARM_FUEL "$WORK/next2.wasm" &
        EARLY_WARM=$!
      fi
      if ! cmp "$WORK/next3.wasm" "$WORK/next2.wasm"; then
        echo "ERROR: NO FIXPOINT — compile(next2) != next2 even though next2 was" >&2
        echo "  compiled by a compiler built from current source. The compiler's" >&2
        echo "  output depends on more than its source (nondeterminism or state" >&2
        echo "  leakage) — debug with scripts/native-fixpoint.vl." >&2
        exit 1
      fi
      echo "compile(next2) == next2 — next2 is the fixpoint (3 compiles)"
      proven_opt "$WORK/next2.wasm"
      SHIP="$WORK/next2.wasm"
      FUEL_RUNG=next2
    fi
  fi
  if [ -n "$EARLY_WARM" ]; then
    wait "$EARLY_WARM" || true
    EARLY_WARM=""
  fi
  echo "NATIVE FIXPOINT HOLDS: compile(fixpoint) == fixpoint byte-for-byte ($(wc -c < "$SHIP") bytes)"
fi

echo "== sanity: the refreshed compiler compiles + runs a program =="
# A working seed the builder replaces at the next --quick never self-compiles, so its machine code
# is made for the default heap, the one every other `vl` uses, and not for the self-compile's too.
if [ -n "$BUILDER" ]; then unset VL_COMPILE_GC VL_COMPILE_GC_HEAP; fi
printf 'print(6 * 7)\nprint(1 + 2)\n' > "$WORK/hello.vl"
# `out=$(...)` is itself the `if`'s condition, so a nonzero exit does not trip `set -e`
# here (it would on a bare assignment) — the branch below is what makes the failure
# LOUD instead of the script dying mid-line with only the raw stderr visible.
SANITY_ERR="$WORK/sanity.err"
if out="$("$VL" run "$WORK/hello.vl" --compiler "$SHIP" 2>"$SANITY_ERR")" \
    && [ "$out" = "$(printf '42\n3')" ]; then
  :
else
  err="$(cat "$SANITY_ERR" 2>/dev/null || true)"
  echo "ERROR: the refreshed compiler misbehaves." >&2
  echo "  stdout: $out" >&2
  [ -n "$err" ] && echo "  stderr: $err" >&2
  exit 1
fi

mkdir -p "$(dirname "$OUT")"
if [ "$SHIP" = "$SEED" ]; then
  # One-compile rung: the seed already sits at $SEED with a fresh sidecar; only
  # copy when the caller directed output elsewhere.
  [ "$SEED" = "$OUT" ] || cp "$SEED" "$OUT"
elif [ "$SHIP" = "$SEEDFIX" ]; then
  # One-compile rung of a derived seed: the fixpoint beside it ships, and stays where it is.
  cp "$SHIP" "$OUT.refresh-tmp" && mv "$OUT.refresh-tmp" "$OUT"
else
  mv "$SHIP" "$OUT"
fi
# $OUT is now the plain fixpoint. --optimized keeps it at $FIX and derives the working seed from it,
# each file landing by rename in this order so a reader of $OUT never meets a derived seed without
# its marker; without the flag, any earlier derivation's marker and fixpoint copy are removed.
if [ "$OPTIMIZED" = 1 ]; then
  cp "$OUT" "$FIX.refresh-tmp" && mv "$FIX.refresh-tmp" "$FIX"
  echo "== derive the working seed: the published form of the fixpoint =="
  if [ -n "$PROVEN_OPT" ]; then
    # The ladder's last rung compiled the compiler back to the fixpoint from this form.
    printf 'print(6 * 7)\n' > "$WORK/hello42.vl"
    out="$("$VL" run "$WORK/hello42.vl" --compiler "$PROVEN_OPT")"
    [ "$out" = 42 ] || { echo "ERROR: the optimized seed prints '$out' for 6 * 7" >&2; exit 1; }
    echo "compile($(basename "$PROVEN_OPT")) == fixpoint, proven by the ladder's last rung"
    cp "$PROVEN_OPT" "$WORK/optimized.wasm"
  else
    VL_WASM_OPT="$(scripts/fetch-binaryen.sh)/wasm-opt" VL="$VL" \
      "$VL" run scripts/optimize-seed.vl --compiler "$FIX" -- "$FIX" "$WORK/optimized.wasm"
  fi
  printf '%s %s\n' "$(basename "$FIX")" "$(sha256sum "$FIX" | cut -d' ' -f1)" > "$OUT.optimized.refresh-tmp"
  mv "$OUT.optimized.refresh-tmp" "$OUT.optimized"
  cp "$WORK/optimized.wasm" "$OUT.refresh-tmp" && mv "$OUT.refresh-tmp" "$OUT"
else
  rm -f "$OUT.optimized" "$FIX" "$FIX.key"
fi
# The native form is derived from a copy of the working seed and named by that copy's SHA-256,
# so whatever replaces $OUT meanwhile, the name binds the form to the bytes it came from.
rm -f "$NATIVE_STEM".*.wasm "$NATIVE_STEM".*.wasm.key
if [ "$NATIVE" = 1 ]; then
  echo "== derive the native form: -O3, inlining on =="
  # Named by the working seed it replaces; derived from, and proven against, the fixpoint that
  # seed stands for (the seed itself unless --optimized derived it).
  cp "$OUT" "$WORK/working.wasm"
  if [ "$OPTIMIZED" = 1 ]; then cp "$FIX" "$WORK/plain.wasm"; else cp "$OUT" "$WORK/plain.wasm"; fi
  NATIVE_OUT="$NATIVE_STEM.$(sha256sum "$WORK/working.wasm" | cut -d' ' -f1).wasm"
  VL_WASM_OPT="$(scripts/fetch-binaryen.sh)/wasm-opt" VL="$VL" \
    "$VL" run scripts/optimize-seed.vl --compiler "$WORK/plain.wasm" -- --native "$WORK/plain.wasm" "$WORK/native.wasm"
  cp "$WORK/native.wasm" "$NATIVE_OUT.refresh-tmp" && mv "$NATIVE_OUT.refresh-tmp" "$NATIVE_OUT"
fi

# WARM EVERY ENGINE TAG, not just the one this script happened to make: each keeps its own
# sidecar, and a cold one at the start of a parallel suite has every worker re-JIT the seed
# scripts/warm-seed.sh owns the list.
# shellcheck disable=SC2086  # an empty $WARM_FUEL is no argument
VL="$VL" scripts/warm-seed.sh $WARM_ONLY $WARM_FUEL "$OUT"
# shellcheck disable=SC2086  # an empty $WARM_FUEL is no argument
if [ "$OPTIMIZED" = 1 ]; then VL="$VL" scripts/warm-seed.sh $WARM_FUEL "$FIX"; fi
# shellcheck disable=SC2086  # an empty $WARM_ONLY is no argument
if [ "$NATIVE" = 1 ]; then VL="$VL" scripts/warm-seed.sh $WARM_ONLY "$NATIVE_OUT"; fi
if [ -n "$FUEL_STASH" ]; then
  # shellcheck disable=SC2086  # one pid per word
  wait $FUEL_WARMS || true
  FUEL_WARMS=""
  mkdir -p "$FUEL_STASH" "$WORK/fuel-$FUEL_RUNG"
  # Only $OUT's own pair is stashed: the rung's warm found it when that rung warmed the bytes
  # that ship, and this warm JITs it when the guess missed (a derivation the ladder did not prove).
  VL_SEED_CACHE_DIR="$WORK/fuel-$FUEL_RUNG" VL="$VL" scripts/warm-seed.sh --fuel-only "$OUT"
  while IFS= read -r side; do
    mv "$side" "$FUEL_STASH/"
    echo "stashed $(basename "$side") in $FUEL_STASH"
  done < <(VL_SEED_CACHE_DIR="$WORK/fuel-$FUEL_RUNG" "$VL" seed --cache-files --compiler "$OUT")
fi
# Compiled forms live in the seed cache, keyed by content, never beside the seed; one left there by an older `vl`
# is never read, so it is removed.
rm -f "$OUT".cwasm "$OUT".*.cwasm
# RECORD WHAT THIS SEED WAS BUILT FROM. A grade taken against `$OUT` is a grade of these
# sources and nothing else could say so: a timestamp cannot, because `git archive`, `cp`, a
# rebase and a checkout all hand a stale artifact a fresh mtime — CLAUDE.md's cargo rule,
# verify behaviourally never by timestamp. `scripts/seed-provenance.vl` recomputes the same
# fold over the working tree, so a tool grading against a seed can refuse when they differ.
# A miss here is LOUD, not a note: a seed shipped with no sidecar is provenance-blind and
# grades against whatever tree is checked out. `record-seed-provenance.vl` runs that VL script
# with the seed just built ($OUT exists and is warm here); `set -e` carries its refusal out.
VL="$VL" "$VL" run scripts/record-seed-provenance.vl --compiler "$OUT" -- "$OUT"
echo "refreshed $OUT ($(wc -c < "$OUT") bytes) from current compiler/*.vl; compiled forms warm in $("$VL" seed --cache-dir 2>/dev/null || echo 'no seed cache')"
