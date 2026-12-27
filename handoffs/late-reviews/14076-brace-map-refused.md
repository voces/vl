# #14076 at 9e1d2a57 (the parser refuses `{[K]: V}`, `vl check --fix` rewrites it), on batch 12 (5e759218)

**Verdict: OK to merge.** No program that built before is refused for another reason than the braces, and
no rewrite of `--fix` changes what a program does. One small finding (1), two older faults of `--fix`
that this pull request does not touch (2).

Both compilers were built: batch 12 at 5e759218 (base) and the head.

## What was run

| what | result |
|---|---|
| 12,345 repo programs without a brace map, built by base and head | 9,672 same bytes, 2,673 fail with the same text |
| 288 case folders of several files (the head's tree), plain and `-O` | 175 same bytes and 113 same failure, in both modes |
| 2,029 repo programs in the old spelling (batch 10's tree; 198 of them write `{ [K]: V }` with a blank), checked by the head | every one that built before has only the brace refusal; the others keep their own errors beside it |
| the same, `check --fix` by the head against `check --fix` by the base | the same text in 2,021 |
| the fixed text, built by base and by head | 1,848 same bytes, 181 fail with the same text |
| the old text built by the base against the fixed text built by the head | 1,681 same bytes; 166 other bytes (a type moved onto `Map<K, V>()`, or an annotation dropped, as the base's `--fix` does too) and each of those prints what it printed before |

The 8 files where the head's `--fix` writes another text than the base's: three have a `Set` type or a `Map`
function of their own and are now respelled (as the spec text says), and five are finding 1.

31 hand programs (`tools/late-reviews/14076/h1.vl` to `h31.vl`, run with `one.sh`): every type position
(parameters, results, fields, lists, unions, type arguments of a call, `as`, `is`, match arms, rest
parameters, lambdas, a hole in a string), nested maps, keys that are no single name, TypeScript's
`{[key: K]: V;}`, braces over several lines, `=>`, `==`, `&&` and `=` right after the brace, a `Map` or `Set`
type or function of the file's own, an imported `Map`, a type parameter called `Map`, comments beside
the brackets, a file with another syntax error. Each message spells the right type once, and each fixed
file prints what the old one printed on batch 10's compiler. `vl fmt` leaves a file with a brace map as it
is and says why.

## 1. A hint that only the brace form gets, and `--fix` acts on it

`tools/late-reviews/14076/hint.vl`:

```vl
function makeIt(): () => Map<string, string> {
  const h0: {[string]: string} = Map()
  h0["k"] = "lvnr"
  return () => (h0)
}
print(makeIt()().length)
```

The head says "redundant type annotation: `h0` is inferred as `Map<string, string>`" beside the refusal. The
base says nothing for this text, and neither compiler says it for `const h0: Map<string, string> = Map()`.
`--fix` then writes `const h0 = Map()`, where the base's wrote `const h0 = Map<string, string>()`. The
program still prints the same; it happens in 5 of the 2,029 files
(`closures/closure-result-map-union.vl`, `closures/nullable-map-union-closure-result.vl`,
`closures/union-elem-field-closure-call.vl`, `maps/map-closure-return-string.vl`,
`maps/map-coalesce-closure-return-string.vl`). The type that the brace form makes seems to differ from the
written `Map<K, V>` for the rule that keeps the annotation of a map a function returns in a lambda.

## 2. Two faults of `--fix` on master, not from this pull request

- `tools/late-reviews/14076/cast.vl`: `(m as Map<string, i32> | null)` on a map. The error says to drop the
  cast, and `--fix` writes `(m | null)`, which is refused ("operator '|' is not defined").
- `tools/late-reviews/14076/alias/`: `import { Other as Thing } from "./o2"` and `Thing()` where `Other` is a
  type. The error says "undeclared identifier 'Other' … add it to the existing import", and `--fix` adds
  `Other` to the import once a round, ten times, with the error still there.
