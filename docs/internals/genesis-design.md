# Genesis without TypeScript — release-artifact bootstrap

## Problem

VL is self-hosting: `scripts/refresh-compiler.sh` rebuilds the seed
`build/vl-compiler.wasm` by self-compiling `compiler/*.vl` with an *existing*
seed via the Rust host (`scripts/vl-host`), and `scripts/native-fixpoint.vl`
proves the result is a byte-for-byte fixpoint. None of that touches TypeScript.

The one remaining TS dependence WAS **genesis**: minting the *first* seed when
none exists. That path used to be the legacy TS emitter (`deno run -A
scripts/build-compiler-wasm.ts`, since removed, `compiler/compile.ts` → `toWasm.ts`), kept as a
fallback for a cold clone / cold CI cache. It has since been **removed entirely**
— the project does not maintain a second compiler. The published release is now
the seed's source of truth; this doc describes that scheme and what replaced the
TS fallback.

## Decision

Publish the seed as a **GitHub release artifact** and have a fresh tree / cold
CI cache *download* it instead of minting it via TS. The repository stays
binary-free (`build/` remains gitignored); the seed lives in releases, not
history. After the one-time `seed-v0` mint, TS left every path — and the TS
genesis machinery has now been deleted, so the release IS the only way in.

## Why this is cheap: the freshness invariant

`refresh-compiler.sh` already tolerates a **stale-but-capable** seed: it only
needs a newer seed when `compiler/*.vl` starts *using* a construct the seed's
emitter cannot lower yet (the "seed cannot compile current source" branch). The
single invariant we must maintain is therefore:

> the published seed can compile *current* master.

We satisfy it by **republishing the seed on every master push** — each push's
seed is compiled by the *previous* published seed, gated through
`native-fixpoint.vl`, then re-published. Consumers never need a per-commit seed:
`fetch-seed.sh` always pulls `seed-latest`, and `refresh-compiler.sh` then
self-compiles current source with it. Compatibility is proven *at use time* by
the existing fixpoint gate — no version-matching logic.

## Asset contract

Rolling pre-release, tag **`seed-latest`** (continuously re-pointed):

| asset | meaning |
| --- | --- |
| `vl-compiler.wasm` | the seed; overwritten each master push (the "latest" pointer). It is the proven fixpoint through binaryen `-O` without inlining (`scripts/optimize-seed.vl`), and compiles the compiler back to that fixpoint byte for byte |
| `vl-compiler.wasm.sha256` | checksum sidecar; `fetch-seed.sh` fails closed on mismatch |
| `vl-compiler.native.wasm` (+ `.sha256`) | the same fixpoint through binaryen `-O3` with inlining (`optimize-seed.vl --native`), proven the same way; the release binary embeds it, and no V8 consumer reads it |
| `seed-fingerprint.txt` | `sha256` over `compiler/*.vl` + `compiler/driver.vl`, the `sha256` of the unoptimized fixpoint, and the producing commit SHA (provenance) |

A second immutable tagged release **`seed-v0`** preserves the auditable genesis
artifact (the one seed ever minted by TS).

## Bootstrap flow

```
scripts/fetch-seed.sh        # download seed-latest into build/ (idempotent)
scripts/refresh-compiler.sh  # self-compile current source with it
vl run scripts/native-fixpoint.vl   # re-prove stage3 == stage4 byte-for-byte
```

`fetch-seed.sh` verifies the checksum sidecar, is a no-op when a seed is already
present, and on no-network prints an explicit error (re-fetch when online; the
seed is republished on every master push, so `seed-latest` tracks master).

### No break-glass: the seed is the source of truth

There is **no** TS genesis path. `scripts/build-compiler-wasm.ts` (removed; the stage-0
emitter that drove `compile.ts`/`toWasm.ts`) and its `_selfhost_cache.ts` helper
were **deleted** — the project keeps no second compiler, the explicit reason this
break-glass was retired. The immutable **`seed-v0`** release anchors the auditable
lineage (the one seed ever minted by TS); every later seed self-compiles from the
one before, gated by the fixpoint. The TS sources remain in git history if the
`seed-v0` artifact ever needs re-deriving for an audit, but no build path touches
them.

## Self-perpetuation and `seed-v0`

The first `seed-latest` had no prior seed to be compiled by, so it was minted
once via the (now-deleted) TS stage-0 emitter — **the last TS-genesis use ever**
— gated through `native-fixpoint.vl`, and published as both `seed-v0` and
`seed-latest`. Thereafter every master push compiles new source with the
previously published seed and republishes; nothing TS is on any path.

## The seed lineage

The `.sha256` beside the rolling release proves only that a download is the asset the release
holds now. It cannot say which seed came before, because the release is overwritten. The lineage
records that in git. Each `publish-seed.yml` run appends one line to `lineage.txt` on the
`seed-lineage` branch, after it publishes. The branch holds nothing else and master never gets
a bot commit.

    <published sha256> <fixpoint sha256> <parent sha256> <commit>

- **published:** the `-O` release asset.
- **fixpoint:** the unoptimized fixpoint that asset compiles the compiler back to.
- **parent:** the `seed-latest` it replaced.
- **commit:** the master commit.

A link holds when a line's parent is the previous line's published hash.

The workflow proves each link before it publishes (`seed-lineage.vl --link`): `compiler/`, built
from the outgoing `seed-latest` to its fixpoint, must be this run's fixpoint byte for byte. The
run's own seed comes from the cache it shares with `ci.yml`. That cached seed is often the
fixpoint of a master commit that publish skipped, so it is not the parent. The fixpoint does not
depend on which capable seed built it, so the proof costs a few compiles and changes nothing
published.

A failed proof, or a parent with no line, is a **break**. It does not hold back the publish. The
line is still written, after a `# break: <why>` comment, so the next run links. The append step
then fails, and the run carries a `seed lineage break` annotation naming the reason. **A break
needs a coordinator look**: it means a published seed is not proven to descend from the one
before it. `--check` reads a whole file, counts each recorded break as the start of
a new chain, and fails on an unrecorded one.

`scripts/seed-lineage.vl --verify-last` replays the newest link from the bytes of `seed-latest`
alone, because those are the only seed bytes that survive:

1. `seed-latest`'s sha256 is the head line's published hash.
2. The previous commit's `compiler/`, built from `seed-latest` to its fixpoint, reproduces the
   previous line's fixpoint hash. Its `-O` form reproduces that line's published hash. This
   regenerates the parent's bytes, checked by hash. If `seed-latest` cannot compile that older
   source, the script exits 3. That is no verdict on the link.
3. The head commit's `compiler/`, built from that regenerated parent, reproduces the head
   line's fixpoint and published hashes.

`tests/vl-scripts/seed_lineage.test.vl` holds the two controls: a tampered hash fails `--verify-last`,
and a broken parent link fails `--check`.

**The chain starts at its first line, not at `seed-v0`.** The seeds published between `seed-v0`
and the first appended line were overwritten, and nothing recorded their hashes. Their sources
are in git, and `seed-v0` is pinned (`scripts/seed-v0.sha256`), so a replay from `seed-v0`
forward could rebuild that stretch. There are no recorded hashes to check it against, so
nothing proves that stretch matches what was published. The first line's parent is recorded but
not linked.

## Implementation (ordered)

1. **`scripts/fetch-seed.sh`** + this doc — the downloader and design. Inert
   until wired; zero change to live behavior. *(this PR)*
2. **`.github/workflows/publish-seed.yml`** — after each green master CI run (+
   `workflow_dispatch`): build the Rust host, restore the seed cache, refresh +
   fixpoint as a gate, then upload the three assets to `seed-latest`. Needs
   `contents: write`.
3. **One-time `seed-v0` mint** — DONE (the workflow was dispatched once via the
   TS stage-0 emitter); that emitter (`build-compiler-wasm.ts` + `_selfhost_cache.ts`)
   has since been deleted, so this is the last TS-genesis use ever.
4. **`scripts/refresh-compiler.sh`** — flip the fallback from `ts_bootstrap` to
   `fetch-seed.sh`: on a missing seed, fetch then fall through to the self-compile
   step (the fetched seed may be one push stale); on a fetched seed that *still*
   cannot compile current source, fail loud (re-fetch `seed-latest` / land the
   change in smaller steps) rather than re-entering TS.
5. **`.github/workflows/ci.yml`** (`ci-native`) — cold-cache path fetches the
   release instead of TS-minting; drop the `setup-node` + `npm ci` steps that
   exist solely to feed the TS fallback. Keep the seed cache as the warm path and
   deno for the non-genesis test tooling (golden check, corpus oracle).
6. **(separable) released binary** — switch the release artifact from the TS CLI
   (`deno compile compiler/cli.ts`) to the Rust host (`scripts/vl-host`), shipping
   `vl` + seed together. Does not block the genesis goal.

## Risk / rollback

- **`seed-latest` unavailable** (release deleted, outage, network block):
  `fetch-seed.sh` fails with an explicit error. A contributor with any healthy
  local seed (prior run or cache) is unaffected. A truly cold contributor must
  wait for connectivity — the seed is republished on every master push, and (if
  it ever came to it) the immutable `seed-v0` release is the lineage floor.
- **Corrupt download**: the `.sha256` check fails closed; CI re-runs
  `native-fixpoint.vl` every time, so a bad seed cannot silently pass.
- **Republish loop breaks** (a master push whose source the prior seed cannot
  compile): `publish-seed.yml` runs with the fixpoint as a gate, so it fails
  loudly and `seed-latest` stays pinned to the last-good seed. The fix is to land
  the enabling change in smaller steps so each seed self-compiles the next (the
  standard self-hosting discipline — a feature the compiler will USE must ship
  one seed-generation before the compiler starts using it). No TS re-introduction.
- **Local regeneration**: `cargo build --release` in `scripts/vl-host`, then
  `scripts/fetch-seed.sh`, then `scripts/refresh-compiler.sh`.
