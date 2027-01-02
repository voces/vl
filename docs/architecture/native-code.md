# Machine code (`native-code`)

[Architecture](README.md) › `native-code`

**Status:** partial

**Invariant.** A program becomes a native file only if every part of its closed Logical IR has code, and
its processor's `compiler/native/x64.vl` or `arm64.vl` alone makes the instructions, each operand exactly. Whenever a collection of new objects starts, every place in an old object
or a constant that refers to a new one has its mark, and no frame beyond the watch in the stack has run since the last one. While old objects are marked, no reference in an old object or a constant is overwritten before the object it leads to has its bit or is on the list of those to read. Every address behind a call has the place of the statement that the call was written for, so a pass
that copies, replaces or drops a statement moves its spans. Every byte of code has one place, and one way back to its caller
whatever way the code came there. Every timer and socket has one owner, given when it is made. No thread reads or writes another one's stack, block, heap or raw memory: what
they share is one mapping, whose words are all atomic and whose bytes belong to one of them at a time.

## Prevents by construction

An operand written as a different one: a register numbered past its kind, `ah` for `spl`, a constant or a distance cut
to fewer bits than it has. A register or a slot read after it lost its value, and a call whose arguments cover what its
caller keeps: the checker finds both, and a reference read behind a call that the collector isn't told of, or an address
into an object. A new object lost because only an old one, or a frame that wasn't read, refers to it: such a frame can't run again without going through `Runtime.left`, which first moves the watch behind it, and a write of a reference that
neither makes marks nor says that the object is new is a mistake (`putPart`). An old object lost because the last reference to it was overwritten unread: every such write is made by `putRef` or `writeSeveral`, though only a missing `putRef` is found (`putPart`). A raw access that reaches an object. A part read from an object that an earlier turn of a loop made: `melt.vl`
holds only an object whose every use it knows and that is made above each. An element at an index or address worked out
for another value of its variable: `indexes.vl` forgets a variable wherever a loop, an arm or a `tee` may write it, and
`arrays.vl:isNear` answers for every kind of step in one exhaustive `match`. Code tied to one address: a `Mem` always has a base register, and a label is a distance. A program that
runs with a part left out: whatever has no code adds its name to `Asm.refused`, and a file is made only where that is
empty. A call without the place
of the statement being written. A byte of code whose function has two ways back to its caller, by where the code came
from: `asm.vl:follow` works the way out from the same steps that the checker reads, over every branch, and a program with
a place that has two is not made (`Asm.torn`). An operation that depends on the flags another one left, or shared code
that knows the processor: flags are no part of `Machine`, and only the files of a processor import `x64.vl` or `arm64.vl`, which
`tests/vl/native/x64.test.vl` checks. A way on behind a construct whose arms
all end, as only the assembler is asked for one (`asm.vl:isOver`), and an arm written later goes to no label around it
(`code.vl:branchesOut`). A native test reported as passed while a timer or socket that its body
made, or that a call of one of those made, is still open. A collection that another thread's objects have a part in, or a module's variable that a job finds changed
by another thread: both are reached only through a thread's own block.

## Interface

- **The processor.** `compiler/native/asm.vl:Machine` is a processor: a record with one function for each operation, named
  by what it means, and the numbers of the system's calls. `Asm.m` is the one that the program is for, and the rest of
  the generator says what to do and where the operands are. It names registers by their use, `T0` or `HEAP_START`, and the
  runtime's own routines are written in the same operations, so each processor has all of them. Where a
  processor needs to know more, the shared code says it by an operation of its own, and never asks which processor it is.
  `compiler/native/x64_machine.vl:X64` is x86-64, whose operations are in the files `x64_*.vl`,
  and `arm64_machine.vl:ARM64` is 64-bit ARM, in `arm64_*.vl`. The system is part of a machine (`armUnder`).
- **Instructions of x86-64.** An instruction is a constant that holds its opcode, its fixed prefix and which operand is one byte
  wide. `compiler/native/x64.vl:ins` alone turns it, a register and a place into bytes, so that REX, ModRM, SIB and
  displacement have one writer. The shapes with a constant, a digit or a label are functions beside it.
- **Labels.** A branch, a call, a jump table and the address of a constant (`leaLabel`) name labels.
  `compiler/native/asm.vl:link` has the processor fill in each as a distance at the end (`Machine.aim`) and refuses a
  label with no place.
  `asm.vl:follow` alone knows whether code goes on and which labels something written so far goes to. `code.vl` asks it by
  `isOver`: before each statement, behind each arm and construct, and at the function's end.
- **Instructions of ARM.** `compiler/native/arm64.vl` has those of ARMv8.0, which every 64-bit processor runs, as
  numbers, each operand held to its bits. `tests/vl/native/arm64.test.vl` compares them with GNU's assembler. An operand that
  doesn't fit goes by way of x16, x17, x30, v16 or v17, which no step names and which hold nothing between two operations. x18 belongs to the
  system on some of them and is never used.
- **The stack and calls on ARM.** The program's `STACK` is x26, since the processor's own may only stand at multiples of 16
  where memory is reached by it. A call leaves the way back in x30, and what is called puts it on that stack first
  (`Machine.arrive`), so a frame is the same on every processor, and x30 is free inside a function. Code that goes
  on in a function without calling it takes it off again (`Machine.depart`, `goOn`), and `asm.vl:enter` does so where the code in front
  runs into one.
- **Far branches.** A branch on a condition reaches 1 MB on ARM. Where one of a program is too far, `program.vl:nativeFile`
  writes the whole program again with `Asm.isFar`, and then such a branch goes around a jump, which reaches 128 MB.
- **What traps.** Where ARM's division gives 0 or the least number, and its conversion the nearest one that fits, code in front or
  behind asks, and stops the program for the reason that x86-64 gives.
- **The file.** `compiler/native/elf.vl:elfFile` takes the parts of memory, with their bytes and rights, and writes a
  static file that Linux loads at any address. It knows no instruction. A program has one part, which nothing writes to:
  the code, then what the module's variables begin with, then the texts. Those could run as code, which nothing jumps
  to; one part keeps every distance known here.
- **macOS.** [`native-macos`](native-macos.md): its file, and its library in place of system calls.
- **The thread's block.** `THREAD` points to it from the moment the first code has made it, right above the stack in one
  mapping; before that only `Runtime.early` may be called, which writes to a file. It holds the state of the prints, the stack's limit, the
  heap's words, the module's variables, the bytes that wait to be printed and an entry for each of the heap's blocks,
  laid out beside `OUT_LEN` in `compiler/native/gen.vl`. They are reached through a register, and not by their distance
  from the code, so that each thread can have its own. The word for the heap's start is the source, and `HEAP_START`
  a copy that the first code loads.
- **Threads.** On Linux the jobs of `std:thread` run on threads of their own beside the program's ([`jobs`](core/jobs.md), "Helpers"). All that the code writes hangs on
  `THREAD` and `HEAP_START`, so a thread is a second program in the same addresses: a stack, a block with its own copy of the module's variables, and a heap with its own raw memory
  and its own constants. **No thread has a reference into another one's heap**, so each collects its own whenever it must, and no other one waits.
  `thread_start.vl:writeThreads` writes how one starts, and how it ends: it gives its memory back. Then it is in `threads.vl:thread_serve`, which waits for
  calls. What the threads share is one mapping of numbers and bytes. `threads.vl` alone knows it, and reaches its words by the atomic operations below.
  - A thread runs no top level. `Closed.jobs` names what it runs in place of that, the function that it then is in, and the jobs (`core/unit.vl`).
  - A job that stops comes to `start.vl:writeStopped` like the program, which goes to `Runtime.over` there: the thread ends, its output goes nowhere, and the program goes on.
  - No signal reaches these threads, so `onStop` and the end of a child program are the program's own. The program's end ends them all.
  - A thread serves only once all its constants are made (`collect.vl:SERVES_AT`). One that has no memory for them ends.
  - What a call wrote into the shared bytes, and the heap of each thread, stay until the program ends. So a large call costs its memory once more, and once for each
    thread that reads its input.
  - In a program that asks for no jobs there are a few words in the block that stay 0, and a question to one of them before each write of its output.
- **Input.** `compiler/core/closed.vl:Closed`: the functions after every pass that both backends share, the types of
  their objects, what the module's variables hold first, and the host's functions by name. A build for `-O` makes it,
  and only where `compiler/core_build.vl:keepClosed` was called, which has it leave the wasm file out. `Closed.externs` names
  what the program declares `extern` and has no function for (`served.vl:unserved`), with the types of the wasm file. Small functions are
  copied into their callers before the generator sees them ([`ir-loops`](ir-loops.md), "Calls").
- **In place of a host.** `nativeFile`'s `given` has the values of the host's variables, as bits and in the order of `Closed.externs`,
  which `constants.vl:constantsOf` has the file begin with, and what the program says where it calls a function that is not there. What
  it has neither for is refused. `tools/vl/externs.vl` makes both from a command line.
- **Lists, texts and maps.** `compiler/native/raw.vl:rawClosed` rewrites every function first, so that the generator
  finds only records, arrays and calls: a list is a record of its array, its length and its room, a text a stretch of an
  array of bytes, and a map or set a record of its arrays, which only the shared helpers search and write. What both
  backends share stays shared: it calls the same helpers as the wasm output, adds each that is called to the program, and
  copies those that are written in place. A list or text that a loop holds as its parts (`IrFn.irStrViews`) is in
  variables of its own there. An array of records that is stored as their numbers is an array of numbers from here on.
  A map's value is read only where a find or a test for a live entry has passed, so it is there and not null, and nothing
  asks. A map's index is its longest array and stops at 4 GB, before the 2^29 entries at which a size would wrap.
- **Objects held as their parts.** Once a function is spelled out, `compiler/native/melt.vl:melt` puts the parts of an object
  in variables where the function only reads and writes them: a record read out of an array of numbers, a text's header, a
  box. Every use stands behind the statement that makes the object, in its body or one inside, so none sees an object of an
  earlier turn of a loop. `compiler/ir_rec_sroa.vl` has done so before for the records that the program itself makes, and
  `wasm-opt` does both for a wasm file. One that goes to a call, into another object that stays, or is one of several that a
  variable holds, stays an object, and so does one with a part of 1, 2 or 16 bytes. An object of nothing or of one constant is
  a constant of the module, in a function of up to 2,000 statements, as in the wasm output
  (`compiler/gen_constants.vl:constantBoxIdx`).
- **Indexes.** `compiler/native/indexes.vl:shareIndexes` then finds the element reads and writes whose indexes are one
  value times one factor, each plus a constant: the fields of a record in an array of numbers, and the elements that the
  copies of a loop's body read. They name one variable, and each a constant from 0 to 65,536. This is right however the
  sums wrapped, because the bounds were asked first: an index that isn't below 0 and a variable that is at most that far
  below it differ by the constant itself. A variable that the program didn't name is named only in the body that makes
  it, so that none is kept in a register for an arm that may not run.
- **Rare calls.** An `SRawOp` `call` is one that is seldom made: a list without room grows, an index stops the program.
  It saves the registers itself, so what surrounds it is written as if nothing were called. An `if` without `else` that
  begins with one has its arm behind the function, unless the arm goes to a label around it.
- **Homes.** `compiler/native/homes.vl:giveHomes` gives every variable one place for its whole life, a register or a
  slot of the frame, by a linear scan over the statement tree. One that some way through the function reads before it
  writes it, which `compiler/native/frames.vl:readsOf` alone says, starts as zero. A variable that lives over a call
  gets a register that calls keep, but a reference or a vector a slot (`homes.vl:lastsIn`).
  `compiler/native/frames.vl:calls` alone says which statements change the other registers, and `helperOf` there which
  operation calls a shared helper. The homes, the space for arguments and the lists of references all ask them, and a
  call that they don't name is a mistake where it is written (`callFn`).
- **Placement.** `Machine.toLine` alone fills up to a line of the processor's cache, 64 bytes.
  `compiler/native/code.vl` asks it before each function and before the place where a loop's branch back goes, so that the
  speed of both depends little on the code before them. The runtime's routines, the loops inside one operation and a
  function that goes on in itself at its end stand where they fall.
- **Operations.** They read their operands wherever they are, work in registers that hold no variable (`T0` to `T3`, `F0`,
  `F1`, `F15`), and write their target last. `compiler/native/numbers.vl` says which
  one an operation of the IR is, and `x64_numbers.vl` and `arm64_numbers.vl` how a processor does it. A question is a value (`asm.vl:Test`) until
  `goIf` or `setIf` writes it, so no operation relies on the flags that another left. A signed division or remainder by a constant from 2 to 2^30 is a multiplication by its reciprocal, 32 and 64 bits wide.
- **Objects.** `compiler/native/layout.vl` alone knows how wide a header and a reference are, 4 bytes each or 8, and
  where each part of an object stands: at the lowest free place that fits, so that a type agrees with the one it
  extends. A reference is the object's distance from the heap's start in steps of 8 bytes, with 0 for null, and fills
  its register, so a part is at `HEAP_START + 8 * reference + distance`. An address into an object is good until the next call
  or new object. The numbers of a type and of all that extend it are neighbours, so a type test is one compare of the
  header, and null fails it because the heap begins with a 0. `compiler/native/objects.vl:putRef` makes every write of a
  reference into an object that the program had before, and is told that object ("Marks"). An object's parts are read when there
  is room for it, not before.
- **Arrays.** `compiler/native/arrays.vl` has what is done with them. The length stands right behind the header, and a new
  array is all zeros. Reads and writes of one array and index variable that follow each other use one address, in `T0` and
  `T1`, with the constant in the instruction: `compiler/native/arrays.vl:isNear` looks through the steps written since, and a
  call, a jump, a label or a write to either register or variable ends it. The checker doesn't know which
  element an address is of: `isNear` alone answers for that. Who reads or writes one element has asked for the bounds; a copy of several, which references may be
  among, asks itself. A sum of lengths too large for an `i32` wraps: to less than 0, and the new array ends the program as
  one without room, or to more, and the copy into it stops. No array
  reaches 4 GB, or 2^31 elements, so what is written one by one never passes a length that wrapped. The new array and the copy are routines of
  their own that change scratch registers alone, so neither ends what a function has in its registers.
- **Raw memory.** `compiler/native/memory.vl` keeps the bytes of `std:buffer` in 2 GiB of addresses right below the
  heap, so position `p` is at `HEAP_START - 2^31 + p` and no instruction loads a base. For accesses of 1, 2, 4, 8 and 16 bytes
  the thread's block holds the last position where one may begin. A read or write compares its position with that word,
  signed, and stops the program behind it, so a wrong position reaches other buffers but never an object. A constant
  position inside what the program begins with is not compared. A program without raw memory has none of this.
- **Vectors.** `compiler/native/x64_vectors.vl` writes every operation on a `v128` with SSE4.2, which the first code asks
  the processor for, and `arm64_vectors.vl` with what every ARM processor of 64 bits has. A vector lives in one float register, or in two slots of the frame, of which its place names the
  lower. One of the module's variables has two cells behind those of all others, and 16 bytes hold one in an object or
  an array. Nothing is aligned to 16, so only moves that allow this touch memory. Registers that calls keep are saved by
  8 bytes alone, so a vector that lives over a call has slots. The sign and the other bits of a NaN are the processor's.
- **Atomic operations.** `compiler/native/memory.vl:atomic` asks for the alignment first and then for the end, as wasm's
  engines do. No other thread reaches a program's raw memory, so a notify wakes nobody, and a wait is a trap, but in shared memory where the value
  is not the awaited one. Wasm asks for one order
  of all atomic operations that every thread sees. What gives it, in `x64_atomics.vl` and `arm64_atomics.vl`:

  | Operation | x86-64 | ARM |
  | --- | --- | --- |
  | load | `mov` | `ldar` |
  | store | `mov`, then `mfence` | `stlr` |
  | add, subtract, and, or, xor, exchange | loop around `lock cmpxchg` | loop of `ldaxr` and `stlxr` |
  | compare and exchange | `lock cmpxchg` | the same loop, left after `ldaxr` where the value differs |
  | fence | `mfence` | `dmb ish` |

- **Constants.** The objects that the module's variables begin with and the literal texts (`compiler/native/constants.vl`) are copied
  from the file to the heap, behind the area for new objects, where they stay. Those with a reference that the program can change come first,
  and a collection reads only them.
- **What a frame holds.** Objects may move at a call and where a new one finds no room. For each such place
  `compiler/native/frames.vl:readsOf` says what is read afterwards, and `Gen.sites` lists the references among it by
  their distance from `FRAME`. A reference that lives over a call has a slot. Where there is no room, code behind the
  function saves the registers in slots of its own, so the usual way costs a compare and a branch.
- **Collector.** `compiler/native/collect.vl` is Logical IR over addresses, which the generator writes like any other
  function. The heap is up to 32 GB. It begins with an area of 32 MiB for new objects, of which 4 MiB are used, or
  eight times what the last one copied. Then come the constants, and then the old objects in blocks of 32 pages of 32 KiB. A collection of new objects copies all of them that are reachable
  to the old ones, so the area is empty after each. It starts from the frames, the variables and the marks, and follows
  the first reference of a record first and then those of what it refers to, so what a program reads in that order lies in
  it. What an array refers to is copied all at once and lies side by side. Texts and other arrays without references go to
  blocks of their own, as records are often read without them. Of the stack it reads only the frames up to
  a watch that the last one left 64 frames up, where the return address is that of `Runtime.left`, which moves the watch on and goes where the program wanted to (`WATCH_AT`, `LEFT`). No frame beyond it has run since, so none refers to a new object. Whoever reads a return address, in a frame or behind a function without one, takes `BACK_AT` where it finds the watch (`CHECK`, `start.vl:writeStopped`, `profile.vl:stackOf`), or a list of calls would end or go wrong there.
- **Old objects** never move. When those that came since the last time take half as many steps as it left (without `Shape.short` as many, up to 128 MiB), and 16 blocks at
  least, `collect.vl:MARK` runs right behind a collection of new objects, while there are none. From the frames, the
  variables and the constants it sets a live bit for each step (8 bytes) of what is reachable. Then it frees each block
  without such a bit. In the others the holes of 8 KiB or more go on one of 17 lists by size, four for each doubling, and have their bits set, and a block that is an
  eighth empty beside them goes on another. Objects that become old fill the holes of such blocks from 128 bytes on, then a
  hole with the room from the list for that size or the next ones, of which 64 each are looked at, then fresh blocks. Arrays without references below 1 KiB and what is larger than 8 KiB take
  only the last two. Objects from 1 to 8 KiB have blocks of their own, whose holes of any size only these fill, as a small object would spoil a hole that is as large as a list. An object of more than an eighth of a block, which only an array can be, has pages for itself, counts as old at once, and wastes less than one page; its first live bit speaks for it.
- **Short pauses.** With `Shape.short` the marking is done in steps (`STEP_ON`), between which the program goes on, so that most
  pauses are as long as 512 KiB of new objects take to copy and one step to do. Programs have it unless `--gc=throughput` asks for the other, and `vl` itself doesn't. The steps clear the
  live bits, mark, and then free. One is due for each 16 KiB that became old, and an object for which `ROOM` finds room does as many of them as it is
  large by the same measure, one at least. A large array counts as old at once: it does its own too, but for eight that may wait. An object is kept by these rules:
  1. Marking begins right behind a collection of new objects, so there are none (`ROOTS`), with the variables and the frames up to the watch. The others are read in steps, or before one of them runs again (`LEFT`).
  2. While it lasts, a write to an old object or a constant first puts what stood there on the list of objects to read (`arrays.vl:writeShade`), whatever it writes, null too; a copy or a fill does so for all it overwrites (`writeSeveral`).
  3. What becomes old while others are marked or freed gets its live bits at once (`COPY`, `NEW_BLOCK`, `ROOM`), as
     does the room left of the block being filled, or it goes to a hole of a block that was already looked through.
  4. Holes come from blocks looked through since the last marking. Only the lists of those of 8 KiB and more, one for each size, which say where they
     are without live bits, last until the next freeing begins.
  5. The next marking begins when all is freed, and first clears the bits of every block, and the first word of every large object,
     which has no others. Free pages have none: what is freed has no bit left, and only what is in use gets any.
  6. A mark for a place that refers to a new object is used up before an object can be freed, since the collection that
     marking begins behind reads them all, and the program writes only to what is reachable then.

  So what is reachable and has no bit at the end of marking could only be an old object whose every way from a frame,
  a variable or a constant was cut before it was read, and the first cut put the rest of that way on the list.
- **The heap's end.** A collection can't stop halfway, so before the program goes on, as many blocks must be free as all that
  the area holds may need (`FITS`, asked in `ROOM`). Where they aren't, the area shrinks to its smallest, then old objects are
  marked, in steps a second time if the first began before they died, and only then is the heap full. A large array that would take those blocks has the same done first. So almost
  all of the heap can be alive if it is full of small objects. Since old objects stay, one that lives in each block leaves no
  place for a large array and none that `FITS` counts, which ends a program of which little is alive. Where the system has fewer addresses the heap is smaller, and 160 blocks at least.
- **Roots.** The collector finds a frame's list by its return address, the frames by `FRAME`, and the variables by what the code reads or writes
  there as references.
- **Marks.** A collection of new objects doesn't read the old ones, so it has to know which refer to new ones. `putRef`
  asks behind each write whether the reference is one to a new object and the object written to an old one or a constant:
  two compares with constants, since the area's place is fixed. `arrays.vl:writeSeveral` does so for a copy or a fill, first
  of the array and then of each reference. Only then
  `arrays.vl:writeNote` sets a bit for that very place, and adds the bit's word to a list where it had none. So a place
  counts once however often it is written, the list can't overflow, and a large array costs what was written and not its
  length. Bits and list lie behind the heap, as do the live bits and the list of what a marking still has to read. They take
  memory only where they are used.
- **Calls.** Arguments come in `A0` to `A4` and the float registers 2 to 7, vectors before floats, the rest on the stack, and
  results in `T0` or `F0`, or, for a record given back as its fields, in up to six and seven registers
  (`homes.vl:resultHomes`). `S0` to `S2` and the float registers 8 to 14 are kept over a call. A caller keeps the space for stack
  arguments at the end of its frame, as much as the function and all that may take its place need
  (`compiler/native/chains.vl:findChains`), and every function ends in a plain return. So a call at a function's end is
  a jump whatever the two take (not one inside a block, or whose value is retagged first), and one of the function
  itself goes behind the opening of its frame.
- **Frames.** A function has none where its calls all take its place, it makes no object and it has no slots, saved
  registers or stack arguments. Every other pushes `FRAME` and points it there, so the return address is at `FRAME + 8`, and
  `FRAME` leads to the frame of each caller up to a 0. Below it are the saved registers, the slots, and the space for
  arguments, all reached from `FRAME` but the last. The code of `compiler/native/start.vl` makes no frame, and the stack's
  check runs before a function has its own.
- **Machine form.** Each instruction adds to `Asm.steps` what it reads and writes, where it goes and what a call loses,
  in words that name no processor (`compiler/native/machine.vl:Step`). A variable's place carries the variable
  (`gen.vl:placeOf`), or its next value where an operation writes one (`newPlaceOf`, up to `settle`).
  `machine.vl:mistakeIn` follows every way through a function and finds a read of a place that doesn't hold what the
  reader wants, a saved register or a stack pointer that isn't given back, a write outside the frame, and a reference
  read behind a call from a place that the collector isn't told of, or told of where none is; and an address into an
  object, or what is calculated from one or from a reference, that is read there or stored in an object. It follows an address within one function: one handed to a call or given back is not seen. It doesn't know what an operation calculates, which
  constant a place holds, which register a result is in, or the flags. Every build checks each function. A state is a list
  of numbers, one for each place, and code behind a label is read again only where a way back leaves less known there,
  and all of it once more in order where there is a mistake, to name the first.
- **Stack.** The program runs on 512 MiB of its own. Every function with a frame compares its stack pointer with the
  limit before it makes its frame, and counts the frame in where that is over 16 KiB; the 64 KiB below the limit are for
  the others.
- **Prints and traps.** `compiler/native/start.vl` has the first code, the prints, which wait in a buffer of 64 KiB, and
  the traps, which send what waits, give wasm's reason on stderr and exit with 134. A program that calls
  `linux.vl:isTool`, as `vl` does, blames itself and exits with 70. A build for coloured output (`nativeFile`'s
  `colors`) has the colours of numbers and booleans in its code, and takes `floats_colored.vl` for `floats.vl`.
- **Places.** A trap names the source line of each frame on the way to it, up to 20, and those of the functions that were
  copied into each. A function that ended in a call of another has no frame. A function made to hand another on at some
  type is not named (`compiler/source_places.vl`, `compiler/native/lines.vl`). The IR's spans say which syntax node each statement comes from,
  and the inliner notes a span of kind `IR_COPIED` around a copy, with the callee's own spans inside
  (`ir_copy.vl:noteCopied`). `compiler/source_places.vl:placesIn` turns them into a place for each statement before `raw.vl` spells it
  out. `asm.vl:Asm.place` is where the code being written stands, and every call adds a row to `Asm.rows` where that
  changed. A check that fails jumps to a call of its own behind the function (`asm.vl:trapTo`), so what stopped the
  program always stands behind a call too. `start.vl:writeStopped` goes over the frames by `FRAME`. The last bit of a row
  says that `FRAME` is not that function's frame, and then the caller's address is at the stack's top. It makes no object, since
  the heap or the stack may be full. The tables are a third of the size of the code, and are read only by a trap.
- **Tools.** A program written to a file can be read by gdb, LLDB, `perf` and the like: `dwarf.vl` writes each function as
  an ELF symbol, and in version 4 of DWARF its lines, the functions copied into it, and how to find its caller at every
  byte. Variables have no values there. None of it is loaded when the program runs, `strip` removes it, and it adds a
  quarter to a third to the file. A program that `vl run` starts has none. Two tables come with the code: `Asm.runs`, the place of
  every byte (`asm.vl:stand`), and `Asm.rules`, how each byte's function is left. `Asm.pieces` names the functions, of the
  runtime too, each by the text given where its code is made (`asm.vl:enter`, `ir_build.vl:begin`).
  `map.vl:mapOf` joins them with the names, for `dwarf.vl` and for `--profile`. The code stands one page into memory
  (`elf.vl:CODE_PAGE`) behind the file's headers, since gdb compares those with the file to learn where the system
  put the program. A stop on a line whose whole code is a copied function lands in that function under gdb, and on the
  next line under LLDB.
- **Profiles.** `vl run --profile` starts the program beside the driver, which stops it once in a millisecond by `ptrace`,
  reads its registers and walks its stack by `Asm.rules` (`tools/vl/profile.vl`). A program that waits is left alone, and one
  that a signal stops goes on at once, without a sample. The exit code is the program's own, also where it was over before
  the driver could look or the system lets nobody look. The
  program is the same one as without `--profile`; the collector counts its runs in the thread's block (`collect.vl:DONE_AT`)
  in every program, and the driver reads that before the program ends.
- **The system.** `compiler/native/linux.vl`, in part replaced for [macOS](native-macos.md), is the module `std:native/linux`, vl code that does what a host does for
  std: files, programs, arguments, environment, streams, clocks, random bytes, sockets and the wait for them and for
  timers, with WASI's numbers for errors. `driver.vl:setHostModules` adds it to each program that names one of these. `core/served.vl:servedHere` alone turns a
  call of the host's function into one of this module's function of that name and those types, where a part that is only
  read takes any value that may be read as one, before the passes, so both are checked and inlined like any other,
  and a mistake in one that runs stops the build at its line. A function that the module lacks, or has at other types, stays the host's, and the file is refused.
- **Floats.** `compiler/native/floats.vl` is the module `std:native/floats`, which prints an `f64` or `f32` as the text
  that `std:fmt` gives it, so what is printed has one writer. Types are not known when `driver.vl:setHostModules` adds
  modules, so each module that says `print`, which has no other name, gets it, and `servedHere` calls it where a print
  of the host's would stand. The reason of a failed cast rounds its number in the helper that the wasm output has too
  (`ir_helper.vl:irNumFailFnCode`).
- **Tests.** `compiler/native/tests.vl` is the module `std:native/tests`. In a build for `vl test` the test file ends in
  a call of its `vltServe`, which runs the tests that `vl test` names. Between a test's body and its `afterEach` it runs
  `std:loop` until nothing of the body's is left, and behind the `afterEach` until nothing of the hooks' is. It fails the
  test after 10 seconds. `std:loop` notes the owner of each timer and socket: the code that made it, or the owner of the
  call it was made in, so an accepted connection belongs to who opened the listener. What a body does on a connection that
  a hook or the top level made isn't waited for. If a call of what the top level made fails, the test that runs then
  fails, and behind the last test nothing does. There the program's own errors go to another file
  than stderr (`linux.vl:asTests`), so stderr has only what ended it.
- **Functions of a host.** A program gets only those of `served.vl:SERVED_EXTERNS`. What else `linux.vl` exports is no
  function that it can declare.
- **What `vl` itself does.** The last functions of `linux.vl` start a program in place of this one or beside it. They
  serve `tools/vl/native.vl` and no name of `std`.
- **System calls.** `linux.vl` is written on the few functions of `machine_sigs.vl:SYSTEM_CALLS`, which no other module
  has and `compiler/native/system.vl` writes. The address of an object's bytes is good until the next new object, so it
  is asked for in the call that uses it. A program is started by code of its own, since the child runs on this
  program's memory until then: it makes no object, and leaves the reason of a failure in the block it was given. How it calls OpenSSL has [a page of its own](native-c.md).
- **Order of output.** Prints wait in one buffer, and what `std:io` holds back in raw memory. Each empties the other
  before it adds to its own, and `servedHere` sends both before every other call of the host but a print of a float,
  which waits as a text (`start.vl:writeSendAll`). Output that can't be written ends the program with 141 or 1, but not
  while it stops for another reason. A write to a pipe that nobody reads is an error here; a program that this one
  starts has the system's default, which ends it.
- **Where it is.** `compiler/entry_tooling.vl`, `scripts/native.vl` and `tools/vl/native.vl` reach `compiler/native/`, and `compiler/entry.vl`
  doesn't, so the seed, the editor and the playground have none of it (`tests/vl-scripts/ci_needs.test.vl`). The released `vl`
  has it through `tools/vl/linux_target.vl`.
- **Proof.** With `Shape.moves` every new object moves whenever another is made. Every sixteenth time they become old
  and a marking follows, or with `Shape.short` a step of changing length follows each object that is made, and when marking
  has ended, everything reachable is looked for a second time and must have its bits (`CHECK`). With `Shape.checked` that test comes at the pace that programs have, with a small area, a marking always due, the watch 2 frames up and blocks of their own for objects from 64 bytes on. `Shape.moves` has no watch. Both find a freed page with a live bit. The places that objects left and those of dead ones are overwritten with what no object begins
  with, which a collection stops at, and so are the registers that a call may change. A forgotten reference to an old
  object shows only where nothing else refers to it.
  `layout.vl:layoutMistake` finds each part's place a second time, byte by byte. `tests/vl/native/x64.test.vl` reads
  every instruction back with GNU objdump, over all registers and forms of address. `tests/vl/native/program.vl`
  and `numbers.vl` run programs of IR built by hand, `objects.vl` and `arrays.vl` do the same with objects
  and arrays of every size,
  `ends.vl` with constructs at random whose arms all end, `machine.test.vl` plants mistakes for the checker,
  `macho.test.vl` reads the file for macOS back, `melt.vl` counts the objects left, and `indexes.vl` the
  indexes that name another variable. `tests/vl/core/linked/native.vl` runs a fixed set of cases,
  with every operation, on lists, texts, maps and sets also with every kind of element and key, that `tests/cases` reaches without an import, against their own `@log` and `@trap` lines, as
  built, and in the smallest and the largest sizes while objects move; one that is refused fails. `tests/vl/core/linked/native_host.vl` runs one text both natively and on the
  host of the test, and compares every line on files, links, trees, programs and clocks. `native_threads.vl` beside it has seven threads help that are late at random
  and stop in the middle of a call. `tests/vl-seed/vl_host_in_vl.test.vl` has the compiler
  compile itself twice, the second time as the native program, to the same file, and build the wasm compiler with no tool in
  reach. A change to
  `compiler/native/` also runs `vl run scripts/native.vl -- grade` by hand, also with `--moves` and `--sizes`, which
  compares every program of `tests/cases` that has native code with wasmtime: output, exit code and trap reason.
  `--arm64` does it for ARM under `qemu-aarch64-static`, and `--macos pack` writes programs to compare on a Mac. The tests above build their programs for ARM too, and run those
  instead where `VL_ARM64_RUN` holds the command that runs one. CI sets none, so it only builds them.

## Status and gaps

Programs are made for Linux on x86-64 and on 64-bit ARM, and for macOS on 64-bit ARM ([`native-macos`](native-macos.md)). `system.vl:moduleText` gives `linux.vl` the numbers of its
processor (`Machine.linux`). `vl run --profile` reads x86-64 alone (`tools/vl/profile.vl`), and of a program with several threads only the first.

It compiles numbers, vectors, booleans, control flow, calls between known functions, module variables, records, boxes, values of
several types, function values, lists, texts, maps, sets, raw memory, atomic operations, prints, and what std asks of a host. `background` runs its jobs on the program's own thread, as all jobs do on macOS. It
refuses a function with more than six parameters of 16 bytes, a record of more than 128 KiB, one given back of more numbers than there are registers for
results (`homes.vl:resultHomes`), `std:wasm` and what a program declares
`extern` itself, but for the clocks and random bytes that std has too and what `given` has. Raw memory ends at 2 GiB, and what it takes is not counted
into the heap's limit. Prints wait for the end or for 64 KiB on a terminal too, and the
reason of output that can't be written is the system's number. A trap's report comes also where stdout is full. A frame's line and column are those of the call, where wasm's are those of the statement
around it, and a function that only hands another on has no frame here. Nothing checks that a pass moves its spans; where
one doesn't, a trap names the statement around it. A function that finds no room for its frame has no line, as under wasmtime. Where the text of a `__trap__` finds output waiting that
can't be written, that ends the program and not the trap. A program that begins without a standard stream may get a file
in its place. A debugger shows no values of variables. Under `--profile`, a program that a
signal ends gives 128 and the signal's number. A profile has the innermost 1,000 functions of a stack, so in a deeper
recursion the outermost ones have too few samples under `incl%`. While the watch is in the stack, a debugger shows only the calls up to it, and a sample inside `Runtime.left` has no callers or isn't counted. With `Shape.short` a pause is longer where thousands of calls were made since the last one (2 ms for 20,000), where a large array is made
(8 ms for 8 MB), and near the heap's end. A program that keeps replacing lists of some KB takes up to four times what is alive, most of it what dies while the marking is under way. Memory that a collection
freed is kept for the program and not given back to the system. A recursion goes deeper than under wasmtime before it traps. The
stages are in [`native-backend-design.md`](../internals/native-backend-design.md).
