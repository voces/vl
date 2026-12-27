# #14000 (CORE-6b, names), head 75a8bbc1 on cfd32510: OK to merge after two small fixes
No second look needed if only these change. Programs in 14000/.

1. **A receiver of literal types counts as any kind, so correct overloads are refused** (`names.vl:kindsIn`). u1, u2, u3. Today's compiler prints 2; the base says "not built yet".
   ```vl
   function pick(self: "a" | "b"): i32 { return 1 }
   function pick(self: i32): i32 { return 2 }
   print(4.pick())
   ```
   A string literal's kind is "string" and a number literal's is "number". u4 (`"a" | "b"` beside `string`) must stay refused.
2. **`_` given to two parameters is refused** (`once`, v1): `function f(_: i32, _: i32): i32 { return 1 }`. Today's compiler runs it. The base refuses it too, but this pull request now owns the rule. `const _` twice in one block is refused today as well, so only parameters need it.

Can wait, older than this pull request: a function that nothing calls, in a dependency (a folder with its own vl.json), is refused for a wrong name in it. D4.7 says it isn't reported, and today's compiler runs the program (tests/cases/modules/unreached-dependency-function.vl). `wrongNames` looks at every source, so it will need to know what is reached.

What I ran: every program of tests/cases and std (about 14,200) with the new core, listing each error that isn't "not built yet" where today's compiler builds the program. The only name errors were in the dependency programs above. The compiler's own source (entry_tooling.vl with all it imports): no name error. 21 hand-written programs on hiding, late constants, labels, overloads and names used as fields.
Read: all of names.vl, name_words.vl, program.vl, bind.vl and the walk's changes. Dropping "not built yet" beside a wrong name, and the walk's fault at the same node, lost nothing that I could find.
