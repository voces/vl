# Records built field by field (`core-building`)

[Architecture](../README.md) › [`core`](README.md) › `core-building`

**Status:** partial. `let r: R`, `r.x = v` for each field and `finish r` are built (S2.3). What is not is under Gaps.

**Invariant.** Until every field has a value there is no record. Nothing can hold one that lacks a field,
so no other part of the core knows of such records.

## How it works

`building.vl:getsParts` asks the text whether a `let` without a value is given fields one by one or finished. If
so, `beginParts` gives each field a variable, and one that says whether it has a value (`record.vl:Parts`).
A write of a field goes to its variable. Where the write gives the last one, the record is made and goes
to `r` by `exprs.vl:store`, as any value does; from there on `r` is an ordinary variable.

**Which fields have a value** is what `Walk.unset` says, which every branch and loop already joins. A read of
a field without one is refused, and so is a use of `r` as a value, or a lambda that takes it along
(`unfinished.vl`).

**A path may have made the record already**: a turn of a loop before this one, or another arm. `Parts.whole` holds it
or null. A write goes to the field's variable and to that record, and the record is not made twice, so a
name that a path gave it still names the one object.

**`finish r`** gives the record where each field has a value and null elsewhere. After it `r` is no name for a value.
A loop is walked once, so what a turn finished is looked for in the text of the whole loop
(`building.vl:usedAgain`).

## How it is checked

`tests/vl/core/linked/building.vl` compiles programs and compares what they print, or their refusal, as do
`tests/cases/variables/rec-cons-*.vl`.

## Gaps

- A record type with a function in a field is refused.
