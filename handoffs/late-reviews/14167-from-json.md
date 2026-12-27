# #14167 (CORE-7c: `fromJson<T>` and `fromJsonValue<T>` in std/json.vl): OK at 34d1f074; NOT YET at aa1cd6b6 for one small disagreement between the two readers

Second review, Fable 5.2, 2026-12-26 15:13Z. std of aa1cd6b6 with the core of #14149's last head (b4b5fa84, the compiler this PR sits on; a build of the PR's own tree is running and I rerun the texts on it). Tools: tools/late-reviews/14167/. Oracle: my own model of STD3.10 in Python (gen.py: a strict JSON parser that keeps each number's spelling and each value's byte offset, and a reader per type), not the author's checker.

## Blocks (small): `fromJsonValue` names another first error than `fromJson` and than STD3.10
```vl
import { JsonError, fromJson, fromJsonValue, parseJson } from "std:json"
type C = { a: i32, b: i32 }
const t = "{\"b\": \"x\"}"
const x = fromJson<C>(t)
if x is JsonError { print("fromJson: \{x.kind} \{x.path}") }               // mismatch /b
const y = fromJsonValue<C>(parseJson(t))
if y is JsonError { print("fromJsonValue: \{y.kind} \{y.path}") }          // missing /a
```
STD3.10: "The error is the first one met. Missing members are looked for at the end of their object." `fitRecord` walks the fields of `T` in the order they are declared and reports a missing one where its field comes, so a missing member is named before a member that doesn't fit, and of two that don't fit the one declared first is named (`{"b": "x", "a": 1.5}`: `fromJson` says `/b`, `fromJsonValue` `/a`; f1.vl). In 6,000 random texts, of the 5,350 that are valid JSON 495 get another kind or path from `fromJsonValue<Rec>` than from `fromJson<Rec>` for this reason, and for no other. Never a wrong value, and both always agree on whether there is an error. Either `fitRecord` reads the object's members in their order (a `Json` map keeps it) and looks for missing ones last, or STD3.10 says that `fromJsonValue` goes by the order of `T`'s fields. The page is owner-locked and goes to Robert with this PR, so the sentence should be true when he reads it.

## Held
- 6,000 random texts (seeds 7 and 11), each read with both functions as `i32`, `i64`, `f64`, `f32`, `"auto" | f64`, `boolean | null`, `Json` and `{ a: i32, b: string | null, c: ("x" | "y")[], d: Map<string, f64>, e: { n: 1 | 2 | 3 } | null }`: 85,089 of 85,584 results on valid texts are the model's, value for value and kind, path and `at` for errors; the rest are the 495 above. That covers 68 number spellings (`8080.0`, `1e3`, `20e-1`, `-0.0`, both ends of `i32` and `i64`, 2^53 and its neighbours, `0.99999999999999999999`, `1e-400`, `0e99999999999`, the ends of `f32`, `1e400`), names with `/` and `~` in paths, escapes and surrogate pairs, offsets after multi-byte text, dropped members, missing nullable members, `2.0` and `30e-1` as the literals 2 and 3. Where the readers differ on a number it is the documented case only (`fromJson` judges the spelling, `fromJsonValue` the rounded `f64`, an `i64` past 2^53 - 1).
- On the 650 texts that are not valid JSON, have a name twice or a number past `f64`: `fromJsonValue` hands on `parseJson`'s error unchanged every time, and `fromJson` never reads a value from one.
- `parseJson` against master's std on 4,500 texts (3,000 random and 1,500 broken by cuts, insertions, doubling, a byte-order mark, leading zeros): the same kind, path, `at` and message for 1,439 errors and the same value, rendered with `toJson`, for the rest.
- sh.vl: a part read as `Json` is the part itself (`===`) in a record field, a list element and a map value; the list and map around are new. Nesting: both readers and `parseJson` give "depth" at the same place for lists and objects 500 to 100,000 deep, for a recursive record type, and inside a dropped member. 32 broken texts by hand: both readers and `parseJson` agree, and a duplicate or a syntax error inside a dropped member is still an error.
- Refused at the call with the message that names the kinds: `Set`, `u8[]` (also inside a record in a list), a function, `string | i32`, a union of records told by a literal field, `Map<i32, string>`, `i32 | f64`, `boolean | i32`, `"a" | 1`, `Json | i32`. Today's compiler refuses both functions with "need a newer compiler".

Not checked: `new` types (I had no valid spelling at hand), the cost on large texts.

## At 34d1f074 (15:20Z): OK

The one new commit changes docs/spec/std.md alone: STD3.10 now says that `fromJson` goes through the text and looks for missing members at the end of their object, and that `fromJsonValue` goes through a record's fields in a field walk's order (T9.12), so where several things are wrong it may give another of them. That is what the code does (f2.vl: with fields `zeta`, `beta`, `alpha` and `{"zeta": "x", "beta": "y"}`, `fromJson` says `mismatch /zeta` and `fromJsonValue` `missing /alpha`; with `{}` both say `missing /alpha`). With that sentence all 85,584 results on valid texts are what STD3.10 says. The page is owner-locked, so the PR goes to Robert as before.
- Rerun of all 6,000 texts on a build of the PR's own tree: every line the same.
