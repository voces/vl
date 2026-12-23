# `buffer-view-bounds` — what the typed-view bounds check costs in a hot loop

The measurement behind webcraft **P1.4** ("bounds-check ergonomics"). This directory is the
apparatus and the recorded numbers.

Not a `bench/run.sh` benchmark: there are no Rust/JS/Python twins to compare
against, because the question is not "how fast is VL" but "what does one VL
spelling cost against another VL spelling of the same loop". `bench/run.sh`
discovers `bench/<category>/<name>/meta.json` and never sees this directory.

## Running it

    bench/buffer-view-bounds/run.sh          # 17 kernels x 3 rungs, min-of-5
    VB_REPS=9 bench/buffer-view-bounds/run.sh
    VB_PIN=none bench/buffer-view-bounds/run.sh

Needs the release `vl` binary, `build/vl-compiler.wasm`, and a `wasm-opt` (it
refuses to run without one rather than silently measuring `-O0` three times).
Takes about 8 minutes at the default 5 reps.

## The kernels

Four SHAPES x three SPELLINGS, plus a fourth spelling on `scale`. Every source
runs N = 1,048,576 elements x R = 501 trips = 525,336,576 inner-loop iterations,
so the shapes are directly comparable per iteration.

| shape | the loop | accesses / iteration |
|---|---|---|
| `scale` | one f32 column, read-modify-write: `v[i] = v[i] * k` | 2 |
| `reduce` | one i32 column, read-only: `s = s + g[i]` | 1 |
| `axpy` | two views in one loop: `y[i] = y[i] + x[i] * dt` | 3 |
| `rows` | inner loop over one row of a 1024x1024 i32 grid: `g[rb + c]` | 2 |

| spelling | what it is | check? | calls / access |
|---|---|---|---|
| `view` | the fenced canonical — the typed-view bracket `v[i]` | yes | 2 |
| `accessor` | the same kernel as `v.getF32(i)` / `v.setF32(i, …)` | yes | 1 |
| `buf` | the unfenced twin — `Buf.loadF32`/`storeF32`, byte offsets | **no** | 1 |
| `hoist` | the fast pattern — base + count out of the loop, bare intrinsics | **no** | 0 |

`accessor` is what makes the check separable: it and `buf` execute the same one
call per access, and only one of them checks. `view` additionally pays the
bracket's forwarding hop (`"[]"` calls `getF32`), which both wasm-opt rungs
inline away.

`scale-seedtwice` is a fifth spelling on `scale`: `scale-view` with its idempotent seed helper
called twice, which keeps the module from collapsing into its driver. `gscale` holds the view in a
module `const`, as `view` and through the `*At` accessors.

## Method

- **Prebuilt modules.** `vl run <src>` carries ~300 ms of compile time; only
  `vl run <prebuilt.wasm>` measures the kernel.
- **An R=0 control build of every configuration**, from the identical source with
  the trip count zeroed. It allocates and seeds the same 4-8 MiB and runs no
  trips; its wall time is subtracted, which removes process startup,
  instantiation, memory growth and seeding.
- **Interleaved min-of-N** — the rep loop is outside the configuration loop, so a
  drifting machine perturbs every row equally.
- **The output of every run is asserted**, and each shape prints a value that
  differs between R>0 and R=0 (`scale` ends at 2.0 after an odd number of
  alternating x2 / x0.5 trips and at 1.0 with none; the others end at the trip
  count or at N x trips). A kernel that was optimized away reports as WRONG, not
  as fast. Belt and braces: a run must also exceed its own control by >=3x.
- **`vl build -O3` with no wasm-opt writes the UNOPTIMIZED module and exits 0**,
  so `VL_WASM_OPT` is set explicitly and every rung's module size is asserted to
  have moved off the unoptimized one.

## Recorded result

ns per inner-loop iteration, control subtracted, min-of-3 interleaved, pinned to two cores of a
4-core cloud VM. The first three columns are wasmtime via the Rust host; the last is the `-O`
module on V8 (`vl run --engine=node`).

| shape | spelling | (none) | `-O` | `-O3` | `-O`, V8 |
|---|---|---|---|---|---|
| scale | view | 0.878 | 0.614 | 0.529 | 0.491 |
| scale | accessor | 0.729 | 0.666 | 0.670 | |
| scale | buf | 0.591 | 0.636 | 0.630 | 0.490 |
| scale | hoist | 0.571 | 0.549 | 0.649 | 0.513 |
| scale | seedtwice | 0.882 | 0.667 | 0.661 | |
| reduce | view | 0.796 | 0.773 | 0.742 | 1.296 |
| reduce | buf | 0.570 | 0.500 | 0.520 | 0.593 |
| reduce | hoist | 0.375 | 0.299 | 0.376 | 0.326 |
| axpy | view | 2.317 | 0.819 | 0.591 | 0.760 |
| axpy | fencedhoist | 0.716 | 0.744 | 0.639 | 0.783 |
| axpy | buf | 0.716 | 0.816 | 0.680 | 0.610 |
| axpy | hoist | 0.707 | 0.649 | 0.719 | 0.526 |
| rows | view | 1.643 | 0.859 | 0.678 | 0.678 |
| rows | buf | 0.679 | 0.838 | 0.762 | 0.690 |
| rows | hoist | 0.656 | 0.630 | 0.801 | 0.640 |
| gscale | view | 2.116 | 0.797 | 0.751 | 0.981 |
| gscale | at | 0.814 | 0.730 | 0.668 | 0.725 |

`axpy-fencedhoist` is a control, not a spelling to copy: it checks each access with two signed
compares over a base and an extent held in locals, where `axpy-view` makes one unsigned compare.
`scale-seedtwice` is `scale-view` with its seed helper called twice, so the module does not
collapse into its driver.

**Noise floor:** two rows inside 20% of each other are level. What the table supports:

1. **With `-O` a checked view costs what the unchecked `Buf` accessors cost** in the loops that
   write, and up to 1.25x that on V8. `view_bounds_shape` pins why: every accessor is inlined, no loop reads the view's
   `base` or `length` again, and each access makes one compare.
2. **The check shows most in `reduce`**, whose body is one load and one add: 1.5x the unchecked
   loop on wasmtime and 2.2x on V8.
3. **Without an optimizer the bracket's forwarding call costs up to 3.2x.** `v.getF32(i)` and the
   `*At` accessors avoid it.

## What is pinned, and what is not

Timing cannot be gated in CI. What IS gated is the SHAPE the timing explains —
`tests/vl-opt/view_bounds_shape.test.vl` builds every kernel here at every rung
and counts the `unreachable` / `call` / `struct.get` instructions inside loops
against exact goldens, plus three contract assertions (the fence survives `-O3`,
the unfenced twin has no check, the fast pattern is bare). Those numbers are what
make the table above mean something rather than merely be true on one machine.

It also requires `scale-view` and `scale-seedtwice` to keep no view descriptor at
`-O3`.
