# What the walk finds that is no mistake (`core-findings`)

[Architecture](../README.md) › [`core`](README.md) › `core-findings`

**Status:** partial. Seventeen findings of [D3.1](../../spec/diagnostics.md#d3-1) come from the core:
`dead-null-test`, `dead-coalesce-default`, `dead-coalesce-left`, `dead-optional-chain`,
`dead-non-null-assertion`, `divide-by-zero`, `deep-record-compare`, `fraction-exact-cast`,
`discarded-tail-value`, `return-void-value`, `same-type-members`, `dead-test`,
`test-cannot-tell`, `contained-arm-is-test`, `collapsed-arm-value-test`, `prefer-match` and
`inferred-export-param`.

**Invariant.** A finding is given only where every walk that got to the place says yes, and never where
the type it rests on is a caller's choice.

## How it works

A function's body is walked once for each set of types it is called with. A mistake counts when one
walk makes it; a finding is the other way round, since code that does nothing for one caller may be what
another needs. So each walk notes a yes or a no at the place (`values.vl:finds`, kept in
`Instance.said`), and `findings.vl:agreed` joins them once the program has settled.

Where a caller chooses a type of the body, by a parameter with no type or a type parameter, the walk with
nothing known of those (`UNKNOWN`) has to say yes too. It is made only for a function where all the
calls agree on something, and is forgotten again. So `k ?? 1` is found for a `k: i32` in a generic
function, and `x ?? 1` is not for an `x` that every call so far hands an `i32`.

`words.vl:ofFinding` makes the sentence. `core_build.vl` adds each to the table of findings that
`vl check` prints today's from. std's own code is left out.

Three findings are about one expression, whatever flow knows (`costs.vl`): a float division by a zero
written there, an equality of records that walks a list, and an `as!` of a float to a whole type. The last
one is given only where the float may be a quotient. That is read off the code as written, once every
walk is done, by what each name means (`quotients.vl`), in the module that declares it for an imported one.

Two are about how a function's body ends (`ends.vl`): in a value that nothing takes, where the function gives
none, or in a `return` of a call that gives none.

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

The linter asks the types three things: whether a `+` joins strings, whether an index reads a string's
byte, and whether a read in a dropped statement gives a scalar (`lint_facts.vl`). They are noted as
findings are, the two about strings need only the callers there are, and they go to the linter's tables instead of the reader
(`driver.vl:reportSite`).

A test against null of what a write just put in a variable is not found: a reader keeps it as a check
(`Fact.wrote`).

## How it is checked

`tests/vl/core/linked/findings.vl` has programs with and without each finding.
`vl run scripts/both-cores.vl -- --warnings` compares them with today's over every program that is right.

## Gaps

- An assignment's value has the type of its variable, so nothing is found in `(n = null) ?? 1`.
- A pattern is judged by the variable's declared type where only its first value is narrower.
- `redundant-type` and the other findings that need types.
