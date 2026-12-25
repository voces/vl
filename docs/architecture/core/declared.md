# What a program declares for a type (`core-declared`)

[Architecture](../README.md) › [`core`](README.md) › `core-declared`

**Status:** partial. Operators, getters, `flat` layouts and `__callsite__` run wherever the
[walk](walk.md) has the types they are for.

**Invariant.** An operator or a getter is a function like any other: a use is a call of an instance,
found by the rules for methods, so a build that takes from another asks the same questions of it.

## How it works

**Operators** ([E17.1](../../spec/expressions.md#e17-1)). `compiler/core/operators.vl:operatorOf` looks
for one by its text, first among what the module sees and then in the module that declares the left
operand's type. It answers nothing for numbers, strings, lists and maps, whose operators are the
language's. The left operand is evaluated once: `callOwn` hands its value to the call, and
`Walk.ready` holds that of an argument that is evaluated already, as in `a[i] += b`.
An operator whose `self` is a type parameter is judged by the whole program: `idleOperators` refuses it
where nothing calls it and its module uses the operator.

**Getters** ([E11.5](../../spec/expressions.md#e11-5)). `compiler/core/getters.vl:getterOf` finds one under
its name with a dot in front, which no function has. What a getter's body may do is judged once the
program is walked, from the code of its instances (`compiler/core/contract.vl:judgeGetters`): what
allocates, writes, reads what may change or calls the host is a breach, and so are more than 16
steps. A function that it calls is summed up once. The turns of a range with constant ends are counted, and
any other loop is refused. This runs on each build, since a callee in another module may have changed.

**Null tests.** A read that calls a getter is no part that a test can show to be there
(`Walk.got`), as E11.5 has it. An operator may write any field, so what is known of fields ends at its call. In a
loop that is learned too late for what was known before it, and the program is refused.

**`flat` layouts.** `T.size` and `T.f` are numbers that `compiler/core/flat.vl:layoutPart` folds from
the type, where no value has the name `T`. For a type parameter that is the type the instance has.

**`__callsite__`.** `compiler/core/records.vl:callSite` builds the record of file, line and column at a
call that leaves out a parameter with that default. Anywhere else the name is refused.

## Prevents by construction

- A left operand that is evaluated twice.
- A getter accepted by its text whose code allocates or has an effect.

## How it is checked

`tests/vl/core/linked/declared.vl` has the rules, and edits programs and compares each build that takes
from the one before with a build from nothing.

## Gaps

- A cast of a record to a nominal type and a value of a nominal type in a string are refused.
- A method of a type's module that has no `self` type is not weighed against a getter of the same name.
- An operator in a loop is refused where a null test before the loop showed a field.
- A getter that is read through a parameter with no written type is refused where the parameter is
  named, with or without `!`. Read through `a ?? b` or the result of a call, it runs.
