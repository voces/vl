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
import { stdout } from "std:io"
let a = 4 // info: `a` is never reassigned
const b: i32 = a * 2 // hint: redundant type annotation
stdout.writeLine(b) // prints 8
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
import { stdout } from "std:io"
const a = 0
stdout.writeLine(10 / a) // refused: division by zero in a constant expression
```

<a id="d2-4"></a>**D2.4** A program `vl check` accepts with no error builds and runs. A refusal that comes
after `vl check` has accepted the program, at build time, is a compiler defect and not a
rule of the language: either the program is legal and must build, or it is illegal and
`vl check` owed the error.

> Why: The promise of a check is that a program with no error never sees a value of the wrong
> type at run time and is never refused for something the compiler cannot yet do. A refusal at
> build time would break the second half, so it is a defect to fix, not a rule.

> Status: the compiler has known build-time refusals of check-clean programs, each filed
> as an inventory row. `vl check --codegen` also runs the build and reports these.

<a id="d2-5"></a>**D2.5** `vl build`, `vl run` and `vl test` report a refused program's errors in `vl check`'s
form: each error as `vl check` prints it, naming its severity, file, line and column, in `vl check`'s
order ([D4.6](#d4-6)), then `Found N errors.` with the stage that failed, `(parse error)`, `(type error)`, or
`(emit error)` for a refusal after `vl check` accepted the program ([D2.4](#d2-4)). They report no
findings ([D4.3](#d4-3)). `--concise` gives each the one-line form it gives `vl check`. `vl test`
prints the report indented under the file's compile failure. `vl fmt` is outside this rule: it
reports that it declined to format a file, not the program's errors.

```vl
import { stdout } from "std:io"
const a: i32 = "x" // refused: `a`: expected i32, got "x"
stdout.writeLine(a)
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
import { stdout } from "std:io"
function make(a: i32) {
  const r = { v: a }
  r // warns: this value is discarded; did you mean `return …`?
}
const m = make(1) // refused: `make(…)` returns no value (`void`), so it cannot initialize `m` — `make` ends in a value with no `return`
stdout.writeLine(make(2).v) // refused: member access '.v' on non-object void — `make` ends in a value with no `return`
```

```vl
import { stdout } from "std:io"
function g(a: i32) { stdout.writeLine(a) }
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
a cast gives its operand no context ([expressions.md §E8.1](expressions.md#e8-1)).

> Status: a record literal that omits a nullable field its target declares (`{ x: 1 } as R`, `R`
> with `y: i32 | null`) gets no note today (D19626).

```vl
type FileKind = "file" | "dir"
const k: FileKind = FileKind.Dir // refused: `FileKind` names a type, not a value, so `FileKind.Dir` reads nothing
```

```vl
import { stdout } from "std:io"
stdout.writeLine(fromCharCode(72)) // refused: undeclared identifier 'fromCharCode' — VL builds a string from code points with `fromCodePoint(c)`
```

```vl
import { stdout } from "std:io"
stdout.writeLine('a'.toString()) // refused: `.toString` is read on a char literal — a char literal is its code point
```

```vl
type F = { x: f64 }
const a = { x: 1 } as F // refused: `as` supports numeric conversions only; a literal takes its type from where it is delivered
```

```vl
import { stdout } from "std:io"
type F = { x: f64 }
const a: F = { x: 1 }
stdout.writeLine(a.x) // prints 1
```

```vl
import { stdout } from "std:io"
flat type P = { x: i32 }
stdout.writeLine(P.size)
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
| `unused-variable` | warning | a binding that is never read or named by `typeof` ([D3.5](#d3-5)) |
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
| `unused-pure-expression` | warning | a value computed and dropped: a statement that is not the last of its block, or the last statement of a block whose value is discarded (an `if` statement's arm, a loop body), recursively (today an `if` or loop that is itself the last statement of its block or program is not walked, D18608) |
| `discarded-tail-value` | warning | a pure expression left at the tail of a function's block body, its value discarded ([expressions.md §E13.1](expressions.md#e13-1)) |
| `shadowed-local` | warning | a block-scoped binding hiding one of the same function |
| `shadowed-function` | warning | a binding hiding a function the same function calls above it |
| `byte-as-code-point` | warning | a string's byte `s[i]` passed where a code point is expected |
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
import { stdout } from "std:io"
type R = { xs: i32[] }
const a: R = { xs: [1, 2] }
const b: R = { xs: [1, 2] }
const same = a == b // warns: `==` on `R` compares every element of its list field `xs`
stdout.writeLine(same) // prints true
```

> Why: An `is` test that can never match is a warning, not an error, because element types are
> inferred from writes anywhere, so an error at the test would surface far from its cause.
> `deep-record-compare` names a compare that is structural ([expressions.md §E3.1](expressions.md#e3-1))
> where a reader from TypeScript expects identity, and a list field makes it cost every element.

The null-handling findings (`dead-coalesce-default`, `dead-coalesce-left`, `dead-optional-chain`,
`dead-non-null-assertion`, `dead-null-test`) read the operand's type where it is read, narrowing
included, as `dead-test` does. They are not reported at an instance of a generic or un-annotated
body, where the operand's type comes from its caller ([functions.md §T9.5](functions.md#t9-5)).

```vl
import { stdout } from "std:io"
function f(n: i32 | null): i32 {
  if n == null { return 1 }
  return n ?? 0 // warns: this `??` default is never used
}
const x = null
const y = x ?? 2 // warns: this `??` always takes its default
stdout.writeLine(f(3) + y) // prints 5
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
import { stdout } from "std:io"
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
stdout.writeLine(cells(64.0) + rounded(40.0) + shrink(8.0) + halved(4.0)) // prints 7
stdout.writeLine(maybe(40.0) ?? "null") // prints null
```

> Why: VL's integer cast is exact ([E8.1](expressions.md#e8-1)), so a quotient that other languages
> would truncate traps here; `/` and `%` are the operators that make a fraction from whole operands,
> and the warning names the rounding the author meant. The fact does not cross a call because the
> check carries no value facts across one, and a lint does not earn one. An assigned binding needs
> every assignment to hold a quotient because which assignment reaches the cast is a flow fact the
> finding does not track, and a warning on a quotient since overwritten would be false.

> Status: a failed `x != null` test and a write of `null` do not yet narrow `x` to `null`, so
> `dead-coalesce-left` and `dead-optional-chain` are silent there (D18722).

The set of findings may grow. A new finding is never an error, so it never refuses a
program that was legal.

```vl
import { stdout } from "std:io"
function f(a: i32) {
  let b = a // info: `b` is never reassigned
  if b > 0 {
    let b = 2 // warns: `b` shadows the `b` declared at 2:7
    return b
  }
  return b
}
stdout.writeLine(f(1)) // prints 2
```

<a id="d3-2"></a>**D3.2** A name that starts with `_` is intentionally unused. An unused variable, parameter
or function so named gets no finding.

```vl
import { stdout } from "std:io"
function f(_x: i32, y: i32) { // warns: Unused parameter `y`
  let _a = 1
  return 0
}
stdout.writeLine(f(1, 2)) // prints 0
```

> Why: The leading `_` already says the binding is unused on purpose; a finding that repeats it
> is noise.

<a id="d3-3"></a>**D3.3** A redundant-type hint is reported only on a `let` or `const` binding's annotation.
An annotation that is part of a signature, an exported binding's or a function's or lambda's
return, is never reported: it documents the API.

```vl
import { stdout } from "std:io"
export const k: i32 = 1
const j: i32 = 2 // hint: redundant type annotation: `j` is inferred as `i32`
function g(): i32 { return 3 }
stdout.writeLine(k + j + g()) // prints 6
```

<a id="d3-4"></a>**D3.4** A range with `step 0` is a check error, not a finding ([statements.md §S5.3](statements.md#s5-3)), and it
is reported once, with code `range-never-runs`.

<a id="d3-5"></a>**D3.5** `typeof x` and `typeof x.f` ([functions.md §T11](functions.md#t11)) are a read of
`x` and of its field `f` for every finding that reports a binding, function, import, container or
field unused, and a `typeof` annotation is never reported as `redundant-type`: it states that the
annotated place shares `x`'s type, which the inferred type alone does not say. The binding is
still evaluated; a `type` alias names a shape with no value.

```vl
import { stdout } from "std:io"
const defaults = { size: 3 }
const draft: typeof defaults = { size: 4 }
stdout.writeLine(draft.size) // prints 4
```

```vl
import { stdout } from "std:io"
const unused = { size: 3 } // warns: Unused variable `unused`
stdout.writeLine(1) // prints 1
```

> Why: An annotation that names another binding's type records a relation a later edit to that
> binding must keep, so removing it as redundant would lose it, and a binding kept for its type
> is used.

## <a id="d4"></a>D4. What `vl check` shows and when it fails

<a id="d4-1"></a>**D4.1** `vl check` fails when the program has a diagnostic at or above its gate. The gate
is `error` unless `--severity <s>` sets it to `warning`, `info` or `hint`. Without the
flag every severity is shown; with it, only the gate's severity and the ones above it.

```vl
import { stdout } from "std:io"
let x = 3
stdout.writeLine(x) // prints 3
```

`vl check` on this program shows one info and exits 0. `vl check --severity info` exits 1.
`vl check --severity warning` shows nothing and exits 0.

> Status: at `--severity info` or `hint` the summary of a failing file reads "Checked 1
> file, no errors." and does not name the gate it failed (D4068). At `--severity warning`
> it reads "Found 0 errors, 1 warning. (failing at severity warning)".

<a id="d4-2"></a>**D4.2** A file named on the command line reports the errors in the code its check
reads ([D4.7](#d4-7)), each labelled with the module it sits in. The findings of the modules of
its project are reported with its own; `--skip-imports` does not lint those modules. A dependency
([D4.7](#d4-7)) is not linted, and the run says so:
"(dependencies not linted — --include-std lints them)". `--include-std` lints the dependency code
the check reads. An error in any code the check reads is shown, whether or not its module is linted.

> Why: a dependency's findings are its own project's to act on, as Cargo caps a dependency's lints.
> The flag keeps its `std` name, which every dependency was before roots, so no script that passes
> it breaks; a second spelling for the same switch would be one too many.

> Status: a module under another root is linted, the note reads "(std: modules not linted —
> --include-std lints them)", and `--include-std` lints whole std modules (D19774).

<a id="d4-3"></a>**D4.3** `vl build`, `vl run` and `vl test` report errors and no findings.

<a id="d4-4"></a>**D4.4** `vl check --json` writes one record per diagnostic. Every record has `file`,
`severity`, `stage`, `line`, `col`, `endCol` and `message`. Two keys are optional: `code`
is present on a finding, holding its [D3.1](#d3-1) code, and absent on an error; `endLine` is
present only when the diagnostic's span ends on a later line. Lines and columns count from
1. `stage` is one of `read`, `import`, `parse`, `type`, `emit`, `validate`, `lint` and
`fix`.

<a id="d4-5"></a>**D4.5** `vl check --fix` applies the safe edits that findings offer: `let` to `const`,
removing a redundant annotation, removing an unused import (a whole import only from a
`std:` module, [modules.md §M6.1](modules.md#m6-1)), and adding the import an error names. When several
modules export the name, it adds the one whose export accepts the receiver's type, so
`xs.lastIndexOf(1)` on a list gets `std:array`'s and on a string `std:str`'s. It compiles the file before keeping each edit, and declines an
edit that would stop the file building.

<a id="d4-6"></a>**D4.6** A text report, plain or `--concise`, lists the findings first and the errors last,
each group in the order of the files the run checked, then line and column, so the errors stand
just above the `Found …` summary and its notes ([D4.2](#d4-2)). A shown finding that explains an
error (today only the discarded value of [D2.6](#d2-6)) prints immediately before the first error
it explains, when the run reports both. `--json` keeps file, line and column order. `vl build`,
`vl run` and `vl test` print no findings ([D4.3](#d4-3)), so their report is the errors alone.

```vl
import { stdout } from "std:io"
const unused = 1
const a: i32 = "x" // refused: `a`: expected i32, got "x"
stdout.writeLine(a)
```

`vl check --concise` on this program prints the warning for `unused`, then the error, then
`Found 1 error, 1 warning. (type error)`.

> Why: A reader often sees only the end of a report (a terminal's last screen, a tool that keeps
> the last lines), and the errors are what it must act on; a warning that explains an error is
> read with it. `--json` is read by a tool, which sorts or filters it itself, so it
> keeps position order.

<a id="d4-7"></a>**D4.7** A check reads all of its project and, of its dependencies, at most the code
the program can reach. The project is every module of the program (the entry and what it imports),
other than a module of std, whose root ([modules.md M3.7](modules.md#m3-7)) is the entry's root; a
module with no root belongs to the project of an entry with no root. A dependency is every other
module of the program. Of a dependency, the check reads every top-level statement and
declaration, and the body of every function the program can reach: one its reached code names, and one the compiler may choose for it by type (a method, an
operator, a getter, a template hole's renderer, a generic bound's witness). It reads at least
every body that can run, and every body that writes or delivers a top-level binding whose type
comes from what it is given ([statements.md S2.2](statements.md#s2-2)) when that binding is read, so a declaration's
type never depends on what its importer reaches ([modules.md M7.1](modules.md#m7-1)). An error in
the body of a dependency function the program cannot reach need not be reported, and the program
builds and runs. A module of std named as the entry is read whole.
Adding a `vl.json` or a `.git` entry to a directory makes its modules a dependency of a project
above it.

```vl
// file: lib/vl.json
// file: lib/lib.vl
export function used(): i32 { return 1 }
export function unused(): i32 { return "not a number" }
// file: app/vl.json
// file: app/main.vl
// diverges: D19774
import { stdout } from "std:io"
import { used } from "../lib/lib"

stdout.writeLine(used()) // prints 1
```

A function of the project is checked whether or not anything calls it:

```vl
import { stdout } from "std:io"
function unused(): i32 { return "not a number" } // refused: return: expected i32
stdout.writeLine(1)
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
import { stdout } from "std:io"
import { P } from "../lib/lib"

const p: P = { n: 1 }
stdout.writeLine(p.show())
```

> Why: a dependency is checked whole by its own project, and std by its own CI, so checking the
> bodies a program never calls costs every compile for nothing; an error in a body that neither
> runs nor types a declaration the program reads cannot change what the program does, so passing
> it costs no soundness ([D2.4](#d2-4) holds). Every imported module's top-level code runs
> ([modules.md M6.1](modules.md#m6-1)), so every dependency module is read; only bodies that
> neither run nor type a declaration the program reads are lazy. As Zig analyses only the
> declarations a program references, but only across the project boundary: a project's own code is
> checked whole, as a Rust crate is. Whether an unreached body's error is reported depends on how
> precisely the compiler finds what is reached, so the rule promises only that it need not be; a
> later compiler may read less, never more, so a program that checks keeps checking; for the same
> reason the project boundary may only move toward fewer project modules, since joining roots into
> one project would refuse programs like the first example.

**[planned]** A dependency module whose top level declares only functions and types, whose
imports are only of modules this rule also leaves unread, and whose exports only unreached bodies
use, is not read.

> Status: not built; every module of the graph is read whole, and every body is checked (D19774).
> It also needs [modules.md M7.1](modules.md#m7-1), not built: until then a body that passes an
> imported export to a function can type that export.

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

> Status: a refusal after `vl check` accepted the program exits 1 under `vl run`, `vl build` and
> `vl check --codegen` (D18605).

> Status: `vl build` ignores an unknown flag and exits 0, though it exits 2 with no input
> file (D4100); `vl check` and `vl run`
> exit 2. A file that cannot be read exits 2 under `vl check` and 1 under `vl run` and
> `vl build`.

<a id="d5-2"></a>**D5.2** A program that calls `exit(code)` from `std:process` ends at once, and `vl run`
exits with `code`. Output printed before the call is kept. When sending its held output fails,
the program exits with the failure's code instead ([std.md §STD3.6](std.md#std3-6)).

```vl
import { stdout } from "std:io"
import { exit } from "std:process"

stdout.writeLine(1) // prints 1
exit(5)
stdout.writeLine(2)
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
> pipe or a test runner captures, and the runner could report only the engine's `unreachable`. An
> import of its own is how a module tells its host anything, so every host, an embedder included,
> receives it apart. The stream is a one-way door: moving the reason back to stdout would
> change what a pipe or a pinned output of a failing program sees. The import is not: a host may
> supply an import a module does not declare.

> Status: most of `std:buffer`'s range checks (the views, `bufferRelease`) and two in `std:test`
> still trap with no reason (D18727).

```vl
import { stdout } from "std:io"
function f(a: i32, b: i32): i32 { return a / b }
stdout.writeLine(1) // prints 1
stdout.writeLine(f(4, 0)) // traps: integer divide by zero
```

```vl
import { stdout } from "std:io"
const x: i64 = 5000000000
stdout.writeLine(1) // prints 1
stdout.writeLine(x as! i32) // traps: as! i32 at 3:13: not exact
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
| a list index out of range | [records.md §T6.1](records.md#t6-1), [expressions.md §E12.1](expressions.md#e12-1) |
| `as!` on a value that does not fit | [expressions.md §E8](expressions.md#e8) |
| a read of a module binding before its initializer ran (today; **[planned]** a check error once the init-order check lands) | [statements.md §S3.2](statements.md#s3-2) |
| `x!` on `null` | [expressions.md §E8.8](expressions.md#e8-8) |
| `panic(msg)`, `__trap__(msg)`, or a call that returns `never` | [statements.md §S8.2](statements.md#s8-2) |
| a std function's checked precondition, such as `Buffer(n)` past the memory or `storeBytes` past a buffer's end | [std.md §STD2.4](std.md#std2-4), [std.md §STD3.3](std.md#std3-3) |

<a id="d6-3"></a>**D6.3** Float division by zero does not trap. It gives the IEEE result ([expressions.md
§E2.4](expressions.md#e2-4)). A float `/` or `%` whose divisor is a zero literal (`0.0`, `-0.0`, a parenthesised
zero) is a warning (`divide-by-zero`): "dividing by `0.0` gives Infinity or NaN". A named
or computed divisor never warns, and `std:math`'s `INFINITY` and `NAN` spell the values.

```vl
import { stdout } from "std:io"
stdout.writeLine(1.0 / 0.0) // prints Infinity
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

## <a id="d7"></a>D7. Suppression

<a id="d7-1"></a>**D7.1** No comment silences a finding. The `_` prefix ([D3.2](#d3-2)) is the only way to mark one
as intended, and it covers only unused names.

> Status: ROADMAP B17 plans `// vl-ignore <code>` for a line and `// vl-ignore-file
> <code>` for a file, at low priority.
