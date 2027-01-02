# Records under construction in the core (`core-building`)

[Architecture](../README.md) › [`core`](README.md) › `core-building`

A `let` of a record type with no value may get its fields one by one (S2.3a): `let p: P`, `p.y = 2`,
`p.x = 1`. `compiler/core/building.vl` says what may be done with such a record, and
`compiler/core/build_records.vl` writes its code.

## Interface

- `mayBuild(w, b)`: variable `b`, declared with no value, has a `Building` in `Binding.parts` where the code of
  its function writes a field of it or finishes it.
- `underWay(w, node)`: the variable that `node` names, where its record may not be made yet.
- `partGiven`, `partHasValue`: before and after the store of a field. `readPart`: a read of one. `finished`:
  `finish p`. `isWhole`: after `p` gets a whole record.
- `isFinished(w, b, node)`: every use of `p` goes by it, and it refuses one after `finish p`.

## How it works

Each field is a variable of its own. `Walk.unset` has their slots beside the record's, so which fields may have
no value after an `if` or a loop follows from the rule for variables. The store that leaves no field unset
makes the record of those variables, and from there on `p` is a variable like any other.

On some paths the record is made already where the walk still has fields unset: in a later turn of a loop, or
after an `if` with an arm that made it. There the variable `made` tells while the program runs. A store goes
to the field's variable, and to the record too where it is made; a read asks `made`; and the store that
leaves no field unset makes no second record.

A `readonly` field may be written until the record may be made (`building.vl:putsReadonly`). `Building.full` in
`Walk.unset` stands for that. Every place where paths meet keeps it if one path that ends there has it
(`walk_state.vl:meetUnset`). A way out of a loop may follow any number of its turns, so where the walk leaves the
loop, `stmts.vl:afterLoop` gives what the turns add to each way out, also to those that go to a loop around it.
Then `turnsDone` refuses a write in the loop that may follow such a turn.

`finish p` gives the record where it is made. Else it makes one where each field's own `has` variable says that
it got a value, and gives null where one did not. It puts `made` in `Walk.unset`, which stands for "finished"
there, so a use on any path after it is refused. Where a loop goes on to its next turn with a record from
outside it finished, the first use in the loop is refused.

A function that uses `p` before the record is made is noted where it is written, and refused once a
field gets its value alone: a `p` that only gets whole records may be captured before.

## Prevents by construction

- A write to a `readonly` field of a record that may be made already, on any path.
- A field read before it has a value, on any path: its variable is in `Walk.unset`.
- Two records for one `p`: only one place makes it, under `made` wherever a path may have made it.

## How it is checked

`tests/vl/core/linked/building.vl`, and the programs `tests/cases/variables/rec-cons-*.vl`.

## Gaps

- A field set by a function that uses a record of the module still being built is refused by name.
- A record type declared with `new` gets no fields one by one, and the message says that the variable is "used
  before it is assigned".
