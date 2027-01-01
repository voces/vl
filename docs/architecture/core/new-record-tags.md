# Tags in new records (`core-new-record-tags`)

[Architecture](../README.md) › [`core`](README.md) › `core-new-record-tags`

A field of a new record has its literal's base, so that it takes any value later. Where nothing stores another value
there, the literal still tells the record from others ([T4.10](../../spec/records.md#t4-10)). Both can't hold at once, and
which one does is known only when the whole module is walked.

**Status:** partial. What tells no records apart though the rule allows it is listed under Gaps.

**Invariant:** no walk that is accepted has both a store of another value to a field and a test of that field that tells
new records apart. It prevents by construction that a test trusts a tag that a store has changed: in one walk the field
has one type, its base, where the test shows nothing, or its literals, which refuse the store.

**When literals count.** A module is walked with the bases first. Only if it is refused, with `Run.takes` too
([empty-lists.md](empty-lists.md)), and a test in what is refused compared such a field with a literal
(`tags.vl:asksTag`), it is walked again with each new record of those field names keeping its literal in that field
(`module.vl:tellsIn`, `tags.vl:keepsTags`, `Run.tags`, `tags.vl:tagOf`). First those fields count whose record a mistake
reads, and only if that is not enough the others (`tags.vl:wanted`). Where the literals put nothing right, a last walk
without them says what is wrong. The records are then what a written type would make them: they meet as a union
([unions.md](unions.md)), a test splits it ([N2.4](../../spec/narrowing.md#n2-4)), and each store asks the literal type.
This is the last try, so a module that is right without it never has it.

**When one is taken back.** What is wrong in such a walk and was not in the one before the first (`Tags.base`) needs
more than the literals. At a store the field is the one that the value goes to, in the walk that has the mistake
(`Tags.uses`, `tags.vl:storesMore`), so a function that stores in two kinds of records is asked for each. Where a whole
value goes somewhere, no one place has the field, and the walk itself says which it is: the module is walked without one
of those in the types of the mistake (`asked.vl:typesOf`, `tags.vl:heldIn`), and the mistake is about the first one
without which it is gone and no other comes, or else the first without which it is gone. Where none is enough alone, all are left out, and each that the mistake stays gone with is put
back (`Tags.trial`, `tags.vl:tries`, `tags.vl:tried`). A record that is passed is asked about before those in it. The mistakes with one field each in their types share one walk
without all of these, and only one that stays is asked about alone. So nothing but the check that refuses a value decides whether it fits.

The question doesn't matter, but for a pattern that no record has, which the literals rightly refuse. A place that was
wrong in the first walk too may have a second cause, so it is asked about last, and there a field is taken back only where
it is enough alone. A mistake in a function of another module, which reads literals, may name none of these types: then any
field can be it. The field then counts in no record that one test tells from that one (`Tags.beside`, `tags.vl:takesOff`).
Each mistake is asked about once, and a field only goes from asked to counting to not counting, so the walks end.

Tests of such a field are noted with the node that took it back (`Tags.barred`), and a refusal that reads the tested record
names that place (`program.vl:barredNote`), and says so where what is there is about another field of these records (`OffBy.isBeside`). A store through a type that the program spells, to a record that a list, map or
field of that type holds, shows only after the walks, and is refused itself (`through_writes.vl`).

What a function takes by `typeof` of such a record is read again in each of these walks (`module.vl:forgetTypeofs`).

**What a read gives.** In the module whose records these are, the field's base, unless a `match` tests it or a written
type asks for it (`tags.vl:tagRead`). So a list or variable that holds what was read takes any value, and a read never
takes a field back. A function of another module reads the literals, as of a written type: its walk is the same whoever
calls it.

**A build after another.** What is saved never rests on a walk with such fields (`saved.vl:restsOnTags`). A module that
had any is not saved, and where something is wrong in a program with a test of such a field (`Module.testsTags`),
nothing of it is, but for std's modules. A walk of std's that an earlier round gave up is no mistake (`saved.vl:wrongIn`).
The tests of a walk that is taken from the build before are not known, so a module that is refused with one of those in it is walked again with none before its fields are chosen (`Tags.took`,
`Tags.whole`).

| What | Who makes it | Who reads it |
|---|---|---|
| `Tags.notes` | `asksTag`, at each test (`nulls.vl`) | `readsTests` |
| `Tags.asked`, `Tags.beside` | `readsTests`, after a round that is refused | `wanted`, `besides` |
| `Tags.uses` | `makesTag`, `storesTag`, at each store (`records.vl`) | `storesMore` |
| `Tags.trial`, `Tags.tried`, `Tags.shared`, `Tags.spent` | `tries`, `tried` | `keepsTags`, `endsTrial` |
| `Tags.on` | `keepsTags`, between rounds (`module.vl:tellsIn`) | `tagOf`, `tagRead` |
| `Tags.off` | `takesOff` | `wanted`, `readsTests` |
| `Tags.barred` | `readsTests`, of a field that is off | `barredNote` |
| `Tags.counted`, `Module.testsTags` | `keepsTags`, `asksTag` | `restsOnTags` |
| `Tags.took`, `Tags.whole` | `reuse`, `keepsTags` | `keepsTags`, `reuse` |

## How it is checked

- `tests/cases/unions/new-record*.vl`, `error-new-record-field-given-another-value.vl` and `error-wide-write*.vl` test and
  write each kind of literal, through functions, lists, walks and wider types.
- `tests/cases/unions/a-write-to-one-tag-leaves-another-records.vl` has two unions with one field name or one text.
- `tests/vl/core/linked/record_tags.vl` builds a module again after an edit of another and compares what is said.

## Gaps

- Where a mistake is gone without either of two fields, the first alone is taken back. A mistake also counts as gone where
  another one hides it, so where each field brings others, one that nothing writes may be taken back.
- A place that was wrong without the literals too and needs two fields taken back keeps its mistake.
- The walks that leave out fields stop once they went over 100,000 statements of the module's own code (`tags.vl:MOST_SPENT`), since an
  editor checks at every pause. From there on each field in the types of a mistake is taken back, so a large module with
  several writes of whole records that have several such fields may be refused though it is right, and one mistake in it may
  bring others, at each test of these fields.
- A field is known by its name and the names of all the fields of its record, so what takes it back in one counts for every
  new record of the module with the same names.
- Records keep what the module that makes them gave them: an import with no written result has the bases, and so has a
  function that is walked only for a call from another module. Functions asked for after their module is done use what it
  has (`module.vl:askStill`).
- An `i32` and an `i64` literal don't tell two records apart.
- A place of a written type where another value could be written to the field, such as a parameter `x: { k: string }`, takes
  the field back though nothing is written there. A `readonly` field doesn't.
- A program with such fields walks the modules that have them in every build.
