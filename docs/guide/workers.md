# One module in several workers over one shared memory

This guide shows how to run one VL module in an owner worker and several helper workers that
share one linear memory. It covers how to build and wire the memory, what each instance does
when it starts, where shared state lives, and the `std:atomic` operations that coordinate the
workers. The worked example is a band sum: helpers split a pass over a grid into horizontal
bands, and the result is the same for any number of helpers.

Only the **linear memory** is shared. Each instance keeps its own GC heap and its own
globals, so lists, strings and records never cross between workers. What crosses is bytes in
a `Buf`. How a host should view a memory that can grow is in
[costs.md](costs.md#host-views-of-linear-memory).

## Build with `--import-memory` and `--shared-memory`

Build the module with both flags:

```sh
vl build sim.vl -o sim.wasm --import-memory --shared-memory=4096
```

`--shared-memory=<pages>` makes the memory shared, with a maximum of that many 64 KiB pages.
`--import-memory` makes the module import the memory as `env.memory` instead of creating its
own. You need both. With `--shared-memory` alone, each instance creates and exports its own
shared memory, so two instances share nothing. That build only suits a single instance whose
memory another thread reads.

The host creates the memory once and passes it, with the compiled module, to every worker:

```js
// Owner side: one memory, one compiled module, posted to every worker.
const memory = new WebAssembly.Memory({ initial: 1, maximum: 4096, shared: true });
const module = await WebAssembly.compile(bytes);
for (const w of workers) w.postMessage({ module, memory });

// In each worker:
const { exports } = await WebAssembly.instantiate(module, { env: { memory }, imports });
```

* A shared memory must have a `maximum`, and it must not be larger than the `<pages>` the
  module was built with.
* In a browser, `SharedArrayBuffer` exists only on a cross-origin isolated page (the
  COOP/COEP headers).
* `vl run --shared-memory=<pages>` runs a program over a shared memory, for testing in one
  process.

## Top-level code runs in every instance

A module's top-level code runs each time the module is instantiated, so it runs once in every
worker. You cannot skip it. Take this module:

```vl
import { Buffer } from "std:buffer"

let runs = 0
runs = runs + 1
const scratch = Buffer(16)

export function topRuns(): i32 { return runs }
export function scratchBase(): i32 { return scratch.base }
```

Instantiated twice over one memory, both instances answer `topRuns() == 1`: each has its own
`runs`. Each top-level `Buffer(16)` is a separate allocation at a different address.
Instantiating a module writes nothing else into the shared memory, so a second worker starting
up does not disturb what the first one wrote.

So **top-level code must not write shared state.** Put the setup in an exported function (the
`setup` below) that only the owner calls. It allocates the shared structures and returns one
address, the control block. The host passes that address to each helper. Values that each
instance can build for itself, such as constants and lookup tables in its own GC heap, are
fine at top level.

## Every worker may allocate

Under `--shared-memory`, `std:buffer`'s allocator keeps its position in the shared memory
itself (the first 8 bytes of the heap), and claims space atomically. So any instance may call
`Buffer`, and no two instances ever get overlapping `Buf`s. The first `Buf` starts 8 bytes
after `--heap-base`.

`bufferRelease(mark)` reclaims space only when the calling instance made every `Buf` since
`mark` itself, back to back. Otherwise it reclaims nothing and the space leaks. So a helper
releasing its scratch space can never free the owner's buffers.

## `std:atomic`

`std:atomic` provides atomic operations on an i32 word inside a `Buf`. Each one you import
works as a method, like `std:buffer`'s loads and stores; a name you did not import is not a
method:

| call | does | returns |
| --- | --- | --- |
| `b.atomicLoadI32(off)` | read the word | the word |
| `b.atomicStoreI32(off, v)` | write the word | nothing |
| `b.atomicAddI32(off, v)`, `Sub`, `And`, `Or` | `word = word op v` | the old word |
| `b.atomicExchangeI32(off, v)` | `word = v` | the old word |
| `b.atomicCompareExchangeI32(off, expected, v)` | `word = v` if it holds `expected` | the old word |
| `b.atomicWaitI32(off, expected)` | block while the word holds `expected`, until notified | `"woken"` or `"not-equal"` |
| `b.atomicNotify(off, count)` | wake up to `count` waiters on the word | how many it woke |

* Every operation is sequentially consistent.
* `off` is a byte offset into the `Buf`. A call traps unless `[off, off + 4)` is inside the
  `Buf` and `off` is a multiple of 4.
* `atomicWaitI32` traps on an unshared memory and on a browser's main thread. Only workers
  may block, so the owner must be a worker too.
* A wake does not promise the word changed. Always wait in a loop that re-reads it.
* There is no timeout, no barrier and no lock. Build them from these operations.

A barrier for `n` workers, in a `Buf` of two words:

```vl
import { Buf } from "std:buffer"
import {
  atomicAddI32,
  atomicLoadI32,
  atomicNotify,
  atomicStoreI32,
  atomicWaitI32,
} from "std:atomic"

// Word 0 counts arrivals this round, word 4 is the round number.
export function barrier(b: Buf, n: i32) {
  const round = b.atomicLoadI32(4)
  if b.atomicAddI32(0, 1) + 1 == n {
    b.atomicStoreI32(0, 0)
    b.atomicAddI32(4, 1)
    b.atomicNotify(4, n)
  } else {
    while b.atomicLoadI32(4) == round { b.atomicWaitI32(4, round) }
  }
}
```

The last worker to arrive resets the count, starts the next round and wakes the others.
Everyone else waits until the round number changes.

## The pattern: an owner, a job counter, and bands

The whole module is
[`tests/fixtures/shared-bands/bands.vl`](../../tests/fixtures/shared-bands/bands.vl). Its test
runs it with 0, 1, 2 and 3 helpers and checks every result against a serial version, bit for
bit.

* **The control block** is a `Buf` of i32 words: `GEN` (the tick that wakes helpers, -1 to
  stop), `TICK` (the tick a claimed band belongs to), `NEXT` (the job counter), `DONE` (bands
  finished), then the layout (`WIDTH`, `HEIGHT`, `BANDS`, and the addresses of the grid and the
  partial sums). The owner writes the layout in `setup`, before any helper starts.
* **The owner's `tick(ctl, t)`** stores `TICK = t`, then `DONE = 0`, then `NEXT = 0`, then
  `GEN = t`. It notifies `GEN`, works on bands itself, and waits on `DONE` until it equals
  `BANDS`.
* **A helper's `serve(ctl)`** waits on `GEN` until it changes. Then it claims bands with
  `band = atomicAddI32(NEXT, 1)` until the band number reaches `BANDS`. It runs each band and
  bumps `DONE`; the helper that finishes the last band notifies the owner. When `GEN` is -1,
  `serve` returns.
* **A helper starts from `GEN` 0, not from the current `GEN`.** Ticks start at 1, so no tick
  uses 0. A worker can start late, after a tick or even after `stop`. If it treated the
  current value as already seen, it would wait for a change that never comes. A late helper
  that finds no band left simply does nothing.
* **Read the tick after the claim.** A helper still busy with tick t can claim band 0 of tick
  t + 1 once the owner resets `NEXT`. That band must use t + 1. Because the owner stores
  `TICK` before `NEXT`, a claim that sees the reset also sees the new tick. Using the tick the
  helper was woken for would be a race.
* **Determinism.** Band b writes only its own rows and its own f64 partial sum. The owner adds
  the partials in band order. Which worker ran a band, and when, never affects the result, so
  every helper count gives the same bits. Floating-point addition is not associative, so a
  shared total updated as bands finish would not be deterministic.

Allocate the shared structures in `setup` and pass their addresses to the helpers. A helper
may still call `Buffer` for its own scratch space.
