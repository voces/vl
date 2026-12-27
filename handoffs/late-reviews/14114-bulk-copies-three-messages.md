# #14114 at cb0b1ffe (strings and `u8[]` to JS in bulk, three messages): OK to merge

Built the head (r14) and its base, master 42b6cf6e (b17). Tools: tools/late-reviews/14114/.

## Bulk copies
- Read: `ir_helper.vl:irU8Load8FnCode` / `irU8Store8FnCode` (eight bytes, lowest first, the cast of
  the `eqref` traps for anything but a `u8[]`, an index past the backing traps), the copier module's
  bytes in `runtime/loader.js` section by section against its text, and the page loop (`whole(n)` is a
  multiple of eight, a page is 65,536, the rest goes a byte a call). No fault.
- Run in Node 22 (`k.vl`, `t.mjs`): lists of 331 lengths (every one from 0 to 200, 17 either side of
  one, two and three pages, 25 random ones up to 400,000, and 1,300,000) with random bytes, handed in
  and back unchanged, reversed, summed inside the program, and built inside it and read out; strings
  of 14 lengths in five mixes of one- to four-byte characters. All right with the head's module
  from today's compiler and from the new core, plain and `-O`; with the base's modules in the head's
  loader; and with the head's modules in the base's loader.

## Messages
- `vl check` of all 14,406 repo programs with today's compiler, base against head, every error,
  warning, hint and note: two programs differ, both meant (the `as%` wording, and one "probed
  twice" note gone from a map that may hold null).
- `p1.vl`, both cores: "probed twice" stays for `Map<string, i32>`, and is no longer given for
  `Map<string, i32 | null>`, for a map whose value type the caller chooses, and for an untyped
  parameter. `2.5 as% i64` names `trunc(x) as! i64` in both cores.
- New core over the repo against the base: nothing lost.
