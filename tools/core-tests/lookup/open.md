# Lookups the spec leaves open, or that today's vl reads differently

Programs are in `open/`. "Today" is master at 2af084c933.

## Needs a choice

**1. A bound's method when the caller and the library both have one** (`q8.vl`)
```vl
// q8_m.vl
function show(self: i32): string { return "body" }
export function describe<T: { show(): string }>(x: T): string { return x.show() }
// q8.vl
function show(self: i32): string { return "caller" }
print(describe(3))
```
- Today: `body`.
- Pick: `caller`. T9.2 says a bound is met by a function "in scope at the call", so the function that meets it should be the one that runs. Otherwise a private helper added to a library changes its callers' answers. E11.6's "exactly what `x.f()` calls" can be read as the body's scope, so the two rules need one wording.
- Cost: an instance is keyed by the function that meets its bound too. D21093 needs that anyway.

**2. A record with more fields, and a function for a record with fewer** (`q13.vl`, `q13c.vl`)

Settled by PR #14107: `P`, and the function in scope wins.
```vl
type P = { x: i32 }
type Q = { x: i32, y: i32 }
function show(self: P): string { return "P" }
const q: Q = { x: 1, y: 2 }
print(q.show())
```
- Today: `P`. It even wins over a `show(self: Q)` exported beside `Q` in another module (`q13c.vl`). With both in scope it is `Q` (`q13b.vl`).
- By the text: refused. Each declared record is its own kind (M5.1), and "admission is by declared class, never by assignability" (E11.6).
- Pick: follow the text. It keeps one step ("same kind or not"), and `show(q)` still works. It refuses programs that run today, and I have not counted how many, so this may be one for Robert.

**3. A record typed without a name** (`q1.vl`, `q1c.vl`)
```vl
function show(self: string): string { return "string" }
type P = { x: i32 }
function show(self: P): string { return "P" }
const r = { x: 1 }
print(r.show())
```
- Today: `P`; refused when two record functions take the shape.
- Pick: as today. M5.1 gives an unnamed record every kind as a *parameter*; it needs a sentence for a receiver: "an unnamed record reaches the functions whose record type its shape fits, and more than one is refused".

**4. `if` over two named types of one shape** (`q15.vl`, `q15b.vl`)
```vl
const j = if c { p } else { s }   // p: P, s: S, both { x: i32 }, each with its own show
print(j.show())
```
- Today: `P`, and `S` when the arms are swapped, whichever arm runs. No error.
- Pick: names that differ leave the result without one, so `j.show()` is refused unless a `show` is in scope. M5.4 then settles the rest. This needs one sentence beside M5.4.

**5. A module's own function and a re-export of one name, for different kinds** (`q4.vl`)
```vl
export { size } from "./q4_s"                               // for strings
export function size(self: i32[]): string { return "list" }
```
- Today: refused, "a module exports one function per name". Two *own* functions of one name may both be exported (`q4b.vl`).
- Pick: allow it. M5.1 allows the pair in scope and M4.5 calls a re-export the same function.

**6. A method and a plain function of one name in one module** (`q3.vl`)
```vl
function area(w: i32, h: i32): i32 { return w * h }
function area(self: string): i32 { return self.length }
```
- Today: refused as redeclared. M5.1's text allows it.
- Pick: refuse. A plain call can't choose between two local functions, so nothing could call the first one. An imported method beside a local plain function stays allowed. M5.1 needs "among functions that take `self`". D18338 would then close as intended.

**7. An outer name hidden by a local `const`** (`q7.vl`, `q7b.vl`)
```vl
function f() {
  const trim = 5
  print(" a ".trim())
}
```
- Today: refused, "names a const, not a function".
- Pick: go on to the later steps, so this prints `a`. A name that can't take the receiver doesn't stop the search (E11.4), and an inner function for another type already behaves so (`q6b.vl`). An outer `trim` stays hidden (S3.3).

## A rule nearby settles it, no question needed

| Program | Today | The rule |
|---|---|---|
| `q2.vl`: `trim(text: string)` in scope, then `" a ".trim()` | refused, "not a method" | E11.4: a function without `self` is no method, so std's runs. **Today differs.** |
| `q10b.vl`: a hole over `type Color = "red" \| "blue"` with a `toString` | `red` | L7.3a: a declared union uses its renderer. **Today differs, with no error.** `i32 \| boolean` does use it. |
| `q12.vl`, `q12c.vl`: `type Q = P` in another module | P's module is searched, even when Q's exports a `show` | M5.4: the name it was written with, so Q's module only. **Today differs, with no error in `q12c.vl`.** |
| `q9b.vl`: built-in `indexOf` on a `new string` | runs | E11.6 step 3 names a built-in of `x`'s type and T10.2 gives a `new` type its own identity: refuse, as today does for `trim` and `abs` (`q9.vl`). The weakest of these. |
| `q10.vl`: a hole over `type Id = i32` with a `toString` | `3` | L7.3a: neither a record, a `new` type nor a union |
| `q11.vl`: a hole over a record typed without a name, or under another name | refused | L7.3a, "any other hole is refused" |
| `q1b.vl`: `r: { x: i32 } = p`, then `r.show()` | refused | M5.4: typed without the name |
| `q5.vl`: `show(3)` with two local `show` | refused | M5.1: only a method call chooses |
| `q6.vl`: an inner `show` for strings hides an outer one for numbers | refused | S3.3: the inner binding hides the outer |

## Settled (integrator, 2026-12-24 09:26Z)

By Robert's rule for open choices: the most consistent one, then the cheapest to build and run.

1. **The caller's `show`.** T9.2's "in scope at the call" means the call of the generic function. A method named in a bound is the function that met the bound; a method not named in a bound is looked up from the body, as now.
2. **Refused**, by M5.1's and E11.6's text. Count first: how many programs in tests/, std/, compiler/ and docs/ use it. More than a handful goes to Robert before chapter 4 builds it; either way it gets a row in changes-at-the-switch.md, part 2, with the count. The error names `show(q)`.
3. **As today**: an unnamed record reaches the functions whose record type its shape fits, and more than one is refused.
4. **The result has no name when the names differ.** Point 3 then decides: one `show` in scope that fits runs, two are refused. Never the first arm's.
5. **Allowed.**
6. **Refused.** D18338 closes as intended.
7. **The search goes on**, and prints `a`. The outer `trim` stays hidden.

The spec wording for 1, 3, 4, 6 and 7 comes with chapter 4, in one pull request for Robert. Today's compiler stays as it is.

Point 2 is counted: no program that runs today uses it, so it is refused without asking Robert. **Two declared records of one shape are one kind** (T10.1: they are one type), so a function in scope for either takes both (integrator, 2026-12-24 09:42Z).
