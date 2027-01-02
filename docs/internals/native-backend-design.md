# Native backend design

VL compiles its own machine code, so `vl` ships with neither Rust nor wasmtime. The wasm backend stays: a browser runs
only wasm, so native is a second target beside it, never a replacement.

What works today is in [`native-code`](../architecture/native-code.md). This page holds the decisions for the rest,
how hard each is to undo, what was rejected, and the order of work.

## Pipeline

```
closed Logical IR ──► machine form per function ──► x86-64 / aarch64 encoder ──► ELF / Mach-O / PE writer
                 └──► wasm (browser target)
```

- **Input.** The native backend lowers closed Logical IR (`compiler/core/closed.vl`) directly. WasmGC's physical
  choices (`rec`-group heap indices, `$uBox`, `funcref` tables, `stackify`) stay in the wasm backend. What each kind
  of object holds is data (`compiler/heap_types.vl`), and so are the starting values of a module.
- **Machine form.** A small list per function, filled by the walk that chooses instructions: what each instruction
  reads and writes, which registers a call destroys, where jumps go, which other places it names. It does no
  optimization. A checker reads it and proves that every value is where its next use expects it, also after a
  collection. Both processors use it.
- **Operations.** A processor is a value: its registers, and a function for each operation, which is named by its meaning and
  takes places and constants. It writes the bytes, and a step of the machine form for each instruction that it writes.
  The shared code says what to do and where the operands are, never how: it sees no flags, no form of address and no
  question which processor it is. So the checker reads what was really written.
- **Shared operations.** Operations on lists, text and maps are written once, in Logical IR: every runtime helper
  (`compiler/gen_helpers.vl:tailHelpFnCode`) is an `IrFn` over records, arrays and references. Six operations on
  arrays stay an instruction of each target, because a loop over `array.get` is much slower in wasm: a new array of
  zeros (`array.new_default`), of one value (`array.new`) and of given parts (`array.new_fixed`), and in one that is
  there a copy (`array.copy`), a fill (`array.fill`) and constant bytes (`array.init_data`).
  Joins and appends of text are such helpers too, with up to 5 results. A slice of text and its compare with a literal
  are written where they are used, from the same form (`compiler/ir_text_help.vl`,
  `compiler/ir_lower.vl:irLowerInPlace`).
  What else a function does where it uses a list, map or text is written in the wasm lowering (`compiler/ir_lower.vl`,
  `compiler/ir_lower_ref.vl`): short sequences for bounds checks, pushes, literals and the calls of helpers.
  None of them needs an array operation beside the six and reading, writing and measuring one.
- **Optimizations** run on Logical IR, ahead of both targets. Copying small functions into their callers comes first,
  because native code has no `wasm-opt` ([`ir-loops`](../architecture/ir-loops.md), "Calls").

## Decisions

"Trap door" means that programs, or all generated code, come to depend on the choice.

| decision | choice | undo |
|---|---|---|
| size of references and header | 4 bytes each, set in one table; 8 can be built | trap door |
| may objects move | yes, from the first collector | trap door |
| addresses into the middle of an object | good until the next call or new object, never stored in an object | trap door |
| writing a reference into an object | one function of the compiler makes every such write | trap door |
| module variables | reached through one reserved register | trap door |
| what threads share | raw memory only; records are copied | trap door |
| waiting | other work runs only among tasks the program started; the compiler shows which functions may wait | trap door |
| VL code run by the collector | none | trap door |
| calls | the caller reserves and frees the space for arguments; every function ends in a plain return | trap door |
| heap | 16 GB and a start address per thread, made of blocks | medium |
| collector | an area for new objects; old ones marked when half as many again | medium |
| raw memory (`std:buffer`) | apart from objects, one budget for both; positions stay `i32` | medium |
| references over a call | in the frame; numbers may stay in registers | medium |
| input and output | calls that wait first, an event loop under tasks later | medium |
| kept build results | whole programs first, then functions with all they depend on | medium |
| errors | tested in the code, no signal handlers | easy |

Two of them are recommendations that the spec doesn't state yet: the rule for waiting, and what threads share. Neither
is needed before step 13.

### Size of references and header

```vl
type Node = { value: i32, next: Node | null }
```

With 8-byte references and header a `Node` takes 24 bytes, with 4 and 4 it takes 16. A reference is a distance from
the start of the thread's heap in steps of 8 bytes. That reaches 32 GB.

| header + reference | allocated in a self-build | in use |
|---|---|---|
| 4 + 4 | 12.6 GB | 341 MB |
| 8 + 4, an array's length in the header | 14.2 GB | 377 MB |
| 8 + 4, the length behind it | 14.8 GB | 386 MB |
| 8 + 8, the length in the header | 16.3 GB | 447 MB |
| 12 + 4 (wasmtime) | 15.5 GB | 399 MB |

One table holds both sizes, and the header has 4 bytes. With 8 no program ran faster (see "Measurements"), and a
self-build allocates 13% more. Arrays take the same with both, since the length fills the rest of a header of 8. Of the
1.6 GB between the two, 1.2 are the headers of lists: a reference and two numbers behind a type take 16 bytes, and 24
behind a header of 8. If a list kept its length there too, 4% would be left, for a header that says nothing more.

A small set of programs runs with 8 + 8 in the tests, one of them in blocks that 4 bytes don't reach, and
`scripts/native.vl` builds all three. A public flag for 8-byte references waits until a program needs more than 14 GB.

The header has 24 bits for the type, of which 23 are used, so that it is no negative number. One bit each says: has
moved (the new place is in the second 4 bytes), doesn't move. Six are free. There is no identity number in it: a type used as a key by identity gets a hidden field,
which wasm needs too.

### Moving objects

An address says nothing about identity, and C never gets one. At every call the compiler records which frame slots
hold references. A slot is on that list only if it was written on every way to the call; otherwise it is cleared at
the start of the function. A test mode moves every object at each allocation and fills the old place with rubbish.

```vl
for item in items { out.push({ name: item.name }) } // `push` may move `items`
```

A loop that calls something keeps the list and a position, not an address. Part of a list or text is always the object
plus a position, also when stored. A loop that calls nothing and makes nothing may keep the address of the elements: one
instruction can't name the heap's start, the object and the element at once. The checker forgets every such address, and all that is calculated from one, at each call and new object, so a later read of it is a mistake that it finds, and so is storing one in an object. It doesn't see one that a function hands to another.

### Arrays

What lists, texts and maps keep their elements in:

- **What the collector knows of a type.** For a record its size and where its references are; for an array how wide an
  element is, where the first one stands, and whether they are references. The length is right behind the header, where
  a moved object says its new place, so it is read before that is written.
- **Arrays without references** are marked by their header alone. In a self-build they are 83 of 108 million arrays, and
  half of the bytes in use.
- **Arrays over 128 KiB** get pages of 32 KiB of their own and don't move. The first live bit says whether a
  marking reached one, and its pages are free otherwise. They count for when the next marking comes. A self-build makes 1,124 of them, and they are 103 of the 341 MB in use. Whole blocks of 1 MiB for
  each took half as much memory again where 550 lists of 256 KB are in use. Every other object is at most an eighth of a block,
  so what a full area leaves fits in eight sevenths as many blocks, which stay free for it.
- **Growth of a list** is code behind the function, like a new object that finds no room. So a `push` that finds room is
  no call, and the list stays in its register.
- **Several references at once** (`array.copy` into an array that the program had) are one write, told the array and the
  stretch. So is the first filling of an array over 128 KiB once a collector looks only at new objects, since it isn't
  made among those.

### Writes of references

```vl
const list: Node = { value: 1, next: null }
function append(n: i32) { list.next = { value: n, next: list.next } }
```

A collector that looks only at new objects has to hear of this write. One function of the compiler makes all of them
and is told the object, the place and the value; filling a record that was just made is not such a write. Where the value
is a new object and `list` is not, it marks that one place. `list` is a constant that doesn't move, yet it points to a
record that does, so a marking of old objects starts from the stack, all module variables and the constants with a
reference that can change, and one of new objects from the stack, the variables and the marks. The others refer to
constants for good. In the compiler those are about 11,000 objects, most of them texts.

### Registers and variables

`r15` holds the thread's block (module variables, stack limit, print buffer), `r14` the start of the heap, `rbp` a
real frame pointer. On ARM `x18` stays unused. Code, constants and jump tables are reached relative to the running
instruction, so a program loads at any address.

### Threads

Each thread has its own objects, variables and collector. Threads share `std:buffer` memory and send records as
copies. WebAssembly has no shared objects, so sharing them would split the language. Data that can never change could
be shared later, by showing the same memory at the same distance from each thread's start. It would be freed only at
the end of the program, or by a pause of all threads.

### Waiting

```vl
function addSize(address: string) {
  const size = await downloadSize(address) // other code runs until the answer is there
  total += size
}
```

A function that waits is cut into pieces on every target ([waiting.md](../architecture/core/waiting.md)). What it still needs
goes into a record at an `await`, so a waiting function keeps no stack, and no host has to pause anything. The native
program runs what can go on from the loop that also hands out its timers and connections.

### Collection and cleanup

The collector never runs VL code. A form that closes something at the end of a block comes before the first `std`
function that hands out something to close.

### Calls

The compiler's own code depends on calls at the end of a function using no stack, whatever the two functions take. The
spec doesn't promise it. The caller reserves the largest space that a chain of such calls needs. In the compiler, 368
of 21,738 functions reserve more than their own arguments take, about three slots each. A function's code therefore
depends on its callees, which a kept result has to record. Up to four results may come back in registers.

## Runtime in VL

- **Collector.** An area of 4 MB for new objects. What survives it goes to the old objects, which don't
  move: they are marked once there are half as many again as the last time, and new old ones fill the holes. How it works
  is in [`native-code`](../architecture/native-code.md), and what each size costs in "Measurements".
- **Constants** are copied from the file into a part of the heap that doesn't move, because a 4-byte reference can't
  point into the file.
- **Out of memory.** The program ends with the error, never with a heap half moved. Where the system refuses the large
  stretch of addresses, the program takes a smaller one. A checker makes sure that nothing the allocator and the
  collector call can allocate.
- **Deep stacks.** Each collection reads the whole stack. Where that is over 1 MB, new objects get four times as much
  room as the stack takes, up to 32 MB, so reading it stays in proportion to what the program makes. They get eight times
  what the last collection copied too, so a program that builds something large copies it less often.
- **Traps.** Explicit checks. The message and the source line are those of the wasm target. A trap ends the program,
  also from a worker.
- **Frames.** One set of facts per function gives the collector's lists, the source lines and the system's unwind
  tables.
- **System calls.** Direct on Linux, `libSystem` on macOS, `kernel32` on Windows, all through one kind of crossing.
  Each says whether it may wait and which memory it uses until when. Programs are started without plain `fork`. Native
  code has the user's full rights.
- **Counters.** A build that counts what it executes replaces wasmtime's fuel in the gates. The unit is a byte of machine
  code: each body of statements adds its own length, known once it is written, to a word of the thread's block. Of 156
  tests of how compile time grows (`tests/vl-scaling`), 152 pass with such a compiler and the limits set for fuel, and
  the other four measure memory, which needs a counter of its own. It gives the same number on every run with the same
  arguments, and costs no time that shows. What a wasm module costs is for a count inside the module, as
  `scripts/alloc-census.vl` has for allocations, so that any engine gives it.

## Host tool logic in VL (stage H)

The compiler in VL parses every command line and owns help, messages, the build steps, the `-O` chain, source maps,
`vl addr2line` and `vl test`'s plan and report ([`cli-pump`](../architecture/cli-pump.md)). The native host is
`scripts/vl-host`, about 10,000 lines of Rust with its tests. By what each part waits for:

| part | about | waits for |
|---|---|---|
| the engine: configuration, the compiler's own calls, collectors, stacks, fuel, profilers, traps, the instance and value plumbing, `std:wasm`'s guests, the names in a validator's message | 3,300 lines | native code, which has no engine; `std:wasm` and the validator's message need an answer of their own there |
| the caches of machine code (seed, functions, programs) and finding the seed | 1,550 | native code, which has neither |
| the floor beneath `std` (`fs`, `args`, `env`, `process`, `io`, clocks) | 1,350 | native code, which makes system calls |
| the pump: reading, writing and running tools for the compiler | 1,000 | native code; `tools/vl/driver.vl` is its replacement |
| `vl test`, `vl check` and `--batch` on several workers | 900 | native code; the native driver starts copies of itself |
| the compile cache and the kept records | 900 | native code; `tools/vl/compile_cache.vl` is the cache of the native driver, which keeps no records on disk |
| JavaScript engines (`--engine=node`) | 450 | nothing: `tools/vl/engine.vl` does it in the native driver |
| finding `std` and a module's root | 500 | native code; the driver does both |

**The driver.** `tools/vl/driver.vl` is the compiler and a host for it in one VL program, on `std` and one row of the
floor. It has two builds. `tools/vl/main.vl` runs on any engine that serves the floor, runs no programs, and builds
itself byte for byte. `tools/vl/native.vl` is `vl` for x86-64 Linux: it also has the native backend, and runs programs
as processes. `compiler/entry.vl` is a third build of the compiler and imports nothing, for the editor, the playground
and the Rust host.

```sh
vl build tools/vl/main.vl -o vlc.wasm
vl run vlc.wasm -- build tools/vl/main.vl -o vlc2.wasm
vl run scripts/native.vl -- build tools/vl/native.vl vl2
vl2 run program.vl
```

**`vl build --target=linux-x64`** writes a program to a file, in the driver and in the `vl` that people download, whose
compiler holds the native backend (`tools/vl/linux_target.vl`). The compiler writes the whole file, so the command is the
same on every system. The backend takes about 0.5 MB of a download of 27.

**`vl run`** hands the program to the system in memory (`linux.vl:become`), where it takes the place of the driver. So
streams, signals and the exit code are the program's own, no file is written, and a small program compiles and ends in
70 ms.

**Copies.** `vl test` and `vl run --batch` start copies of the driver to write the programs of their files, as many as
there are processors and as the free memory allows. A copy pauses once it is done with a file, which wakes the driver,
and goes on with the next that it is given (`native.vl:Copy`). It keeps what it checked of each module as records
([`core-reuse`](../architecture/core/reuse.md)), so `std`, `linux.vl` and `tests.vl` are checked once in each copy; the
code of a program is made anew. The bytes are those of a copy that compiled nothing before. A file that ends a copy
which had others before it is tried again in a fresh one, and one that ends a fresh copy costs that file. The driver
writes a copy's next command line to a file (`.next`), and the copy writes one when it is done (`.done`): a pause or a
wake alone says nothing, as Ctrl-Z and `fg` cause both. A copy with more than 512 MB goes on with no other file, and
one whose starter is gone ends.

**`vl test`** starts the program of each file once it is written, as many at once as there are processors
(`linux.vl:startBeside`, `nextEnded`). The program runs its tests and reports each to a file, and one started anew goes
on behind a test that ended it. Only a call of `exit` puts that into the report, so every other end is the failure of
the test that ran. What does so is in each program (`tests.vl`), so it takes little of `std`. Starting programs beside
this one belongs to the driver alone: `std` has no name for it, and no row of the floor.

**`vl run --batch`** has copies write the programs of its cases. Once 64 have compiled, they run one after the other in
the order given. A case that calls `exit` ends alone, with a `.err` for any code but 0, as under the
JavaScript engines; under wasmtime it ends the batch. What a program says before a trap stands in its `.err`. Under
`--case-timeout` one case compiles at a time, each in a new copy, and one that is stopped loses what it had printed but not yet sent.

**`vl run app.wasm`** runs the module on a JavaScript engine (`tools/vl/engine.vl`): on the first of Node, Bun and Deno
that is installed, or the one of `--engine=`, under which a `.vl` file becomes a module too. There is no other engine
(decided by the owner). With none installed it says to install one or to run the `.vl` file, with exit code 2, as it
says no to `--engine=wasmtime` for a module. The driver carries the JavaScript that the Rust host gives an engine, and
waits for the engine to end, to show a trap with its source lines.

**`vl check`** of several files gives them to copies of the driver in shares of up to 32, two copies at once unless
`$VL_JOBS` says more. A copy checks its files in turn and reports each as it is done, so one that a file ends costs that
file, and a new copy goes on behind it. Under `--batch` that file's record says so; without it the driver then checks
the file itself, and ends as it does for that file alone.

**The verdict on a module**, for `vl build`, the steps of its `-O`, `vl check --codegen` and `--fix`, comes from a
validator in VL (`tools/vl/wasm_valid.vl`) and needs no engine. It has its signatures from the WebAssembly
specification, apart from the tables that the compiler writes code by, and refuses what it has no rule for: a module is
never called valid because nobody looked. An instruction that the compiler begins to write needs its rule there. Inside
a function its offsets are wasmtime's and its words nearly so; the offset leads to the function at fault.
`scripts/wasm-valid.vl` compares it with Node, on modules as they are and with planted mistakes: after a change to it,
run that on all modules of `tests/cases`, which `$VL_CHECK_KEEP_MODULES` keeps. It takes 0.1 ms of a one-line build and
0.7% of the compiler's own. A program that runs as machine code has no module to judge, so `vl run` and
`vl test` refuse `$VL_FAULT_INJECT`.

**The compile cache** (`tools/vl/compile_cache.vl`) has the folder, the variables, the limits and the files of the Rust
host's (`scripts/vl-host/src/compile_cache.rs`), so a user sees one cache. `driver.vl` tells it what the compiler is told
(`noteRead`) and asks for the same again on a lookup (`askAgain`). A `vl run`, `build` or `check` is kept whole: what it
said and wrote, and the program. The files of a `vl test` and the cases of a batch are kept one by one
(`native.vl:compileOrTake`): the driver asks for each before a copy gets it, and the copy says what it read (`.reads`).

- **Which `vl` compiled** is part of each name: the device, inode, size and times of the driver's own file, as the system
  has them. To hash its 33 MB would take 0.5 s at each start. Nothing can write to a program that runs, so what one run
  keeps belongs to the bytes that its file had then, and any later write moves the time. Some file systems count whole
  seconds, so nothing is kept in the first two seconds after the file was written. A copy of the driver begins with
  nothing kept.
- **A read that says anything but the text or "there is no such file"** is not kept: no rights, bytes that are not text, a
  pipe. Nor is a command that changed files it may have read, took stdin, or ran a tool that said something.
- **What the driver carries** (`std`, the modules in place of a host) stands for its build, so it is not listed.

**Times**, native against the Rust host, each without a compile cache (`VL_NO_CACHE=1`) and with the program kept, the
median of 3 to 9 runs on 4 cores:

| command | native | native, cached | Rust host | Rust host, cached |
|---|---|---|---|---|
| `vl run`, one line | 15 ms | 3 ms | 45 ms | 5 ms |
| `vl run scripts/fuzzgen.vl`, 1,409 lines | 86 ms | 8 ms | 272 ms | 9 ms |
| `vl run bench/games/rts/main.vl` | 1.37 s | 1.34 s | 2.22 s | 2.11 s |
| `vl test`, 40 files of one small test | 0.39 s | 0.06 s | 0.63 s | 0.06 s |
| `vl run --batch`, the same 40 files | 0.16 s | 0.04 s | 0.55 s | 0.06 s |
| `vl check tests/cases/maps` | 1.31 s | 0.05 s | 1.87 s | 0.02 s |

**The gate on the driver.** `scripts/native-vl.sh` is the driver for a command line that names this tree's seed with
`--compiler`, so `VL=$PWD/scripts/native-vl.sh scripts/gate.sh` runs the rows with no Rust host. The cost rows count
instructions and allocations on Node (`scripts/lib/counted.vl`), and the corpus oracle runs its programs as machine code.
`self-compile pair` is there one counted build of the compiler, which proves the fixpoint and gives the cost. Left out are
the files of `scripts/rust-host-files.txt` and, in `other builds`, the saved records of modules.

**On ARM.** `scripts/build-native.vl -- --arm64` makes the driver for Linux on ARM. What it runs is for the processor it
was built for (`native.vl:machine`). Its own half imports `linux.vl` by path, so `scripts/native.vl` gives that file the
processor's numbers too; `vl build --target=linux-arm64` doesn't, and can't build the driver.

**No saved records.** The driver walks every module in each command. After an edit in one of 60 modules, 45,000 lines
together, `vl check` takes 0.65 s there, and 0.48 s under the Rust host, which walks that module alone.

**Tests.** `scripts/vl-test.sh` runs the test files with the driver, and has them start it as `vl`, where `$VL_NATIVE` names
one (`scripts/build-native.vl` builds it). A test of the Rust host itself, its seed, its engine or its caches, is
registered by `harness.vl:rustOnly`, and the driver skips it: it leaves with that host. `IS_NATIVE` marks where the two
say the same in other words.

**What the driver lacks**, of what the commands do under the Rust host:

| command | lacks |
|---|---|
| `vl run`, `vl test` | `std:wasm` |
| `vl run` | `--profile=perf`, `=jitdump` and `=lines`, and `--profile` of a module |
| `vl run` | a module with a shared memory, which the JavaScript engines refuse too |
| `vl run` | a module to plant `$VL_FAULT_INJECT`'s fault in, as the program is machine code |
| `vl --version`, `vl seed` | the seed and the host's ABI and hash, as it has neither |
| all | `--compiler` with another compiler than itself |
| all | the counters (`$VL_FUEL`, `$VL_GC_STATS`), and the collectors, stacks and caches of wasmtime |
| all | the file and the declaration of the user's program that the compiler was at when it trapped |

A trap of the driver itself is a bug in vl: the report says so and the exit code is 70 (`linux.vl:isTool`). Running out of memory counts as one.

A trap's report begins with its reason and has no trace of an engine's. `-O` and `-O3` change nothing for a program that
runs as machine code, which is always optimized. `--no-capture` runs
the top level of each file right before its tests, not all of them first. A driver that a signal ends, or whose reader
goes while it shows output as it comes, leaves its directory of temporary files, and a case of a batch that uses nothing
of the system runs on. A `vl.json` that says anything stops each case of a batch, not the batch.
A test file can have no function `vltServe` of its own, and no `nowMillis` or `monotonicNanos` of another type
than `std:time`'s, which the module that runs the tests imports. An atomic wait that nothing can end, since the program has one thread, is a trap even in shared memory.
No more than 2 GiB of raw memory is there. Where an argument that is not UTF-8 also has characters that show nothing,
the refusal escapes the common ones. A `vl run --batch` takes an `--extern` that only some of its files declare also
where they run on an engine.

**What a host gives** a program that runs as machine code. The values of its `extern let` and `extern const` are in the
file, as what its variables begin with (`program.vl:nativeFile`, `given`), so a kept program rests on them like on the rest
of the command line. `tools/vl/externs.vl` reads and refuses them for these programs and for modules on an engine. A
program that declares an `extern function` which no host has is refused, but for a test file: there a call of it is a trap
that says so. The memory flags decide what the program's raw memory begins with and how far it grows.

**Order.** Each step is a PR of its own. What a command does or prints changes for users only with the owner's yes.

1. What `std:wasm` does natively is the owner's decision.
2. The rows and files that still need the Rust host: what the driver is to learn, and what tests only that host and leaves
   with it.
3. Which `std` a `vl` beside a checkout reads, the commit that `--version` names (`tools/vl/version.vl`, which a release
   has to write), and what users download. The owner decides on the last.
   The Rust host leaves with the last target of step 12.

## Builds and platforms

- **Kept results.** A function's own text is not a sufficient key: `ir_flat.vl:flatDecideUnits` stores a list flat or
  not by what the whole program does. Reuse per function needs a list of everything the code depends on and of the
  distances to correct. A build with kept results gives the bytes of a clean one.
- **`vl run`** needs a file on macOS and Windows. macOS signs and Windows may scan every new file, so a thousand starts
  are timed there first; if that is slow, `vl` loads the code itself.
- **Processors.** x86-64-v2, checked at the start, and all 64-bit ARM, where division by zero and conversions that
  don't fit are tested in the code. ARM code keeps to ARMv8.0. Macs with an Intel processor get no native `vl`, and
  their download ends with the Rust host.
- **Files.** ELF, for ARM with parts on multiples of 64 KB, the largest page of its kernels; Mach-O with 16 KB pages and a
  signature that the compiler writes; PE with a table of frames. Code is never both writable and runnable.
- **C libraries** are not reachable from VL. A Linux program without a system library can't load one, so this would be
  a second kind of program. Threads start in one place, and the system's thread register is left alone, to keep it
  possible.

## Order of work

Each step ships as one to three PRs. "Agree" means the same output, trap reason, source line and exit code as under
wasmtime.

| step | what | done when |
|---|---|---|
| 4b | the reserved registers, the thread's block, code that loads anywhere | one file runs at two addresses far apart; the cost is measured |
| 4c | the machine form and its checker; the caller reserves argument space | a million calls between functions with few and many arguments; planted mistakes are found; quick builds at most 10% slower |
| 5a | the table of sizes and places; frame facts | a second calculation gives the same places |
| 5b | records, boxes, null and type tests, with the lists of references; constants; one function for reference writes | programs agree in all three sizes; a pretended collection that wipes registers and moves objects changes nothing; measured on x86-64 and ARM |
| 6 | the collector with two halves | programs agree while everything moves at each allocation; the header is settled |
| 7 | lists, text, maps, as "Arrays" says: the kinds of types, blocks for large arrays, growth behind the function, writes of several references | programs agree in the same test mode, also with arrays of every size in a nearly full heap; wasm no slower; a loop over bytes measured with and without a kept address, and the longest pause with 400 MB in use |
| 8 | files, arguments, clock, processes side by side, counters | the `std` tests pass |
| 9 | inlining ahead of both targets; the compiler builds itself | the wasm compiler's bytes, twice in a row, with no other tool present |
| 10 | the area for new objects, old objects, marks for writes, deep stacks | a self-build stays below 1 GB; the default sizes are confirmed |
| 11 | `vl` on linux-x64 without the Rust host | everything in `scripts/gate.sh` runs on it |
| 12 | Linux ARM, then macOS ARM, then Windows x64 and ARM | as step 11, on each |
| 13 | workers in `std`, native and browser | one program agrees on both |
| 14 | tasks and network | a proposal of its own |

The collector comes before lists because a mistake in finding references is easier to repair with ten operations than
with all. The first program for steps 5b and 6 prints `7` and `true` with a collection forced inside `change`:

```vl
function change(n: Node) {
  n.next = { value: 42, next: null }
  n.value = 7
}
const a: Node = { value: 1, next: null }
const b = a
change(a)
print(b.value)
print(a === b)
```

## Rejected

| idea | why not |
|---|---|
| 8-byte references by default | about 30% more memory; on ARM a 4-byte one costs one more instruction per object used |
| one stretch of 16 GB for all threads | full at about 17 compilers; threads would have to divide it |
| the called function removes its arguments | the return address has to move, ARM has no such return, and Windows' unwinder doesn't add the bytes |
| identity numbers stored when an object moves | the object grows during a collection |
| a protected area for bounds of raw memory | needs signal handlers |
| a table of functions, to replace one alone | every call pays; hot reload restarts the program with its state |
| a sixth register for arguments, rdx | 1.7% of the compiler's calls have six whole numbers or references, and the operations work in rdx, so the function would move it first |
| room for registers in the collector's lists, before one holds a reference over a call | nobody writes those lists by hand, so step 10 can add it as easily |
| replacing the return address of a frame that a collection has read, to skip those below | a deep stack costs a program about nothing once new objects get more room there |
| marking a stretch of 512 bytes at a write to an old object | a collection would have to find where objects begin in it, or read all of a large array |
| finalizers | run late, on any thread, or never |
| counting references | wasmtime's counting collector ran three programs 3 to 15 times slower |
| guessing which stack values are references | guessed objects can't move |
| LLVM, Cranelift or C as output | an outside dependency |
| positions of 64 bits in raw memory | changes a type that programs see, on both targets |

## Policies

- **Default.** Native is opt-in until its self-compile takes about 1.25 times the wasmtime build's time or less, a
  guide and not a cutoff.
- **What may differ** from the wasm target: speed, memory limits, how deep a recursion goes, when a collection
  happens, the bits inside a NaN, and what one target lacks.
- **Native-only modules** (network, processes): a browser build refuses a program that can reach a call of one
  ([STD2.7](../spec/std.md#std2-7)). `std:wasm` is refused in native programs, which have no engine.
- **Bootstrap.** An earlier `vl` builds the next, for every target from any. The wasm build of the compiler stays a
  second root.
- **wasmtime** stays in CI, as the second opinion. A WASI build of `vl` is not a target.
- **LSP and JS.** The server's logic is VL compiled to wasm and run in Node or a Web Worker. The JS a user receives is
  the loader, the LSP and playground interfaces, and the playground's DOM glue.

## Measurements

The self-build is the `-O` compiler building the compiler (6ffe9343) under a wasmtime with counters: 259 million records
and 108 million arrays, and about 275 million reference writes. Its sizes are exact: how many objects of each type, and
arrays of each length, times what one takes. What is in use is the most that a collection every 16 MB found. Pauses of
wasmtime's copying collector were 0.28 to 0.41 s at most. A C program that builds and copies trees took 2.49 s with 8
+ 8, 2.09 s with 8 + 4 and 1.93 s with 4 + 4, on x86-64 only; trees are the best case. Marking memory at each write
costs the compiler 0 to 1%, most benchmarks 0 to 4%, `record-sort` 25%. Taking three registers away changed 14
benchmarks without records by 0.2%, without the frame pointer's own instructions.

Native programs of step 6 beside the same program built with `-O` under wasmtime with its copying collector, on x86-64
only: seconds of processor time, the best of three runs, and the most memory. `trees`, `chain`, `short` and `writes`
are small programs for the collector; the others are in `bench/`.

| program | 4 + 4 | 8 + 4 | 8 + 8 | wasmtime |
|---|---|---|---|---|
| `trees`: builds and adds up trees beside a large one | 0.75 s, 164 MB | 0.77 s, 164 MB | 0.93 s, 237 MB | 0.84 s, 550 MB |
| `chain`: follows 3 million objects 40 times | 0.51 s, 45 MB | 0.52 s, 45 MB | 0.70 s, 128 MB | 0.77 s, 105 MB |
| `short`: 200 million objects that die at once | 0.43 s, 65 MB | 0.42 s, 65 MB | 0.45 s, 65 MB | 0.15 s, 37 MB |
| `writes`: 100 million references written | 0.35 s, 13 MB | 0.35 s, 13 MB | 0.35 s, 13 MB | 0.40 s, 37 MB |
| `struct-alloc` | 0.43 s, 66 MB | 0.43 s, 66 MB | 0.52 s, 66 MB | 0.54 s, 54 MB |
| `struct-field` | 0.78 s, 13 MB | 0.79 s, 13 MB | 0.78 s, 13 MB | 0.60 s, 37 MB |
| `treewalk` | 0.83 s, 16 MB | 0.83 s, 24 MB | 1.12 s, 32 MB | 0.71 s, 60 MB |

The time under wasmtime includes the start of `vl`. In `short`, `-O` leaves no object to make. The 14 benchmarks without
records take the same time as before step 5, 0.3% more on average.

Small programs with lists and texts, measured the same way with 4 + 4, native and then wasmtime: the bytes of a text
added up 1.43 and 1.98 s, a list of `i32` 0.38 and 0.50 s, products of two lists of `f64` 0.37 and 0.71 s, primes in a
list of 5 million `boolean` 1.00 and 1.15 s, merges with `push` 0.78 and 0.85 s, a text cut into words and joined 0.20
and 0.35 s, source text cut into tokens 0.14 and 0.18 s. Records, texts and lists of all sizes, replaced while about 400
MB are in use, take 5.2 s and 1.2 GB, and 7.2 s and 4.1 GB. A loop over bytes that keeps the address of
the first one, instead of the object and a place, takes 17% less time in a copy written by hand; the generator doesn't do
that.

Programs with maps and sets, the same way, the best of five runs:

| program | native | wasmtime |
|---|---|---|
| `id-table/map` | 0.35 s, 15 MB | 0.45 s, 44 MB |
| `map-i32` | 0.38 s, 16 MB | 0.49 s, 52 MB |
| `map-record` | 0.12 s, 13 MB | 0.18 s, 44 MB |
| `map-string` | 0.57 s, 19 MB | 0.74 s, 60 MB |
| `set-ops` | 0.36 s, 16 MB | 0.54 s, 46 MB |
| `kv-pubsub` | 0.46 s, 24 MB | 0.63 s, 60 MB |
| `tiny-db` | 0.84 s, 34 MB | 1.05 s, 63 MB |
| `word-freq` | 0.37 s, 13 MB | 0.50 s, 45 MB |
| `lru-cache` | 0.60 s, 13 MB | 0.61 s, 45 MB |
| `tools/vl/main.vl`, building itself to wasm | 28 s, 0.70 GB | 37 s, 2.1 GB |
| `scripts/native.vl`, building itself to machine code | 38 s, 1.3 GB | |

Both outputs of a compiler are the same bytes. Runs of the native ones differ by up to 10%.

What the area for new objects gives, beside a heap of two halves that is collected at twice what is in use and 64 MB at
least, on x86-64: seconds of processor time, the best of three runs, and the most memory.

| program | with the area | two halves |
|---|---|---|
| `tools/vl/main.vl`, building itself to wasm | 28 s, 0.70 GB | 37 s, 0.89 GB |
| `binarytrees` | 2.3 s, 153 MB | 5.0 s, 189 MB |
| `trees` | 0.50 s, 170 MB | 0.78 s, 164 MB |
| `live-set-churn` | 0.16 s, 13 MB | 0.35 s, 65 MB |
| `lru-cache` | 0.6 s, 13 MB | 0.6 s, 65 MB |
| a loop that makes 33 million objects, a million calls deep | 0.52 s, 100 MB | 0.56 s, 133 MB |

A program that keeps little takes 13 MB in place of 65. The compiler is as fast with 4, 8, 16 or 32 MB for new objects, so
the size is the smallest. A list of 3 million objects takes 1.2 s to follow 40 times where they stand in the list's order
and 0.45 s where they stand in the opposite one, whatever the collector; what one leaves is in the list's order.

Copying small functions into their callers makes 21 programs of `bench/` 4% faster on average with machine code: `rts` 28%,
`dispatch-table` 27%, `spectralnorm` 15%, and most of the others not at all. The compiler as a program is as fast with it as
without, and 9% larger.
