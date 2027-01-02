# What the walk finds that is no mistake (`core-findings`)

[Architecture](../README.md) › [`core`](README.md) › `core-findings`

**Status:** partial. Twenty-two findings of [D3.1](../../spec/diagnostics.md#d3-1) come from the core:
`dead-null-test`, `dead-coalesce-default`, `dead-coalesce-left`, `dead-optional-chain`,
`dead-non-null-assertion`, `divide-by-zero`, `deep-record-compare`, `fraction-exact-cast`,
`discarded-tail-value`, `return-void-value`, `same-type-members`, `dead-test`,
`test-cannot-tell`, `contained-arm-is-test`, `collapsed-arm-value-test`, `prefer-match`,
`inferred-export-param`, `redundant-type`, `comment-cuts-expression`, `filled-shares-value`, `debug-call` and, for calls,
`unused-pure-expression`.

**Invariant.** A finding is given only where every walk that got to the place says yes, and never where
the type it rests on is a caller's choice, but for the questions that the callers there are answer and for an equality
that may have no end (both below).

## How it works

A function's body is walked once for each set of types it is called with. A mistake counts when one
walk makes it; a finding is the other way round, since code that does nothing for one caller may be what
another needs. So each walk notes a yes or a no at the place (`walk_state.vl:finds`, kept in
`Instance.said`), and `findings.vl:agreed` joins them once the program has settled.

Where a caller chooses a type of the body, by a parameter with no type or a type parameter, the walk with
nothing known of those (`UNKNOWN`) has to say yes too. It is made only for a function where all the
calls agree on something, and is forgotten again. So `k ?? 1` is found for a `k: i32` in a generic
function, and `x ?? 1` is not for an `x` that every call so far hands an `i32`. A function inside such a one is asked
of its walk inside that walk, since the outer function's types may be in its body (`findings.vl:agreed`). A `match` on
an unknown type runs an arm that nobody knows, so what stands before it may be written there (`kinds.vl:lookedAt`).

A function value that nothing calls is walked for its findings too (`stored.vl:walkedStored`), with nothing known of the
types that its text leaves open, and its mistakes there are not told. The functions around it are walked again, at unknown
types where a caller chooses them, whether something calls them or not, so no caller there is gives a finding in it or takes
one away. No such walk relies on the type of a variable with no written type that a stored function may still change
(`stored.vl:isUnsaid`): one that a stored function assigns, or one that holds parts and that another function may get to,
which may be by another name, is unknown wherever it is read, and so is all that is computed from it. So is a list or map,
other than one written out whole and never assigned again, as the type of one that begins empty says nothing of an unknown
value put in. So no finding in a stored function rests on which callers there are. What is found in other functions rests on none of this. A `let` that may be null and is assigned is unknown there, too, and in
any walk at unknown types, as a path that the walk doesn't follow may store in it. These walks share no instance with the
others (`Instances.probes`), so they have no part in what is built or refused.

**How the walks of stored functions end.** A walk may lead to another stored function, or to the same one at a larger type, as in `(n) => mk({ a: x })` out of `mk(x)`.
So one that is met again on a way isn't walked where the types on the way grew three times (`growth.vl:hasGrown`), and
the ways from one instance of the program walk each function 64 times at most (`uncalled.vl:mayFollow`).

In every walk, an operation that has no type since nothing is known of one of its operands gives an unknown value, not none
(`exprs.vl:expr`, by `Walk.gone`), or an `if` with such an arm beside a `null` would always be null. It gives none where another
operand does, or waits for what a call in a ring gives.

A finding about a `??`, a `?.` or a `!` is marked from that operator (`findings.vl:operatorOf`), not from its operand,
which may begin lines above. Of `a ?? b ?? c` where `a` is never null, one finding at the first `??` tells of all
defaults behind it. A default that is never used is not walked, so the core gives no finding in it; in one that can
be, as `b ?? c` in `a ?? (b ?? c)` for an `a` that may be null, a chain is told of apart. For a boolean the sentence also
offers an "or" where a default is written as a test, a call, a name, a field or an element (`choices.vl:orFor`). Of `a?.b?.c` where `a`
is null, only the first `?.` is told of, and of `a!!` only the first `!` (`findings.vl:firstOfChains`).

`words.vl:ofFinding` makes the sentence. `core_build.vl` adds each to the table of findings that
`vl check` prints. std's own code is left out.

A type has the fields of a record by name, and a message shows them in the order that the program writes them
(`field_orders.vl`, asked by `shapes.vl:showType`). That order follows from the text of the module that the message is
about (`Types.wordedAt`) and of those it imports: the names are looked up as a set, so a type that the checker made has
the order of the record that it came from, and a module that writes one set in two orders has it sorted. Text made during a
walk may be kept for the next build, so it goes by its own module alone and is sorted for a record that only an import
writes. Each walk, answer and getter's sum sets `wordedAt`, and a check of a written type that waits runs under the
one that it was asked in. Keys (`typeText`), what a host reads and what is wrong inside a declared type, which each module that
names it may keep, have the fields by name. The modules are searched only
once a message shows such a record.

Three findings are about one expression, whatever flow knows (`costs.vl`): a float division by a zero
written there, an equality of records that walks a list, and an `as!` of a float to a whole type. The last one is given
only where the float may be a quotient. That is read off the code as written, once every walk is done, by what each
name means (`quotients.vl`), in the module that declares it for an imported one.

`filled-shares-value` is asked of each call of `filled` and `fill` of `std:array` (`costs.vl:findsShared`), by the types
of the value and of the slots: something has to be open to change through both, at any depth, so an `i32[]` in the
slots of a `(readonly i32[])[]` is not told, and a record with a `readonly` field that holds an `i32[]` is. Whether the
program does change it is not asked. A count written as `0` or `1` shares nothing.

`debug-call` is asked of each call of `debug` of `std:debug`, by where the called function is declared
(`costs.vl:findsDebug`), so one that the program declares under that name is not told.

`comment-cuts-expression` is about the comment behind an expression: `(lo + hi) // 2` divides in Python and is a sum
and a comment here (`cuts.vl`). The widest value that ends a line asks for it (`exprs.vl:expr`), and only a dropped one
(`n //= 2`) at its statement. The text behind the `//` has to read as a divisor: a whole number from 2 up, a variable
or field that holds a number, or a sum in parentheses. Then `Walk.cut` holds the comment while the value is walked, and
each part says what it knows (`seesCut`): the type of what would be divided, `h` in `w + h // 2`, which with the
divisor's says whether to write `~/` or `/`, whether it reads a variable, whether it is what the comment names, and what a
constant at its end comes to. The finding is given where the value is a number that reads a variable or stands in
parentheses, and the comment repeats nothing of it, as `W * H // 4800` and `n & MASK // 255` do. Once every walk is
done, `quotients.vl` drops those behind a number made of constants alone, as in a table of offsets, by what each name
means: a `const` counts whose value is numbers, other such `const`s and fields of a `const` record that no code
assigns. A call never does, as what the function reads is not looked at. (`quotients.vl:isConstant`, which the casts
ask, is about a value known to the compiler, so an `f32`, which rounds, is none there.) `n //= 2` is told whatever `n`
is, and so is `(WIDTH + GAP) // 2`, which needs its parentheses only to be divided. `findsCut` marks the others with a
`count` of 1, and only marked ones are dropped. The last of several commented lines that end in commas is a label. As
for the linter's questions about strings, the callers there are answer: with no type known, `lo + hi` is no number, and
Python's midpoint would never be told. No record goes stale by it, since a module's record rests on its whole text.

Two are about how a function's body ends (`ends.vl`): in a value that nothing takes, where the function gives
none, or in a `return` of a call that gives none. The first offers a `return`, and `--fix` writes it where the file has
an error. It is only told (`Told.told`) where a `return` of a value would be refused as the types are: in a function whose
result is written (`ends.vl:findsTail`), and in a lambda at a place whose function type gives nothing. That type is the
one at which the lambda is walked (`Walk.idle`): in `timed(() => { 3 })` for `timed<T>(f: () => T)` the lambda itself
says what `T` is, so it is offered a `return`. The check that refuses the `return` (`stands.vl:stood`) notes the lambda,
and `findings.vl:agreed` reads that. A function that is only named at such a place may give a value, and so may a
lambda out of an `if`, a `match` or a `??`.

The same walk notes on its instance what those ends would give with a `return` before each (`Instance.owes`, from
`ends.vl:owedBy`): whether one is a value, and the calls among them that give none. `lost.vl:lostAt` follows the calls
from the place that wants a value, and answers the functions without their `return` only where all ends would then give
one. A call through a function type gives what the type says, so the walk marks it where that is nothing
(`Instance.typed`), and `lostAt` stops there. So does it at a call of a variable that is assigned such a
function, above the call or below it (`Walk.mute`, `stands.vl:typedIn`). A function that is handed on where its result
doesn't fit counts as a call at the type that the place asks for (`stands.vl:noteRefused`, `list_calls.vl:ranAt`), so what is wrong in the function at
that type is told there too. An error about a value that is `void` ends in a note that names the first of them
(`advice.vl:noReturnNote`, added by `place_words.vl:wordsAt`), and `--fix` puts a `return` in each.

`same-type-members` rests on no walk: `same_members.vl` reads every union that a module writes once its
types are declared, and compares the shapes of its members. A member that is a type parameter is left out.

`dead-test` covers several things, each its own question (`findings.vl:codeOf`): a test, a comparison or a
`match` pattern that no value there passes, and an arm that its test rules out (`dead_tests.vl`). A walk
keeps how each test came out (`Walk.answered`), and the arms of an `if` ask that of its condition, through
`!`, `&&` and `||`. Nothing is found where a part of the type is a caller's choice. An `is` that no value of
the declared type passes is false where the kinds of the values say so, and refused where that rests on how
the core stores a number, a record or a map in a wider place (`tests.vl:areApart`).

Three are hints. `prefer-match` is judged at the head of an `if` chain, by the type that its variable has there
(`chains.vl`). The other two read the members of the tested place as they are written: a record type whose
values another member takes too, and a literal beside the type of all such literals.

`inferred-export-param` is told where the core gives a host-facing function its types (`exports.vl`), with the
use that says the type read off the body (`export_uses.vl`).

`redundant-type` asks what a body would be without its annotations, so `findings.vl:agreed` has each body of
the entry module that has some walked once more without them (`redundant.vl:keptIn`, `Run.plain`). An
annotation is redundant where the binding has the same type by the same names then. Where that walk makes a
mistake that the body does not, none is told. Annotations can lean on each other, so those that kept their type are
left out by themselves in the next walk, until all that a walk leaves out keep theirs. A binding is
passed over where a use, not its value, may have given it the type: one that a parameter with no type or a
widened list went to. An empty list, map or set takes its type of its uses, but not where functions share it,
since their uses are not in the walk. A number literal keeps its annotation where some use would make it another
number type. A function whose types a caller chooses is judged once, with nothing known of them.
Where that walk calls another function than the body does, those of numbers stay, since a variable that one begins with may
be an `i64` without it. `driver.vl:reportRedundant` finds the text that `--fix` deletes.

A `const` with no annotation is an exact constant, so a `let` or an annotation can be all that gives a number its type
(D3.3a). A variable loses its `let` or annotation only if a walk without it gives every expression, place, call and type test
the same. `typed_numbers.vl:typedNumbers` asks what the program would be without it. Each body of the entry module that reads
such a variable is walked twice more, once as it is and once with each of them read as the constant that it begins with
(`Run.exact`, `exprs.vl:asExact`). Every expression has to have the same type and number in both, and every call the same
function. A number that goes to a place of several number types has to go there as the same kind of value in both
(`Exact.places`), and so has the first value of a variable that functions share, since a use in another may give that its
type. Where a body names such a variable, each variable that a use made an `i64` is kept, since the shared one may have its
type of it (`Exact.shares`). All are kept where a walk that starts with nothing known differs from the one that the program
has, which went on from earlier rounds (`Seen.drifts`). The variables read in one that doesn't are kept, and so are all in a statement with a hexadecimal number that an
`i32` and an `i64` read otherwise, since what stands beside it decides. The rest are walked again, until nothing differs. A
kept `let` is a site for the linter (`reads typed`), which `prefer-const` passes over.

What the walk of one function can't see about an annotation, `redundant.vl:readsByPlace` reads off the first value: such a
hexadecimal number, or a variable that a use made an `i64` or that another use kept from it (`Instance.raised`, `narrow`).
An empty container is asked for in the statements that name it.

An error that `vl check --fix` or an editor repairs carries its `Repair`: the code of the repair, the token it starts at and
the facts that they read (`repairs.vl:repairOf`). `driver.vl:reportWrong` writes them beside the text.
A repair is given only where the text says the same thing to do: an import where one module has the name and
nothing in the file is called so, a variable's type where what it begins with can be held at it, and `~/` for `/` where
the walk wanted an integer of it (`exprs.vl:asksWhole`). Invariant: the types that the walk found, and not the spelling of
what stands around, say that a repair means what its message offers. A `/` stays in an assignment to a place without a written type, which could
be made a float's (`repairs.vl:isLoose`).
That is read off the nodes around the `/` and can only withhold a repair. A mark on the walk would have to be cleared wherever
an argument or an index is evaluated. An argument counts as an integer's place also where the list's type was only inferred.
An import of what std had stops the check before the walk, so its repair is made from the tokens, by the same rows that give
the message (`std_removed.vl:REMOVED`, `std_respell.vl:stdRespellings`).

**A task that nothing keeps** is a fault, told where the value is lost. Invariant: a value whose type may be a task, and that
no variable, field or element holds, never reaches a place that drops it, and the core alone decides both halves. The first is
a question about the type (`fits.vl:mayBeTask`), and the second one about the code that made the value (`tasks.vl:isOld`).
Only a call makes a task, so what any other operation gives is held where all that it takes is: a field of a record that is
written right there, both sides of a `??`, every branch of an `if`. A getter is a call there, however it is spelled. It is asked
at a statement and at `const _ =` (`tasks.vl:refuseDropped`), at `onEnd` (`refuseUnheard`) and where a variable gets one
(`findsKept`), which notes a site for the linter, since only that knows that nothing reads the variable. At a place that wants a
function with no result, `fits.vl:dropsTask` says that one whose result may be a task doesn't fit, so `void` needs no second
kind. A call of one of several functions asks it of what each gives (`sets.vl:callOneOf`).

`unused-pure-expression` is the linter's for a value without a call in it. The core adds a call whose result
nothing uses and that does nothing else (`unused.vl`). The walk notes which statements of code each such call made
(`Instance.drops`), and `findings.vl:agreed` asks `effects.vl` what those do once the program has settled, the
functions that they run included. What a walk drops is asked once, with its body read once for all of it
(`unused.vl:unusedIn`), since no settled walk changes while findings are joined. So `xs.map(f)` is found for an `f` that only computes, and not for one that
prints. A call is passed over where it changes something that it didn't make, writes a variable of a module, calls
the host, calls a function through a value of a written function type, or may stop at a `!`, an `as!` or a call
that never returns, which it may be written for. Where a caller chooses a type, the code that runs for another one
isn't known, so in the walk with nothing known a statement that names a variable of such a type notes no call
(`stmts.vl:namesUnknown`), and a function that is walked at one counts as doing something
(`unused.vl:takesUnknown`). A call that a `refuse` may refuse is told like any other: a function that is called
only for its error should give nothing. An index or a division that may fail, a stop in std's own code and a loop
that may not end don't count as doing something.

The linter asks the types four things: whether a `+` joins strings, whether an index reads a string's
byte, whether it reads a map that never holds `null` (`maps.vl:neverHoldsNull`), and whether a read in a
dropped statement gives a scalar (`lint_facts.vl`). They are noted as
findings are, the two about strings need only the callers there are, and they go to the linter's tables instead of the reader
(`driver.vl:reportSite`).

It asks, too, which fields the program's walks come to (`walks.vl:fieldsWalked`, from the `copies` of every
instance that runs, std's included), since a field that only `toJson(x)` reads is no `unused-field`. A walk counts
whatever its body does with the field: its name, its type or its place may decide the result. The names go to
`LintRun.walked`, after a build too (`vl check --codegen`). It is null for a program with a mistake, whose walks may not all be known, and in
the editor, which lints before it checks; then no declared type is told to have an unused field.

The map question has no answer without a check to go with the lint, so `map-has-guard-reread` is not given
in the editor, which lints before it checks.

A test against null of what a write just put in a variable is not found: a reader keeps it as a check
(`Fact.wrote`).

## Prevents by construction

- A check that never ends because a stored function that nothing calls makes another at a larger type (but see Gaps).
- A test told dead because one of its values is made from something unknown.
- A task lost because the expression that gave it is spelled like a read.
- A repair that changes what a program means because a name or a place is only spelled like the one it is for (but see Gaps).

## How it is checked

`tests/vl/core/linked/findings.vl` has programs with and without each finding.
The cases of `tests/cases/` name theirs with `@hint`, `@info` and `@warning`.

## Gaps

- The repair of a name that std had knows no types. So it leaves a method call alone where a file of the program declares
  the name, whatever it is called on. The rows, and with them this, go at v1.
- `exprs.vl:asksWhole` is silent in a function with type parameters or with a parameter of no written type, whose walks may
  differ. So no `/` is repaired there.
- `unused-field` goes by the name alone: a field `name` that `x.name` or a walk reads in one record is told in none.
- `b ?? n` for a boolean `b` offers an "or" also for an `n` that is no boolean, since the type of a default that is never
  used is not known. It offers none for `x!`, `(x ?? c)`, an `if` or a cast, which may be booleans too.
- The note on a missing `return` is also given where the body has a bare `return` elsewhere, which is then refused and told to give a value too.
  It is not given where a function is wanted at a type that may be null or whose result is a type parameter, for
  `xs[0] += f(1)`, for an operator that a function declares, where an end lies in a `match` arm that never runs, or
  for a call of a variable that is one of two named functions, or that has a written type at another caller of the function.
  Nor is it given for the default of a parameter, and for a function that is handed on out of a field, an `if`,
  parentheses or a call, or by a parameter that two functions without their `return` reach.
  It is wrong where a function calls a `let` from outside it, or another variable was given what the `let` held, and the
  `let` also gets a function that is written to give nothing.
  It is wrong, too, where a variable begins with a lambda that gives nothing and then gets a function without its
  `return` (`let g = (x: i32): void => { print(x) }`, then `g = f`), or where it gets a lambda that gives nothing and
  isn't written to: `lost.vl:oneOf` looks at functions with a name first.
  Nor is it given for a call that ends a body whose result may be null: the call gives nothing, and the body `null`.
  It doesn't ask whether the value would fit: an `if` with no `else` then gives `null` too, and a value of another type
  is told next.
- The note is not given either where the variable gets a function whose type has its nothing from a type parameter:
  `g = same(f)` for `same<T>(k: () => T): () => T`. A `return` in `f` would do there.
- A lambda is offered a `return` that is refused where its place takes one of several function types with as many
  parameters, and only those that give nothing take its own. So it is where a call gives back what the lambda gives, as
  a value that is not wanted: `return timed(() => { 3 })` in a function of a written `void`. The same goes for a lambda
  with one parameter more, with a default, than its place gives, and for one beside another lambda of the call that
  gives nothing for the same type parameter: `use(() => { print(1) }, () => { 3 })` for `use<T>(f: () => T, g: () => T)`.
- A lambda is only told where an earlier one without its `return` settled a type parameter:
  `g = () => { 4 }` behind `let g = once(() => { 3 })`. It takes a `return` once the first has one.
- A number made of constants alone is not told without parentheses around it: `const c = a // b` for `const a = 7` and
  `const b = 2`. A `let` that nothing assigns again is no constant there, and neither is a `const` that a call gives,
  as in `const DATA = align(KIND, 8)`: `DATA + 8 // 40` is told. So is a number out of a `const` list, a destructured
  one, and a field of `const T = S` for a `const` record `S`. A call is not told where its arguments are literals, or
  constants that begin with one: `align(8, 4) // 16`. A comment is worked out before it is compared with the constant
  in front of it, so `n * 65536 // 64 * 1024` isn't told, and neither is `n * 120 // 2 * 60`.
- Numbered arms of a `match` (`2 => c.id // 2`) are told, since no comma ends the line above.
- `const n = xs.length // 3` is told also where the comment states the length, and so are `now * 60 * 60 // 3600` and
  `(w * 3600) // 3600`, whose last part isn't 3600, `total += w // total`, and `x * SIZE.w // 80`, since the
  value of a field isn't looked up. A constant worked out from constants with written types counts as a variable, so
  `x * K // 160` is told for `const K = W * 2`.
- A division that a comment cuts off is not told behind `n + 2 // 2`, whose comment may state the last number, behind
  `i++` and in a hole of a string, in a function with untyped parameters that nothing calls, and where a function names a
  variable of the module that is no constant (`// count`), one worked out like that `K`, or a field: its type would be
  one more thing the function rests on. The same goes for a variable of a function around it that it doesn't read, for
  one that a test narrowed to one number, and behind `if c { a } else { b } // 2`.
- `f(a // 2)` and `if a // 2 > 1 {` are errors in the syntax, and the error doesn't name the comment.
- In a generic function, a list that is put into slots which take a type parameter beside it is not told of:
  `filled(2, [1])` for a `(T | i32[])[]`.
- A pattern is judged by the variable's declared type where only its first value is narrower.
- For a variable of the module that functions share, `redundant-type` is found only where its type can't hold a
  narrower value (`types.vl:varies`), as a record can, or where the value is a call by name of a function whose
  result type is written, with no type parameters.
- In a function, the annotation of a list that takes a record with a name can be told redundant and be needed, also where
  an inner function shares it.
- The annotation of a shared list of lists or of unions that takes a list with a name, also in an arm of an `if`, can be told redundant and be needed. So can one that a generic call
  fills and a wider place takes later.
- A dropped call inside a function whose types its callers choose is silent where the statement names a variable of
  such a type. So `wrap(x)` and `xs.reversed()` are silent there, though no type makes them do anything, and so is
  `texts<T>()` where only a `refuse` and a constant are to choose from. A call that runs a lambda or a function
  inside one with written type parameters is silent too, also if it never uses them.
- A dropped call is told unused, though it does something, in an arm that the walk with nothing known rules out:
  `if "a" is T { told() }`, and `if [x] is string[] { told() }`. `matches.vl:isTest` would have to leave a test
  open where the type tested for, or a part of the value's, is unknown.
- The same where the statement names a type that a caller chooses and no variable of it, as a `match` on `Set<T>()`
  inside an argument. `namesUnknown` would have to look at the types that are written there as well.
- `if a.b != null` can be told always true behind a call `x.f()` or `f()` of something unknown that sets `a.b` for
  another caller.
- Nothing is found in a function inside another that the walk with nothing known doesn't get to, such as a lambda
  that is handed on behind an `is`.
- A function inside another that has type parameters or untyped parameters of its own is judged by the calls there
  are, against D3.1b, and one that only stored functions call by the calls in those.
- In a module where a stored function names a variable of the module that holds parts and has no written type, nothing in a
  stored function is found that rests on a variable of the module worked out from others.
- Two variables of one name in one statement of the top level count as one where a stored function assigns to either, and
  a variable that one assigns is unknown whatever it is assigned: `count ?? 1` beside a stored `() => { count += 1 }`.
- A function that something calls is judged by its callers, though a stored function that nothing calls may give a variable that
  it reads another type: with `get` called and `set` not, `get: () => d != true` is told beside `set: (v) => { d = v }`.
- Nothing is found in the stored functions of a statement of the top level where one takes more than 64 walks.
- In a stored function with type parameters that nothing calls, a mistake that rests on one of them (`return x - "a"` for an
  `x: U`) is told once something calls it, as in any function that nothing calls.
- In stored functions that nothing calls, a mistake only at types past the limits of `uncalled.vl:mayFollow` isn't told. Each
  instance of the program that makes such functions has limits of its own, so a program with many builders is checked
  slowly. An exported value with such a function in a record or list is checked without end
  ([open work](../../internals/core-open-work.md)).
- A value that is null on one path and unknown on another is unknown, so a use that null forbids, as `...v`, is told only once
  a call says the type.
- In a stored function that nothing calls, nothing is found that rests on a value with parts where any function is written
  inside the stored one, or on a list or map that isn't written out whole there, such as `[n]` or one that a call gives.
- Which stored functions nothing calls, and what they may change, is asked in two places: `uncalled.vl:walkStored` tells the
  mistakes and passes over a function by `isSaidWhole`, and `stored.vl` has the findings. `walkStored` could take both from there.
- A lambda that a function with an untyped parameter gets is judged by the calls there are.
- `xs.pop() ?? d` and `xs.pop()!` inside `while xs.length > 0` are not found (`nulls.vl:isFilled`).
- What is kept outside a body, such as the type of a shared variable, isn't worked out again by the walks that are compared.
  `Exact.shares`, `Seen.drifts` and `Instance.narrow` keep the `let` or annotation where that could matter, but for the
  next point, and also where it doesn't. Walks with cells of their own would do without them.
- The annotation of an empty map or list of `i64`s can be told redundant and be needed where a call of a function with no
  written result type fills it, as in `q.set("a", g())`. So can that of a number that a shared list or map gives and then
  gets, as in `const n: i64 = t.pop() ?? 7` before `t.push(n)`, since `redundant.vl:readsByPlace` looks at the types of shared
  variables that are numbers themselves. Such cells would repair both.
- An annotation or a `let` is kept, though it changes nothing, where a statement has a hexadecimal number that an `i32` and an
  `i64` read otherwise and names the variable, where a constant goes to a place of several number types, and where eight rounds aren't
  enough (`typed_numbers.vl:TURNS`).
- An annotation that takes its type from one that has to stay is not found, nor any of a body that still loses one
  after four walks (`redundant.vl:TURNS`).
- An empty map given a value of a second type gets no edit in an editor, since the type of its keys isn't at hand, nor
  does a list whose text would name a declared type, which may be unknown where the list begins.
- `test-cannot-tell` is not found where the tested place is a field.
- A dropped task is not seen in a list or a record, as `urls.map(load)` gives one, where a parameter, a pattern or a loop
  ignores it, where `pop` takes it out of a list, or where a variable that holds one gets another.
- `onEnd` on a task of a call is accepted where the call takes something with a task in it, or gives a record or a list with the
  new one: `api.fresh.onEnd(f)` with a task in a field of `api`. So is one on a variable of a block that has ended, as in
  `(if c { const q = load(); q } else { t })`. `(s.cur = load()).onEnd(f)` is refused, though `s.cur` holds the task.
  It is refused too on a held task of a call that takes none, as `now()?.onEnd(f)` where `now` gives a variable of the module, and a
  variable that gets it only for `onEnd` is told as unused. `tasks.pop()?.onEnd(f)` is accepted.
- A function that gives a task is refused for a bound that wants one without a result by a message that only names the two types.
