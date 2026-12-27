# CORE-7c bundle c117-boolean-lists (next-r at c7ceca21, on #14091's head 048edbde): OK to merge

Read: `048edbde..c7ceca21` (+129/-24). New core built at both commits; today's compiler as the
answer. Programs: `tools/late-reviews/c117-boolean-lists/`.

## Verdict

No fault found: 27 programs plain and at `-O`, 8 kept-build steps, 16,648 repo programs.

## What was tried

- **A `boolean[]` on the type of a `u8[]`** (`a1` to `a16`, `b2` to `b9`): every list method the
  language has on it, 70,000 elements, lists of lists, in records, as map values, through generic
  functions bound to `boolean` and `i32` in one program, equality of lists, a nullable list after
  `?.`. Where the two now share a wasm type, a type test must still tell them apart: `boolean[] | u8[]`
  with `is` both ways (`a2`), `boolean[] | i32[]` (`a3`), a four-member `match` over a mixed list
  and a record field that goes from one to the other (`b3`). All answer as today's.
- **`keys()` and `values()` of maps with booleans** (`a4`, `a14`, `b4`): after deletes of a third of
  the entries, `Map<boolean, boolean>`, the result pushed to and written without reaching the map,
  a copy taken before a later write, a `Set<boolean>` filled from the values.
- **Reads counted as writes above the stack** (`a10`, `a11`, `b8`): `a + (if … { a = 20; a } …) + a`,
  the same in a call's arguments, in a loop, with a string and with a list index that the arm moves.
  The left operand keeps the value it had: today's answers.
- **`w == "ab"` then `w` read as the variable** (`a11`, `b8`): `w` rewritten inside the test's block
  and read after it, a loop whose test is the comparison.
- **Constant lists that a loop walks and that go on under another name** (`a8`, `a9`, `b7`): the
  callee writes an element, pushes, or keeps the list in a module variable that is written later,
  through one or two other names and through a name that a branch may replace. The loop after the
  call sees the change each time.
- **Kept builds**, 8 steps in two folders: a module's `boolean[]` result edited to `u8[]`, `i32[]`
  and a map's `values()`; a callee of the constant list edited to push or write. Each equals a
  fresh build.
- **Repo programs**: 14,406 in the old spelling: identical but two refusals in other words. 2,242
  `Map<` files: identical but three error messages that name a union's members in the other order
  (`maps/map-twin-union-is-its-one-map.vl`: "got LM | IM" is now "got IM | LM"; two with
  `Map<string, i32> | Map<string, string>`). The order is only in the message.

## Notes

- Not from the bundle (same on 048edbde): `r.v = [7 as u8]` into a field of `boolean[] | u8[]`
  gives "expected boolean[] | u8[], got i32[]" (`b3x.vl`), and a string known to be one text has
  no methods (`b8x.vl`). Both are in 14096's verdict file as older faults.
- Not tried: the speed table, V8.
