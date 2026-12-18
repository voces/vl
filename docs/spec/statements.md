# Statements

A statement runs for its effect. This chapter covers program structure, bindings and their
scope, `if`, the three loops, labels and `break`, `match`, `return`, and declarations inside
a body. The VALUE of an `if`, a `match`, a loop or a labelled block is in
[expressions.md](expressions.md) [§E13](expressions.md#e13). Assignment is in [§E7](expressions.md#e7) there.

## <a id="s1"></a>S1. Programs

<a id="s1-1"></a>**S1.1** A source file is a sequence of declarations and statements. The top-level
statements run in order when the program starts. A function declared at the top level is
visible in the whole file, above its declaration as well as below.

```vl
print(g())
function g(): i32 { return 7 }
print("end")
// prints 7, end
```

<a id="s1-2"></a>**S1.2** Statements are separated by a newline or a `;` ([lexical.md §L4.1](lexical.md#l4-1)). Any expression may
stand as a statement, and its value is discarded.

```vl
const a = 1; const b = 2; print(a + b) // prints 3
```

<a id="s1-3"></a>**S1.3** `return` is valid only inside a function. At the top level, directly or inside a
top-level `if`, loop or `match`, it is refused. `exit(code)` from `std:process` ends the
program.

```vl
const n = 3
if n > 0 { return } // refused: `return` is only valid inside a function
```

> Why: `return` names a function's exit and a module has none, as in JavaScript modules and Python.
> `exit(code)` from `std:process` already ends the program early, and reading the rest of the file
> as unreachable would be a second, silent meaning.

## <a id="s2"></a>S2. Bindings

<a id="s2-1"></a>**S2.1** `const` binds a name once. `let` binds a name that may be assigned again. Assigning
to a `const` is refused. A `const` fixes the binding, not the value: a field or element of
the value it holds can still be written.

```vl
const p = { x: 1 }
p.x = 5
print(p.x) // prints 5
```

```vl
const x = 1
x = 2 // refused: cannot reassign `const` x
```

A parameter is a `let`: the body may assign it, and the caller's value does not change.

```vl
function f(n: i32): i32 {
  n = n * 2
  return n
}
print(f(4)) // prints 8
```

> Why: `const` and `let` mean what they mean in JavaScript and TypeScript. Rebinding a name and
> writing data are separate: `const` fixes only the name, and read-only data is `readonly`.

<a id="s2-2"></a>**S2.2** A binding's type is its annotation when it has one, and otherwise its initialiser's
type. A `const` with neither is refused; a `let` with neither is typed by its assignments
(**[planned]**, [S2.3](#s2-3)). An unannotated binding's type does not depend on the order of its
declaration's uses: a binding whose type comes from what it is given (an empty list, a `Map()`, a
`let` bound to `null`, and a binding initialised by a string literal, [types.md §T2.7](types.md#t2-7)) takes the narrowest type that every write fits and every delivery accepts,
wherever they stand, and is refused when there is none (**[planned]**).

```vl
const x // refused: 'x' needs a type annotation or initializer
```

```vl
// diverges: D18607
function g(xs: f64[]): i32 { return xs.length }
const xs = []
xs.push(1)
print(g(xs)) // prints 1
```

```vl
function g(xs: f64[]): i32 { return xs.length }
function h(xs: i32[]): i32 { return xs.length }
const xs = []
print(g(xs))
print(h(xs)) // refused: argument 1: expected i32[], got f64[]
```

> Status: such a binding takes the type of its first write or delivery: `xs.push(1)` before
> `g(xs)` with `g(xs: f64[])` is refused, while the other order runs (D18607).

<a id="s2-3"></a>**S2.3** A `let` with an annotation may omit its initialiser. It must then be assigned on
every path before it is read. A closure may capture it before it is assigned; a
run point of the closure where it may still be unassigned is refused, as at the top level ([S3.2](#s3-2)).
Rust and Swift refuse the capture itself, which would refuse the closure example below that
prints 7, so refusing it later is a one-way door.

**[planned]** So may a `let` with no annotation. Its type comes from its assignments by the rule a
reassignment follows ([S2.4](#s2-4)): a literal adapts, widening as a literal-born `let` does
([types.md §T2.5](types.md#t2-5)); a typed value pins the type; and `null` joins in. A literal
integer and a literal float, two typed values of different types (an `i32` then an `i64`), or `i32`
and `string`, are refused. It is nullable only when `null` is assigned: a `let` is never implicitly
`null`. A closure that captures it before it is definitely assigned is refused, since the closure
would read it before its type is known. It exists so that a value chosen by branches needs no
annotation written ahead of it. The door is one-way: reversing it would refuse the example below.

```vl
function f(c: boolean): i32 {
  let x: i32
  if c { x = 1 } else { x = 2 }
  return x
}
print(f(true)) // prints 1
```

```vl
function f(c: boolean): i32 {
  let x: i32
  if c { x = 1 }
  return x // refused: `x` is used before it is assigned
}
```

```vl
// diverges: D18524
function g(c: boolean): i32 {
  let x
  if c { x = 1 } else { x = 2 }
  return x
}
print(g(true)) // prints 1
```

```vl
type P = { x: i32 }
function go() {
  let p: P
  const g = () => p.x
  p = { x: 7 }
  print(g()) // prints 7
}
go()
```

```vl
type P = { x: i32 }
function go() {
  let p: P
  const g = () => p.x
  print(g()) // refused: `p` may be read before it is assigned
  p = { x: 7 }
}
go()
```

**[planned]** A `let` with no initialiser whose annotation is a record type, or a type parameter
the function walks ([functions.md §T9.12](functions.md#t9-12)), is a record under construction
when a field of it is assigned where some field may be unassigned, or when it is finished; any
other such `let` is the first paragraph's, captures included.
- Its fields are assigned one at a time, `r.x = v`, or `r.[f] = v` in a walk over its type.
  Assigning `r` whole assigns every field. A field may be assigned again, and the last value is
  kept.
- Until every field is definitely assigned, `r` is not a value: it is not read, passed, captured,
  returned or delivered. `r.x` is read only where `x` is definitely assigned.
- Where every field is definitely assigned, `r` is the record from there on, and a later `r.x = v`
  is an ordinary field store into that one record, in a loop's later pass too
  ([records.md §T4.9](records.md#t4-9) applies to it).
- Where definite assignment cannot show every field, as after a loop, `finish r` finishes it at
  run time. `finish` is a prefix form whose operand is the binding's name. Its value is the
  record, of type `R | null` with `R` the annotation: the record when every field has been
  assigned, and `null` otherwise. After it, `r` is not used again, on a loop's next pass
  included.
- Until `r` is first used as a value nothing else can reach it, so its `readonly` fields are assigned
  this way too. A `readonly` field is assigned only where `r` has not been read, passed, captured,
  returned or delivered on any path before; after that, assigning it is refused.
- A function that reads a top-level record under construction follows [S3.2](#s3-2): a run point
  that can reach the read before every field is assigned is refused. A function that assigns a field of one is refused for
  now.
- A record type with a field that holds a function type is refused as a record under
  construction for now, as a walk that reads one is ([functions.md §T9.12](functions.md#t9-12)).

```vl
type P = { x: i32, y: i32 }
let p: P
p.y = 2
p.x = 1
print(p.x + p.y) // prints 3
```

```vl
type P = { x: i32, y: i32 }
function y(keys: string[]): i32 {
  let p: P
  for k in keys {
    if k == "x" { p.x = 1 } else if k == "y" { p.y = 2 }
  }
  return (finish p ?? { x: 0, y: -1 }).y
}
print(y(["y", "x"])) // prints 2
print(y(["x"])) // prints -1
```

```vl
type J = { run: () => i32 }
let j: J // refused: a record under construction holds no field of a function type yet
j.run = () => 1
```

```vl
type P = { x: i32, y: i32 }
const out: P[] = []
let p: P
for i in [1, 2] {
  p.x = i * 100
  p.y = i * 10
  out.push(p)
}
print(out[0].x + out[0].y) // prints 220
```

```vl
type P = { x: i32, y: i32 }
function half(): P {
  let p: P
  p.x = 1
  return p // refused: `p` is under construction, and `y` may be unassigned; finish it with `finish p`
}
```

> Why: The assignments type the binding by the rule that types a reassignment, so one rule covers a
> binding wherever its first value comes from. Refusing a join across kinds is the reversible
> choice: a cross-kind union can be admitted later without breaking a program.
>
> A record under construction is per-field state with no partial record a program can see, which
> is what a decoder that reads keys in any order needs: serde keeps one typed local per field for
> the same reason, and Swift lets no initialiser use `self` until every stored property is set.
> Since it is not a value until finished, it is one local and one assigned bit per field, and the
> record is built once. Finishing has its own word because `as?` converts a value
> ([expressions.md §E8](expressions.md#e8)) and a record under construction is not one. Unlike Swift, which initialises a constant
> property once, a field here, `readonly` included, may be assigned again: a loop cannot show a
> field is assigned once, and a run-time refusal would need an error channel of its own. A
> reader that refuses a repeat, as `JSON.parse` does not, keeps its own record of what it has
> seen. The door is one-way: reversing it would refuse the first example, and write-once would
> refuse a program that assigns a field twice. Refusing a function-typed field is reversible.
> Once complete it is one record, so a later store, on a loop's later pass too, writes that record
> and an alias sees it: reversing that, to a record built afresh each time it completes, changes
> what the loop example prints from 220 to 110.

> Cost: a record under construction is one local and one assigned bit per field until it is
> complete, and the record is built once, at the store that completes it. A record that one path
> reaches complete and another incomplete, as in a loop that completes it, keeps a built bit:
> each field store tests it, and a store where it may be set also writes the record. A record
> every path completes at the same store keeps no bit.

> Status: an unannotated `let` with no initialiser is refused today, "'x' needs a type
> annotation or initializer" (D18524). A record under construction over a closed record type
> runs as this rule says; it is built where a store completes it, so each field store before
> that tests a built bit when the record has one, and a call that reads a top-level one before
> it is complete is refused by [S3.2](#s3-2). A function that assigns a field of a
> top-level one is refused as the rule says; one whose annotation is a type parameter a function walks, and
> `r.[f] = v`, are not built yet (D18835). No scaling case holds the Cost line yet. A `readonly` field does not
> parse yet (D2101).

<a id="s2-4"></a>**S2.4** An unannotated binding initialised by a numeric literal takes its type from how it
is used. Each read of such a `const` is typed as the literal would be in its place
([types.md §T2.4](types.md#t2-4)). Such a `let` takes the type of what it is delivered to and what is stored
into it, within the kind its literal is spelled in ([types.md §T2.5](types.md#t2-5)).

```vl
const N = 7
const f: f64 = N
print(f / 2.0) // prints 3.5
```

```vl
let x = 0
x = 2.5 // refused: `x`: expected i32, got 2.5 — … — `x` is an integer (from `0`); write `let x = 0.0` to make it a float
```

> Why: Typing a literal binding from its uses lets `const N = 7` serve as an `f64` or an `i64`
> without an annotation. Only the width follows the uses and the kind follows the spelling, because
> letting operands re-type a value would turn `b / 3` into float division and refuse `i * 0.5`
> beside an index.

<a id="s2-5"></a>**S2.5** A `let` initialised with a generic function, or with a lambda whose parameters
are unannotated, keeps that generic type. Another generic function of the same shape may be
assigned to it. A concrete function is refused, with a fix that annotates the binding. A call
through it is typed by [functions.md §T9.14](functions.md#t9-14).

```vl
function inner<U>(u: U) { print(u) }
function cI32(n: i32) { print(n) }
let k = inner
k(1)
k("s")
k = cI32 // refused: cannot assign (i32) => void to `k`: it keeps the generic type of its initializer
```

> Why: A type parameter accepts any argument, so a concrete function stored in a generic binding
> would then be called at types it cannot take. Keeping the generic type, as TypeScript does,
> refuses the mistake at the write, and the fix is an annotation.

<a id="s2-6"></a>**S2.6** A record pattern `{ a, b: n }` may stand where `const` or `let` binds a name, and
in place of a `for` loop's first name (a list's or set's element, a map's key). Each name is bound
as the plain spelling would bind it, to what `v.a` reads (a field, a getter
([expressions.md §E11.5](expressions.md#e11-5)), or a built-in member such as `length`):
`const { a } = v` is `const a = v.a`, and in `for { a } in xs` each `a` is a fresh binding per
iteration that the body may assign, as the element variable is ([S5.5](#s5-5)). The value is
evaluated once, before any binding, and names are bound left to right. `{ a: n }` binds `n` to
`a`: in a pattern `:` renames, and a type annotation follows the whole pattern,
`const { a }: P = v`. A name the value's type has no member for is refused as the member read is,
and so is a name bound twice ([S3.3](#s3-3)). A pattern never tests and never fails at run time:
there are no list patterns, nested patterns, defaults or rests, and assigning to a pattern
(`{ a } = v`) stays refused.

```vl
const DIRS = [{ dx: 0, dy: 1 }, { dx: 1, dy: 0 }]
for { dx, dy } in DIRS { print(dx + dy) } // prints 1, 1
const { dx: ex } = DIRS[0]
print(ex) // prints 0
```

```vl
type P = { x: i32 }
const p: P = { x: 1 }
const { z } = p // refused: no field 'z' on P
```

```vl
const [a, b] = [1, 2] // refused: there are no list patterns; a list's length is not part of its type
```

> Why: a loop over small records reads the same fields on every line, and naming them once at
> the loop head says so; the pattern adds no meaning, so it is read as the member reads it spells.
> Unlike TypeScript (4.6 on), a bound discriminant does not narrow its siblings: the name is a
> member read, and a member read does not narrow the value it came from.
> Binding by name with no test is TypeScript's object destructuring and Rust's and OCaml's
> irrefutable record patterns; positional and tuple patterns (Kotlin, Swift, Zig) are left out
> with tuples ([records.md §T6.3](records.md#t6-3)). The door is one-way: removing patterns would
> refuse `const { dx } = DIRS[0]`.

## <a id="s3"></a>S3. Scope

<a id="s3-1"></a>**S3.1** A block `{ … }` opens a scope. A binding is visible from its declaration to the end
of the block that holds it. A read above the declaration is refused.

```vl
print(k) // refused: `k` is used before it is assigned
const k: i32 = 4
```

A top-level `const` with no annotation initialised by a constant
([expressions.md §E9.1](expressions.md#e9-1)) is the exception: every read of it computes that value at its own use type ([E9.1](expressions.md#e9-1)), so it may be read above its
declaration.

```vl
print(k) // prints 4
const k = 4
```

```vl
function f(): i32 { return a + 1 }
print(f()) // prints 6
const a = b - 1
const b = 2 * 3
```

> Why: such a `const` has no run-time initialisation, so no order can observe it. An annotated
> `const` is one value of its annotation rather than a literal typed at each read ([E9.1](expressions.md#e9-1)), so it is
> initialised where it stands; unlike Go's and Rust's typed constants, it is not order-free. A
> local `const` keeps source order, as Go's does. The door is one-way: reversing it would refuse
> the examples above that print.

<a id="s3-2"></a>**S3.2** A function may read or write a top-level binding declared below it. Top-level code
may run the function only where the binding is already initialised.
- A **run point** is where top-level code can start a function body: a call that resolves to a
  function, an operator, a getter, a method or a template hole's renderer; a function value escaping (passed, returned, or
  stored anywhere but a `const` that is only called by name); and the end of the top level, after
  which the host may call any entry-module export.
- At a run point, every top-level binding that the function, or any function it can call, reads
  or writes must be initialised on every path to that point, as definite assignment decides it
  ([S2.3](#s2-3)). Otherwise the program is refused at the run point, naming the binding, where it
  is initialised, the calls that reach it, and why [S3.6](#s3-6) cannot move it.
- Every call written counts, whether or not it runs; no condition is evaluated, a literal `false`
  included.
- A `let` with no initialiser is initialised only where top-level code assigns it; an assignment
  inside a function does not count, though it is not refused either: assigning a `let` that has no
  value yet cannot observe one. A store into part of a binding, such as a field or an element,
  reads the binding first. A `const` [S3.1](#s3-1) lets be read above its declaration is
  initialised from the start.
- A function value whose only escape is into its own binding's initialiser, as a field, element
  or tuple part of that literal at any depth and not passed to a call or stored elsewhere, can
  run only through that binding, so the binding counts as initialised at that run point; every
  other binding it reaches is graded there as usual.
- A run point that can reach a call of an `extern` function, directly or through any function it
  calls, also runs every entry-module export, since the host may call one back. An `extern` counts
  only if its host contract may call back: no std host function does
  ([std.md STD2.7](std.md#std2-7)), so `const t0 = nowMillis()` is not such a run point. An
  `extern` naming a host import that a std module declares is that std function, whoever declares
  it; any other `extern` a program declares counts.
- Inside a function body, the rule applies the same way to a binding of that body that a local
  function or closure reads: a `let` with no initialiser ([S2.3](#s2-3)), or a binding declared
  below the local function ([S9.1](#s9-1)).

```vl
function f(): i32 { return k + 1 }
const k = [1, 2].length
print(f()) // prints 3
```

```vl
function f(): i32 { return k + 1 }
function g(): i32 {
  print("g")
  return 2
}
print(f()) // refused: `k` may be read before its initializer runs
const k = g()
```

```vl
function rd(): i32 { return n }
function maybe(b: boolean) {
  if b { print(rd()) }
}
maybe(false) // refused: `n` may be read before it is assigned
let n: i32
n = 1
print(n)
```

```vl
let n: i32
function fill() { n = 5 }
function rd(): i32 { return n }
fill()
print(rd()) // refused: `n` may be read before it is assigned
```

```vl
function f(): i32 { return x.n * 2 }
const x = { n: 3, g: f }
print(x.g()) // prints 6
```

```vl
function w() { g.push(5) }
w() // refused: `g` may be written before its initializer runs
const g = [1, 2]
print(g.length)
```

> Why: Acceptance is decided from the text a reader sees: which bindings a function reaches and
> where top-level code calls it, with no condition evaluated and no other function's assignments
> counted, as definite assignment within one body already decides. Go orders package
> initialisers by dependency and refuses only a cycle; Swift initialises a global lazily on first
> access; TypeScript does not report a call before the declaration, which throws at run time. VL
> refuses at check, then rescues by [S3.6](#s3-6). A trap on a read that only a rare path reaches
> is the bug the check exists to prevent. Unlike Go, which counts a function named in `x`'s
> initialiser as reading what its body reads and refuses `x` as a cycle, a function stored only in
> `x` can run only after `x` exists, so VL accepts it. The own-literal, std-host and
> in-function-assignment clauses are one-way doors: reversing any would refuse a program that
> runs, such as the example that prints 6, or `const t0 = nowMillis()` above a binding an export
> reads.

> Status: an optional call (`m?.f()`), a user `[]=` store and a local's method-syntax call in a
> body are not graded yet and trap at run time (D19917); a local of a top-level `if`, `while` or
> `{}` block is not graded and reads its zero value (D19952). A call through a field (`x.g()`) is
> not a run point yet, so a function stored in its own binding's literal has the other bindings
> it reaches graded where it is stored, which refuses some programs that would run (D19951).

<a id="s3-3"></a>**S3.3** Two bindings of one name in one scope are refused. A binding in an inner block or
an inner function may reuse an outer name, and hides the outer binding until its block ends.
The parameters of a function and the bindings directly in its body are one scope.

```vl
const x = 1
if true {
  const x = "s"
  print(x) // prints s
}
print(x) // prints 1
```

```vl
function f(x: i32): i32 {
  const x = 2 // refused: redeclared x
  return x
}
```

A function declared directly in the body counts the same way. A function declared in an
inner block may reuse the parameter's name. Two `type`s of one name declared in one scope, a block
or the module, are refused the same way, in the type namespace. A `for` loop's variable lives in a scope that
encloses its body, so a declaration of the same name inside the body hides it, as one in an inner
block would, and is not a redeclaration.

```vl
for i in 0 until 1 {
  const i = 10
  print(i) // prints 10
}
```

```vl
function outer(f: i32): i32 {
  function f(): i32 { return 2 } // refused: redeclared f: the parameter `f` and the function `f` declared in the same body are one scope
  return f()
}
```

> Why: A name has one binding per scope, so reading a name never needs overload resolution, and a
> parameter and a function declared directly in the body bind into that one scope. An inner block or
> function opens a new scope, so it may hide an outer name.

<a id="s3-4"></a>**S3.4** A block standing as a statement runs its body once, in a new scope. An empty block
`{}` as a statement is refused, since it does nothing. Where a value is expected, `{}` is
an empty block, and the empty record is written `({})`.

```vl
function f() {
  {
    print(1)
  }
}
f() // prints 1
```

```vl
function f() {
  {} // refused: an empty block does nothing; remove it
  print(1)
}
```

> Why: An empty block as a statement does nothing at all, so writing one is a mistake, most often an
> empty record meant as a value. Braces in statement position open a block, so the empty record is
> spelled `({})` to say which one is meant.

<a id="s3-5"></a>**S3.5** Where a body, branch or arm may hold a block or an object literal, braces whose
first token is a name followed by `:` or `,` hold an object. In an `if` or `match` arm, a lone
`{ name }` is a block whose value is `name`; after a lambda's `=>` it is an object
([expressions.md §E13.1](expressions.md#e13-1)).

> Why: No statement is followed by a comma, so braces opening with `name,` can only be an object,
> and reading them so changes no program's meaning. A lone `{ name }` in an `if` or `match` arm is a
> legal block that reads naturally as one, so it stays a block; after a lambda's `=>` a block
> returns a value only through `return`, so there it is read as the object it was meant to be.

<a id="s3-6"></a>**S3.6** Where [S3.2](#s3-2) would refuse a read, the top-level declaration it needs
runs earlier instead: just before the top-level statement that holds the run point. It moves only
when all of these hold:
- the declaration has an initialiser, and the initialiser has no effect: it writes nothing it did
  not create, calls no host function (so does not print), and calls no function value;
- every binding the initialiser needs is initialised at the new place, a binding moved by this
  rule included;
- nothing between the two places writes the binding or a `let` the initialiser reads.

Inside a function body the same rule moves a local declaration that a local function reads
([S9.1](#s9-1)), within that body. Moved declarations run in the order their initialisers need,
and otherwise in source order. A program [S3.2](#s3-2) accepts as written runs as written.
Nothing else moves: not a statement, not a declaration with no initialiser, and not one in
another module ([modules.md §M6.1](modules.md#m6-1) already runs those first). A write before the
declaration is never rescued. A move is silent. An initialiser that can trap, or does not end,
may still move above output: the source order is refused, so there is no earlier behaviour to
keep.

```vl
function f(): i32 { return k + 1 }
print(f()) // prints 3
const k = [1, 2].length
```

```vl
function four(): i32 { return 4 }
function rd(): i32 { return n }
print("start")
const k = rd()
const n = four()
print(k) // prints start, 4
```

> Why: The rule is the ruling's own: "Initializers are also reordered at compile time wherever
> that preserves behaviour, for globals and for locals." Moving only what the source order
> refuses keeps every accepted program's order its text,
> and accepts the program its author evidently meant; an initialiser with no effect has no
> observable time, so running it early changes no output. Moving a write's target would change
> the value the program prints, so a write stays refused. Go orders every package initialiser by
> dependency; this rule moves only what would otherwise be refused. The door is one-way: reversing
> it would refuse both examples above.

## <a id="s4"></a>S4. `if`

<a id="s4-1"></a>**S4.1** `if c { … }` runs its block when `c` is true. `c` must be a `boolean`; there is no
truthiness. Braces are required around every body. `else { … }` and `else if` follow the
closing brace, on the same line or the next.

```vl
const n = 2
if n == 1 { print("a") } else if n == 2 { print("b") } else { print("c") } // prints b
```

```vl
if 1 { print(1) } // refused: if-condition: expected boolean, got 1
```

```vl
if false { print(1) } else print(2) // refused: an `else` body requires braces: `else { … }`
```

> Why: Braces are the one body spelling, so the rule a reader learns from `if c print(1)` being
> refused also holds for the `else` on the next line, and no branch keyword doubles as an
> identifier. A chain is `else` followed by another `if`, as in C, Rust and JavaScript; a fused
> `elseif` keyword would be a second spelling of the same tree.

## <a id="s5"></a>S5. Loops

<a id="s5-1"></a>**S5.1** `while c { … }` runs its block while `c` is true. `c` must be a `boolean`. There
is no `do … while`.

```vl
let n = 0
while n < 3 { n += 1 }
print(n) // prints 3
```

<a id="s5-2"></a>**S5.2** `for i in a to b { … }` counts `i` from `a` to `b` inclusive. `a until b` stops
before `b`. `step s` sets the increment, which may be negative. The bounds and the step
are `i32`, and each is evaluated once, before the first iteration.

```vl
for i in 0 until 3 { print(i) } // prints 0, 1, 2
for i in 0 to 6 step 2 { print(i) } // prints 0, 2, 4, 6
for i in 3 to 0 step -1 { print(i) } // prints 3, 2, 1, 0
```

```vl
const n: i64 = 3
for i in 0 to n { print(i) } // refused: for-range end: expected i32, got i64
```

> Why: `to` stays inclusive because the word reads inclusive in English, but index iteration wants
> the half-open span, so the exclusive form is a second keyword, `until`, as Kotlin spells it,
> rather than a new meaning for `to`.

<a id="s5-3"></a>**S5.3** A range whose bounds and step are all constants ([expressions.md §E9.1](expressions.md#e9-1)), and whose direction contradicts
its step, is refused, and so is a constant step of 0. Nothing else about a range's emptiness is refused:
`a to a` runs once, and an empty constant range such as `a until a` runs zero times. A range
computed at run time that cannot run runs zero times. Accepting an empty constant range is
one-way: refusing it later would break the `2 until 2` example below.

```vl
for i in 3 to 0 { print(i) } // refused: this range never runs: `3 to 0` counts up (step 1) from a start above its end
```

```vl
const xs = [1]
for i in 3 until xs.length { print(i) }
print("done") // prints done
```

> Why: A constant range that cannot run is a mistake whose wrong answer is confident and silent,
> so it is an error, not a warning `vl run` would never show. A range computed at run time still
> runs zero times, because that is how an inclusive range spells a possibly empty span, and an
> empty constant range such as `a until a` is that span written out.

```vl
for i in 2 until 2 { print(i) }
print("done") // prints done
```

> Status: only literal bounds and steps are checked: a bound or step that is a named constant is
> not, so `const hi = 0` then `for i in 3 to hi` runs zero times (D18601).

> Why: a constant is one value wherever it is written, so `3 to hi` with `const hi = 0` is the
> same range as `3 to 0` and gets the same answer.

<a id="s5-4"></a>**S5.4** A range's variable is a fresh binding for each iteration. The body may assign it,
and the next iteration steps from the assigned value.

```vl
for i in 0 to 5 {
  print(i)
  i = i + 2
}
// prints 0, 3
```

<a id="s5-5"></a>**S5.5** `for x in xs { … }` runs its block once per element of the list `xs`, in order.
`for x, i in xs` also binds the element's index. `xs` is evaluated once. The length is
read at every step, so an element pushed during the walk is visited.

```vl
for x, i in [10, 20] { print(x + i) } // prints 10, 21
```

The element variable may be assigned. The assignment does not write the list.

```vl
const xs = [1, 2]
for x in xs {
  x = x * 10
  print(x)
}
print(xs[0])
// prints 10, 20, 1
```

```vl
const xs = [1, 2]
for x in xs {
  if x == 1 { xs.push(9) }
  print(x)
}
// prints 1, 2, 9
```

<a id="s5-6"></a>**S5.6** `for k in m` walks a map's keys in insertion order, and `for k, v in m` its keys and
values. `for v in s` walks a `Set` in insertion order. A walk whose body deletes from or
inserts into the collection it walks behaves like a JavaScript `Map` walk: an entry deleted
before the walk reaches it is skipped, and an entry inserted during the walk is visited.

```vl
const m = Map<string, i32>()
m.set("a", 1)
m.set("b", 2)
for k in m { m.delete(k) }
print(m.length) // prints 0
```

> Why: Mutating a map during its own walk is common, and JavaScript `Map` already defines the answer
> users expect: every live entry is visited once, a deleted one is skipped, an inserted one is
> visited. Left undefined, a delete could compact entries under the walk's cursor and skip live
> keys.

`m.keys()` and `m.values()` return a new list of the map's keys or values at the call. A walk
over one is a list walk ([S5.5](#s5-5)) and does not see a later insert into the map; to see
inserts, walk the map itself. The rule is one-way: making the walk live later would change
the example below to print `a` and `b`.

```vl
const m = Map<string, i32>()
m.set("a", 1)
for k in m.keys() {
  m.set("b", 2)
  print(k) // prints a
}
print(m.length) // prints 2
```

> Why: a returned list is a list, so one rule covers every spelling: `for k in m.keys()` and
> `const ks = m.keys(); for k in ks` walk the same thing.

<a id="s5-7"></a>**S5.7** `for c in s` over a `string` walks its code points, each an `i32`. `s.codePoints()`
is the same walk kept as a list.

```vl
for c in "ab" { print(c) } // prints 97, 98
```

```vl
import { codePoints } from "std:str"

for c in "ab".codePoints() {
  print(c) // prints 97, 98
}
```

> Why: Go makes the same split: `range` yields code points and `s[i]` a byte. Removing the loop
> would break existing programs, std included, and a future character type can replace the bare
> `i32` element without touching the loop.

<a id="s5-8"></a>**S5.8** A loop variable, and a binding declared in a loop body, is a new binding in each
iteration. A closure created in one iteration keeps that iteration's value.

```vl
const fs: (() => i32)[] = []
for i in 0 to 2 { fs.push(() => i) }
print(fs[0]()) // prints 0
print(fs[2]()) // prints 2
```

> Why: Closures capture variables by reference, as in JavaScript, Swift and Go, so one loop variable
> shared by every iteration would leave every closure seeing its last value. A fresh binding per
> iteration, as JavaScript's `let` in a `for` gives, keeps each closure's own value.

## <a id="s6"></a>S6. Labels, `break` and `continue`

<a id="s6-1"></a>**S6.1** `break` leaves the innermost loop. `continue` starts its next iteration. Either is
refused outside a loop of the same function; a `break` in a lambda does not reach a loop
around the lambda.

```vl
let i = 0
while i < 6 {
  i += 1
  if i % 2 == 0 { continue }
  if i == 5 { break }
  print(i)
}
// prints 1, 3
```

```vl
function f() { break } // refused: `break` is not inside a loop or labelled block of this function
```

<a id="s6-2"></a>**S6.2** A label `@name` stands before a `while`, a `for` or a `{` on the same line. The
jump names it with the same token: `break @name`, `continue @name`. A label names only a
loop or block that the jump is written inside.

```vl
@outer for i in 0 until 3 {
  for j in 0 until 3 {
    if j == 1 { continue @outer }
    if i == 2 { break @outer }
    print(i * 10 + j)
  }
}
// prints 0, 10
```

<a id="s6-3"></a>**S6.3** `@B { … }` is a labelled block. It runs once, and `break @B` leaves it early.
`continue @B` is refused. A bare `break` or `continue` whose way to its loop crosses a
labelled block is refused: inside a block, a jump names the frame it leaves.

```vl
const bad = true
@B {
  print("a")
  if bad { break @B }
  print("b")
}
print("c")
// prints a, c
```

```vl
for i in 0 to 3 {
  @B {
    if i == 1 { break } // refused: inside labelled block `@B`: write `break @B` to leave the block, or label the loop and write `break @L`
  }
}
```

The spellings before the 2026-09-30 ruling, `B: { … }`, `L: while`, `break :B` and
`continue :L`, are refused with the spelling that replaces them.

> Why: A label and a value share the operand slot after `break`, so the label carries its own mark
> and `break v` stays the short form. A bare jump never targets a block, as Rust's E0695 also
> refuses, so a block cannot silently capture a `break` meant for the loop around it.

<a id="s6-4"></a>**S6.4** `break v` leaves a loop with the value `v`, and the loop is then an
expression. The type is the join of its `break` values. A `while` or `for` that can end without a
`break v` adds `null`. `while true`, with the literal `true`, cannot end that way and does not add
`null`. A `break` whose value is `void` is refused. `break @L v` leaves the loop labelled `@L` with
`v`; the labelled loop's type joins every `break` value that targets it. A labelled block takes
`break @B v` the same way ([expressions.md §E13.4](expressions.md#e13-4)). A loop's value comes only
from `break`.

```vl
const xs = [3, 12, 40]
const found = for x in xs {
  if x > 10 { break x }
}
print(found) // prints 12
```

```vl
let i = 0
const v: i32 = while true {
  i += 1
  if i == 4 { break i * 2 }
}
print(v) // prints 8
```

```vl
let i = 0
const v: i32 = while i < 9 { // refused: `v`: expected i32, got i32 | null
  i += 1
  if i == 4 { break i }
}
```

```vl
const xs = [1, 5, 9]
const v = @L for x in xs {
  for y in xs {
    if x * y == 45 { break @L x }
  }
}
print(v) // prints 5
```

> Why: A `while` or `for` whose condition fails has produced no value, and `null` is VL's absence,
> as for an else-less `if` used as a value. `while true` cannot run out, so adding `null` would
> force an unwrap that never fires on every search loop; the test is the literal `true`, not flow
> analysis. A loop body runs zero or more times and has no single tail, so its value comes only from
> `break`.

## <a id="s7"></a>S7. `match`

<a id="s7-1"></a>**S7.1** `match s { p => e, … }` runs the first arm whose pattern matches `s`. There is no
fallthrough. Arms are separated by a comma or a newline. An arm's body is an expression or
a block. `s` is evaluated once. In an arm, `s` reads at the facts of its patterns matching and of
every earlier arm's failing, as an `if` chain testing them in order gives them: a literal pattern
`p` as `s == p` ([narrowing.md §N2.3](narrowing.md#n2-3)), `null` as `s == null`
([narrowing.md §N2.1](narrowing.md#n2-1)), a type pattern `T` as `s is T`
([narrowing.md §N2.2](narrowing.md#n2-2)), and `_` the earlier arms' failing alone. Where `s` is
a record's literal-typed field, the record narrows with it ([narrowing.md §N2.4](narrowing.md#n2-4)).

```vl
let n = 0
function next(): i32 { n += 1; return n }
match next() {
  1 => print("one")
  _ => print("other")
}
print(n) // prints one, 1
```

```vl
type M = { kind: "m", x: i32 }
type Q = { kind: "q" }
type R = { kind: "r", y: i32 }
function f(c: M | Q | R): i32 {
  return match c.kind {
    "m" => c.x
    "q" => 0
    _ => c.y
  }
}
print(f({ kind: "r", y: 7 })) // prints 7
```

```vl
type M = { kind: "m", x: i32 }
type Q = { kind: "q" }
type R = { kind: "r", y: i32 }
function f(c: M | Q | R): i32 {
  return match c.kind {
    "m" => c.x
    _ => c.y // refused: field 'y' is not on every member of Q | R
  }
}
```

> Why: a `match` is an `if` chain over its arms ([narrowing.md §N4.2](narrowing.md#n4-2)), so an
> arm reads what the matching `if` branch would. The door is one-way: the example above the refused one compiles,
> and would be refused if an arm stopped reading the earlier arms' failing.

<a id="s7-2"></a>**S7.2** The scrutinee is a union, an integer, a string or a `boolean` ([types.md §T3.2](types.md#t3-2)). A
float scrutinee is refused. Over an integer or a string the patterns are literals of its type, compared by
value (a string byte for byte), and a `_` arm is required: the set of values is open. A
literal named twice is a redundant arm ([S7.7](#s7-7)).
A type parameter, an `infer` name or a walk name as the scrutinee is a type match
([functions.md §T9.11](functions.md#t9-11)).

```vl
function f(s: string): i32 {
  return match s {
    "a" => 1
    "b" | "c" => 2
    _ => 0
  }
}
print(f("c")) // prints 2
```

```vl
function f(x: f64): i32 {
  return match x { // refused: match scrutinee: expected a union, an integer or a string, got f64
    1.5 => 1
    _ => 2
  }
}
```

> Status: a `boolean` scrutinee is refused; `true` and `false` are not patterns today (D18502).

```vl
// diverges: D18502
function f(b: boolean): i32 {
  return match b {
    true => 1,
    false => 0,
  }
}
print(f(true)) // prints 1
```

<a id="s7-3"></a>**S7.3** Over a literal union the patterns are its literals. `p | q` matches either. A
`match` over a closed set must cover every member, or have a `_` arm.

```vl
type K = "a" | "b" | "c"
function f(k: K): i32 {
  return match k {
    "a" => 1
    "b" | "c" => 2
  }
}
print(f("c")) // prints 2
```

```vl
type K = "a" | "b" | "c"
function f(k: K): i32 {
  return match k { // refused: non-exhaustive match — missing "c" (add the arm or a `_`)
    "a" => 1
    "b" => 2
  }
}
```

<a id="s7-4"></a>**S7.4** Over a union of types the patterns are type names, and `null` for a nullable
scrutinee. An arm narrows the scrutinee as [S7.1](#s7-1) says; a type pattern `T` narrows it to the
members that fit `T`. `T{a, b: c}` reads
fields into arm-local constants: `a` binds field `a`, and `c` binds field `b`.

```vl
type Move = { kind: "m", x: i32, y: i32 }
type Quit = { kind: "q" }
type Cmd = Move | Quit
function f(c: Cmd): i32 {
  return match c {
    Move{x, y: b} => x + b
    Quit => 0
  }
}
print(f({ kind: "m", x: 2, y: 5 })) // prints 7
```

```vl
function f(x: i32 | null): i32 {
  return match x {
    null => 0
    i32 => x + 1
  }
}
print(f(4)) // prints 5
```

A scrutinee a narrowing left one member of its declared union takes that member's patterns
([S7.2](#s7-2), [S7.5](#s7-5)); where an arm is a type pattern, the patterns are its declared union's
member types. Over any narrowed scrutinee, in every vocabulary, a pattern that only a member the
narrowing excluded could match (a type, a literal, a `const` or `null`) is accepted and never
matches: the `dead-test` warning ([narrowing.md §N2.3](narrowing.md#n2-3),
[diagnostics.md §D3.1](diagnostics.md#d3-1)). A pattern no member of the declared union could
match is refused as it is without the narrowing. Accepting such a pattern is one-way: refusing it
later would break the third example below.

```vl
function f(x: i32 | null): i32 {
  if x == null { return 0 }
  return match x { 1 => 10, 2 => 20, _ => 30 }
}
print(f(2)) // prints 20
```

```vl
function g(n: i32): string {
  let x: i32 | string = n
  return match x {
    i32 => "int"
    string => "str" // warns: match pattern `string` can never match a value of type i32 here
  }
}
print(g(1)) // prints int
```

```vl
function h(x: "a" | "b" | null): i32 {
  if x == null { return 0 }
  return match x {
    "a" => 1
    null => 5 // warns: match pattern `null` can never match a value of type "a" | "b" here
    _ => 2
  }
}
print(h("b")) // prints 2
```

```vl
function k(x: "a" | "b" | null): i32 {
  if x == null { return 0 }
  return match x {
    "a" => 1
    "z" => 5 // refused: match pattern "z" is not a member of "a" | "b"
    _ => 2
  }
}
```

> Why: an impossibility only a narrowing proves is dead code, not a program the design forbids, so
> a refusal reads the declared type alone and a guard added above a `match` never breaks its arms.
> TypeScript refuses such a case at the narrowed type; VL warns, as Rust and OCaml do for an
> unreachable pattern.

<a id="s7-5"></a>**S7.5** Over an `i32` or `i64` scrutinee the patterns are integer literals of its type,
negative ones included, and the `_` arm is required. `0x10` and `16` are the same pattern.

```vl
function f(n: i32): string {
  return match n {
    0x10 => "sixteen"
    1 | 2 => "small"
    -1 => "neg"
    _ => "other"
  }
}
print(f(16)) // prints sixteen
print(f(-1)) // prints neg
```

```vl
function f(n: i32): i32 {
  return match n { // refused: non-exhaustive match — an integer `match` needs a `_` arm
    0 => 1
  }
}
```

> Why: An integer type has too many values to list, so the `_` arm is the whole of exhaustiveness
> for an integer `match`; without it, the scrutinee kind most likely to grow a case could fall
> through. Float scrutinees are not admitted, because dispatching on float equality is a trap.

<a id="s7-6"></a>**S7.6** A `const` whose initialiser is a literal is a pattern, and matches its value. Any
other bare name that is not a type is refused. An unannotated such `const` reads as its literal
wherever it is used ([S2.4](#s2-4)), so as a pattern it is read in the scrutinee's context exactly
as the literal written there is ([T2.3](types.md#t2-3)), and is refused where that literal would be
([S7.4](#s7-4)). An annotated one is its value at its annotation ([E9.1](expressions.md#e9-1)).
The door is one-way: reading `W` below at its default width would refuse the second example and
change which `i64` value `W` matches.

```vl
const MAGIC = 7
const ROOT = 9
function f(n: i32): string {
  return match n {
    MAGIC => "magic"
    ROOT => "root"
    _ => "?"
  }
}
print(f(9)) // prints root
```

```vl
const W = 0xFFFFFFFF
function g(h: 4294967295 | "s"): string {
  return match h { W => "wide", "s" => "s" } // W is 4294967295 here, as `0xFFFFFFFF` is
}
print(g(4294967295)) // prints wide
print(W) // prints -1
```

```vl
const W = 0xFFFFFFFF
function g(h: 4294967295 | i32): string {
  return match h { W => "w", _ => "o" } // refused: match pattern `W` (0xFFFFFFFF) is not a member of 4294967295 | i32
}
```

```vl
function f(n: i32): string {
  return match n {
    MAGICK => "magic" // refused: unknown name `MAGICK` in match pattern
    _ => "?"
  }
}
```

> Why: VL has no binding patterns, so a bare name in a pattern has no meaning other than a type or a
> constant. Refusing any other name closes Rust's hazard where renaming a constant silently turns
> its arm into a catch-all binding. A literal `const` reads as its literal in a pattern as it does
> at a typed destination (`const z: i64 = W` is 4294967295), so naming a literal never changes what
> it matches; Go's untyped constants read the same way, where Rust, Kotlin and Swift fix a
> constant's type where it is declared, as an annotation does here. With no context, `print(W)`, it
> keeps its default width.

<a id="s7-7"></a>**S7.7** An arm that earlier arms already cover (a type arm by the members that fit its type, so a
record arm after the arm of a record type it is assignable to; a literal arm by its value, so
`0x10` after `16`) warns, and so does an
arm after `_`, and so does a `_` after arms that already cover every member: each is dead code,
not a program the design forbids. The last of these matters most: such a `_` would silently
absorb a member added to the type later, which the exhaustiveness check would otherwise report.
Accepting a dead arm is one-way: refusing it later would break a program such as the first
example below.

```vl
function f(n: i32): i32 {
  return match n {
    16 => 1
    0x10 => 2 // warns: redundant match arm: `0x10` is already covered
    _ => 3
  }
}
print(f(16)) // prints 1
```

```vl
type A = { x: i32 }
type B = { x: i32, y: i32 }
function f(v: A | B): i32 {
  return match v {
    A => 1
    B => v.y // warns: redundant match arm: `B` is already covered
  }
}
print(f({ x: 1, y: 2 })) // prints 1
```

```vl
type A = { x: i32 }
type B = { x: i32, y: i32 }
function f(v: A | B): i32 {
  return match v {
    B => v.y
    A => v.x
  }
}
print(f({ x: 1, y: 2 })) // prints 2
```

```vl
function f(n: i32): i32 {
  return match n {
    _ => 0
    // diverges: D18491
    1 => 1 // warns: redundant match arm
  }
}
print(f(1)) // prints 0
```

```vl
type D = "a" | "b"
function f(d: D): i32 {
  return match d {
    "a" => 1
    "b" => 2
    // diverges: D18509
    _ => 3 // warns: unreachable
  }
}
print(f("a")) // prints 1
```

> Status: an arm after `_` is refused, "unreachable match arm — the `_` wildcard must be the last
> arm" (D18491); a `_` after full coverage is silent (D18509).

## <a id="s8"></a>S8. `return` and `never`

<a id="s8-1"></a>**S8.1** `return e` leaves the function with `e`, and a bare `return` leaves a function that
returns nothing. A function with a declared non-`void` return type must return a value on
every path, unless its return type admits `null`, where falling off the end returns `null`.
A block body returns a value only through `return` ([expressions.md §E13.1](expressions.md#e13-1)).

```vl
function f(c: boolean): i32 {
  if c { return 1 } // refused: not all code paths return a value in 'f'
}
```

```vl
function f(): i32 { return } // refused: return needs a value of type i32
```

Code after a `return` in the same block is legal. It never runs, and `vl check` warns.

```vl
function f(): i32 {
  return 1
  print("never")
}
print(f()) // prints 1
```

<a id="s8-2"></a>**S8.2** A call to `__trap__()`, or to a function whose result is `never` (a declaration, an
`extern function` or a function-typed value), ends its path, and so does a `while true` that no
`break` leaves. Code after it is unreachable, and a path that ends in it needs no `return`.
`never` is legal only as a result ([T1.5](types.md#t1-5)), and a `never` function must end every path in such
a call or loop.

A program stops on a bug with `panic(msg)` from `std:panic`. It stops with
`panic at <file>:<line>:<col>: <msg>` as its trap reason ([diagnostics.md §D6.1](diagnostics.md#d6-1)), naming its call site,
then traps; its result is `never`. `<file>` is the module's path as `vl` was given it, and
`<line>:<col>` are 1-based. `__trap__` is the compiler intrinsic under it
([modules.md §M5.3](modules.md#m5-3)). `panic` takes its call site as a defaulted parameter
([expressions.md §E11.3](expressions.md#e11-3)), so it is not a `(string) => never` value; a
lambda, `(m: string) => panic(m)`, is one.

```vl
import { panic } from "std:panic"

function orElse(x: i32 | null, die: (m: string) => never): i32 {
  return x ?? die("none")
}
print(orElse(5, (m: string) => panic(m))) // prints 5
```

```vl
import { panic } from "std:panic"

function g(x: i32 | null): i32 {
  if x == null { panic("no") }
  return x
}
print(g(3)) // prints 3
```

A wrapper that should name its own caller forwards the site.

```vl
import { PanicSite, panic } from "std:panic"

function fail(msg: string, at: PanicSite = __callsite__): never {
  panic(msg, at)
}
fail("stop") // traps
```

```vl
function fail(): never { print("x") } // refused: `fail` is declared `never` but can return
```

> Why: Only a declared `never` ends a path. Inferring it would change the type of an existing
> function whose body happens to trap, and an exported function's return type is API surface;
> TypeScript draws the same line for function declarations. A bug stops through a std name rather
> than the `__trap__` intrinsic so a program needs no compiler-internal import to fail loudly; Zig
> layers `std.debug.panic` over its `@panic` builtin the same way. The message names its call site
> as `x!`'s does ([expressions.md §E8.8](expressions.md#e8-8)), because a bug report without a
> place sends the reader to the frames, which a host may not print.

> Why: Its message is a trap's reason, not output: `panic` is a reasoned trap, and every reasoned
> trap's reason takes the host's trap-reason import ([diagnostics.md §D6.1](diagnostics.md#d6-1)),
> since two channels for one event would be a second error channel. Rust's and Go's panics write
> to stderr.

## <a id="s9"></a>S9. Declarations in a body

<a id="s9-1"></a>**S9.1** A `function` declared in a block is visible throughout that block, as a top-level
function is throughout its module: it may be called above its declaration, and two local
functions may call each other. It may read the bindings around it and may call itself. A call
that can read a captured binding before that binding's initializer ran is refused at the call
([S3.2](#s3-2)), unless [S3.6](#s3-6) moves the initializer above it. A call
from outside the block does not see the function. Visibility above the declaration is one-way:
narrowing it later would break a program such as the second example below.

```vl
function outer(n: i32): i32 {
  const base = 10
  function add(k: i32): i32 { return base + k }
  return add(n)
}
print(outer(5)) // prints 15
```

```vl
function outer(): i32 {
  const r = g()
  function g(): i32 { return 1 }
  return r
}
print(outer()) // prints 1
```

```vl
function outer(): i32 {
  const r = g()
  let x = 5
  function g(): i32 { return x }
  return r
}
print(outer()) // prints 5
```

```vl
function outer(c: boolean): i32 {
  if c {
    function g(): i32 { return 1 }
  }
  return g() // refused: undeclared identifier 'g'
}
```

> Why: A nested function is a declaration, as a top-level one is, so it is in scope throughout its
> block and two local functions may call each other as top-level ones can.

<a id="s9-2"></a>**S9.2** A `type` declared in a block is scoped to that block and hides an outer type of
the same name. A local record type leaves the function as its shape. A local nominal type
(`new`) cannot be a function's inferred return type.

```vl
type P = { x: i32 }
function f(): string {
  type P = { s: string }
  const p: P = { s: "in" }
  return p.s
}
print(f()) // prints in
```

> Why: A named function is already legal in a body, and a declaration legal there for functions but
> not for types is a rule nobody would choose. A local record type leaves as its shape because the
> shape is the type; a nominal type's identity is its name, and a caller cannot name a type declared
> inside the function, so it cannot be an inferred return.
