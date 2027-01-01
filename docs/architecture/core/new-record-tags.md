# Tags in new records (`core-new-record-tags`)

[Architecture](../README.md) › [`core`](README.md) › `core-new-record-tags`

A field of a new record has its literal's base, so that it takes any value later. Where nothing stores another value
there, the literal still tells the record from others ([T4.10](../../spec/records.md#t4-10)). Both can't hold at once, and
which one does is known only when the whole module is walked.

So a module is walked with the bases first. Where it is refused, and a test compared such a field of a new record with a
literal (`tags.vl:asksTag`), it is walked again with each new record of those field names keeping its literal in that
field (`module.vl:tellsIn`, `tags.vl:keepsTags`, `Run.tags`, `tags.vl:tagOf`). In that walk the records are what a written
type would make them: they meet as a union ([unions.md](unions.md)), a test splits it
([N2.4](../../spec/narrowing.md#n2-4)), and each store asks the literal type. No walk has both the store of another value
and what the test shows, and a module that is right without this doesn't change.

**Another value.** A store of one, or a place that may be given one, is refused in that walk. The field then counts in no
record that one test tells from that one (`Tags.beside`), and the module is walked once more (`tags.vl:writesTag`, `refusedTag`).
So a field only ever goes from asked to counting to not counting, and the walks end. The tests of such a field are noted
with the store (`Tags.barred`), and a refusal that reads the tested record names it (`program.vl:barredNote`).

A store that only the whole program shows, through a type that the program spells, comes after the walks. It is refused
itself (`through_writes.vl`), as for a written literal type.

**Where it stops.** A field is known by its name and the names of all the fields of its record, so a store to one counts
for every new record of the module with the same names. Records keep what the module that makes them gave them: an import
with no written result has the bases. Functions asked for after their module is done use what it has (`module.vl:askStill`).
