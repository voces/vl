# `fromJson<T>`: the design (C137)

**It is a std function, not a compiler feature.** The language already has what a reader of typed data needs: a match on a type parameter, a walk over a record's fields (T9.11, T9.12) and a record built field by field (S2.3). A complete version for records, lists, maps, nullables, literals and recursive types runs on **today's** `vl`, in 585 lines beside `parseJson` (`tools/c137/json.vl`). So it can land before the new core, and CORE-5 owes it nothing beyond what those spec rules say.

```vl
import { JsonError, fromJson } from "std:json"

type Config = { port: i32, host: string | null, mode: "dark" | "light" }
const r = fromJson<Config>("{\"port\": 8080, \"mode\": \"dark\"}")
if r is JsonError { print("\{r.path}: \{r.msg}") } else { print(r.value.port) } // prints 8080
```

## 0. The result is `{ value: T } | JsonError`
The brief says `T | JsonError`. STD2.4 already rules on this very function: the success is wrapped. **Keep the spec's.** With a plain `T`, a type that happens to have the error's fields reads as a failure, silently (`tools/c137/bare-result.vl`, today's `vl`):
```vl
type Log = { at: i32, kind: "syntax", path: string, msg: string }
if r is JsonError { print("failed: " + r.msg) }  // prints "failed: started" for a log line that was read fine
```
That is Robert's own rule at work: a record is every type it fits. The alternative that keeps plain `T` is to refuse such a `T` at compile time. It is rare and saves the reader `.value`. Everything below holds for both.

## 1. Which types
| `T` | |
|---|---|
| `string` `boolean` `i32` `i64` `f32` `f64`, `T \| null`, `T[]`, `{ [string]: T }`, records, recursive records, `flat` records | read |
| Literal types, `"dark" \| "light"`, `1 \| 2` | read; today's `is` refuses them |
| `Json` as a field, and unions of its members such as `string \| f64` | read as they stand |
| Records told apart by a literal field | rule in 4, second step |
| `type Port = new i32` | refused. A value enters a brand only through `as` (T10.2), and today's `is` refuses it too. The cost: a record with a branded field needs a second record type and a copy |
| `u8[]` and other small integers, also in a `flat` record | refused. JSON bytes are as often base64 text |
| `Set`, functions, maps with other keys, other unions (`i32 \| string`, `i32[] \| string[]`) | refused |

Refusals come at compile time, from `refuse` in the last arm. Its one message can't name the type or the kind: "`fromJson` reads strings, numbers, booleans, `null`, literals, lists, maps with string keys and records; not a `new` type, a `Set`, small integers or other unions". The compiler adds the calls and the field that led there (T9.11g).

A key that can't be a field name, such as `"content-type"`, needs a map or `at`.

## 2. Numbers
A JSON number has no type, so its **value** decides, as `as?` does (E8.1), whatever its spelling. `2.0` therefore also reads as the literal `2`, though a float `2.0` in vl is not `is 2` (T3.4).

| Text | `i32` | `i64` | `f64` | `f32` |
|---|---|---|---|---|
| `8080.0`, `1e3` | 8080, 1000 | same | same | same |
| `1.5` | error | error | 1.5 | 1.5 |
| `3000000000` | error | 3000000000 | same | nearest |
| `9007199254740993` (2^53 + 1) | error | **exact** | 9007199254740992 | nearest |
| `9007199254740993.0`, `9223372036854775807` | error | **exact** | nearest | nearest |
| `1e39` | error | error | 1e39 | error, not `Infinity` |

A parsed `Json` holds an `f64`, so 2^53 + 1 is already lost there. `fromJsonValue<i64>` therefore refuses whole numbers past 2^53 - 1 instead of handing out a wrong id. So wherever both readers answer, they give the same value.

## 3. Missing, `null`, extra
The rules of a record literal (T4.4) and of `is` (T3.4):
- A missing key is `null` where the field admits `null`, otherwise an error at that key.
- `null` for a field that doesn't admit it is an error.
- An extra key is allowed and dropped. A twice-given key is an error, as in `parseJson`, extra keys included.

The cost: `{ "prot": 1 }` for an optional `port` goes unnoticed. A strict version can be added later under its own name.

## 4. Unions of records
```vl
type Shape = { kind: "circle", r: f64 } | { kind: "rect", w: f64, h: f64 }
```
**A union is read when one field has a different literal in every member; any other union of records is refused at compile time.** Then a text fits one member at most, so there is no choice to show, and an error names the field inside the right member (`/3/h`).

Why not try the members in turn: `{"x": 1, "y": 2}` fits both `{ x: i32 }` and `{ x: i32, y: i32 }`. Reading it as the first drops `y`, after which `is` says no to the second. To satisfy Robert's rule the reader would have to build one record with the fields of every member that fits, which no walk can write, and which doesn't exist for `{ x: i32 } | { x: f64 }`. Refusing can be relaxed later; a chosen order can't be taken back.

Rules for that step: the tag must be a string (`/3/kind` is `missing` or `mismatch` otherwise), `Shape | null` works as any nullable, and with two fields that qualify the first by name is read, the other being checked with its member.

**Second step.** No pattern splits a union today, and today's `is` on JSON refuses these unions as well, so nothing is lost by shipping without. Until then: `at(j, "kind")`, then `fromJsonValue<Circle>(j)`.

## 5. The error
One only, as `parseJson` gives. `JsonError` keeps its four fields and gets two kinds:
```
mismatch  /items/2/price   expected a number, found a string        at 44
missing   /items/1/name    missing member                           at 49 (its object's `{`)
```
For these two `path` names the value to fix. `syntax` and `duplicate` keep naming the container, as today; the doc comment says so per kind. `at` is the byte in the text, and 0 from `fromJsonValue`, which has no text.

`fromJson` reports the first problem in the text; `fromJsonValue` goes through the fields by name, so with several problems the two may pick different ones. Both refuse the same inputs. All errors at once would need a list in every result, for a form's use only.

**The two kinds break a complete `match` on `kind`,** also in a program that only calls `parseJson`. I'd accept that: nothing in the repository's std or scripts does it, and a second error type would make `fromJson` return three things.

One gap: for a literal type the message can't list the members ("expected one of the values listed in the type"). It needs the type's text as a string, which no form gives.

## 6. Two functions
`fromJson<T>(self: string)` and `fromJsonValue<T>(self: Json | JsonError)`. One function can't serve both: a `Json` that is the string `"80"` is a `string`, so `fromJson<i32>` couldn't tell a text to parse (80) from a string found where a number is due (an error).

`fromJsonValue` hands a `JsonError` on, so `parseJson(t).fromJsonValue<Db>()` keeps the reason. Paths start at the value passed. For a part of a document, test for the error first, because `at` turns it into `null` and a syntax error would read as "found null":
```vl
const j = parseJson(t)
if j is JsonError { print(j.msg) } else { const db = j.at("db").fromJsonValue<Db>() }
```
Passing a text to it by mistake compiles, since a string is a `Json`; the error is "expected an object, found a string".

## 7. The source
In spec form. Today's `vl` needs three detours, listed in part 9.
```vl
function read<T>(p: Scan, depth: i32): T | null {   // null with `p.err` set is a failure
  return match T {
    string => rText<T>(p)                            // tests `s is T`, so literals too
    boolean => rBool(p)
    i32 => rInt<T>(p)
    …
    (infer U) | null => rOpt<U>(p, depth)
    (infer E)[] => rList<E>(p, depth)
    {[string]: infer V} => rMap<V>(p, depth)
    record => rRecord<T>(p, depth)
    Json => rJson<T>(p, depth)
    _ => refuse "fromJson reads no such type"
  }
}
// in rRecord<T>, for each key of the text:
for field f: F in T {
  if !hit && nameIs(p, f.name) { hit = true; const v = read<F>(p, depth + 1); if v is F { r.[f] = v } }
}
return finish r
// at the top, since `null` may be the value: `if p.err != null { return p.err }`, then `v is T`
```

## 8. Proof and cost
**Same answers.** 195,000 random texts over six types (config, list of records, tree, linked list, literals with `i64[]`, map), made by damaging good ones: 83,234 fit and 111,766 were refused. `fromJson` and `fromJsonValue(parseJson(…))` never differed in verdict or value, nor from today's `is` in verdict (five types; it takes no literals). 6,000 spellings of whole numbers, up to 27 digits with fractions and exponents, agree with Python's `Decimal`. An 80-field record, `null` for a nullable `T`, `f32` and `Json` fields are in the same folder or were run by hand. A union by hand (`union.vl`) gives the errors of part 5.

The brief asked for six readers written by hand. The generic one makes them, so I wrote two by hand, to compare: the list of records and the union.

**Speed.** 5,000 records, 319 kB, best of four runs of 40, in ms. Single runs on this machine differed by up to a factor of two.

| | wasmtime | node |
|---|---:|---:|
| `parseJson` alone | 1.55 | 1.09 |
| `parseJson`, then today's `is` | 2.47 | 1.65 |
| `parseJson`, then `fromJsonValue` | 2.14 | 1.46 |
| **`fromJson` on the text** | **1.66** | **1.28** |
| The same, by hand | 1.63 | 1.08 |

**Size.** Bytes of a program, plain build: `parseJson` 26,016; with today's `is` 27,567; `fromJson` 35,040; `fromJsonValue` 36,529. A second record type adds 1,529, 3,538 and 2,251.

**Source.** About 405 lines read the text and 180 the parsed value. Reading by parsing first would save the 405, but lose the exact `i64`, the position in the text and a fifth of the time.

## 9. What the walk must offer (for CORE-5)
Needed, all in the spec already:
1. `match T` with scalars, `(infer U) | null`, `(infer E)[]`, `{[string]: infer V}`, `record`, `Json`, `_ => refuse`, first fit wins. A literal union fits `string` or `i32`.
2. `for field f: F in T` with `f.name` and `f.index`, inside a loop, with `return` in its body.
3. `let r: T`, `r.[f] = v`, `finish r`; one slot and one bit per field, for any number of fields (the trial needed care past 64).
4. `x is T` and `v is F` where the type is only known at the instance, literal unions and nullables included.
5. An instance that reaches itself through a field (`Tree`, `Node | null`).

For the second step: a kind `tagged` beside `record` (a union of records with one literal field that differs in each), and `for member M in T`, repeating its block per member as the field walk does. Nothing else in this page waits for it.

Bugs in today's `vl`, each with a program in `tools/c137/bugs/`:

| Program | What happens | Detour in `json.vl` |
|---|---|---|
| `walk-number-field-no-plan` | `v is F` in a walk over a number field: internal error | `v != null`, and a one-element list for `null` |
| `walk-literal-field-takes-null-arm` | A literal field takes the `null` arm | same |
| `literal-type-misses-string-arm` | `"a" \| "b"` takes `_`, not `string` | literals read in `_`, so a brand or `Set` fails at run time, not at compile time |
| `map-of-maps-invalid-module` | A map of maps or lists: invalid module | none: not readable today |

Two more depend on what else the program reads: a one-literal field (`kind: "circle"`), and several of the six types in one program, can stop the build. **So the std version needs these fixed, or waits for the new core.** Fixing them in code the new core replaces goes against Robert's ruling of 2026-12-21, so I'd build `fromJson` in CORE-5.

**`toJson` for a record** needs on top: `x.[f]` reads (in the spec), and for a union a `match` on the value's member. No new form for records, lists and maps.

## 10. Other languages
Go 1.27, serde_json 1 and zod 4.6 were run; Crystal was read (its `serialization.cr` and `from_json.cr`).

| | vl | serde | zod | Go | Crystal |
|---|---|---|---|---|---|
| `1.0`, `1e3` into an integer | read | refused | read | refused | not checked |
| Missing, field may be null | `null` | `None` | error for `nullable`, fine for `optional` | zero value | `nil` |
| Missing, field may not be null | error | error | error | **zero value, no error** | error |
| Same key twice | error | error, but not for extra keys | not seen, `JSON.parse` keeps the last | last wins | not checked |
| Extra key | dropped | dropped | dropped | dropped | dropped, `Strict` refuses |
| Union that two members fit | refused at compile time | first member | first member | no unions | first member |
| Errors | first | first | **all** | first, and goes on reading | first |

vl reads `1.0` as an integer, unlike serde and Go, because its `as?` does, and because other languages write whole floats that way.

## 11. What a user sees, with a pick for each
1. The result is `{ value: T } | JsonError`, as STD2.4 says, not plain `T` (part 0).
2. Whole numbers may be written `8080.0` or `1e3` (2).
3. An `i64` is exact from a text; from a parsed value it is refused past 2^53 - 1 (2).
4. Extra keys are dropped without a word (3).
5. Unions of records are read only when a literal field tells them apart, and in a second step (4).
6. `new` types and `u8[]` are refused (1).
7. The first error only. Two new kinds, `mismatch` and `missing`, which break a complete `match` on `kind` (5).
8. The second function's name: `fromJsonValue` (6).

None needs Robert, I think: 1 is his spec, though he should hear of it if he was told plain `T`. The others follow from rules he has set, or can be relaxed later without breaking a program.

**With the code goes:** a rule in std.md beside STD3.9 (numbers, missing and extra keys, what is refused, the error), and in std/json.vl the header, which says "Five names are the whole surface" and lists mapping to your own types as not there. The doc comments must state three things: extra keys are dropped, only the first error is given, and brands are refused.

**Review** by std-api-reviewer: names, signatures and result stand. It found three faults in the trial (whole numbers past 18 digits, `null` for a nullable `T`, records over 64 fields), all fixed and tested above, and the claims it corrected are corrected here.
