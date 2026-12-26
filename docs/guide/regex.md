# Finding text by a pattern

`std:regex` finds text, takes it apart and replaces it. You can write a pattern in regex syntax
or build it from named parts; both make the same kind of value. What a string can do without a
pattern (`indexOf`, `split`, `trim`) is in [Lists, maps and sets](collections.md) and `std:str`.

## Finding a match

```vl
import { find, regex } from "std:regex"

const book = regex("Book (?<n>\\d+)")
const m = book.find("Dune, Book 3")
if m != null {
  print(m.text) // prints Book 3
  print(m.start) // prints 6
  print(m.groups["n"] ?? "none") // prints 3
}
```

`find` gives the first match or `null`. `start` and `end` are byte positions, so they work with
`slice`. `(?<n>…)` names a group, and a plain `(…)` is kept under its number, as in
`m.groups["1"]`. A group that took no part in the match is not in the map.

A `\` in a string is written twice, so the regex `\d` is `"\\d"`.

The syntax is that of JavaScript's `u` regexes, without backreferences (`\1`), lookaround
(`(?=…)`) and `\p{…}`. In return, no text makes one search take forever:
the time grows with the length of the text times the length of the pattern. As in JavaScript, `\w`
and `\b` know only ASCII letters, so `é` is not part of a word.

Flags go at the start, as in `(?i)dune`, which JavaScript doesn't have, or hold for one group, as in `(?i:vol) \d+`: `i` takes
either case of an ASCII letter, `m` makes `^` and `$` match at every line, and `s` lets `.` take a
line end. `é` and `É` stay different under `i`.

## Where a match may lie

`find` looks anywhere in the text. `matchWhole` takes the whole text or nothing, `findFrom` starts
at a byte, and `matchAt` matches only at one byte:

```vl
import { findFrom, matchAt, matchWhole, regex } from "std:regex"

const word = regex("\\w+")
print(word.matchWhole("to be") != null) // prints false
print(word.matchAt("to be", 2) != null) // prints false
let m = word.findFrom("to be", 0)
while m != null {
  print(m.text)
  m = word.findFrom("to be", m.end)
}
// prints to
// prints be
```

`^` and `\b` still see the text before the byte, which `slice` would cut off. A regex that can match
nothing needs `m.end + 1` in such a loop after an empty match, or it finds the same one again.
`findAll` makes that step itself.

## Reading a match into a record

`findFields` fills a record from the groups with the same names, and turns text into numbers:

```vl
import { FieldError, findFields, regex } from "std:regex"

type Range = { from: f64, to: f64 | null }
const range = regex("^(?<from>[\\d.]+)(?: - (?<to>[\\d.]+))?$")
for t in ["3 - 5", "7", "1.2.3"] {
  const r = range.findFields<Range>(t)
  if r is FieldError { print("\{r.field}: \{r.msg}") }
  else if r != null { print(r.value.to ?? r.value.from) }
}
// prints 5
// prints 7
// prints from: '1.2.3' is not a number
```

The answer is `null` where the pattern doesn't match. A field may be a `string`, an `i32`, `i64`
or `f64`, or one of them `| null` for a group that may be left out. A field without a group, or a
named group without a field, stops the program the first time the line runs.

## Replacing and listing matches

```vl
import { findAll, regex, replaceMatches } from "std:regex"

const number = regex("\\d+")
print(number.replaceMatches("a1 b22", (m) => "<\{m.text}>")) // prints a<1> b<22>
print(number.findAll("a1 b22").length) // prints 2
```

## Building a pattern from parts

A long regex is hard to read back. The same pattern in parts gives each piece a name:

```vl
import { digit, find, literal, named, optional, or, seq, some } from "std:regex"

const number = digit.or(literal(".")).some()
const range = seq(
  [
    number.named("from"),
    seq([literal(" - "), number.named("to")]).optional(),
  ],
)
const m = range.find("pages 3 - 5")
if m != null { print(m.groups["to"] ?? "none") } // prints 5
```

| part | regex |
| --- | --- |
| `literal("a.b")` | `a\.b` |
| `digit`, `wordChar`, `spaceChar` | `\d`, `\w`, `\s` |
| `anyOf("abc")`, `noneOf("abc")` | `[abc]`, `[^abc]` |
| `anyChar` | `[^]`, any character, line ends included |
| `textStart`, `textEnd`, `wordEdge` | `^`, `$`, `\b` |
| `lineStart`, `lineEnd` | `(?m:^)`, `(?m:$)` |
| `p.ignoreAsciiCase()` | `(?i:p)` |
| `seq([p, q])`, `p.or(q)` | `pq`, `p\|q` |
| `p.many()`, `p.some()`, `p.optional()` | `p*`, `p+`, `p?` |
| `p.times(2, 4, "most")`, `p.times(1, null, "fewest")` | `p{2,4}`, `p+?` |
| `p.named("n")` | `(?<n>p)` |

## A pattern from outside the program

`regex` stops the program on a mistake in the pattern, since the mistake is in your code. For a
pattern that a user typed, `parseRegex` answers what is wrong and where:

```vl
import { RegexError, find, parseRegex } from "std:regex"

const p = parseRegex("(a")
if p is RegexError {
  print("\{p.msg}, at \{p.at}") // prints this `(` is never closed, at 0
} else {
  print(p.find("a") != null)
}
```

A pattern from outside can't take all the memory or run forever. `parseRegex` refuses one that needs
more than 10,000 steps or 100 groups, and a search takes time in the text times those steps. Limit
the length of the text too where both come from outside.

To look for a user's text as it is, put `literal(text)` beside other parts, as in
`seq([regex("^"), literal(text)])`. It has the same limit of 10,000 characters.
