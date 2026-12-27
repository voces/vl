# New core: keeping a function's generated code (C122, step 0)

2026-12-24, read on #13953's branch at e72c7418. Throwaway and programs: `tools/c122/`. Nothing committed.

**Build it.** For the compiler's 24,795 functions, writing code from IR takes about 4 to 5 s of a build. Taking all of it from files instead takes 0.15 s, so about 30 times less; the bar was 5. The result is byte for byte today's module, with nothing padded. I expect 300 to 400 lines.

## 1. Measured

The compiler building itself, sampled by time (64.5 s with the profiler on, one job; 54.8 s without):

| Part of the build | Share |
|---|---:|
| Check side | 47.4% |
| Building IR from the syntax tree | 25.8% |
| Other emitter work (elaboration, passes over the tree, sections) | 18.9% |
| **IR to bytes: passes 1.2%, verifier 1.3%, writing 5.4%** | **7.9%** (5.1 s here, 4.3 s of 54.8) |

- **This corrects C119.** It said that without reuse every build pays about 25 s for code. That is today's whole emitter. In the new core the walk makes the IR, so what comes after is the last row. A body edit's build is then about 5 to 7 s without this chapter and 1.3 to 1.5 s with it (estimates).
- It assumes that the core's walk, IR included, is as fast as today's check. The first two emitter rows have to fit in there, or they come back as cost.

Reuse, on the finished compiler (`copy.vl`: its code section taken apart into 551 files of 45 functions, and put together again; 6 rounds):

| Step | Time |
|---|---:|
| Decode 11.2 MB of files held in memory, look up 115,015 names, work out 24,795 keys over 209,075 used names, write the code section | 130 to 180 ms |
| Of that, copying and filling in alone | about 45 ms |
| Taking new code apart, all functions (a fresh build pays this) | 175 to 230 ms, 0.4% |

Not in these numbers: reading the files from disk, and digests of the types' storage (once per type).

## 2. What a function's bytes depend on

In every pair, function `walk` in `a.vl` is unchanged. "Bytes" are compared with the indexes left out. The first four pairs are built by today's compiler, the others are units made by hand with the door (`dep.vl`).

| Depends on | Who gives it | Pair | Without it |
|---|---|---|---|
| Whether the program deletes from a map | the closing step (one flag, chapter 3) | `delete`: only `b` changes, by its first `m.delete` | 99 bytes against 173: the walk visits deleted entries, and reads fields of another map type |
| Each callee's body that was copied in | the inliner (C117, part 2), as a question | `inline`: `f` returns `x + 2` instead of `x + 1` | the old sum |
| Final signatures of what it calls, and its own | C117's plan, `-O` only | `signature`: the callee starts to keep its record, so it takes the record and not its fields | 91 against 87: wrong arguments, an invalid module |
| Which lists are flat | C117's plan, `-O` only | `flat`: `b` starts to write a field of one record | 841 against 433: reads an array that is no longer there |
| Storage of each type it names | `layoutsOf` | a slot of `K` gets a second layout | the variable is `anyref`, the old code says `ref null K`: invalid |
| Result and parameter storage of each callee | the callee's record | the callee takes `i64` | `i32.const` where `i64.const` belongs: invalid |
| `-O` | the build | the same unit | 46 against 48 bytes: right, but another shape than a fresh build gives |
| Its IR | the walk | any edit | |
| The compiler | its digest, in the file name | | |

- **"Its IR" is the code as the walk wrote it, at the core's types,** with its SHA-256 made when it was recorded. A key that hashed the finished `IrFn` would need it built first, which is most of what reuse saves.
- **A type's storage is one digest per type and build,** over its rep's content with types named, not numbered. A type that holds itself is named inside itself.
- Everything the passes read must be in the list. For units they read only the unit, reps, notes and `-O` (door's invariant, tested in #13953). Each new thing C117 lets them read adds a parameter.

**The key function** takes all of these as named parameters and has no default, so a caller that leaves one out doesn't compile. A new dependency is a new parameter.

## 3. How code refers to things

`wasmRefsOf` finds every index. The file keeps the bytes with the indexes cut out, and for each hole its place, its kind and a name. Filling in writes each index as short as it goes and works out the function's size again.

- **No fixed width is needed.** wasm has no lengths inside a body, only at its start. Five bytes for each index would add 3.2 MB to the compiler's 7.2 MB of code; this adds none, and gives today's bytes. (Table slots stay at five bytes, as today.)
- **One change in `wasm_refs.vl`:** a type in a "heap type" place is a signed number, so index 64 takes two bytes there and one elsewhere. `WasmRef` has to tell the two apart (a kind `heap`).

| Kind | Name in the file |
|---|---|
| Function | module, declaration, instance |
| Type | the core's own name of the type; for the runtime's types, their kind |
| Shared helper | its kind, and the type it is for |
| String, constant | its text |
| Global, table slot, data | declaration it belongs to |

**`unitTypeName` can't be that name:** it counts calls of `unitType`, so a new type in front renames all later ones, and with them `__grow_…` and `__list_copy_…`. The producer has to hand over a name with each type.

## 4. What reuse needs from the door

1. **Asking for helpers.** Today a helper exists because a unit was lowered that calls it. A reused unit isn't lowered, so its names have to ask: helpers, the runtime's types, the empty-list globals of a plain build. Left out, the module calls a function that isn't there. This is the part most easily forgotten, so naming and asking should be one function.
2. **Numbers given at the end.** Helpers and the runtime's types are numbered by the first unit that names them, in the program's order, whether that unit was lowered or reused. Then a build with reuse gives the same bytes as one from nothing. Today they are numbered as they are first asked for, during lowering.
3. **Places for traps.** The door gives no table from byte to source place yet. When it does, its offsets shift with the holes, so the file keeps them against the bytes without holes.

**At `-O`,** binaryen and the loop step still run over the whole module, so reuse saves only the 8% before them. C117 proposes to keep no answers there. I agree: **start with plain builds**, and keep `-O` and C117's two rows in the key so that turning it on later is safe.

## 5. Plan

| Piece | Lines |
|---|---:|
| `compiler/ir_unit_store.vl`: the key; taking apart; names and asking; numbering; filling in | 250 to 300 |
| `wasm_refs.vl`, `ir_unit.vl`: the `heap` kind, a name with each type, asking for a helper by name | 50 to 80 |
| The file, later, in C119's format | 60 to 100 |
| Tests: random units with one dependency changed each, one planted fault per row of part 2 | 250 |

In memory first, off unless the caller passes a store. Functions shared with C117: `unitCode`, `unitTypes`, `unitHelpers`, `unitsOpen`. C117 adds `unitOffer` and `unitsPlan`; this chapter doesn't touch those.

**Stops:** above 600 lines, or if numbering at the end changes today's output (it must be for units only).
