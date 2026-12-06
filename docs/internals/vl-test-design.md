# `vl test` v1 — as built

`docs/internals/test-runner-design.md` is the CHARTER: it owns the direction
(`*.test.vl` discovery, jest-shaped `describe`/`it`, files parallel / in-file
serial, per-test trap isolation, output capture, the reporter and exit codes) and
the long tail of chartered follow-ups. This document records what v1 actually
SHIPS, and — where the charter was written before `compiler/cli.vl` existed —
where the implementation diverges and why.

Sibling: `docs/internals/std-design.md` D5 owns the `std:test` surface;
`docs/internals/cli-design.md` owns the command-queue pump this rides on.

## Where the design was followed, and where it was reconciled

The charter's load-bearing claim — **policy in VL, mechanism in Rust** — is
honoured exactly. Three things about WHERE the VL lives changed, because the
charter predates the CLI pump landing.

### 1. The brain is `compiler/cli.vl`, not a separate `std/test/runner.vl`

The charter specifies a runner PROGRAM at `std/test/runner.vl`, compiled by the
seed at `vl test` startup, driven by a new `rnNextCmd()` command queue, with the
directory walk written against a raw `listDir` primitive.

Every one of those pieces now exists — in `compiler/cli.vl`, built for `vl check`
and `vl fmt`: `cliNext()` IS the command queue, `CMD_LIST_DIR` IS the raw
`listDir` primitive, and the VL-side recursive walk with its skip-list and glob
`--exclude` matching is already written on top of it, along with file sorting,
the print drain and the exit-code decision. `docs/internals/cli-design.md`
anticipated this explicitly: *"New subcommands (`test`) reuse the same pump
unchanged"*, and lists wasm execution as the one capability the protocol was
still missing (`CMD_RUN_WASM`).

So `vl test` is a third subcommand on the existing brain (`cliCmd == 2`) rather
than a second brain with a second protocol. What this buys, concretely: the
walk, the skip list, `--exclude`, sorting, the per-run module source cache, the
module fetch loop, diagnostic rendering, the print drain and the exit-code path
are all REUSED, not reimplemented. The runner's own new VL is ~330 lines.

What it costs, honestly:

- The runner is no longer "the first nontrivial VL *program* in the tree" — one
  of the charter's three stated reasons for the split (dogfooding). The other
  two (threads are not WASI; the Rust host is scheduled to shrink) are unaffected
  — the CLI brain is exactly the artifact that survives the H-M2 transition.
- Changing the runner means rebuilding the seed. That is already true of `check`
  and `fmt`, and the gates (`refresh-compiler.sh --prove-fixpoint`,
  `native-fixpoint.sh`) already cover it.

If the dogfooding argument is later judged to outweigh the reuse, the move is
mechanical: the state machine below is self-contained and its host commands are
already generic.

### 2. Compilation is VL-side; only EXECUTION crosses

The charter has the host compile test files ("the `*.test.vl` walker + file reads
as command executors"). Here the brain compiles each file itself — it is inside
the compiler, so `compileSrc()` is a direct call, and the module fetch loop that
resolves a test file's `std:` and relative imports is the same one `vl check`
already drives. This is what makes "a test file that does not compile is a
FAILING ENTRY and the run continues" fall out for free, with the compiler's real
positioned diagnostics, rather than needing a second diagnostic path in Rust.

### 3. `.only` is not spellable, so runner-side selection is the whole story

The charter keeps both halves of the focus story: `-t`/path filters AND jest's
`.only`/`.skip(reason)`. VL has no property access on a function value, so
`it.only` / `it.skip` cannot be written. v1 therefore ships:

- `-t <substring>` against the scope-qualified name — which the charter itself
  calls "the primary selection mechanism";
- `itSkip(name, body)` as the `#[ignore]`/`@Disabled` analog.

`.only` and `--forbid-only` wait on a language feature, not on runner work.

## The protocol

Three commands, all additions to the existing pump (`compiler/cli.vl` ↔
`scripts/vl-host/src/main.rs`):

| code | command | the host's job |
| ---- | ------- | -------------- |
| 7 | `CMD_TEST_STASH` | keep the module the brain just emitted (read off the driver's own `rbyteLen`/`rbyteAt`/`rbyteStore` channel, exactly as `vl build` does) |
| 8 | `CMD_TEST_COLLECT` | load + instantiate every stashed module across the pool, read each registry back, commit them in stash order |
| 9 | `CMD_TEST_RUN` | read the plan, run it across the pool, commit each outcome |
| 11 | `CMD_TEST_ENQUEUE` | queue one discovered file for the compile pool |
| 12 | `CMD_TEST_COMPILE` | compile every queued file in a fresh compiler instance each, across the pool; commit each outcome (stashed, or the file's report entry) in queue order |

The brain's phases:

1. **Discover** — the shared walk with a `*.test.vl` predicate (`cliEndsTestVl`).
2. **Compile** — with a host that staged a pool, every file is queued
   (`CMD_TEST_ENQUEUE`) and compiled in a fresh instance of its own (`CMD_TEST_COMPILE`,
   §"The compile pool"); `--jobs 1` is a pool of one. Otherwise one file at a time in
   this instance: read → resolve imports → `compileSrc()` → `CMD_TEST_STASH`.
   Either way a nonzero rc records the rendered diagnostics as that file's one
   report entry and the run moves on.
3. **Collect** — `CMD_TEST_COLLECT`. Instantiating a test module RUNS its start
   function, which is the registration pass; the host then reads
   `vltCount`/`vltNameLen`/`vltNameAt`/`vltSkipped` and commits the registry.
4. **Plan** — apply `-t`. Two-phase, exactly as the charter argues: the tree
   exists before anything runs, so filtering is single-pass.
5. **Run** — `CMD_TEST_RUN`. One instance per file; the file's selected tests run
   serially in it; files run concurrently.
6. **Report + exit** — deterministic order (files sorted, tests in registration
   order) however the pool scheduled them.

### The appended protocol re-export

A test file does not write any boilerplate. Before compiling one, the brain
APPENDS

```
export { vltCount, vltNameLen, vltNameAt, vltSkipped, vltRun, vltFailLen, vltFailAt } from "std:test"
```

to its source. Appending (never prepending) leaves every diagnostic position in
the user's file untouched — the meta-test asserts that a compile error in
`broken.test.vl` still reports at `7:10`.

Consequence worth knowing: a test file that defines its own `vltCount` gets a
duplicate-export error, which surfaces as that file's compile failure like any
other.

### Failure messages are structural, not scraped

A failing matcher records its rendered message in a `std:test` module global and
then `__trap__()`s. The host catches the trap for that call and reads the message
back off the (unwound but intact) instance via `vltFailLen`/`vltFailAt`. A trap
carrying no recorded message — a raw `__trap__()`, an out-of-bounds index — falls
back to the engine's own trap text. This is why the report says
`expected 7 to equal 8` rather than `wasm trap: unreachable`.

**Since 2026-09-01 that message carries WHERE, on a second line** (track-caller —
ROADMAP §Next, `std/test.vl`'s `CallerLoc` header block):

    FAIL fails an assertion
         expected 7 to equal 8
           at /abs/path/fail.test.vl:11:13

The position is the failing MATCHER's own call site, filled by the compiler
through each matcher's trailing `caller: CallerLoc = __callsite__` default
(owner ruling 2026-09-02 — it anchored at `expect` for one day before that).
Four properties the rest of the system depends on:

* **The sentence above it is byte-identical to what v2 shipped.** The location is
  a SEPARATE LINE, not a suffix, so every message pin stayed a prefix match and
  a machine reader matches the location ANCHORED rather than sniffing the tail of
  a line that ends in a rendered operand (which is arbitrary user text).
* **`fail(msg)` and a raw trap carry NO location**, by construction — there is no
  matcher behind them. Readers must treat its absence as normal.
* **The file may not be the test's.** A helper that asserts without forwarding
  its own `caller` to the matcher reports its own line, in its own module. One
  hop, never a chain.
* **The LINE may not be the `expect`'s.** A chain broken over lines anchors on
  the matcher, which is the whole point of the move: in

      expect(build(cfg))
        .toEqual(want)

  the `expect` line is setup and the `.toEqual` line is the assertion.

### Isolation

After a trap the host RE-INSTANTIATES the module before the next test. The
registration pass replays deterministically, so test indices are stable and the
next test starts from clean module state. This is the charter's stated recovery
and it is what the meta-test's `trap.test.vl` proves: two tests trap and the test
declared after them still runs and passes.

### Parallelism

`std::thread::scope` over an atomic cursor (`parallel_map`), no new host
dependency — the host's whole dependency list is still wasmtime + anyhow. Both
phases use it, so the Cranelift compile of each test module is parallel too.
`--jobs N`, defaulting to `available_parallelism()`.

**One engine, both phases.** A `Module` belongs to the `Engine` that compiled it.
Building a second engine for the run phase fails at instantiation with
`incompatible import type for imports::__print_i32__` — the import types are
structurally identical but engine-local, so the error names the print ABI and is
nothing to do with it. `test_engine()` builds one lazily and shares it.

### The compile pool

A compile is the whole state of one compiler instance — the arena, the checker's
tables, the emitter's — so compiling files concurrently needs more instances, and
instances are the host's. Until SP-041 (sunpa, 2026-10) the brain compiled every
file itself, serially, while only collection and the runs were parallel: `vl test`
over N files that import one large module paid N full compiles end to end.

**Shape.** The brain still owns discovery, the order and the report. It queues each
file, then asks for the compile; the host starts up to `test_compile_workers()`
fresh instances of the SAME compiled seed module on the SAME engine (no second
sidecar load), and drives each through this state machine in COMPILE-ONE mode
(`cliTestPoolStage(2)`): the worker reads its file and imports, compiles, and ends
with either `CMD_TEST_STASH` (exit 0) or its file's report entry in `cliCmdData`
(exit 1). The host stashes the modules and commits the outcomes in queue order, so
stash order, registry attribution and the report are exactly the serial path's —
`tests/vl-instruments/test_runner.test.vl` asserts the report is byte-identical to the
one-instance compile's (under `$VL_FUEL`) and to `--jobs 1`'s over the mixed fixture set, and that a module two test files import is FRESH in
each. A compiler failure (a trap inside a worker) fails the run as the serial
compile would, naming the first such file in queue order.

**Worker count.** `--jobs`, else one per core, no more than the file count, and no
more than half the memory headroom divided by `TEST_COMPILE_BUDGET` (1 GiB): each
worker is a whole compiler heap, and the wide box is not always the empty one. The
headroom (`memory_headroom`) is the smaller of `/proc/meminfo`'s `MemAvailable` and
the cgroup v2 headroom, `memory.max` minus `memory.current`, when `memory.max` is not
`max` — so a container's limit counts as much as the machine's. Where neither can be
read (off Linux), the pool is capped at 4 workers (`TEST_COMPILE_UNMEASURED_CAP`).

**Worker threads.** Each worker thread is spawned with `MAIN_THREAD_STACK`, because
the seed engine's wasm stack is sized for the thread `main` runs on. If the OS refuses
that reservation no smaller thread is started in its place — a 2 MiB native stack
under a 512 MiB wasm stack aborts the process where a deep compile should trap. The
workers that did start drain the queue, and with none started the calling thread
compiles every file. The runner test pins both halves: a 3,000-deep expression
compiles in a pool worker, and under `VL_SEED_STACK=default` it traps into the same
exit-70 banner, naming the same file, pooled and serial.
`--jobs 1` and a one-file run are pools of one worker: each file is a compile-cache
action, at one extra instance per compiled file (+3% CPU on a cold `tests/vl`, and half
the warm cost). `$VL_FUEL` and `$VL_PROFILE_GUEST` keep the single-instance path, because
both read the one pump store and a pool would move the compile out of their sight.

**Measured** 2026-10-06 (24 cores, load ~4, `VL_TEST_TRACE=1`, warm `.cwasm`):

| run | before | after | peak RSS before → after |
| --- | --- | --- | --- |
| SP-041 reproducer, `vl test a.test.vl` | 3.65 s | 3.65 s | 581 MB |
| SP-041 reproducer, `vl test .` (2 files) | 7.16 s | 3.79 s | 592 MB → 1.10 GB |
| sunpa `vl test src/` (3 files, 36 tests) | 33.4 s | 25.7 s | 589 MB → 572 MB |

sunpa's run is now bounded by its one large file: `rules.test.vl` alone is 25.1 s,
and the other two compile in 0.2–0.4 s beside it. Splitting that file no longer
multiplies the wall clock, only CPU and memory. Each pooled compile of the
reproducer adds about 0.5 GB of peak RSS.

**Not done here, and why.** Compiling a module SHARED by several test files once
per run needs either separate compilation (VL compiles a whole program at a time)
or one module for all of a run's test files, and the second changes what a test
file can observe: whole-program inference would see every test file's uses at
once, and another file's top level would run in each instance unless the
compiler learns to gate it. That is an owner decision (ROADMAP Track C,
`C-test-shared-compile`); the shared-state fixture above is the property any
answer has to keep.

## The `std:test` tail-type rule

This is the sharpest edge in the surface, and it is a LANGUAGE property, not a
runner choice. A VL function's result type is its TAIL statement's, and a test
body is typed `() => void`. The statements that yield nothing are: a call to a
void function, a `while`, a `const` declaration, and an `if` whose branches are
void. An assignment and a `.push` both YIELD A VALUE.

So `it("x", () => { expect(1).toEqual(1) })` typechecks (the matchers are void by
construction — each one's tail is a call to `vltAdjudicate`), while
`beforeEach(() => { hits = hits + 1 })` does not:

```
argument 1: expected () -> void, got () -> i32
```

`std:test` exports `done()`, a void no-op, as the documented terminator:
`beforeEach(() => { hits = hits + 1  done() })`.

## Known gaps (v1)

0. **`vl fmt`'s trailing-lambda rule — CLOSED.** The runner PR filed this as its
   top follow-up: `vl fmt` exploded a call with a BLOCK-bodied lambda argument
   into a vertical argument list STRUCTURALLY, not on width, so a 34-column
   `it("adds", () => { … })` became six lines and every table-driven test file
   was disfigured.

   Shipped as the trailing-lambda exception — when the FINAL argument of a call
   is a block-bodied lambda, the preceding arguments all fit on one line, and the
   head line fits `fmtWidth`, the call hugs:

   ```
   it("adds", () => {
     expect(1 + 1).toEqual(2)
   })
   ```

   The three design questions this section deferred (only the last argument? two
   lambdas? a lambda followed by another argument?) are answered with a ruling
   and a corpus measurement each in
   `docs/internals/fmt-trailing-lambda-design.md`; they turned out to be one
   guard set, not three rules. Blast radius on the gated tree was ZERO.

   The fixtures under `tests/fixtures/vl-test*/` are therefore now `vl fmt`-clean
   AS WRITTEN — the readable form IS the canonical form — and
   `tests/vl/fmt_cli_*.test.vl` pins that, so a regression in the rule reddens there
   rather than silently disfiguring every test file again.
1. **Void-return covariance on function values.** The wart above. The fix is not
   a relaxed check: the array's element type IS the interned `$fnsig`, so a
   `() => i32` closure in a `(() => void)[]` needs a real coercion at the store,
   with the call site dropping the result. Worth doing — every user meets this —
   but it is emitter work, not runner work.
2. **f64 has no failure rendering.** CLOSED (diderven DV-902): `vltShow` renders
   an f64 operand through `std:fmt`'s `toString`, so the message reads
   `expected 0.5 to equal 1` and nothing is echoed into the captured output.
3. **No per-test timings in the report.** The charter's sample output carries
   them. Omitted deliberately in v1 so the report is byte-deterministic and the
   meta-test can assert it whole; wasmtime epoch interruption (which the
   `$VL_PROFILE_GUEST` path already configures) is the mechanism when per-test
   TIMEOUTS land, and timings ride in with it.
4. **No `dot` reporter, no watch mode.** Charter follow-ups. The output flags
   are in (#1347):
   - `--show-output` (diderven DV-903) prints a PASSING test's captured output
     under its `ok` line, in the same block a failure uses.
   - `--no-capture` is the host's sink streaming to stdout, each test headed by
     `=== RUN  <file>: <name>` so a hang shows where it stopped. It runs one file
     and one test at a time, so `--jobs` above 1 is a usage error: the flag
     constrains the schedule, never the machine's core count. Collection runs
     every top level before the first test, so their output comes first.
   - `--json` writes one document to stdout in place of the report:
     `{files: [{path, error, output, tests: [{name, status, message, output}]}],
     passed, failed, skipped}`, where `error` is null or `{stage, message}` with
     `stage` "compile" or "top level". It carries every test's output, so a
     consumer filters instead of asking for a verbosity. It is a usage error
     beside `--no-capture`, which writes to the same stdout.
   - **A file's top level** is captured during collection (#1346) and reported as
     the file's own `--- top-level output ---` block under its header, attributed
     to no test. It follows the test rule: shown when the file has a failure
     (output printed before a top-level trap included), else only under
     `--show-output`.
5. **`beforeAll`/`afterAll` are absent.** `beforeEach`/`afterEach` ship;
   file-level one-shot setup is expressible today as module top-level code,
   which runs once at instantiation.
6. **A test file that imports another test file** merges both registries (whole-
   program merge), so the importer reports the imported file's tests too. Legal,
   surprising, and untested — treat `*.test.vl` as leaves.
7. **No source location — CLOSED 2026-09-01 (track-caller).** v1 identified a
   failure by test name plus rendered message and nothing more; the failing
   MATCHER now reports its own call site (§"Failure messages are structural"
   above — it was `expect`'s until the 2026-09-02 ruling moved it), which is
   what the editor anchors its `TestMessage` on. What is still open under it, and
   each is a surface decision rather than a blocked one: `fail(msg)` takes no
   location, `it`/`describe` keep their signatures, and there is no
   `path.test.vl:42` LINE TARGETING on the CLI — the position is reported, not
   yet accepted as a filter (the runner's `-t` still matches names only).

## Measurement

`tests/vl-instruments/test_runner.test.vl` drives the real binary over
`tests/fixtures/vl-test/` (green, failing, trapping, non-compiling) and
`tests/fixtures/vl-test-parallel/` (four ~80 ms tests), asserting the report
text, all three exit codes, isolation-after-trap, `-t`, discovery (including that
a plain `.vl` and a bare `test.vl` are NOT collected and `node_modules` is not
walked), and that files are really SCHEDULED concurrently.

### The scheduling witness

The parallelism claim is gated on the schedule itself, not on a wall-clock proxy.
Under `$VL_TEST_TRACE=1` the host stamps each file's compile/collect/run interval
(`test_trace_stamp`; `compile` only for a pooled compile), and the test asserts both
sides: `--jobs 4` runs all four files concurrently (peak overlap 4) and `--jobs 1`
runs them one at a time (peak overlap 1). The compile stamps are graded the same
way, at peak overlap of at least 2, since the memory cap may honestly allow fewer
than four compilers on a small runner.

This replaced a ratio assertion — "`--jobs 4` finishes in under 70% of `--jobs
1`'s wall clock" — on 2026-08-16. Wall clock measures scheduling **times the free
CPU the box has**, so it cannot separate the regression it guards (a silent
fallback to serial) from a merely busy runner: both read ~1.0. It flaked twice on
2026-08-04, on master and on an unrelated PR, under the `deno test --parallel`
sweep that puts ~1,876 subprocess-spawning cases against 4 vCPUs — and it also
failed on an *idle* 24-core box, because the parallel leg ran first and absorbed
the one-time wasmtime compile of the seed. Overlap has neither failure mode:
contention makes each file take longer, which **widens** the overlap.
