# #14028, new core: lists of small number records stored flat at `-O`: second review

Head 7e68be71 against master 451b7d0a. Reviewer on Fable 5.2. Programs: `tools/late-reviews/14028/`.

**Verdict: OK to merge once CI is green. Nothing wrong found; two things I could not test are named below.**

- 400 random programs of `tools/core7c/flatl.vl` with a seed of mine (777123): the core plain, the core at `-O` and
  today's compiler print the same and stop the same in 399; one is refused by all three. Of 40 sampled `-O`
  modules 26 hold flat lists.
- Hand programs (`h1.vl` to `h7.vl`), each the same on the core plain, the core at `-O` and today's compiler: one
  array under two names, in a map, in a list of lists and in a record, with pushes through each name; `slice`,
  `concat`, spread, `==` of lists; records of a flat list as members of a `Set<P>` and a `P[]` as a map key; a list
  of wider records read through `readonly P[]`; records of 1 `i64`, 8 `f32`, 9 `i32` and of two number types; a
  shared list of 300 records with a swap, a store and a record kept in a shared variable; an index past the end
  (the stop is `unreachable` at `-O` before this PR and on today's compiler too). `h2`, `h3` and `h4` have flat and
  boxed lists side by side.
- The repo's programs that hold a list and run on the core: 880 print at `-O` what they print plain.
- `setOnce` / `hasOwnDef`, read: a definition counts for a use only when it stands in a body around the use, before
  the use's statement there, with no other definition's statement between them or at the use's own statement. A
  definition that comes round a loop's back edge sits in the loop statement that holds the use, so it is "at the
  use's own statement" for every definition outside the loop, and after the use for one inside: neither passes.
  I could not build a program that reaches this path and stays flat: every form I wrote with a record variable set
  in a loop (`h1.vl`, `h7.vl`) is kept boxed by the cost rule, so the reading is all I have for it.
- `boxedBacks`: maps and sets, raw operations and references, and a second element type on one array are there.
  `(P | null)[]` beside `P[]` falls under "another element" by the code, but this base has no values that may be
  null, so run that pair once #14018 is in.
- Not tested: `unitLinkRest` with stored keys. Nothing here builds twice at `-O`.
