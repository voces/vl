# What the two final readers learned, newest first (their notes to themselves, shortened)

- For a rule that counts every function that comes to a place, bring the value there out of a place of another, wider type: a call's result, an element, a field. Bind a type parameter from a declaration or a lambda too.
- For "a write between the test and the read", put the write in an argument of the reading method (`xs.slice(f())`, `[...xs, f()]`), not only in a statement between them.
- Put a set of literals through a parameter that reads it at a wider number type, and ask `has` with a key of that type.
- Test `typeof` of a `const` with the constant itself, and with a top-level `const` read inside a function.
- Hand a plain record and a text to a host position of a union type.
- Carry out what an error advises, for lists in lists, maps and sets: the advice was wrong once.
- Test a widened export also when nobody puts anything in, at written types; test `!` wherever `??` and `== null` are refused.
- Fuel changes with the length of the source's path: build by a relative path.
- After one false hint, test all kinds of use at once.
- A rebuild test must print how many programs were refused; "differ 0" once meant that all were.
- Run every repository program before every OK. 900 random programs and an OK missed a crash that this found.
- Vary which module declares the writing function, the import order and a file's name: all three moved an error once.
- Before reporting "accepts what today's compiler refuses", read the spec rule and `tests/cases/known`.
- For facts about variables: a write inside the tested condition, and a write in one arm beside a read in the other.
- To give a new program its right answer: a twin that says it another way, a JavaScript twin, or the same read as `(path ?? -100)`.
- Two runs of the same kept-build scenario at once spoil each other. A starting compiler from 25 December runs out of memory on today's master.
- `match K { 0 => 300, 1 => i, _ => 2.5 }` at `i32 | f64` gives a decimal 300 in the new core. That is T3.6; don't report it.
