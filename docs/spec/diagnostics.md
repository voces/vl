# Diagnostics

This chapter says what `vl check` reports about a program, which of those reports make a
program illegal, what each command's exit code means, and what happens when a running
program traps. Which programs are legal is stated rule by rule in the other chapters. This
one covers how a refusal, a finding and a trap reach the user.

An example's `// warns:`, `// info:` or `// hint:` comment quotes the start of the finding
`vl check` reports on that line.

A migration note, the tail of a message that names a removed or renamed spelling ("is not a
builtin any more", "was renamed to"), is not normative: every one is removed at v1, and the spec
quotes a refusal without it.

## <a id="d1"></a>D1. Severities

<a id="d1-1"></a>**D1.1** Every diagnostic has one of four severities: `error`, `warning`, `info` or
`hint`. Only an error makes a program illegal. A program with warnings, infos and hints
and no error builds and runs.

```vl
let a = 4 // info: `a` is never reassigned
const b: i32 = a * 2 // hint: redundant type annotation
print(b) // prints 8
```

<a id="d1-2"></a>**D1.2** The severities mean:

| severity | meaning |
| --- | --- |
| `error` | the program is refused |
| `warning` | the program is legal and probably wrong |
| `info` | the program is legal and a plainer spelling exists |
| `hint` | the program is legal; advice the author may ignore |

<a id="d1-3"></a>**D1.3** A warning, info or hint never changes what a program means. Taking an info's or
a hint's advice, by hand or with `vl check --fix`, leaves a program that builds and prints
the same output.

## <a id="d2"></a>D2. Errors

<a id="d2-1"></a>**D2.1** A program is refused when it breaks a rule of the other chapters. The refusal is
an error, reported with the line and column of the construct that broke the rule. Every
error in the code the check reads ([D4.7](#d4-7)) is reported, not only the first.

```vl
const a: i32 = "x" // refused: `a`: expected i32, got "x"
const b: string = 1 // refused: `b`: expected string, got 1
```

<a id="d2-2"></a>**D2.2** A parse error is an error like any other. Where the parser can recover without
guessing, it goes on, and the rest of the file is still checked and reported. The summary
names the earliest stage that failed: `(parse error)` or `(type error)`.

```vl
const a = (1 // refused: expected `)` but found end of input
```

> Why: Recovery never guesses, because a second message anchored on a position derived from the
> first mistake, or a type error about tokens the parser invented or dropped, would describe a
> program nobody wrote.

<a id="d2-3"></a>**D2.3** A constant expression is computed when the program is checked. One that has no
value is an error, not a trap.

```vl
const a = 0
print(10 / a) // refused: division by zero in a constant expression
```

<a id="d2-4"></a>**D2.4** A program `vl check` accepts with no error builds and runs. A refusal that comes
after `vl check` has accepted the program, at build time, is a compiler defect and not a
rule of the language: either the program is legal and must build, or it is illegal and
`vl check` owed the error.

> Why: The promise of a check is that a program with no error never sees a value of the wrong
> type at run time and is never refused for something the compiler cannot yet do. A refusal at
> build time would break the second half, so it is a defect to fix, not a rule.

> Status: partial: some programs `vl check` accepts are refused at build; `vl check --codegen` runs the build and reports them.

<a id="d2-5"></a>**D2.5** `vl build`, `vl run` and `vl test` report a refused program's errors in `vl check`'s
form: each error as `vl check` prints it, naming its severity, file, line and column, in `vl check`'s
order ([D4.6](#d4-6)), then `Found N errors.` with the stage that failed, `(parse error)`, `(type error)`, or
`(emit error)` for a refusal after `vl check` accepted the program ([D2.4](#d2-4)). They report no
findings ([D4.3](#d4-3)). `--concise` gives each the one-line form it gives `vl check`. `vl test`
prints the report indented under the file's compile failure. `vl fmt` is outside this rule: it
reports that it declined to format a file, not the program's errors.

```vl
const a: i32 = "x" // refused: `a`: expected i32, got "x"
print(a)
```

`vl build --concise`, `vl run --concise` and `vl check --concise` on this program each print the
line `<file>: error [1:16]` with that message, then `Found 1 error. (type error)`, and exit 1.

> Why: A script or reader that matches one command's report must match every command's, and a
> second format is a second contract to keep in step. A script matches the `--concise` form.

<a id="d2-6"></a>**D2.6** An error about a `void` value that a call to an unannotated function produced,
where that function's block body ends in a value it discards, a call's included ([expressions.md
§E13.1](expressions.md#e13-1)), names the function and says to write `return` before its last
expression, wherever the value is read. A function whose body ends in a statement has no value to
name, and its callers' errors carry no note.

```vl
function make(a: i32) {
  const r = { v: a }
  r // warns: this value is discarded; did you mean `return …`?
}
const m = make(1) // refused: `make(…)` returns no value (`void`), so it cannot initialize `m` — `make` ends in a value with no `return`
print(make(2).v) // refused: member access '.v' on non-object void — `make` ends in a value with no `return`
```

```vl
function g(a: i32) { print(a) }
const x = g(1) // refused: `g(…)` returns no value (`void`), so it cannot initialize `x`
```

> Why: The errors fall at the callers, often many of them and far from the function, while the
> one mistake is the missing `return`; a reader who sees only the first error must be told where
> it is.

<a id="d2-7"></a>**D2.7** A name of a type read where a value is wanted is told that it names a type, not a
value; the note never changes what is refused. A member read `T.m` on a type that is not `flat`
says so, unless `m` is `size` or a field of the record `T`, where the note is that only a `flat`
type has a layout; over a union of string literals, it names the literal `m` spells, ignoring ASCII
case, or else lists its first four literals. An undeclared name the compiler knows as another language's
spelling of something VL spells otherwise (among them `Math`, `round`, `String`, `fromCharCode`) is
told VL's spelling, and so is a string method another language has on a one-character string
(`toString`, `charCodeAt`) read on a char literal, or on an un-annotated `const` initialised by
one, whose value is its code point ([lexical.md §L6.1](lexical.md#l6-1)), when no function of
that name is in scope. A cast (`as`, `as?`, `as!` or `as%`) of a fresh literal (a record, list or `null`
literal, or a value `if`, `match` or block that yields only such literals), whose target would take
it delivered as written, is told that the literal takes its type from where it is delivered, since
a cast gives its operand no context ([expressions.md §E8.1a](expressions.md#e8-1a)).

> Status: partial: a cast of a record literal that omits a nullable field its target declares gets no note.

```vl
type FileKind = "file" | "dir"
const k: FileKind = FileKind.Dir // refused: `FileKind` names a type, not a value, so `FileKind.Dir` reads nothing
```

```vl
print(fromCharCode(72)) // refused: undeclared identifier 'fromCharCode' — VL builds a string from code points with `fromCodePoint(c)`
```

```vl
print('a'.toString()) // refused: `.toString` is read on a char literal — a char literal is its code point
```

```vl
type F = { x: f64 }
const a = { x: 1 } as F // refused: `as` supports numeric conversions only; a literal takes its type from where it is delivered
```

```vl
type F = { x: f64 }
const a: F = { x: 1 }
print(a.x) // prints 1
```

```vl
flat type P = { x: i32 }
print(P.size)
```

> Why: A reader arriving from another language writes its spelling first (an enum's member,
> `Math.round`, `String.fromCharCode`, `'a'.toString()`, `{ … } as T`), and the error is where it
> learns VL's: the member of a union of literals is the literal itself, a foreign name's note names
> the VL spelling, and a literal's type is the type of where it is delivered.

## <a id="d3"></a>D3. Findings

<a id="d3-1"></a>**D3.1** A warning, info or hint is a finding. Every finding carries a `code`: a stable
name that `vl check --json` reports and that a later suppression comment (D7) will name.
The codes in force for user programs are listed below. Rules scoped to the VL tree's own
sources (`compiler/`, `std/`) are not listed: they report nothing on other programs.

| code | severity | reported for |
| --- | --- | --- |
| `unused-variable` | warning | a binding, other than a `self` parameter, that is never read or named by `typeof` ([D3.5](#d3-5)) |
| `unused-function` | warning | a function never called, referenced or named by `typeof` ([D3.5](#d3-5)), and not exported |
| `unused-field` | warning | a record field never read or named by `typeof` ([D3.5](#d3-5)) |
| `unused-container` | warning | a container written but never read or named by `typeof` ([D3.5](#d3-5)) |
| `unused-import` | warning | an imported name never used |
| `duplicate-import` | warning | a name imported twice from one module |
| `unreachable-code` | warning | a statement after `return`, `break` or a diverging branch |
| `dead-test` | warning | an `is` test, `==` or `match` arm that flow alone makes impossible: an earlier test's or a write's narrowing, or an arm already covered |
| `constant-condition` | warning | an `if` or `while` whose condition is a literal boolean that makes a branch dead |
| `divide-by-zero` | warning | a float `/` or `%` by a zero literal ([D6.3](#d6-3)) |
| `fraction-exact-cast` | warning | `q as! T`, `T` an integer type and `q` a float that is not a constant expression, whose value as written in the module, never through a call, may hold a `/` or `%` (below); the note names the rounding functions of [E8.2](expressions.md#e8-2) |
| `range-inclusive-length` | warning | `0 to xs.length`, one step past the last index |
| `unconditional-recursion` | warning | a function every path of which calls itself again |
| `unused-pure-expression` | warning | a value computed and dropped: a statement that is not the last of its block, or the last statement of a block whose value is discarded (an `if` statement's arm, a loop body), recursively; or a call, wherever its result is dropped, that has no other effect (below) |
| `discarded-tail-value` | warning | a pure expression left at the tail of a function's block body that returns no value, its value discarded ([expressions.md §E13.1](expressions.md#e13-1)) |
| `return-void-value` | warning | a block body's last statement is a `return` of a `void` value, which the bare call does alike; an earlier `return` of one is not warned |
| `shadowed-local` | warning | a block-scoped binding hiding one of the same function, unless its name is `_` |
| `shadowed-function` | warning | a binding hiding a function that the same function calls above the binding's block |
| `byte-as-code-point` | warning | a string's byte `s[i]` passed where a code point is expected |
| `dollar-brace-hole` | warning | `${…}` in a string value, holding only names of values in scope (a function where it is called), their members, numbers and `+ - * / . , ( ) [ ]`; it is plain text ([lexical.md §L7.3](lexical.md#l7-3)), and a value is `\{…}` |
| `dead-coalesce-default` | warning | `x ?? d` where `x` cannot hold `null`; the default is never used |
| `dead-coalesce-left` | warning | `x ?? d` where `x` is only `null`; the result is always `d` |
| `dead-optional-chain` | warning | `x?.f` or `x?.f(…)` where `x` is only `null`; the expression is always `null` |
| `dead-non-null-assertion` | warning | `x!` where `x` cannot hold `null` ([expressions.md §E8.8](expressions.md#e8-8)) |
| `dead-null-test` | warning | `x == null` or `x != null` where `x` cannot hold `null`; the compare answers its constant |
| `same-type-members` | warning | a union naming two record types of one shape ([records.md §T4.1](records.md#t4-1)), so it holds them as one member |
| `test-cannot-tell` | warning | `x is T` or a `match` arm `T`, where `T` is one type with another member of `x`'s union ([records.md §T4.1](records.md#t4-1)), so the test cannot tell them apart |
| `deep-record-compare` | warning | `==` or `!=` between records holding a list, which compares every element |
| `non-home-to-string` | warning | a `toString(self: T)` outside `T`'s home module in a file that interpolates a `T`, whose holes call the home module's `toString` |
| `prefer-const` | info | a `let` never reassigned |
| `prefer-interpolation` | info | a string built with `+` from three or more pieces that are string literals |
| `map-has-guard-reread` | info | a `has` test guarding a read of the same key, `m[k]` or `m[k] as!` |
| `union-let-no-melt` | info | a union-typed `let` written on more than one path inside a loop |
| `collapsed-arm-value-test` | hint | `x is L`, `L` a literal, where `x`'s union holds `L` inside a wider member, so the test is a value test (`==`) |
| `contained-arm-is-test` | hint | `x is T` where `T` is contained in another of `x`'s arms, so the test tests the value |
| `redundant-type` | hint | a `let` or `const` annotation equal to what the checker infers ([D3.3](#d3-3)) |
| `prefer-match` | hint | an `if`/`else if` chain of three or more arms, each comparing one name by `==` with a literal, or an integer `const` naming one ([statements.md §S7.6](statements.md#s7-6)), that a `match` over the name's checked type takes as a pattern: an integer literal that fits an integer type, a string literal over a string, or a member of a union of integer (or of string) literals, `null` included ([statements.md §S7.3](statements.md#s7-3)). A union mixing integer and string literals and a `const` naming a string literal are not judged. `match` names the subject once and checks that no constant repeats ([statements.md §S7.7](statements.md#s7-7)) |
| `prefer-filled` | hint | an unannotated binding to `[]` filled by `for _ in 0 until k`, `k` an integer literal, whose body only pushes one literal value other than `null`: `filled(k, v)` from `std:array` builds the same list in one call |
| `identity-null-test` | hint | `x === null` or `x !== null`, a null test that `==` spells |
| `float-list-as-vector` | hint | a 2-to-4-element float list used only at fixed indexes |
| `shift-mask-is-logical-shift` | hint | `(x >> k) & mask` that is exactly `x >>> k` |
| `inferred-export-param` | hint | an uncalled export's parameter type inferred from its body |

A call has no other effect when nothing it runs changes an object or variable that exists outside
the call, or uses the host. A call that may stop the program at a `!`, an `as!` or a function that
returns `never`, written outside std, has one: it may be there for the stop. An index or a division
that may fail and a loop that may not end do not count. A call through a value whose function is not
known is not warned.

```vl
const xs = [1, 2]
xs.reversed()
xs.reverse()
print(xs[0]) // prints 2
```

`xs.reversed()` is warned, since nothing uses the copy; `xs.reverse()` is not, since it changes `xs`.

```vl layout
function f(n: i32): i32 {
  if n == 1 { return 10 } // hint: these 3 `if` arms each compare `n` with a constant
  else if n == 2 { return 20 }
  else if n == 3 { return 30 }
  return 0
}
function g(x: f64): i32 {
  if x == 1 { return 10 }
  else if x == 2 { return 20 }
  else if x == 3 { return 30 }
  return 0
}
print(f(2) + g(2.0)) // prints 40
```

```vl
type R = { xs: i32[] }
const a: R = { xs: [1, 2] }
const b: R = { xs: [1, 2] }
const same = a == b // warns: `==` on `R` compares every element of its list field `xs`
print(same) // prints true
```

```vl
const n = 3
const m = 4
print("n is ${n}") // warns: `${n}` is plain text here
print("${n} ${m}") // warns twice, once for each
print("$5 is ${n}") // no finding: the first `$` opens no `${…}`
```

> Why: An `is` test that can never match is a warning, not an error, because element types are
> inferred from writes anywhere, so an error at the test would surface far from its cause.
> `deep-record-compare` names a compare that is structural ([expressions.md §E3.1](expressions.md#e3-1))
> where a reader may expect identity, and a list field makes it cost every element.

`dollar-brace-hole` is not reported where the same text, up to the string's ends or its nearest
`\{…}`, holds a `$` that opens no such `${…}`, as a shell script or a template does; `$`s directly
before a `${` do not count. A binding or field named in a reported `${…}` counts as used and read, so
no `unused-*` finding joins it.

The null-handling findings (`dead-coalesce-default`, `dead-coalesce-left`, `dead-optional-chain`,
`dead-non-null-assertion`, `dead-null-test`) read the operand's type where it is read, narrowing
included, as `dead-test` does. They are not reported at an instance of a generic or un-annotated
body, where the operand's type comes from its caller ([functions.md §T9.5](functions.md#t9-5)).

```vl
function f(n: i32 | null): i32 {
  if n == null { return 1 }
  return n ?? 0 // warns: this `??` default is never used
}
const x = null
const y = x ?? 2 // warns: this `??` always takes its default
print(f(3) + y) // prints 5
```

> Why: each is dead code, like `dead-test` and `constant-condition`: the operator does nothing
> at that read, and a reader would assume it does.

`fraction-exact-cast` reads the operand as written in the module, never through a call. The
operand may hold a quotient when a `/` or `%` reaches it through parentheses, negation, `+`, `-`,
`*` or an arm of a value `if` or `match`, or through a binding: a binding never assigned may hold
one when its initializer may, and an assigned binding when every value assigned to it may, a
compound `x op= e` read as `x = x op (e)` ([E7.2](expressions.md#e7-2)). A read that leads back
to a binding already being followed carries no quotient. A constant quotient is decided exactly
instead ([E8.2](expressions.md#e8-2)), and like the null-handling findings it is not reported at an
instance of a generic or un-annotated body.

```vl
import { floor } from "std:math"

function cells(x: f64): i32 {
  return (x / 32.0) as! i32 // warns: a float quotient is whole only by chance
}
function rounded(x: f64): i32 { return floor(x / 32.0) as! i32 }
function maybe(x: f64): i32 | null { return (x / 32.0) as? i32 }
function shrink(x: f64): i32 {
  let q = x
  q /= 4.0
  return q as! i32 // warns: a float quotient is whole only by chance
}
function half(x: f64): f64 { return x / 2.0 }
function halved(x: f64): i32 { return half(x) as! i32 } // no warning: the call carries no fact
print(cells(64.0) + rounded(40.0) + shrink(8.0) + halved(4.0)) // prints 7
print(maybe(40.0)) // prints null
```

> Why: VL's integer cast is exact ([E8.1](expressions.md#e8-1)), so a quotient that other languages
> would truncate traps here; `/` and `%` are the operators that make a fraction from whole operands,
> and the warning names the rounding the author meant. The fact does not cross a call because the
> check carries no value facts across one, and a lint does not earn one. An assigned binding needs
> every assignment to hold a quotient because which assignment reaches the cast is a flow fact the
> finding does not track, and a warning on a quotient since overwritten would be false.

> Status: partial: a write of `null` does not narrow `x` to `null`, so `dead-coalesce-left` and `dead-optional-chain` are silent there, and a call whose result is dropped is not warned.

The set of findings may grow. A new finding is never an error, so it never refuses a
program that was legal.

```vl
function f(a: i32) {
  let b = a // info: `b` is never reassigned
  if b > 0 {
    let b = 2 // warns: `b` shadows the `b` declared at 2:7
    return b
  }
  return b
}
print(f(1)) // prints 2
```

<a id="d3-2"></a>**D3.2** An unused variable, parameter or function whose name starts with `_` gets no
finding, and neither does an unused `self` parameter.

```vl
function f(_x: i32, y: i32) { // warns: Unused parameter `y`
  let _a = 1
  return 0
}
print(f(1, 2)) // prints 0
```

> Why: The leading `_` already says the binding is unused on purpose, and `self` is there to make
> the function a method; a finding on either is noise.

<a id="d3-3"></a>**D3.3** A redundant-type hint is reported only on a `let` or `const` binding's annotation.
An annotation that is part of a signature, an exported binding's or a function's or lambda's
return, is never reported: it documents the API.

```vl
export const k: i32 = 1
const j: i32 = 2 // hint: redundant type annotation: `j` is inferred as `i32`
function g(): i32 { return 3 }
print(k + j + g()) // prints 6
```

<a id="d3-4"></a>**D3.4** A range with `step 0` is a check error, not a finding ([statements.md §S5.3](statements.md#s5-3)), and it
is reported once, with code `range-never-runs`.

<a id="d3-5"></a>**D3.5** `typeof x` and `typeof x.f` ([functions.md §T11](functions.md#t11)) are a read of
`x` and of its field `f` for every finding that reports a binding, function, import, container or
field unused, and a `typeof` annotation is never reported as `redundant-type`: it states that the
annotated place shares `x`'s type, which the inferred type alone does not say. The binding is
still evaluated; a `type` alias names a shape with no value.

```vl
const defaults = { size: 3 }
const draft: typeof defaults = { size: 4 }
print(draft.size) // prints 4
```

```vl
const unused = { size: 3 } // warns: Unused variable `unused`
print(1) // prints 1
```

> Why: An annotation that names another binding's type records a relation a later edit to that
> binding must keep, so removing it as redundant would lose it, and a binding kept for its type
> is used.

## <a id="d4"></a>D4. What `vl check` shows and when it fails

<a id="d4-1"></a>**D4.1** `vl check` fails when the program has a diagnostic at or above its gate. The gate
is `error` unless `--severity <s>` sets it to `warning`, `info` or `hint`. Without the
flag every severity is shown; with it, only the gate's severity and the ones above it.

```vl
let x = 3
print(x) // prints 3
```

`vl check` on this program shows one info and exits 0. `vl check --severity info` exits 1.
`vl check --severity warning` shows nothing and exits 0.

> Status: partial: at `--severity info` or `hint` the summary of a failing file reads "Checked 1 file, no errors." and does not name the gate.

<a id="d4-2"></a>**D4.2** A file named on the command line reports the errors in the code its check
reads ([D4.7](#d4-7)), each labelled with the module it sits in. The findings of the modules of
its project are reported with its own; `--skip-imports` does not lint those modules. A dependency
([D4.7](#d4-7)) is not linted, and the run says so:
"(dependencies not linted — --include-std lints them)". `--include-std` lints the dependency code
the check reads. An error in any code the check reads is shown, whether or not its module is linted.

> Why: a dependency's findings are its own project's to act on, as Cargo caps a dependency's lints.
> The flag keeps its `std` name, which every dependency was before roots, so no script that passes
> it breaks; a second spelling for the same switch would be one too many.

> Status: partial: a module under another root is linted, the note names "std: modules", and `--include-std` lints whole std modules.

<a id="d4-3"></a>**D4.3** `vl build`, `vl run` and `vl test` report errors and no findings.

<a id="d4-4"></a>**D4.4** `vl check --json` writes one record per diagnostic. Every record has `file`,
`severity`, `stage`, `line`, `col`, `endCol` and `message`. Two keys are optional: `code`
is present on a finding, holding its [D3.1](#d3-1) code, and absent on an error; `endLine` is
present only when the diagnostic's span ends on a later line. Lines and columns count from
1. `stage` is one of `read`, `import`, `parse`, `type`, `emit`, `validate`, `lint` and
`fix`.

<a id="d4-5"></a>**D4.5** `vl check --fix` applies the edits that findings and errors offer, and
moves the type of an empty map or set onto its constructor. It compiles the file before keeping each
edit, and declines an edit that would stop a file that builds from building.

- **Map types.** The refused `{[K]: V}` becomes `Map<K, V>` ([records.md §T7.1](records.md#t7-1)). It
  stays where the file has another syntax error or a `Map` type of its own, and where a comment
  stands beside its brackets.
- **Empty maps and sets.** In a file without errors, `const x: Map<K, V> = Map()` becomes
  `const x = Map<K, V>()`, and `let` and `Set` do the same. A file that uses the name for anything
  else keeps it as written.
- **Imports.** It removes an unused import (a whole import only from a `std:` module,
  [modules.md §M6.1](modules.md#m6-1)) and adds the import an error names. When several modules
  export the name, it adds the one whose export accepts the receiver's type, so `xs.lastIndexOf(1)`
  on a list gets `std:array`'s and on a string `std:str`'s.
- **Bindings.** It turns a `let` that is never written into a `const`, and removes a redundant annotation.
- **String holes.** It turns a reported `${n}` into `\{n}` (`dollar-brace-hole`), which makes the
  string hold the value and evaluates the expression. It is the one edit that changes what the
  program does, and is made only in a file without errors.

<a id="d4-6"></a>**D4.6** A text report, plain or `--concise`, lists the findings first and the errors last,
each group in the order of the files the run checked, then line and column, so the errors stand
just above the `Found …` summary and its notes ([D4.2](#d4-2)). A shown finding that explains an
error (today only the discarded value of [D2.6](#d2-6)) prints immediately before the first error
it explains, when the run reports both. `--json` keeps file, line and column order. `vl build`,
`vl run` and `vl test` print no findings ([D4.3](#d4-3)), so their report is the errors alone.

```vl
const unused = 1
const a: i32 = "x" // refused: `a`: expected i32, got "x"
print(a)
```

`vl check --concise` on this program prints the warning for `unused`, then the error, then
`Found 1 error, 1 warning. (type error)`.

> Why: A reader often sees only the end of a report (a terminal's last screen, a tool that keeps
> the last lines), and the errors are what it must act on; a warning that explains an error is
> read with it. `--json` is read by a tool, which sorts or filters it itself, so it
> keeps position order.

<a id="d4-7"></a>**D4.7** A check reads all of its project and, of its dependencies, the code the
program can reach. An error in any other function of a dependency is not reported and does not stop
the program; checking the dependency itself reports it.

- **Project.** Every module of the program (the entry and what it imports), other than a module of
  std, whose root ([modules.md M3.7](modules.md#m3-7)) is the entry's root. A module with no root
  belongs to the project of an entry with no root.
- **Dependency.** Every other module of the program, so adding a `vl.json` or a `.git` entry to a
  directory makes its modules a dependency of a project above it.
- **Reached function.** One that reached code names, and one the compiler may choose for it by type
  (a method, an operator, a getter, a template hole's renderer, a generic bound's witness). The
  project's code, and a dependency's top-level statements, types and bindings, are always read, and
  reach what they name.
- **Function that types a binding.** When reached code names a top-level binding whose type comes
  from what it is given ([statements.md S2.2](statements.md#s2-2)), every function that writes or
  delivers that binding is reached too, so a declaration's type never depends on what its importer
  reaches ([modules.md M7.1](modules.md#m7-1)).
- **Unreached function.** The rule covers an error in its name, its signature or its body, a syntax
  error included, unless the error hides where the function ends, as an unmatched bracket does.
- **std entry.** A module of std named as the entry is read whole.

```vl
// file: lib/vl.json
// file: lib/lib.vl
export function used(): i32 { return 1 }
export function unused(a: Missing): i32 { return "not a number" }
// file: app/vl.json
// file: app/main.vl
import { used } from "../lib/lib"

print(used()) // prints 1
```

A project's own check reads every function, called or not, so a library's errors appear when the
library is checked:

```vl
function unused(): i32 { return "not a number" } // refused: return: expected i32
print(1)
```

A dependency function the program reaches is checked, whether it is called by name or chosen by its
type:

```vl
// file: lib/vl.json
// file: lib/lib.vl
export type P = { n: i32 }
export function show(self: P): string { return 1 } // refused: return: expected string
// file: app/vl.json
// file: app/main.vl
import { P } from "../lib/lib"

const p: P = { n: 1 }
print(p.show())
```

> Why: a dependency is checked whole by its own project, and std by its own CI, so checking the
> functions a program never calls costs every compile for nothing; an error in one that neither runs
> nor types a declaration the program reads cannot change what the program does, so passing it costs
> no soundness ([D2.4](#d2-4) holds).

**[planned]** A dependency module whose top level declares only functions and types, whose
imports are only of modules this rule also leaves unread, and whose exports only unreached functions
use, is not read.

> Status: partial: the planned part is not built, and an unreached function's error is still
> reported in three cases: when its module, or one that module imports, has a top-level binding whose
> type the compiler cannot settle without reading every function (an unannotated list, for one), when
> the program uses the function's name for something else, such as a field, or when the error is in a
> single token, such as an unknown escape.

## <a id="d5"></a>D5. Exit codes

<a id="d5-1"></a>**D5.1** Each command's exit code means:

| command | 0 | 1 | 2 | other |
| --- | --- | --- | --- | --- |
| `vl check` | no diagnostic at or above the gate | some diagnostic at or above the gate | usage error, or a file it cannot read | |
| `vl run` | the program ran to its end | a compile error, a trap, a file it cannot read, or a standard output it cannot write for a reason other than its reader having gone ([std.md §STD3.6](std.md#std3-6)), or a standard input it cannot read ([std.md §STD3.7](std.md#std3-7)) | usage error | the code the program passed to `exit`; 141 when its standard output's reader has gone ([std.md §STD3.6](std.md#std3-6)), a code a program can also pass to `exit` |
| `vl build` | wrote a valid module | a compile or optimise failure, or a file it cannot read | usage error | |
| `vl test` | every selected test passed | some test failed | usage error | |
| `vl fmt` | already formatted, or formatted | `--check` found a file to format | input with a parse error other than a missing statement separator ([lexical.md §L4.1](lexical.md#l4-1)), input that cannot be read, or a usage error | 3: the formatter's own output failed to parse |

Every command exits 70 when the compiler itself trapped, emitted a module the engine
refuses as invalid, or refused a program after `vl check` accepted it ([D2.4](#d2-4)). Each is a
compiler defect.

<a id="d5-2"></a>**D5.2** A program that calls `exit(code)` from `std:process` ends at once, and `vl run`
exits with `code`. Output printed before the call is kept. When sending its held output fails,
the program exits with the failure's code instead ([std.md §STD3.6](std.md#std3-6)).

```vl
import { exit } from "std:process"

print(1) // prints 1
exit(5)
print(2)
```

`vl run` on this program prints `1` and exits 5.

## <a id="d6"></a>D6. Traps

<a id="d6-1"></a>**D6.1** A trap ends the program at the operation that cannot complete. It cannot be
caught. Output written before the trap is sent first; a failure to send it does not change this
report ([std.md §STD3.6](std.md#std3-6)). `vl run` exits 1, and it writes to stderr
the engine's reason, the VL source frames from innermost out, and a note in words. A trap a
check raises on purpose (`as!`, `__trap__(msg)`, or a std function's checked precondition) first
hands its reason to the host through an import of its own, apart from `print`'s: `vl run` writes
it to stderr, before the engine's reason, and `vl test` puts it in the failing test's report. Only a
module whose program holds such a trap, called or not, declares that import: a host that provides
a module's imports itself provides it for such a module, and a module without one links as before.

> Why: A reason is about the failure, not the program's output; on stdout it would mix into what a
> pipe or a test runner captures, and the runner could report only the engine's `unreachable`. With an
> import of its own, every host, an embedder included, receives it apart. A host may supply an import a module does not declare.

> Status: partial: the range checks of `std:buffer`'s views and two of `std:test`'s trap with no reason.

```vl
function f(a: i32, b: i32): i32 { return a / b }
print(1) // prints 1
print(f(4, 0)) // traps: integer divide by zero
```

```vl
const x: i64 = 5000000000
print(1) // prints 1
print(x as! i32) // traps: as! i32 at main.vl:3:13: 5000000000 is out of range
```

Expected absence is a value, not a trap: a lookup that can miss returns `T | null`, and a
failure with a reason returns a union of the result and the error. A trap is for a bug.

> Why: Integer division by zero traps, as wasm and hardware do, because a division by zero is a
> bug; a checked division that returns `null` would make every caller handle an absence that a
> correct program never has.

<a id="d6-2"></a>**D6.2** These operations trap. Each is stated in the chapter named.

| operation | rule |
| --- | --- |
| integer `/` or `%` by zero, and `MIN / -1` | [types.md §T1.2](types.md#t1-2), [expressions.md §E2.3](expressions.md#e2-3) |
| a list or string index out of range | [records.md §T6.1](records.md#t6-1), [expressions.md §E12.1](expressions.md#e12-1), [types.md §T1.7](types.md#t1-7) |
| `as!` on a value that does not fit | [expressions.md §E8](expressions.md#e8) |
| `x!` on `null` | [expressions.md §E8.8](expressions.md#e8-8) |
| `panic(msg)`, `__trap__(msg)`, or a call that returns `never` | [statements.md §S8.2](statements.md#s8-2) |
| a std function's checked precondition, such as `Buffer(n)` past the memory or `storeBytes` past a buffer's end | [std.md §STD2.4](std.md#std2-4), [std.md §STD3.3](std.md#std3-3) |

<a id="d6-3"></a>**D6.3** Float division by zero does not trap. It gives the IEEE result ([expressions.md
§E2.4](expressions.md#e2-4)). A float `/` or `%` whose divisor is a zero literal (`0.0`, `-0.0`, a parenthesised
zero) is a warning (`divide-by-zero`): "dividing by `0.0` gives Infinity or NaN". A named
or computed divisor never warns, and `std:math`'s `INFINITY` and `NAN` spell the values.

```vl
print(1.0 / 0.0) // prints Infinity
```

> Why: A literal zero divisor is almost always a mistake, and the values it gives have their own
> names; a named or computed divisor may be zero on purpose, so it never warns.

<a id="d6-4"></a>**D6.4** An integer `/` or `%` whose divisor is a constant equal to 0 ([types.md §T2.4](types.md#t2-4),
[expressions.md §E9](expressions.md#e9)) is an error, whatever the dividend, as `step 0` is. A float divisor of `0.0` is not.

```vl
function f(a: i32): i32 { return a / 0 } // refused: division by zero
```

> Why: The division never yields a value, so it is a bug whatever the dividend; legality must not
> depend on whether the dividend is constant.

<a id="d6-5"></a>**D6.5** A list or string index out of range traps with a reason in every build: `index 5 is out of
range for length 2`. `vl run` and `vl test` report it where they report the reasons of [D6.1](#d6-1).

- **Exports.** The module needs no import for it. One that can fail an index exports two mutable `i32`
  globals: `__vl_trap_index__`, the index, and `__vl_trap_length__`, the length of the list or, in
  bytes, of the string. The length is -1 when no index has failed.
- **Host.** A host reads them after a call fails, then sets the length back to -1. The module never
  resets it.

```vl
function at(xs: i32[], i: i32): i32 { return xs[i] }
print(at([7, 8], 1)) // prints 8
function byteAt(s: string, i: i32): i32 { return s[i] }
print(byteAt("hé", 2)) // prints 169
print(at([7, 8], 5)) // traps: index 5 is out of range for length 2
```

> Why: The index and the length usually are the bug. Most programs index a list or a string, so an
> import would make nearly every host supply one; an export costs a host that ignores it nothing.

> Status: partial: `std:wasm` gives no reason for a guest whose start function fails.

## <a id="d7"></a>D7. Suppression

<a id="d7-1"></a>**D7.1** No comment silences a finding. The `_` prefix ([D3.2](#d3-2)) is the only way to mark one
as intended, and it covers only unused names. A binding named `_` may also hide another ([D3.1](#d3-1)).
