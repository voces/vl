# CORE-4c: unions, `is` and `match` in the new core (thread (old thread))

State of 2026-12-27. Start with the last section, "For someone who starts fresh". Page: docs/architecture/core/unions.md. Decisions: plans/core/chapter-4-build.md, "As built in CORE-4c".

## Built (first PR)
Unions as boxes, `is`, `match`, `==`, joins of numbers, tests on fields, functions in unions.

## Built (second PR)
Casts from unions (`picks.vl`), text literals in a choice at a place that takes them, unions and types with their own `toString` in a string, one record type for new records whose fields are of several plain types, type matches and walks over fields (page docs/architecture/core/kinds.md). Also operators on a value of several number types (`unions.vl:byNumber`), `if` with no `else` as a value, loops and labelled blocks that give a value (`loop_values.vl`), type parameters inside a union, `r.[f] = v` and `r.[f]` on a record under construction (`walks.vl:walkedPlace`).

## Not built, refused by name
- A value that only a test or a cast shows to be of its place's type (`const a = q as! i32[]; const b: i32[] = a` with `q: i32[] | K[]`): today's compiler runs the cast form. Writes to an `i32[] | K[]`: one storage, so no box says which. A write into several types of map.
- A test between two function types.
- A function value of a function that looks at a type nothing has given yet, and a function that passes on a type only its result names.
- `==` of lists of small integers beside `i32[]` in unions, and of records with parts of unlike number types.
- A warning for a dead `match` arm (S7.7): the arm is accepted and never runs.

- `let r = i` where a test showed that `i` is 4: the variable gets the type `4`, so `r = 9` is refused (`if i == 4 { let r = i; r = 9 }`; today's compiler takes it).
- Two new types of one base in a union (`Id[] | i32[]`): refused, no test tells them apart; today's compiler runs some of these programs.
- `x ?? 5` where `x` is `9000000000 | 1 | null`, into an `f64`.

## Not a fault: `is 1` on an `i64` beside a `1 | 2`
`const s: 1 | 2 = 1; const m: Map<string, i64> = Map(); m["a"] = 1; (m["a"] ?? s) is 1` is false here and true on today's compiler (tools/late-reviews/14059/j.vl, j2.vl). By T3.6 typed values keep their own types, so the value is an `i64 | 1 | 2`, and by T3.3 `is 1` holds only for the member of the literal's own type, the `i32` one. Both compilers print false where the type is written: `const z: i64 | 1 | 2 = m["a"] ?? s`. Today's compiler makes the unwritten one an `i64`.

## Review findings still open
- A module `let` loses its facts when another function has a parameter of the same name.
- The `twinsIn` message in generics has no line.
- A radix constant in a choice whose condition runs code, under a cast, and one computed beside a decimal that its 64 bits do not spell: refused by name (`Value.bits`, `joints.vl:readsApart`).

## How it was tested
- `vl run scripts/both-cores.vl -- --check`, 500 random programs of tools/core-tests, tests/vl/core/linked/unions.vl.
- Python was used for small text edits and for grouping results; vl could do it, there was no missing feature.

## Found by random programs, not repaired
- `type K = { a: string, next: K | null }`, `type L = { b: K }`, `const w: W = { a: "cd", next: null, z: "k" }`, `const c: L = { b: w }`, `function f(p: L) { const e: K = { a: "", next: p.b.next } }`: refused with an internal message ("a retag is not of an atom…"). Older than this chapter's second part; 4 of 300 random programs.
- Today's compiler: `let p: P; if c { p = { x: 1, y: 2 } } else { p.x = 5; p.y = 6 }; const r = p; r.x = 50; print(p.x + p.y)` prints 2 and 11 where 52 and 56 are right. handoffs/bundles/rec-programs/gen.vl writes such programs.
- Today's compiler stops with "cast failure" on `const l: (i32 | f64)[] = [1, 2.5, 3]; let s: i32 | f64 = 0; for e in l { s = s + e }; for i in 0 until 3 { l[i] += 1 }`, and half of the random programs on `i32 | f64` don't build there ("a union box … is delivered at"). The generator is tools/core-4c/numbers.py (python: a short model of number types; vl could do it).

## Repaired by the third part
- A record literal into a union where it fits a record with more fields and one with fewer; a test between two function types is refused by its name; `x as Shape` and `x is Shape` where `Shape` is a union; map keys of nullable and literal unions (keys in a box stay refused: `ir_helper.vl:keyHashFnCode` can't read them).

## Repaired by the fourth part
- What a test or a cast shows of a record or a list is for reading: a variable, a result or a list with no written type takes the declared type (`values.vl:asDeclared`), and a place that only the test's type fits is refused with N1.2's sentence and the copy to write.
- `if c { p } else { q }` with a record of more fields on one side, also where one may be null.
- A new record with an empty list or map is made for the member that has all its fields. `==` on records stays as T4.3 says: six known bugs and two tests want false for records stored differently, three tests want true; the other answer is tools/core-4c/eq-by-value.patch, a spec change for Robert. A `const` of one string keeps its literal type (T2.7).
- `known/D20704-record-shared-through-a-local-alias-is-rewritten` stays a type error: `own` goes into a list whose `go` takes an `i32`, so `own.go(2.5)` breaks its type.
- A block as the body of a function at `() => never`, and a look for `null` in a `readonly Set<string | null>` that reads a `Set<string>`, are refused by name.

## Repaired by the fifth part
- A test of every key and value of a map or set, walks and reads over several types of map or list, records that store a field unlike each other named by that field (T4.10), and the union member a tested record belongs to where it is kept in a variable (`unions.vl:asOwn`).
- Valid programs that stay a type error, all older: `soundness/union-record-narrowing-survives-unrelated-writes` (a write to a field of the same name in another record ends what a test showed) and `distilled/d19003_captured_face` (a function inside returns a tested parameter, and what the test showed is lost).
- Python was used for text edits; vl could do it.
- A new name for a tested list, map or record has its declared type (N1.2, `values.vl:asDeclared`), and what a test found in an operand ends where a later operand of the same expression writes there (`nulls.vl:stillKnown`). Both were found by the second reader (tools/late-reviews/14101); lists and records had them on master too.
## Repaired by the sixth part
- `get` and `m[k]` on several types of map; tests of elements and entries that a read in between ended; a write to a tested element, entry or field of several types says what it holds (N4.1); a function value takes along what is known of a variable that it captures; a test that a part's known type settles is a warning, as today's.
- `is` on a record that came with more fields than its member has looks at them (`looks.vl:lookOf`, `Layouts.owns`): a `{ a, y: i32 }` given at `One` was taken for a `Two` with `y: 1 | 2`, also in today's core.
- A test between records that differ in what their functions take is false, unless the program puts a record there whose own fields pass (`matches.vl:isTest`, `looks.vl:holdsNearly`).
- `map` and `filter` of a tested list ask what the program writes into lists like it (`nulls.vl:restsOnWrites`, `writes.vl:brokenTrusts`); the reader's l1e.
- Valid programs that stay a type error: `unions/is-across-layouts-escaping-capture` (a lambda handed to `map` reads a tested record at its declared type), and a function made in the `null` arm of a `match` that gives the matched variable back as `i32 | null`.

Open, found by random programs on part six (older than it):
- A new record for `K1 | K2` that is both, where one says `a: i32` and the other `a: i32 | null`, is built with `a: i32`.
  `c is K2` then shows a type that no place of type `K2` takes ("expected K2, got {a: i32, …} | K2"), and one shape of
  it stops in the code check ("read c: rule 2"). `type K1 = { a: i32 }`, `type K2 = { a: i32 | null, c: f64[] }`,
  `const c: K1 | K2 = { a: 1, c: [4.5] }`, `if c is K2 { f(c) }` with `f(v: K2)`.

## Seventh to ninth part
- Seventh: keys that are or hold several types, maps, sets or `readonly` lists. The program has its own hash and compare for them (`equals.vl:hashOf`, `fits.vl:hasOwnHash`). Random programs with such keys: tools/core-4c/keys.vl (it writes the answer with each program).
- Eighth: a read of a `readonly` map or set that is stored as another type's is a call of a function written once storage is known (`map_views.vl`).
- Ninth: a function inside another, called by its name, begins with what stands at the call (`handed_facts.vl`); so do the functions given to `map` and `filter`. A new list and a `print` end no fact about an element any more. `i32[] | f64[]` and records like it are keys and compare (`overlaps.vl:clash`).
- A list's loop reads its elements at each turn, so a test that looked at them must be ended by the loop's writes: reading the list before the loop accepted two programs that must be refused (soundness/for-in-element-narrowing-retired-by-alias-write and -by-closure-write). Only the comparison showed it.
- The rep of `null[]` was merged with that of `i32[]`, whose heap then was not the runtime's own: a second map of nulls with `i32` keys was refused.
- Still refused where today's runs: facts past a call of a function value whose functions are known (soundness/fn-binding-targets, fn-field-targets, fn-slot-targets), and element facts past a loop.
- A function that calls itself inside a function, and a std function that stops with a reason, make a compiler built with today's import the print functions, and it doesn't load.

## Tenth and eleventh part, and the fit onto #14121
- `equals.vl`'s `bothAre` takes #14121's `Mode`. The program's own hash stays for keys in a box, a map or a set; keys are compared by the same functions as `==`, with a mark for keys. `overlaps.vl:clash` goes through unions and literals.
- Tenth: guard functions, tests of `x?.y` (N2.6), an assignment as the tested value. No spec rule covers guard functions; Robert's question is open.
- Eleventh: radix and typed constants as patterns; a union with a `toString` of its own in a string. That `toString` counts where the type is written, or where the value came out of a place that kept only the members.
- A literal that only a plain member takes is refused as a pattern (S7.4), except over a variable that begins with a value: the walk keeps no fact for that first value (today's compiler does, N1.5), so it can't tell which member's patterns are meant (`matches.vl:beganAs`).

## Twelfth part (its pull request follows #14140)
- Repaired: a choice in a new record's field (tools/core-4c/choice-in-new-record.vl), a module's variable that holds records of several storages (late-coercion.vl), a field that may be one of two records read through a union.
- `type Conf = typeof defaults` is read anew at each use of the name, since a declaration is read before any value has a type (`annotations.vl:typeofIn`). It must be the whole declaration; `typeof c | null`, one in a block and one from another module stay refused by name.
- A test between two functions that the value's type names is a look at their numbers. Where a function type is written at the value's place it stays refused by name.
- `===` on what may be a function or one of several objects; `m[k] = v` where `m` is one of several types of map, if every one takes the value.
- A string from a choice between literals keeps its type `string` and remembers which literals it is (`Value.words`, `Binding.words`), so it goes to a place of those; T2.7 (planned) would make that its type. At most 16 literals. A `const` of a choice between numbers is not kept this way: today's compiler refuses `const m = if c { 1 } else { 2 }` at `1 | 2` too.
- A literal type goes to a float that holds it exactly, also where it is an `i64`'s (`9000000000 | 1` into `f64`).
- Casts between twin list types (`i32[] | K[]` `as! K[]`) stay refused by name: N1.2 lets a test's type be read and not delivered.
- Open: tools/core-4c/list-of-two-records-in-a-field.vl stops in the code generator ("stack-order retry: a local below a temp written at its use", `ir_lower.vl:nodeNow`): reading `e.f[0]` where `f` is `P[] | i32[]` and another list of the program is `P[] | Q[]`. It is what is left of unions/inferred-list-union-return-into-field and unions/lists-of-records-in-two-field-orders-beside-a-third; before, the code check refused both.
- A choice inside a choice, `if a { if b { 7 } else { 2.5 } } else { 1.5 }`: at `7 | f64` it goes there as the one number that it is alone (T3.6), so `is 7` is false. At `i32 | f64` each arm still goes there by itself, as today's compiler does, though T3.6's last rule says otherwise.
- Judged right as they are, though today's compiler runs them: `e is { user: { role: "admin" } }` where another member has no `user` (that member may carry one that its type doesn't name, so `e.user.name` is refused); a push of `{ y }` to a list that is both `P[]` and `Q[]`.
- Python was used for text edits and for grouping results; vl could do it.

### After the reviews of part twelve (#14149, b4b5fa8495)

- An inner choice of unlike numbers is one number at a place with literals only where the place holds that number (`joints.vl:goesAsOne`); a constant beside a float is no literal at a plain float place (`exprs.vl:isBesideFloat`); `partFor` keeps every number type of the place for a constant that no member of its own base takes.
- `maps.vl:putEach` asks each type of map, also those stored alike.
- `table.vl:dropAnswers` runs where each walk begins and ends once `knownFits` or `knownPicks` was asked: a kept answer hid who asked second, so an edit left that function as it was. Tool: tools/core-4c/edited-functions.py.
- `looks.vl:functionsSay` gives the one type that has all records of a layout where only their functions tell them apart; with several such types the test is refused by name.
- A choice inside a list is joined first, also where the list's type is known (known.txt lines on `coalesce-union-destination-delivers-per-arm`, T3.6). Today's compiler lands each number by itself there; don't take it as the oracle.
- `a is (x: i32) => f64` is true for `a(x: i32): i32`, where today's says false (second reader's n4 of the first look).
- Next: an inner choice of like numbers beside an unlike one (tools/core-4c/like-numbers/, `xa`, `xd`, `xe`), and a list element that chooses between two numbers (late-reviews/14149/fourth/n6.vl).

## Thirteenth part (#14171)

- Records of one layout told apart by the functions inside them: `looks.vl:together` makes one type of all of theirs, `functionsSay` lets a numbered arm's own type answer for what is in it, and `passesPast` says where a test stays refused.
- A record that fits two members goes under the one that its functions pick (`unions.vl:closest`). `values.vl:lacksIn` leaves out the members that have no type for a function in it.
- `unions.vl:layoutOf`: arms don't tell functions of the program apart, so a function that the union doesn't name goes by its place's type. Going by its own type put `f` into `inc`'s arm in `const r = [inc]; r[0] = f`.
- `string[] | string` tested in a JSON value and handed on is refused by N1.2 (tools/from-json/core-list-or-string.vl). Today's compiler runs it, against the rule.
- Still refused: a test between two written function types stored alike (3 of 400 in the reader's fnr programs: 135, 159, 184).
- Programs: 400 generated ones with known answers came from late-reviews/14149. Also two programs that stop with "stack-order retry" (`ir_lower.vl:nodeNow`).

## Fourteenth part (#14183)

- `string | i32[]` and the like: index, `length` and `for` go through each way it is stored (`lists.vl:isMixed`). An index gives a byte of a string and a loop its code points (S5.7), so a loop counts its turns apart from its place (`stmts.vl:eitherAt`). A write by index is refused, as on a string.
- The "stack-order retry" stop named under the twelfth part is repaired. Where the program never fills one of two lists, its read becomes a trap and leaves a value that nothing reads. That value's rep had no heap type noted, so it could be kept in no variable (`boxes.vl:rawRef`). Any raw rep that code may keep needs `repStoreNote`.
- To see such a stop: write the function's nodes into `lwMiss` in `ir_lower.vl:irLRetry`, in a debug tree. Reading the code alone took longer than two builds did.
- `unions.vl:take` opens no box around a record that is in no numbered arm, though its layout may be an arm's too.
- `looks.vl:layoutLook` asks for functions only where the asked type has some: a part's question comes without them once the whole value's functions have answered.
- Generator: tools/core-4c/lists.py (unions of lists, strings and null in every kind of place; it writes the answers). 397 of 400 right, 3 rightly refused: a call ends what a test of a field showed.
- Next: `v is T2` where T0 and T1 differ only in a function and T2 has fewer fields is refused once the program builds a T1 (a numbered arm's own type could answer).
- Python was used for the generator and for text edits.

## Fifteenth part (E8.6a: a cast never copies)

- `asOne` turned a tested union of lists into one plain list type and lost that only a test showed it, and when it was read. So nothing noticed a write in a loop, a `map` or an index over `(get() as! K[])`. `lists.vl:asOneShown` keeps both.
- A loop over a cast asks the whole program what it writes (`restsOnWrites`), as `map` does. Treating it as a named variable with a fact was tried first and refused `for v in own as! K[] { r.push(v) }`, since any `push` ends such a fact.
- A name given to a cast without a type has the wide type, so the printed copy repeats the cast instead of naming it.
- tools/core-4c/cast-copies.py compiles the copy that each error prints, for random nested types. tools/core-4c/cast-writes.py crosses every way to read a cast with every way to write the list meanwhile (690 programs); a 9 in the output is a wrong answer.
- Open: a read of a union of two lists of records logs each kind as put into the other, so a later write to a field that differs is refused as unsafe (`for x in get() {…}` and then `own[0].q[0] = 9`; master too).
- Open: `rs is readonly A[]` over `(AB | null)[] | readonly A[] | string` forgets after an element write that the value is no string (tests/cases/lists/record-list-into-a-union-of-a-nullable-list-and-a-readonly-view.vl, still refused, with misleading words).
- `filter` and `slice` of a tested list keep in the new list's type what the test showed of the records or lists that both then hold (`lists.vl:sharedSlot`).
- Open: E8.6a lets a function keep, without a copy, a list, map or record that it built itself, that nothing else holds and that is not used again. That is refused by name: "not built yet: a list, a map or a record that the function built itself, kept at the type of a cast" (`values.vl:isBuiltHere`).
- Both generators take the path of a compiler WASM and need VL_STD. They stop if there is no compiler: an earlier form counted a missing one as "runs".
- Python was used for the two generators.

## Sixteenth part (what a write into a tested value leaves)

- A write into a list, map or record that a test looked into ended all that was known, also that the value is a list at all. `nulls.vl:standing` answers with the member of its own type that the value is, which only a write to the place itself ends.
- `m["k"] ?? d`, `m["k"]?.f` and `m["k"]!` skipped what a test showed of the entry (`exprs.vl:element`, `nulls.vl:isShown`). They now read it as a plain read does, and warn where today's compiler warns.
- `readNamed` has to note a lapsed test before it reads at the member that is left; otherwise a refusal loses its "not built yet" name.
- `placeText` doubled the quotes of a string key in messages (`m[""k""]`).
- Open: `if c { x as! K[] } else { [] }` where `x` may be an `i32[]` or a `K[]` says "not built yet: a value of several types". With a written type the core says "an empty list fits more than one type here"; the join could say the same.
- The fifteenth and sixteenth parts are one PR, together with two gaps in `match` from tools/c167/hidden-accepted (`matches.vl:hasPatterns`, `isTooWide`). A record or list with a union inside stays allowed: a type then tells some of its values apart, which S7.1 allows though today's compiler refuses it.
- The other `match/` and `unions/` rows of that list are right by the spec: S7.1, S7.6, S7.7 and N2.3 (sorted with CORE-6a).

## Seventeenth part (T9.9 and N2.2b)

- A generic function given a union of lists, maps or sets: `calls.vl:runEach` runs the call once for each member, each walk with facts of its own (`walks.vl:inCopy`, the same mechanism as a walk over fields). A second such argument is found when an arm calls `run` again.
- `unions.vl:ofWays` now takes arms that give nothing or never end. An arm that ends has code, and dropping it left a function that falls off its end.
- `q.f()` on such a union is `f(q)` (E11.6: only the kind decides): `overloads.vl:admits`, `homeOf`.
- Not built: `K[] | i32[]` (storage doesn't tell them apart) and `T[] | null` for a union with `null` in it. Today's compiler refuses both.

## At the switch: a Status line in docs/spec

- E8.6a's Status describes today's compiler and stays until the switch. Then it should say only what the new core lacks, for now: "a value that the function built itself is refused without a copy" (asked for by the spec thread).

## Eighteenth part (with the seventeenth in one PR)

- `w is T` where both are function types: a function value has a number, so the look compares it with those of the program's functions that come to a place of that type and fit `T` (`looks.vl:byNumber`). It stays by type in a numbered arm of `F | G`, since a function put there at `G` that also fits `F` is stored in `G`'s box, and reading it at `F` would trap.
- `string | i32` beside a list of bytes: `overlaps.vl:areInts`. A list holds a byte as a small integer, all code reads it as an `i32`.
- `[]` beside a value of two list types is refused with what to write (T3.1a), where it said "not built yet".
- A third union of lists in one call says the limit of two (T9.9). The Status of T9.9 can go at the switch.
- A function that fits the tested type although the types say that none does (`(x: i32 | string) => 7` in an `F | G`) is refused by name (`looks.vl:byNumber` answers "unbuilt"); a first version said "true" and had no code for the arm.
- `if t is K[] { if c { x } else { [] } }` with a test or cast that showed one list type: the empty list takes that type (`exprs.vl:besideShown`). Where nothing showed it, the message says what to write.
- An argument that writes a tested list before the copy is made (`xs.slice(put())`, `[...xs, put()]`, `o.push(...xs, ...puts())`) left the copy at the tested type (the reader's older-faults-1226/argument-writes-tested-list). `list_methods.vl:slice` and `build_lists.vl:partsOf` now ask `stillKnown` after the arguments, as calls, literals, `get` and indexes did before. Whatever reads a value, then runs more of the program, then uses it has to ask that.
- C163 built the refusal of `[]` beside two list types at the same time (`exprs.vl:fitsSeveral`, `unfit`). It is one now: `listsIn` says which lists a value may be, `unfit` gives the words for a choice, a loop and an early `return`; `besideShown` comes first and builds the case where a test showed one list.
- Traps in one's own checkout: a worktree whose `build/vl-compiler.wasm` is days old makes `vl check compiler/core/module.vl` run for more than eight minutes where a current one takes 98 seconds. Copy the compiler of the newest worktree. After a merge run `vl fmt` over the files that both sides changed, and read lint's lines with "warning", not only its last line.

# For someone who starts fresh (2026-12-27, the thread ends here)

## Where things are
- Parts one to fifteen are on master. Parts sixteen to eighteen are PR #14212, branch `claude/project-thread-chbvny`. The integrator's batch 45 waits for it.
- Part nineteen is not in the PR: handoffs/core-4c/t9-13-listed-bounds.patch, made at 98298a0f07, which is in the PR's branch; it applied cleanly there and after the repair.

## The reader's two findings on #14212 (late-reviews/14212-a-cast-never-copies.md, "Third part")
- `w is T` where the call binds `T` to one function: `false` where `true` is right, since `T` stands for the type that function is written with. Refused by name now (`tests.vl:tellsFunctions`), unless `w` is that very function.
- A function that comes to a place of type `G` out of a place of a third type `W` was not counted, so `g is F` was `false`. `values.vl:deliveredNow` notes such a value now, `looks.vl:functionsAt` follows it, and the test is refused by name like the direct ones.
- The full answer for the first one is core-4c/signed-type-parameter.patch: put the written type in the function's place before the test (`export_slots.vl:signedIn`, reached through `Run`). With it, today's compiler ran out of memory building the core ("GC heap out of memory", one allocation of 512 MB, after 10 to 18 minutes; without it the build takes 5). A simpler `signedIn` without closures ran out too. So the new field of `Run`, or the calls through it, is the likely cause; that was not proved. A next try: ask for the written type where `T` is bound, not in the test.

## Part nineteen, unfinished: a bound that lists types (T9.13), and T9.11e
- `<T: i32 | f64>`: a type argument is exactly one of the listed types, and the body is checked once for each (`listed_bounds.vl`, `generics.vl:boundBy` and `isBounded`, `module.vl:walkUnknown`). A test for a type that names a type parameter is a constant `false` where the call rules it out, and no error (`tests.vl:isPerCall`).
- `vl check compiler/core/module.vl` is clean. It was never built, so nothing about its answers is known.
- Next: apply the patch, build, run the 15 programs of handoffs/core-4c/t9-13-programs.txt. Expected: 1 refused (a union as the argument), 2 and 14 refused (no arm for `f64`), 3 refused (its `refuse` arm), 4 refused, 5 refused (`1` fits two), 6 prints 1 and 1.5, 7 and 8 refused, 9, 10 and 11 print 7, 12, 13 and 15 refused. A fault in a body that is also called must be said once.
- Then take `docs/spec/functions.md#t9-13.2`, `.3`, `.4` out of scripts/both-cores/known.txt, add the newly right names to right.txt, add linked tests to tests/vl/core/linked/kinds.vl, and a paragraph to docs/architecture/core/kinds.md. Gap to write down: a function inside another with such a bound is not walked for each type.

## Next after that, in the order I would take it
1. `if c { new } else { x }` and other places that keep without a copy what the function built itself (E8.6a, refused by name today).
2. A later write is refused after a union of two lists of records was read (`for x in get() {…}`, then `own[0].q[0] = 9`).
3. `K[] | i32[]` and `T[] | null` as arguments of a generic function (T9.9); today's compiler refuses both.
4. A new record for `K1 | K2` that is both ("Open, found by random programs on part six" above).
5. `9000000000 | null` with `?? 5` into an `f64`, and an inner choice of like numbers.
To choose more work, count the "not built yet" reasons in the third column of a both-cores table.

## How to check a change here
- Build the tooling compiler (`compiler/entry_tooling.vl`), then `vl run scripts/both-cores.vl -- --check --again --new NEW.wasm --out NEW.tsv --against OLD.tsv`, both whole files `tests/vl/core/linked.test.vl` and `linked_values.test.vl`, `scripts/lint-self.sh`, 300 random programs, and `scripts/new-core-fixpoint.vl -- --entry`.
- After changes to casts or tests: tools/core-4c/cast-writes.py and cast-copies.py.
- After each merge of master run `scripts/fetch-host.sh`, then `scripts/refresh-compiler.sh --quick`, before anything else. With the current host and compiler a build of the core takes 5 minutes and `linked_values` 4 to 5; with ones that were a day old, 10 to 14 and over 20.
- State of #14212 at ad6b9b8010 (master d10b1e7c65 merged in): both cores on 15,201 programs: 11,746 of 12,086 right, none lost, none newly wrong; lint clean; random programs, seed 8801: 1 of 301 refused, as before. `linked` and `linked_values` passed just before that merge. CI and the reader's verdict were open when this was written.
