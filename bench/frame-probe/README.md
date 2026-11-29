# The frame-time probe

The compiler review's item 4 (`docs/internals/compiler-review-2026-11-29.md` §2.4). The owner's
ruling on the native collector (ROADMAP, "Compiler review 2026-11-29: adopted items", row 16) read
these numbers: the collector is not redesigned, and `vl run` gains optional JS-engine executors
(`docs/internals/js-engine-executor-design.md`).

`probe.vl` holds 200,000 records and replaces each with a fresh one every frame, which is the
immutable-update style, for 600 frames. It times each frame with `nowMillis` and prints the mean,
the worst frame, and the frames over a 16 ms budget. `probe-static.vl` is the same loop beside
3,000,000 static records the frames never touch, kept alive. `run.sh` builds both and runs each
on wasmtime under `VL_GC=auto` and `VL_GC=refcount`, and under V8 (`bench/v8-run.ts`).

    bench/frame-probe/run.sh

## Measured 2026-11-29

Taken on master `3d14966e1` plus #10922, an unpinned 4-core box, three runs. Refcount ran once.

| probe | engine | mean frame | worst frame | frames over 16 ms |
| --- | --- | --: | --: | --: |
| 200k records | wasmtime `auto` (copying) | 2.6–2.7 ms | 13–22 ms | 0–1 of 600 |
| 200k records | wasmtime `refcount` | 27.7 ms | 469 ms | 581 of 600 |
| 200k records | V8 | 4.2–4.5 ms | 18–22 ms | 1–2 of 600 |
| + 3M static | wasmtime `auto` (copying) | 10.0–10.4 ms | 137–143 ms | 59 of 600 |
| + 3M static | wasmtime `refcount` | 14.9 ms | 164 ms | 43 of 600 |
| + 3M static | V8 | 3.7–3.9 ms | 24–37 ms | 1 of 600 |

The copying collector is stop-the-world and non-generational, so a pause is proportional to
everything alive, including a static world the frames never touch. With that world in place it
misses one frame in ten, against V8's one in 600. V8 is generational. Without the static world
the two are close. Reference counting misses nearly every frame on the plain probe.
