# What a program declares for a type (`core-declared`)

[Architecture](../README.md) › [`core`](README.md) › `core-declared`

**Status:** partial. Operators, getters, `flat` layouts and `__callsite__` run wherever the
[walk](walk.md) has the types they are for.

**Invariant.** An operator or a getter is a function like any other: a use is a call of an instance,
found by the rules for methods, so a build that takes from another asks the same questions of it. A call that leaves an
argument out runs as the call with the default written there.

## How it works

**Operators** ([E17.1](../../spec/expressions.md#e17-1)). `compiler/core/operators.vl:operatorOf` looks
for one by its text, first among what the module sees and then in the module that declares the left
operand's type. It answers nothing for numbers, strings, lists and maps, whose operators are the
language's. The left operand is evaluated once: `callOwn` hands its value to the call, and
`Walk.ready` holds that of an argument that is evaluated already, as in `a[i] += b`.
An operator whose `self` is a type parameter is judged by the whole program: `idleOperators` refuses it
where nothing calls it and its module uses the operator.

**Getters** ([E11.5](../../spec/expressions.md#e11-5)). `compiler/core/overloads.vl:getterOf` finds one under
its name with a dot in front, which no function has. What a getter's body may do is judged once the
program is walked, from the code of its instances (`compiler/core/contract.vl:judgeGetters`): what
allocates, writes, reads what may change or calls the host is a breach, and so are more than 16
steps. Comparing texts costs the longest length that both may have, and asking which of a few texts a `string` is
costs the lengths of all of them. A function that it calls is summed up once. The turns of a range with constant ends are counted, and
any other loop is refused. This runs on each build, since a callee in another module may have changed.

**`flat` layouts.** `T.size` and `T.f` are numbers that `compiler/core/flat.vl:layoutPart` folds from
the type, where no value has the name `T`. For a type parameter that is the type the instance has.

**`__callsite__`.** `compiler/core/records.vl:callSite` builds the record of file, line and column at a
call that leaves out a parameter with that default, and in std the source text of the first argument where the type
has a field `arg`. Anywhere else the name is refused.

**A `const` as a default.** One of another type than its parameter is wrong where the function is declared, whatever a test
around it showed and whether or not a call leaves the argument out (`compiler/core/tops.vl:wrongDefaults`).

**A default of a parameter with no type written, or with a type parameter in it** ([T8.2](../../spec/functions.md#t8-2))
goes through the call as an argument does. The signature says no type for it, so `calls.vl:filledBy` gives it the default's
own. Each call asks for an instance at that, or binds the type parameter by it, and tells whether the default fits.
`calls.vl:leftOut` notes whose default it is and where that is written, and the call
keeps the note beside the value (`Given.left`). Whatever differs from an argument written in the call reads it there:
- The text of the default says whether it is a literal (`values.vl:literalKind`). One, and a constant that stands for
  one, takes the type that the body needs ([T9.5a](../../spec/functions.md#t9-5a), `calls.vl:isNumberSaid`). The
  answer that a kept build compares says it too (`reuse.vl:defaultText`).
- It says too whether a nominal type takes the default, as it does a literal but no name of a constant
  ([T10.2](../../spec/functions.md#t10-2)): `into_places.vl:deliverFrom` asks for the literal, `tops.vl:defaultOf` for the name.
- All calls share that text, so that it stays an `i32` in one of them is noted by the call, the parameter and what is
  called. A literal written in the call has the same note, since one call may run several functions (`Instance.shorts`).
- What binds a type parameter asks the text what it says (`calls.vl:textsAt`). The scope of the call doesn't know the
  names in it, so `filledBy` says in `Walk.handed` that it is of no type parameter there.
- A mistake that it causes names the parameter, since the call has no text for it (`Called.left`, `Cause.left`).

**A type declared in a block** ([S9.2](../../spec/statements.md#s9-2)). The parser declares it beside the module's,
under its name with `$b` and a number, and adds the type parameters of the functions around it that its text uses,
also through another such type. `Walk.ownTypes` holds those of the body at hand, and `stmts.vl:localType` refuses a
result with no written type that holds a nominal one of them. A function inside the block may give one, since
every place that calls it can name it.

## Prevents by construction

- A left operand that is evaluated twice.
- A getter accepted by its text whose code allocates or has an effect.
- A default that a call takes at another type than the same text written as its argument.

## How it is checked

`tests/vl/core/linked/declared.vl` has the rules, and edits programs and compares each build that takes
from the one before with a build from nothing.

## Gaps

- A `const` with no written type that is a lambda, as the default of a parameter of another type, is refused only at a call that
  leaves the argument out, and the words there don't name the parameter. Removed when `wrongDefaults` weighs
  `constantLambda` as it does `constantCell`.
- A default that fits no type that a type parameter can be, as in `b: T[] = 5`, is told at the calls that leave the
  argument out, and not where the function is declared.
- A default of a type parameter of a function around it is weighed in each instance of that one, whether or not a call
  leaves the argument out.
- Where a default decides what a type parameter is, as `"x"` in `f(2)` of `f<T>(a: T, b: T = "x")`, a mistake names the
  argument that doesn't fit and not the default.
- A mistake that a default causes in a function that another function made names neither the call nor the default.
- A method of a type's module that has no `self` type is not weighed against a getter of the same name.
- A getter that is read through a parameter with no written type is refused where the parameter is
  named, with or without `!`. Read through `a ?? b` or the result of a call, it runs.
- A result that is a function whose own result is a local nominal type is refused only where that function's result is
  written.
