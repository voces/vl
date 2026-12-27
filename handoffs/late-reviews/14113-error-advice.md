# PR #14113 at 6aff3a5f: nothing it does to programs blocks; eight pieces of advice are false or lead to another error
Reviewer: Opus 5.6. Read: advice.vl, around.vl, place_words.vl and the diffs of program, words, shapes, casts, stmts. Ran about 60 faulty programs on my own build and followed the advice word for word where it gives any. Programs: tools/late-reviews/14113/.

## False advice, most common first
1. **An import that can't help.** `[1].at(0)`, `"abc".at(0)`, `p.at(0)` on a record: "`at` is exported by "std:json" … add the import". With it (y3): "not built yet: a method of a union" for the list. `(5).trim()` (fi2): add `trim` from std:str, and the same error comes back. Today's compiler says only "no method '.at'" and names an import only where the function accepts the receiver. `place_words.vl:methodNote` doesn't look at the receiver's type; `stdRecvSelf` has it.
2. **"again … a call or a write since the test may have changed it", where nothing did.** `isInTest` looks for any test of the name around it, in whichever arm and with `==`, `||` or an index that no test can hold. n3 (`if x == 5 || x == null { x + 1 }`), n5 (`if ys[0] != null || b { ys[0] + 1 }`), n9 (`v != null && w == null { w.length }`: `w` is null there), fn6 (`if p.a[i] != null { p.a[i] + 1 }`). Naming the value helps in fn6 only.
3. **"write `return` before that call", where that call gives nothing.** `function log(n: i32) { print(n) }`, `print(log(1))` (v2). With `return print(n)` (fa1) the error is the same without the note.
4. **u8[] to string[]** (b1): "pass a copy, `.map((x) => x)`" gives an `i32[]` and another error (fb1). `smallNote` doesn't ask whether an `i32` goes to the wanted element. For `const s: i32[] = bs` (b2) the copy works, but there is no type parameter for the sentence to be about.
5. **i32[] to `u8[] | null`** (b4, fk2): `.map((x): u8 => x)` is "not built yet: a value of this type" (fk1). Without `| null` the text is right (b3).
6. **`_` in a type to write** (o7): `const xs: (i32 | (i32) => _)[] = []` gives "unknown type '_'" (fo7).
7. **readonly to mutable** (w9): "a write through the `i32[]` could put in what the `readonly i32[]` does not hold". Both hold the same; it is refused because the place may write. The copy it offers works.
8. **`xs = []` for a `const`** (y1, fl1): "cannot reassign `const` xs"; and `.clear()` for a `readonly` list. Older words, but easy now that the declaration is known.

Small: `"12" as i32` from a name with a literal type gets no note about `parseI32` (fs1); a parameter already `| null` is told to be `{a:i32}|null | null` (z3), which runs.

486 rebuilds (351 with errors) gave the texts and bytes of a fresh build (reuse-words.test.vl).

## Right when followed
The `.map` copies (fw1, fw4, fw6, fw8, fw9), `const xs: (A | B)[] = []` (fo1), the nominal cast, brackets around `&`, literals nearly spelled right, `else` and `return` notes, function types as shown (x3).
