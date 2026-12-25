# Values that may be null (`core-nulls`)

[Architecture](../README.md) › [`core`](README.md) › `core-nulls`

**Status:** partial. `T | null` is a value of the new core, and a test against `null` shows what a
variable is, or a field of one at any depth.

**Invariant.** A value that may be null is read by one test, whatever it is stored as, and a read
at what a test showed is void as soon as the variable is written again, and for a field or a
variable that functions share, as soon as anything that could write it has run.

## How it works

`compiler/core/nulls.vl` holds what a value that may be null adds. Such a value is stored
another way than what it is when it isn't, so the walk writes a step wherever one becomes the other
(`values.vl:heldAs`): at a delivery, and at a read that a test allows. `unit.vl:restored` writes the
step for the storage at hand. A reference is null itself. A number or a boolean is in an object of
its own, and the reference to that is null.

A test against `null` shows what a variable is (`shownBy`), through `!`, `&&` and `||`. The fact holds
in the arm that the test guards. After an `if`, a variable is known as what both arms know of it
(`knowBoth`), or as what the one arm that comes out knows. It names the variable
and how often it had been written, so the next write ends it, and the write starts another: the
variable holds what was written. A test counts when it reads the variable (`sawTest`), so a write
later in the same condition leaves nothing shown. Each arm of an `if` starts from what held before
it, since the other arm's writes are not on its path. What the right side of `??` or the
links after `?.` come to know ends with them (`exprs.vl:armWith`), since they run only sometimes. A loop that writes the variable ends the fact before its first turn,
since a later turn comes after the write (`forgetWritten`), and nothing that a turn shows holds after
the loop. Where a fact leaves no type at all, the arm it guards is not walked (`rulesOut`): an
instance is walked at the types of its call, and `if r != null` has no arm for a call that hands
over `null`.

`??`, `?.`, `x!`, `== null` and `print` read such a value by one test, `isNull`. A read that may find
nothing, as `xs.pop()` or `m[k]`, gives its test to whichever of them asks; where none does, it gives
the value or null (`orNull`).

A fact about a field (`o.k.j`), or about a variable that functions share, holds a count too: the
walk counts each call and each write to a field (`bump`), and remembers the count at the last
write of each field name and at the last call. Such a fact stands while no call and no write to a
field of a name on its way came after it (`stands`), whatever object the write went to: two names
may hold one object. `print` is the one call that ends nothing. A loop that calls, or that writes
such a field, ends the fact before its first turn. The read of the part takes the fact
(`asKnown`).

## Prevents by construction

- A read at a type that a write since the test has made wrong: the fact is void by the count of
  writes, with no list of places that end it.
- Two ways to ask whether a value is null: every construct calls `isNull`.

## How it is checked

`tests/vl/core/linked/nulls.vl` compiles programs with values that may be null and compares what they
print, or their refusal.

## Gaps

- A test of an element shows nothing, and no test after a loop's end or a `break` does. Every call
  ends what is known of a field or a shared variable, also one that writes neither.
- A number that may be null, in a new record whose field takes a wider number, gives code that is
  not valid.
- A function with no written result type whose result holds its own result is refused.
- A read that may find nothing, in a list or a map that nothing is put in, is refused: the value is
  null alone there.
- `x!` on null stops by a test and a stop that the walk writes, the same with and without `-O`; the
  stop does not say that it is a null assertion or where.
- A boolean that may be null is in an object, as a number is, where the storage tables give it a
  third value.
- A set's elements and a map's keys may not be null, and a record that is not new does not
  go to a place that may be null and names fewer fields.
- A list or a map that may be null does not go to a place of another list or map type that may be
  null.
