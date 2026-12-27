# T9.14a, first part: built in #14227 by the last section here, with a one-field record as the box (2026-12-27)
Goal: an export's list of functions with no parameter types that ask nothing of them (`[(q) => q]`) takes any function
that fits `<T>(T) => T`.

1. **The type.** Each open parameter gets a type that is like no other (as `editor.vl:unasked` does). `F` is a function
   type over those. `stands.vl:resultAt(known, F)` walks the body once: no fault means that it asks nothing, and gives
   the result. Several functions: the join of their results. Any fault: refuse by name, as now.
2. **Putting one in.** `export_slots.vl:openSlots` adds `F` to the slot, as it adds a written type. A function from
   another module is then checked by `standsAt(g, F)`, which already exists.
3. **Calling.** This is the new part. A call with argument types `A` can't go through `F`. It goes through `FA`, which is
   `F` with `A` for its parameters. The table for `FA` must hold every function that went into a slot of `F`.
4. **So two logs meet:** the functions put into slots of `F`, and the `FA` that calls ask for. Whichever comes second
   makes the function stand at `FA`. Calls and pushes may be in any module, in any order.
5. **Reuse of kept modules.** A taken module that pushed `g` must notice a new `FA` in an edited one, and the reverse.
   This needs a new kind of question in `reuse.vl` and in the saved records. Most likely place for faults.

## Step 1 was tried and works (2026-12-26 22:15Z, `t9-14a-trial.patch`)
Each open parameter gets a new type of its own (`newtypeOf`) over an empty record. Not over i32, as a declared `<T>` is:
that could do sums. `resultAt(known, F)` then gives, for each body:
| Body | Result |
|---|---|
| `q`, `[q]`, `{ a: q }`, `const l = [q]; return l[0]` | `?0`, `?0[]`, `{a: ?0}`, `?0` |
| `1`, `{ print(1) }`, `(a, b) => a`, `(q: i32, r) => r` | `i32`, `void`, `?0`, `?1` |
| `(q, r) => if true { q } else { r }` | `?0 | ?1` |
| `q.name`, `q + 1`, `print(q)`, `"\\{q}"`, `q.x()` | `never`: it asks something |
| `q == q`, `q is i32`, `q != null` | `boolean`: **slips through**, so these three have to be refused for such a type |

`resultAt` gives `never` (0), not -1, for a body that asks. `signedAs` already refuses both.

Next: steps 2 to 4, with the calls. Step 5 (reuse) before the PR. The Status line of T9.14a changes in the same PR.

## A simpler plan for the calls: replaces steps 3 to 5 (2026-12-26 23:20Z, nothing built yet)
A body that asks nothing of `q` needs no copy for each argument type. So the stand-in `?0` is a type that is **stored as
a box**, and `F` is an ordinary written function type. Tables, `standsAt`, reuse and saved records stay as they are.
1. `?0` = `newtypeOf` whose body is stored as a box (a union), so `fits.vl:slotKind` says "box" with no new storage.
2. `export_slots.vl:openSlots` adds `F` to the slot, as for a written type. `run.lent` then covers N5.1a.
3. A call (`sets.vl:callOneOf`, last member) reaches `stands.vl:callThrough` with `F`. For each parameter that is a `?i`:
   put the argument, held at its own type `A`, in a box (`BOX_PUT`, as `unions.vl` does for a member). After it: where the
   result is `?i`, take it out as `A` (`BOX_TAKE`; a record is no box, `BOX_VIEW`). A box says by its heap type what it
   holds, so nothing else has to be known.
4. The slot's own functions are still called by name at the types of the call. Only guests go through a box.

First part, all else refused by name: the result is one `?i`, or has no `?` in it. Not `[q]`, `{ a: q }`, `?0 | ?1`
(taking those out would copy the list or record).
Also refuse for a type with `?` in it: `==`, `is`, `!= null`, a map or set key, and generic functions that compare. These
slip through the trial. Arguments that may be null or are a union: look at how the box holds null first.
Test: values of every kind through a guest (i32, i64, f64, boolean, string, record with extra fields, list, map, function,
`T | null`), identity of what comes back (`===`, a write seen on both sides), guests from two modules, rebuilds after an edit.
