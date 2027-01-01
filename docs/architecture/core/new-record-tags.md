# Tags in new records (`core-new-record-tags`)

[Architecture](../README.md) › [`core`](README.md) › `core-new-record-tags`

A field of a new record has its literal's base, so that it takes any value later. Where nothing stores another value
there, the literal still tells the record from others ([T4.10](../../spec/records.md#t4-10)). Both can't hold at once, and
which one does is known only when the whole module is walked.

**Status:** partial. What tells no records apart though the rule allows it is listed under Gaps.

**Invariant:** no walk that is accepted has both a store of another value to a field and a test of that field that tells
new records apart. It prevents by construction that a test trusts a tag that a store has changed: in one walk the field has
one type, its base, where the test shows nothing, or its literals, which refuse the store.

**When literals count.** A module is walked with the bases first. Only if it is refused, with `Run.takes` too
([empty-lists.md](empty-lists.md)), and a test in what is refused compared such a field with a literal (`tags.vl:asksTag`),
it is walked again with each new record of those field names keeping its literal in that field (`module.vl:tellsIn`,
`tags.vl:keepsTags`, `Run.tags`, `tags.vl:tagOf`). First those fields count whose record a mistake reads, and only if that is
not enough the others (`tags.vl:wanted`). Where the literals put nothing right, a last walk without them says what is wrong. The records are then what a written type would make them: they meet as a
union ([unions.md](unions.md)), a test splits it ([N2.4](../../spec/narrowing.md#n2-4)), and each store asks the literal
type. This is the last try, so a module that is right without it never has it.

**When one is taken back.** What is wrong in such a walk and was not in the one before the first (`Tags.base`) needs more
than the literals. `tags.vl:turnsOff` asks which field that is of: the one that the value goes to (`Tags.uses`), else each
whose records have other values on the two sides of what doesn't fit (`asked.vl:typesOf`), else any in the types it names. The
question doesn't matter, but for a pattern that no record has, which the literals rightly refuse. The field then counts in
no record that one test tells from that one (`Tags.beside`, `tags.vl:spreadOff`), and the module is walked once more. So a
field only goes from asked to counting to not counting, and the walks end.

Tests of such a field are noted with the node that took it back (`Tags.barred`), and a refusal that reads the tested record
names that place (`program.vl:barredNote`). A store through a type that the program spells, to a record that a list, map or
field of that type holds, shows only after the walks, and is refused itself (`through_writes.vl`).

**What a read gives.** The field's base, unless a `match` tests it or a written type asks for it (`tags.vl:tagRead`). So a
list or variable that holds what was read takes any value, and a read never takes a field back.

**A build after another.** The modules where a test asked for a field or a walk had any (`Tags.rested`) are not saved where
something is wrong in one of them (`saved.vl:savedModule`): what is wrong, and what is said of it, rests on the walks before
the last of all of these.

| What | Who makes it | Who reads it |
|---|---|---|
| `Tags.asked`, `Tags.beside` | `asksTag`, at each test (`nulls.vl`) | `wanted`, `spreadOff` |
| `Tags.uses` | `makesTag`, `storesTag`, at each store (`records.vl`) | `turnsOff` |
| `Tags.on` | `keepsTags`, between rounds (`module.vl:tellsIn`) | `tagOf`, `tagRead` |
| `Tags.off` | `turnsOff`, `spreadOff` | `wanted`, `asksTag` |
| `Tags.barred` | `asksTag`, of a field that is off | `barredNote` |
| `Tags.rested` | `asksTag`, `keepsTags` | `savedModule` |

## How it is checked

- `tests/cases/unions/new-record*.vl`, `error-new-record-field-given-another-value.vl` and `error-wide-write*.vl` test and
  write each kind of literal, through functions, lists, walks and wider types.
- `tests/cases/unions/a-write-to-one-tag-leaves-another-records.vl` has two unions with one field name or one text.
- `tests/vl/core/linked/record_tags.vl` builds a module again after an edit of another and compares what is said.

## Gaps

- A field is known by its name and the names of all the fields of its record, so what takes it back in one counts for every
  new record of the module with the same names.
- Records keep what the module that makes them gave them: an import with no written result has the bases, and so has a
  function that is walked only for a call from another module. Functions asked for after their module is done use what it
  has (`module.vl:askStill`).
- An `i32` and an `i64` literal don't tell two records apart.
