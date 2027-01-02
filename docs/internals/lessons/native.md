# Lessons: the native backend

Read before changing `compiler/native/`, `tools/vl/` or `vl build --target`. How it works: [`native-code.md`](../../architecture/native-code.md). Decisions, order of work and what the driver lacks: [`native-backend-design.md`](../native-backend-design.md).

## Working on it

- Build the tool once: `vl build scripts/native.vl -o t.wasm --no-validate`. Then `<tool> build scripts/native.vl tool` natively takes 40 s, and a second round shows a wrong generator. `<tool> build tools/vl/native.vl <out>` builds the driver, after `vl run scripts/gen-std.vl`.
- `vl run t.wasm -- grade k/4`, four at once, compares all of `tests/cases` with the wasm build in a few minutes. `grade --moves` moves every new object at each allocation; `inspect-ends` passes its 10 s limit there.
- The quick loop is `tests/vl/native`: IR built by hand (`tests/vl/support/native_ir.vl`), 3 s. It must not import `compiler/ir_unit.vl`.
- One linked module alone: a file `tests/vl/core/x.test.vl` with `import {} from "./linked/native"`, run with `VL_TEST_TMP`, `VL_BIN` and `VL_COMPILER_WASM` set. Delete it afterwards.
- The best single test is the compiler: it builds `compiler/entry.vl` to the same bytes as under wasmtime.
- Plant mistakes in the generator, each new mechanism with one of its own; each must end with a "step N" message of the checker. Of the first twelve, five went unseen because no program reached them. Include distances that are not multiples of 8.
- Compare wasm output with a compiler built from the same merge base. `seed-latest` is older than master.
- After `refresh --quick`, the compare in `optimize-seed.vl --native` fails: it needs a proven fixpoint.
- A driver keeps no results in the first two seconds after it was built. Set `VL_COMPILE_CACHE_TRACE=1` to see what it
  takes from the cache, and `VL_NO_CACHE=1` to time a compile. To try the cache, start the driver in place of the Rust host
  in `tests/vl/compile_cache_*.test.vl` (`VL_BIN`), and run folders of `tests/cases` twice, the second time under
  `VL_COMPILE_CACHE_VERIFY=1`.
- The seed tests (`tests/vl-seed`) run nightly only and are the one check that compiles the driver. Run them once by hand, not beside the linked tests.
- Programs that write or remove files run as another user in a throwaway folder (`setpriv --reuid 65534 --regid 65534 --clear-groups`). Never probe `removeTree` on `/` or `/tmp`.

## Generator and checker

- `machine.vl` checks places, not constants, flags or results. It sees 8 bytes per place, so a vector is two. It doesn't see an address handed to a call.
- An operation that starts to call a helper is added to `homes.vl:calls`, or live registers are lost. `homes.vl:lastsIn` says what a saved register keeps over a call.
- Native skips the wasm link step. What that step did on the side, such as flat types and the refusal of an export named `memory`, is called for it.
- `raw.vl` turns list, text and map operations into raw steps. Whatever `copyRun` copies in place is spelled out again (`Spell.one`).
- `array.copy` asks its bounds and a new array stops at a length below 0: sums of lengths wrap, and the limits of wasm engines hide that.
- A loop that begins with a test the flags can say (`numbers.vl:isTest`) has it at the end. Loops and functions start at a multiple of 64 (`x64.vl:toLine`): either alone gains little, and a bad place costs up to a factor of 2. A new kind of loop is looked at in the disassembly: its branch back goes behind the filler, not before it.
- A copied tail call keeps its caller's frame, and calls that come with a copy are not copied into again. Test early returns inside an `if` or `match` that gives a value.
- A pass that copies, replaces or drops a statement moves its source lines. Nothing checks that, and `grade` trusts wasm's lines: add exact frames to `tests/vl/core/linked/native.vl`.
- A new routine of the runtime begins with `enter`, not `bind`. "A place with two ways back" means that one label is reached with two stack depths.
- Wasm asks an atomic's alignment before its end, and does not fix the sign of a NaN.

## Collector

- Element writes and copies of references go through `putRef` or a sibling. Following starts from marks for exact places, not cards.
- 4 MB for new objects, growing to 32 MB by stack depth or by what the last collection kept. Larger areas don't make the compiler faster. The longest pause is about 0.3 s with 400 MB in use, and shortening it needs another design.
- Tests of the heap's end need a second collection that fills the last block again. A program without constants reaches cases that others don't. Small heaps need 128 blocks or a smaller area for new objects.
- A wrong liveness set shows only if stale numbers lie on the stack; the tests built by hand in `tests/vl/native/objects.vl` put them there.
- Following a list in ascending memory order is 2.5 times slower than descending, with any collector.

## Where its time goes

- The compiler building itself: types 48%, shared form and its optimizations 18%, collector 13%, check of the machine code 2.5%, machine code 7%. A small program spends most on parsing and types.
- Keys of units are about 10% of that build, and a native build keeps nothing that needs them. `shapes.vl:typeKey` tells types apart and stays.
- Objects that never leave their function are 7% of the self-build, those given back 34%. Each costs about 2 ns, so removing them gains little there; it matters for about 15 of 75 benchmarks.
- A literal of thousands of records builds in quadratic time and memory (suspects: the live sets in `frames.vl`, and `machine.vl`).
- Many small test files cost 100 ms each, since `linux.vl` and `tests.vl` are compiled again for each.
- Times vary by up to 30% between runs, and a program with identical code by 11%. Alternate the builds and look at the disassembly before believing a change.
- A few bytes more or less move all code behind them, which alone can change a benchmark by 5 to 20%. To tell a change from its placement, build each side in five or more layouts, by gaps of random size behind jumps (`x64.vl:jmp`), where they never run, and compare the means and the worst. Or give the old code do-nothing bytes as long as the new: if it gets as slow, the cause is the placement.

## Driver, processes and files

- A flag is read once, in `cli_args.vl:argsBuild`. The driver takes parsed fields from the compiler and never reads a flag by its spelling.
- A native build neither reads nor leaves the host's kept records of modules (`core_build.vl:keepClosed`). Test a new kind of build after a `vl run` of the same file, with a warm cache.
- std modules don't report their type errors in a build: `vl check compiler/native/linux.vl` alone. No export of `linux.vl` reaches programs unless `served.vl:SERVED_EXTERNS` names it.
- Compare the driver with the Rust host by running the same command lines through both: output, errors and exit code.
- `nextEnded` also tells of children that the process inherited. A program started beside others resets `SIGCHLD`, closes other files on exec and sets `PR_SET_PDEATHSIG`.
- Never tell how a program ended from its text. A small wasm module can be valid UTF-8, and a pipe can be read once.
- A running program can't be written over: remove the file and write it again.
- The driver for ARM runs under `qemu-aarch64-static`, registered with `binfmt_misc` so that it can start what it makes. There a program that can't start ends with 127, and `--profile` sees nothing, as that emulator has no `ptrace` and gives a child a copy of the memory. A whole ARM Linux in `qemu-system-aarch64` has neither fault, and runs `tests/vl` in about half an hour.

## Debug data and profiles

- To check line data: step through with `gdb` and compare its chain of callers with a shadow stack at every new address. To check `.debug_frame`: compare `readelf --debug-dump=frames-interp` with the stack depth followed through the disassembly. Only `_start` and `__trap__` may differ.
- `gdb` finds a position-independent program only if the code stands one page behind the headers.
- A profile is fair if a program with and without many short child processes gives the same samples for its own function. Stops of a traced program are waited for, not looked for once a tick.
- Leave `tools/vl/native_carried.vl` out of every `grep`: it is one line of 100 KB.
- A processor's operations are checked by comparing bytes: build `scripts/native.vl` before and after a change that should change none, and compare a hash of each program of `tests/cases`, with and without `--moves` and `--sizes`. A reference must never be compared with a short constant, and a narrow atomic on an `i64` takes its operand as an `i64`: only that comparison showed both.
