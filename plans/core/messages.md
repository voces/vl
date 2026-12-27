# Message wording to carry into the new core (chapter 6)

From C108 (PR #13947), 2026-12-24. Today's `check_*` files say these; that code is replaced, so the words and the rule behind each are kept here. Each has a case in tests/cases.

## Say what to write
| Mistake | Words |
|---|---|
| `s.slice(1)` | slice expects 2 arguments, got 1 — `s.slice(from, s.length)` keeps the rest of `s` |
| `m.key` on a map with string keys | no field 'key' on map … — an entry is read by its key, `m["key"]` (not when the map has that method, not on a set) |
| `[...set]`, `[..."ab"]` | names the way to a list: a set's `values`, a string's characters |
| `out += ch`, an i32 added to a string | names `fromCodePoint(ch)` |
| `path: Point[] = []` default | declare it `Point[] \| null = null`, and put its value in the body with `??` |
| last statement has no value, result is `T \| null` | `f` returns T \| null, and its last statement has no value: write a `return` after it, such as `return null`. Never "write `return` before it": that is refused next |
| last statement has a value | … write `return` before its last expression (`--fix` does it) |

## One mistake, one error
- A refused argument leaves the type it would have bound in the call's result unknown, and an unknown raises nothing.
- Only when an error was really reported: a retry with wider types must clear it, or valid programs are refused.
- `is` of an unknown type leaves the operand unknown on both sides.
- An undeclared name stays unknown when spread, or handed on in a lambda.
- What the compiler writes itself (`match` as `if`s, `x!` as a test) is never judged as the user's code, nor named.
- Text that proves "this was a `match`" must be looked up only when a hint is about to be given: looking at every `if` made nested `if`s quadratic.

## Still wrong today, for the new core
- `print` passed as a value: "undeclared identifier 'print'".
- A `match` pattern of an unknown type gives a second error in the arms after it.
- An unknown argument to an un-annotated function raises `operator 'abs' is not defined for <error> and <error>` in its body. Program: `const guess = (p) => abs(p.x - 1)`, then `guess({ x: s.a })` where `s` already has an error.
- `panic("…")` without its import, as a last statement, also says "write `return` before its last expression".
- An error inside a generic function that every caller would hit is printed at each call, not once at its line.
- Wrong argument count names neither the function nor the missing parameter: "expected 3, got 2" for `padStart(s, 10)`.
- `no field 'message' on IoError` could list the fields there are.
- `return xs.sort(less)`: "expected T[], got void" could name `sorted`.
- `Map([[k, v]])`, `Set(xs)`: "expects no arguments" could say to add after making it.
- `xs.map((x, i) => …)`: "expects 1 parameter, got 2" could say `for x, i in xs`.

From C116 (PR #13955), 2026-12-24, three programs written with TypeScript, Python and Go habits (plans/c116/). These sit in `check_*` files:
- **A dict literal where a map is due** (`rooms: { "hall": {…} }` inside a returned record) prints both whole types, a page of text. Want: "field `rooms` is a map, `{[string]: Room}`, and this is a record: build it with `Map()`". The short form exists for a direct `const m: {[string]: i32} = {…}` only.
- `xs.reduce((a, b) => a + b, 0)` over floats: "expected (i32, f64) => i32". Want: "`0` makes the running value an i32: write `0.0`".
- `if x { … }` with `x: T | null` says to write `x != null`, then every use of `x` in the block is an error too. Read the block as if the test were written.
- A function that ends in `exit(1)` and has no `: never` leaves `if s == null { fail(…) }` narrowing nothing; the errors after it never mention `: never`.
- `DIRS = ["a"]`: "undeclared identifier 'DIRS'", at each later use too. Want: "declare it with `const DIRS = …`", once.
- `expected string, got u8[] | IoError` for `readFile` given to a text parameter: name `readTextFile`. The same for `writeFile` and `writeTextFile`.
- `expect(x).toBe(y)`: "no field 'toBe'": name `toEqual`. `import { test } from "std:test"`: name `it`. A missing export could list what the module has (`randomInt` from std:random).
- `.strip()`, `.lower()`, `.toLower()`, `.upper()`, `.localeCompare(y)`: name `trim`, `toLowerAscii`, `toUpperAscii`, `x < y`.
- `", ".join(xs)`: show the call, `xs.join(", ")`. `items.pop(i)`: name `removeAt(i)`.
- `Set(["a"])`: "Set expects no arguments": say to `add` after making it.
- `strings.Split`: "did you mean 'String'?". Want: string functions are methods, from std:str.
- A string where a union of literals is due: say that `if s is Direction { … }` tests it.
- An unknown type in a function's result gives "cannot infer a return type for ''" at a lambda that calls it.
- `import { indexOf } from "std:str"` is told to import it from std:array, though `s.indexOf(t)` needs no import.

From C133 (changes-at-the-switch.md, part 1), 2026-12-24:
- An `(i32 | string)[]` given to `readonly (f64 | string)[]` is refused in the new core and runs today. Say how to go on: "add `i32` to the parameter's type: `readonly (i32 | f64 | string)[]`". That type accepts the list in the trial.

From C130 (PR #13961), 2026-12-24: what the editor asks the checker about a place. The answers come from the check that ran for the document; asking never checks again.
- **Which type is due here?** Asked at the first token of a value (a literal or a name), also when that value is refused. Places: an annotated `const`, an argument, a `return` and a function's last value, a record field, a list element, both sides of `==`, a branch of an `if` or `match` in any of these. Today a record returned from a `map` callback into a `P[]` and the key in `m["…"]` are not recorded.
- **Which fields does the record due here have**, which must be written, and what does each take? For a union, per record: its name, its fields, and which written fields rule it out.
- **What does argument `n` of this function take**, when nothing is written there yet?
- **What does this `match` or `is` test?** The type of the scrutinee where it stands, narrowing included. The editor drops the cases that have an arm by reading the arms' text. Better: the checker answers with the members left, as its "missing …" error does.
- A place with nothing written does not parse. The editor tries `""`, `"" => {}` or `"" {}` there and asks again. A parser that puts an empty value in the tree at the gap makes that needless.
- Wording: `/[a-z]/` says "VL has no regular expressions" and names `includes`, `split`, `replaceAll` and `for c in s`.

From C138 (mistakes planted in 1,540 programs of the repo, tools/core-tests, `chapter-6.sh`), 2026-12-24:
- **A name declared twice**: later uses are judged as the second declaration, so `const out = 0` below `const out: i32[] = []` also gives "member access '.push' on non-object i32" at each use. Want: the first error only, and the name unknown or the first one's type after it.
- **A parameter of an unknown type** (`function inc(x: i32q) { return x + 1 }`) also gives "cannot infer a return type for 'inc'". A result of an unknown type (`: i32q`) makes callers say "`trimmedEnd(…)` returns no value (`void`)".
- **Any error elsewhere** makes some correct programs get "`l`, which holds a fresh map, is built as C where line 31 delivers it …". Four tests show it, such as maps/unwritten-map-type-takes-the-destination with one wrong line added.
- **Two wrong arguments in one call**: only one is reported (`f(aRec, aText)`), and an argument that breaks two uses is reported twice.
- These sit in the parser and the command line, which stay:
  - A closing quote left out gives two errors or more, the first of them far above it: "expected `}` but found end of input" at the start of the function around it.
  - `"\{"` where `"\\{"` was meant opened a hole in a 500-line file and gave 16 errors. Want: one, at the hole that never closes.
  - `print(toString(1.5))` names the import to add, and `--fix` doesn't add it. For `join` it does. Spec D4.5 promises both.
  - A type without its `:` (`const out i32[] = []`) also gives "expected an expression but found `]`" or "cannot infer a return type".

- **Map types (Robert, 2026-12-24)**: a message prints a map's type as `Map<K, V>` or `readonly Map<K, V>`, never with braces, whichever way the program wrote it. The braces are refused after Stop 1.
