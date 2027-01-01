# Lessons: compile time, and the speed and size of programs

Read before making the compiler or its programs faster, or changing IR passes, runtime helpers or the `-O` chain. How to measure: [`profiling-the-compiler.md`](../profiling-the-compiler.md) and [`checking.md`](checking.md). Pages: [`ir-loops.md`](../../architecture/ir-loops.md), [`flat-lists.md`](../../architecture/flat-lists.md), [`loop-chunk.md`](../../architecture/loop-chunk.md), [`strings.md`](../../architecture/strings.md), [`reuse.md`](../../architecture/core/reuse.md).

## Where the compiler's time goes

- The profile of the self-build is flat: no function takes over 3% by itself. By time, two thirds are walks of functions: 1.6 rounds per function and 3.3 visits per statement. Collection takes about 10%. Fuel is not time: 28% less fuel was 14% less time.
- Growth is found with generated shapes of size n, 2n, 4n and 8n, not with the profile. Measure many shapes, and compare each with its typed twin before believing its name.
- A question about a type that is asked at each value or argument keeps its answer by shape (`fits.vl:keptPart`).
- Anything asked per chain, per local or per exported function must not read the body, or the list of functions, from the start: that is quadratic.
- An `is` chain narrows the union at each test, so work per pair of members makes the chain cubic. An index over members needs a field that tells them apart, and a way out when none does.
- A memo over a type walk is wrong where the callback counts or makes names. "Same answer, sooner" is true only if a value's type isn't known earlier within a round than before.
- `holdsFunc` and `namesFunc` skip the type arguments of a `new` type; `nestedIn` and `tests.vl:differByFunctions` don't. Use `hasFuncSpot` as the shortcut.
- A module walked again as a whole comes from a variable that a lambda shares and that gets another type. Only its readers are walked again (`values.vl:changed`), leftovers are dropped at one place (`module.vl:dropLeft`), and modules with a module-level `let` are still walked twice.
- For a small program the engine's machine code is the large cost, not the check. Work out the milliseconds first: 5 G fuel is about one second.
- A new import such as `std:array` with `.some` in the first `ir_*.vl` file, one `list.includes(x)` in a hot scan, closures in a large function, and literal arguments at two call sites each cost up to 4% of the self-build.
- A function is built once for each type that its arguments have, and a record made right there is of another type than one read of a field or a parameter (`types.vl:heldAt`). `newWalk` hands its record on through a field, and `equalPair` takes both sides in one: that is 5% of the self-build.
- `match` over nodes tries its arms in order: frequent kinds first. Many `is` tests in a row cost more than one `match`.
- A field walk that matches on `f.name` inside compares texts for each field. Pass the name to a plain function.

Measured without gain, so not worth another try: another order of functions in the module, moving a list's elements right behind it at collection, the first growth of a list without the empty copy, short copies inline in wasmtime, keeping std as objects in one process, a rewrite of `newWalk` and `newInstance` to copy less, a text compare that tests `ref.eq` first in the map search.

Not tried: the sort of a type as its own column, text keys that could be numbers, answers asked again within one round.

## IR passes

- `ir.vl` has one place for what a statement reads, writes and holds (`irNodeOpnds`, `irNodeWrites`, `irRhsOf`, `irNodeWith`). Use a group of kinds as "all others" only where a forgotten kind costs no more than an optimization. `irRhsWith` and `irNodeWith` answer null for what may not be copied.
- An `if` that gives a value is not among the writes of its local; the last assignments of its arms are. A `match` that ends a function has no `siOut`. A pass handles both.
- After `raw.vl:spell`, replaced statements stay in `irNodes` and in no body. Ask `irDuDefs` whether a node counts.
- A temp is read once, in the order made. A value read twice, in a loop, or inside a later block needs a local; "stack-order retry" and "has no helper" are the signs.
- To see why the inliner leaves a function alone, put an `emitFail` with the reason in `irLeafNote` for its name.
- Copy as little as possible before `flatDecideUnits` under `-O`: copies change which lists are stored flat. It also counts reads after loops with a constant count are written out, so a loop of 9 or 10 passes keeps its list from being flat.
- Same bytes don't prove the same compiler: compare with `--names --source-map`, and the messages.

## Runtime helpers and text

- Helpers are `IrFn`s built once for both targets with the builder in `ir_build.vl`. Writing them as vl text, or in a std-like module, costs more code and fuel than it saves.
- A helper that returns an object costs an allocation under `-O` once it has two call sites. Return the parts and make the header at the call. Slices and compares with a literal are written in place for the same reason.
- A part of one byte uses `array.get` and `array.set`, since `array.copy` is an expensive call of the engine.
- Make an `if`'s condition before `open()`: arguments run first.
- A fixed helper needs a kind in `gen_state.vl`, an arm in `tailHelpFnCode` and a row in `ir_unit_store.vl:FIXED`.
- An append grows in place by a buffer that the join keeps. Places share buffers, variables don't, and `s + ""` stays a join of two parts. Two functions that append to one place in turn are still quadratic.
- One heap type has one name in `RuntimeType`, since units are linked by name.
- Heap types are asked for in byte order when an entry is written, or the file's type numbers change.
- Run `tests/vl-opt` after any change here, and after the removal of a wasm step; `scripts/bench-fuel.vl -- --check` takes a minute. Modules that join text need wasm multivalue.

## `-O`

- Loop splitting makes `-O` files larger. On V8 it makes them 27% faster on average, on wasmtime 3% slower; `--engine=wasmtime` leaves it out. Long loops are written once, except the innermost of a nest: one copy everywhere costs three benchmarks 10 to 25%.
- With one copy, `wasm-opt` may inline a heavy callee into the chunk, where V8 keeps it slow. Marks (`--no-inline`) go to heavy functions reached through light ones. Instances of a generic share a name, and the mark hits the first.
- A matrix of an even larger file often comes from callers placed before callees: `wasm-opt` inlines in file order.
- `wasm-opt` slow on one program: set `VL_WASM_OPT` to a script that runs the real one with `BINARYEN_PASS_DEBUG=1` and keeps the input, then skip passes one by one.
- The native `wasm-opt` from `scripts/fetch-binaryen.sh` has to stand before `node_modules/.bin` in `PATH`; the npm one takes five to ten times as long.
- The peak of 300 MB in a build is vl's first heap of 256 MiB. `VL_COMPILE_GC_HEAP=128M` takes 177 MB and 10 to 20% more CPU.

## Programs against JavaScript

- On about 60 of 74 benchmarks vl on wasmtime is ahead of Node. Behind: string compares (1.6 times), `flatcall` (1.4), plain `matmul`. Plain builds are well behind `-O` where lists of records are stored flat only under `-O`.
- `std:json` reads at 1.6 times the time of `JSON.parse` on Node and 2.2 on Bun. Cost is about 1,000 fuel per member; `for field` visits fields in the order of their names, so text in that order is fastest. Remembering the member order of the last record could give 10%.
- `idiv` by a constant hides objects from the passes that remove them; `i64` by a constant is a multiplication.
- Times on V8 and on cloud machines swing by 10 to 30%. Compare two identical files first.
- Small programs can be 15% apart only because their loops stand elsewhere in memory.
- Record fields sorted by size in memory are an idea: a record of `f64, i32, f64, i32` runs 15% faster at 40 bytes than at 48. The order that programs see (T9.12) stays.
