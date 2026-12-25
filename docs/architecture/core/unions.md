# Values of several types (`core-unions`)

[Architecture](../README.md) › [`core`](README.md) › `core-unions`

**Status:** partial. A union is a value of the new core: it is made, stored, joined, tested by `is`,
`match` and `==`, and read. A cast from one is refused.

**Invariant.** What a value of several types is, is asked in one way by every construct: the types answer
what they can (`joins.vl:split`), and one look at the value answers the rest (`looks.vl:lookOf`).

## How it works

**The box.** A value of one of several types is a box where storage tells its members apart
(`compiler/core/boxes.vl`): a number, and the value. The number is made of the content of the member's
layout (`unit.vl:tagOf`), not of its place in a union. A member has one number in every union, so a box
goes from a union to a wider one as it is, and two modules agree without asking each other. Two layouts
that make one number refuse the program. A union whose members storage does not tell apart, as
`{ k: "a" } | { k: "b" }`, is stored as one of them is, with no box, and a union of texts is a text.

**From one type to another.** `unions.vl:restored` writes every step between two stored forms: into a
box, out of one, or from one member's form to another's. A place written at several types holds
what the type says, with the layouts that its slots were given. A test accepts each of those layouts as the
member (`boxes.vl:tagsAt`), and a list read through a `readonly` view has the number of its own layout.

**A test.** `split(ts, t, target)` gives what is left of `t` where a test for `target` holds and where it
does not. Where one side is empty the test has its answer. Otherwise `lookOf` says what to look at: the
box's number, the slot's layout, a literal, a field, or each element of a list. `is` on a record that fits
several members holds for each ([N2.2](../../spec/narrowing.md#n2-2)). A test that no value of the declared
type passes is refused; where the type comes from a caller or from the value itself, the arm is
skipped. A list that nothing gave an element type yet passes each test for a list.

**`match`.** The arms are tested in order, each on what the arms before it left (`matches.vl:askArm`), so
the last arm of a full `match` has no test. A pattern that is a name is a type or a constant.

**What a test shows.** A variable is known as `split`'s answer in the arm the test guards, by the facts
that a test against `null` uses ([nulls](nulls.md)). A record known by a test as a type whose fields its
place lacks is read at that type. A container keeps its own type beside what the test showed
(`types.vl:provedAs`), and a `readonly` one stays so.

**Values that meet.** The arms of a choice, the returns of a function and the elements of a new list join in
one order: typed values, then new lists and records, then constants. A constant takes the type that
the typed ones give it, and a radix constant beside an `i64` is the number it spells
(`joints.vl`, [T3.6](../../spec/types.md#t3-6)). A new record goes to its place as the place's type.

**Equality.** Two values of several types are equal where they are values of one member and equal as that
(`tests.vl`). A value of one type is compared with the member it can be.

## Prevents by construction

- A test that says yes where a read of the same value goes to another member: `split` gives both.
- Two unions with different numbers for one member: the number comes from the layout alone.

## How it is checked

`tests/vl/core/linked/unions.vl` compiles programs and compares what they print, or their refusal.
`vl run scripts/both-cores.vl` compares every program of `tests/cases` with its recorded output.

## Gaps

- Casts from a union, generics whose type parameter is part of one, and a test of a value that may be null
  inside a field or an element are refused as not built.
- What a test shows of a list or a record's fields does not end at a write through another name.
- A list that nothing is put in goes to no place of another list type.
- `split` does not ask `fits.vl:inPlace`, so a test of a list of functions can pass where the delivery is
  refused.
