# Statements

A statement runs for its effect. This chapter covers how a program is built up, variables and where
their names can be used, `if`, the three loops, labels and `break`, `match`, `return`, and
declarations inside a function. The value of an `if`, a `match`, a loop or a labelled block is in
[expressions.md](expressions.md) [§E13](expressions.md#e13), and assignment in
[§E7](expressions.md#e7) there.

## <a id="s1"></a>S1. Programs

### <a id="s1-1"></a>**S1.1** A file is a program

A source file is a list of declarations and statements. The statements at the top level run in order
when the program starts. A function declared at the top level can be used in the whole file, also
above its declaration.

```vl
print(g())
function g(): i32 { return 7 }
print("end")
// prints 7, end
```

### <a id="s1-2"></a>**S1.2** Separating statements

A new line or a `;` separates statements ([lexical.md §L4.1](lexical.md#l4-1)). Any expression can
be a statement. Its value is then dropped, which a task cannot be ([S1.2a](#s1-2a)).

```vl
const a = 1; const b = 2; print(a + b) // prints 3
```

### <a id="s1-2a"></a>**S1.2a** A task that nobody waits for

A `Task` is work that runs already and gives an answer later ([std.md](std.md#std3)). A value that is or may be a
task cannot be dropped. Keep it, use it, or end the line with `.detach()` to let the work run on.

```vl
import { Task } from "std:task"

export function f(load: (string) => Task<i32>) {
  load("/a") // refused: nobody waits for this task
  load("/b").onEnd(() => { print("end") }) // refused: nobody waits for this task
}
```

```vl
import { Task } from "std:task"

export function f(load: (string) => Task<i32>) {
  load("/a").onDone((n) => { print(n) })
  load("/b").detach()
  const t = load("/c")
  t.cancel()
}
```

**What drops a task:**
- A statement whose value it is, also in a branch of an `if` or a `match`, and one that only may be a task, as `user?.load()`.
- `const _ = load("/a")` ([S2.7](#s2-7)).
- `load("/a").onEnd(f)`: `f` hears that the work has ended, but nobody hears its answer.
- A function that gives a task, at a place for a function with no result ([types.md §T1.4](types.md#t1-4)).
- A call of a variable that holds a function with no result and one that gives a task ([functions.md §T9.14](functions.md#t9-14),
  [§T9.15](functions.md#t9-15)).
- A list or a record with a task in it that is dropped, `tasks.pop()` as a statement, and a task given to `_` anywhere else.

**What doesn't:** reading one from a variable, a field, a list or a map, as in `const _ = t`, since it is still there. So
`t.onEnd(f)` and `all.get(id)?.onEnd(f)` are fine. For `onEnd`, a call that takes a task, or a list or a record with one, counts
as such a read, since it may give back one that is still held. What any other call gives counts as new, and so does a part of
it: `const _ = state().cur` is refused.

**Giving a variable another task** is not checked: cancel or detach the old one first.

**A variable that holds a task and is never read** gives the warning `unused-variable` ([diagnostics.md §D3.1](diagnostics.md#d3-1)),
also if it is only used for `onEnd`. A name that starts with `_` silences it ([D3.2](diagnostics.md#d3-2)).

To wait for the answer, write `await` ([expressions.md §E18](expressions.md#e18)).

`std:task` describes what a program can call on a task (`vl std --dump` writes its text out).

> Why: Work whose end nobody hears of fails in silence.

> Status: partial: the last of what drops a task, lists and records, `tasks.pop()` and another `_`, is no error yet.

### <a id="s1-3"></a>**S1.3** `return` only in a function

You cannot use `return` at the top level, not even inside an `if`, loop or `match` there. To end the
program early, call `exit(code)` from `std:process`.

```vl
const n = 3
if n > 0 { return } // refused: `return` is only valid inside a function
```

> Why: `return` leaves a function, and a file is not one. If it silently skipped the rest of the file, it
> would have a second meaning.

## <a id="s2"></a>S2. Variables

### <a id="s2-1"></a>**S2.1** `const` and `let`

A `let` can be assigned again, and a `const` cannot:

```vl
const x = 1
x = 2 // refused: cannot reassign `const` x
```

`const` fixes only the name. You can still change the fields or elements of what it holds:

```vl
const p = { x: 1 }
p.x = 5
print(p.x) // prints 5
```

A parameter works like a `let`. Assigning it does not change the caller's variable:

```vl
function f(n: i32): i32 {
  n = n * 2
  return n
}
print(f(4)) // prints 8
```

> Why: Giving a name a new value and changing data are two things. For data that cannot be changed, use
> `readonly`.

### <a id="s2-2"></a>**S2.2** The type of a variable

A variable has the type you write, or else the type of its first value. A `const` must have one of
the two:

```vl
const x // refused: 'x' needs a type annotation or initializer
```

For a `let` with neither, see [S2.3](#s2-3).

**Some first values do not settle the type:** an empty list, an empty `Map()`, `null`
in a `let`, and a string literal ([types.md §T2.7](types.md#t2-7)). The variable then gets the
narrowest type that fits everything stored into it and that every place it is used at accepts. The
order of these uses does not matter:

```vl
function g(xs: f64[]): i32 { return xs.length }
const xs = []
xs.push(1)
print(g(xs)) // prints 1
```

If no type fits them all, the program is refused. Storing an `i32` and a `string` in an empty list does
not make it an `(i32 | string)[]`, unless that type is written where the list is used.

```vl
function g(xs: f64[]): i32 { return xs.length }
function h(xs: i32[]): i32 { return xs.length }
const xs = []
print(g(xs))
print(h(xs)) // refused: argument 1: expected i32[], got f64[]
```

> Status: partial: a variable that starts as `null` does not take a union from where it is used.

### <a id="s2-3"></a>**S2.3** A `let` without a first value

You can declare a `let` with a type and assign it later. You must assign it on every path before you
read it:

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

**A lambda or local function that uses a variable with a written type** can stand above the assignment,
but may not run before it. What counts as running it is in [S3.2a](#s3-2a).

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

**You can leave out the type too.** It then comes from what you assign, as it does
when you assign a variable again ([S2.4](#s2-4)):

```vl
function g(c: boolean): i32 {
  let x
  if c { x = 1 } else { x = 2 }
  return x
}
print(g(true)) // prints 1
```

- **A literal** can still become wider ([types.md §T2.5](types.md#t2-5)).
- **A value with a type** settles it.
- **`null`** is added to the type. Without a `null`, the variable cannot be `null`.
- **Values that do not go together** are refused: a literal integer and a literal float, two typed
  values of different types, such as an `i32` and then an `i64`, or an `i32` and a `string`.
- **A lambda or local function** that uses it must be written below the point where it is assigned on
  every path, because its type is not known until then.

> Why: You often choose a value in an `if`, and need not write its type first. The type follows the same rule
> as for a variable that is assigned again, so there is one rule to know.

> Status: partial: in a function, a local `function` that uses a variable without a type is refused, also below
> the assignment. So is a lambda, if the variable may be assigned after it or the lambda assigns it.

### <a id="s2-3a"></a>**S2.3a** Building a record field by field

If the type of a `let` without a first value is a record type, you can assign its fields one at a
time. Once every field is assigned, it is a record like any other.

```vl
type P = { x: i32, y: i32 }
let p: P
p.y = 2
p.x = 1
print(p.x + p.y) // prints 3
```

**Until then, it is not a value.** You cannot read it, pass it, return it, store it or use it in a
lambda or local function. This goes for a field that can be `null` too: it must be assigned. You can
read a field that is assigned on every path to that point.

```vl
type P = { x: i32, y: i32 }
function half(): P {
  let p: P
  p.x = 1
  return p // refused: `p` is under construction, and `y` may be unassigned; finish it with `finish p`
}
```

**`finish r`** is for when VL cannot see that every field is assigned, as after a loop. It takes
only the name of the variable. When the program runs, it gives the record, or `null` if a field is
missing. After it, you can neither read `r` nor assign to it, not even the next time round a loop.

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

**When this rule applies.** It does if a field is assigned while another may still be missing, or if
you use `finish`. Otherwise the `let` follows [S2.3](#s2-3), and a lambda can use it.

**A field walk** can build a record in this way too. It assigns with `r.[f] = v`
([functions.md §T9.12](functions.md#t9-12)).

**Assigning:**
- You can assign a field more than once. The last value stays.
- Assigning `r` itself assigns every field.
- Once the record is complete, `r.x = v` changes that one record, also the next time round a loop.
  So both elements of `out` are the same record here:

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

- You can assign a `readonly` field too ([records.md §T4.9](records.md#t4-9)), until VL sees that
  every field is assigned. From then on other code may hold the record. It is enough that VL sees it on one
  path, as in one branch of an `if` or in an earlier round of a loop:

```vl
type P = { x: i32, readonly y: i32 }
const out: P[] = []
let p: P
for i in [1, 2] {
  p.x = i
  p.y = i // refused: `y` is read-only in P, and every field of `p` may have its value already
  out.push(p)
}
```

To make a new record each time, declare `p` inside the loop.

In the loop under **`finish r`** above, VL never sees that every field is assigned, so each round can assign a
`readonly` field. If only one field has no value yet before such a loop, keep the `readonly` one in a
variable of its own, and assign it after the loop.

**At the top level**, a function may read such a record if it runs only after every field is assigned
([S3.2](#s3-2)). A function that assigns a field of one is refused for now.

**A field that holds a function** is not allowed for now:

```vl
type J = { run: () => i32 }
let j: J // refused: a record under construction holds no field of a function type yet
j.run = () => 1
```

> Why: A decoder reads keys in any order, so it needs to fill in fields as they come, without a half-built
> record that the program could see. `finish` is its own word, because `as?` converts a value
> ([expressions.md §E8](expressions.md#e8)) and this is not one yet. A field may be assigned twice, because
> VL cannot see in a loop that it is assigned once. If a repeated key is an error, the decoder must keep
> track of it.

### <a id="s2-4"></a>**S2.4** A variable that starts as a number literal

Without an annotation, such a variable gets its type from how it is used.

**A `const`** works as if you had written the literal in each place ([types.md §T2.4](types.md#t2-4)):

```vl
const N = 7
const f: f64 = N
print(f / 2.0) // prints 3.5
```

**A `let`** takes the type that it is used at and that is stored into it. But a whole number stays
an integer and a number with a point stays a float ([types.md §T2.5](types.md#t2-5)):

```vl
let x = 0
x = 2.5 // refused: `x` is an integer (from `0`); write `let x = 0.0` to make it a float
```

> Why: `const N = 7` can then be an `f64` or an `i64` without an annotation. Only the size follows the use.
> If an integer could become a float, `b ~/ 3` could be refused because of another line.

### <a id="s2-5"></a>**S2.5** A `let` that starts as a generic function

A `let` that starts as a generic function, or as a lambda whose parameters have no types, keeps that
generic type. You can assign it another generic function of the same shape, but not one for a fixed
type:

```vl
function inner<U>(u: U) { print(u) }
function cI32(n: i32) { print(n) }
let k = inner
k(1)
k("s")
k = cI32 // refused: cannot assign (i32) => void to `k`: it keeps the generic type of its initializer
```

To store such a function, annotate the variable. For calls through it, see
[functions.md §T9.14](functions.md#t9-14).

> Why: A generic function takes any argument. If the variable then held a function for `i32`, the next call
> could pass it a string.

### <a id="s2-6"></a>**S2.6** Taking a record apart

`const { a } = v` means `const a = v.a`. You can write such a pattern after `const` or `let`, and as
the first name of a `for` loop.

```vl
const DIRS = [{ dx: 0, dy: 1 }, { dx: 1, dy: 0 }]
for { dx, dy } in DIRS { print(dx + dy) } // prints 1, 1
const { dx: ex } = DIRS[0]
print(ex) // prints 0
```

- **To give a field another name**, write `{ a: n }`. A type goes after the pattern: `const { a }: P
  = v`.
- **You can take** a field, a getter ([expressions.md §E11.5](expressions.md#e11-5)) or a built-in
  member such as `length`.
- **The value is evaluated once**, before any name gets its value. The names get theirs from left to
  right.
- **In a `for` loop**, the pattern takes apart an element of a list or set, or a key of a map. The
  names are new variables each time round, and you can assign them ([S5.5](#s5-5)).

A name that the value does not have is refused, and so is a name that is given twice ([S3.3](#s3-3)):

```vl
type P = { x: i32 }
const p: P = { x: 1 }
const { z } = p // refused: no field 'z' on P
```

**A pattern only takes a record apart.** It never tests, and never fails when the program runs.
There are no patterns for lists, no patterns inside patterns, no default values and no "rest". You
cannot assign to a pattern (`{ a } = v`).

```vl
const [a, b] = [1, 2] // refused: there are no list patterns; a list's length is not part of its type
```

> Why: A loop over small records would otherwise name the record on every line. A pattern means the same as
> reading the fields, so testing a name that it gave you does not narrow the record or the other names.
> Patterns by position are left out together with tuples ([records.md §T6.3](records.md#t6-3)).

### <a id="s2-7"></a>**S2.7** Dropping a value with `_`

`const _ = e` runs `e` and drops its value. It declares no variable, so it can be repeated in a
block.

```vl
function fib(n: i32): i32 {
  if n < 2 { return n }
  return fib(n - 1) + fib(n - 2)
}
const _ = fib(20)
print("done") // prints done
```

Dropping a value like this is never reported ([diagnostics.md §D3.1a](diagnostics.md#d3-1a)), but `_` cannot
drop a task ([S1.2a](#s1-2a)). `e` must have a value:

```vl
function f() {}
const _ = f() // refused: returns no value (`void`), so it cannot initialize `_`
```

`_` can stand wherever a variable or a parameter gets its name: after `const` or `let`, in a pattern
([S2.6](#s2-6)), in a `for` loop, in the field names of a `match` arm ([S7.4](#s7-4)) and in a
parameter list. A type written after it is checked as usual.

```vl
type P = { x: i32, y: i32 }
const p: P = { x: 1, y: 3 }
const { x: _, y } = p
const last = (_: string, _: i32, c: i32) => c
print(last("a", 2, y)) // prints 3
```

A block can drop several values:

```vl
const _ = [1, 2].pop()
const _ = "a".length
print(3) // prints 3
```

**`_` cannot be read or assigned.** To use the value, give the variable a name.

```vl
const _ = 1
print(_) // refused: `_` holds no value: give the variable a name to use it
```

A function, a type, a type parameter, an import, an export or the label of an argument cannot be
`_`. A field can. A longer name that starts with `_`, such as `_x`, is an ordinary name
([diagnostics.md §D3.2](diagnostics.md#d3-2)).

> Why: `_` shows that a value is not needed. If it could be read, its value would be that of the last `_`.

## <a id="s3"></a>S3. Where a name can be used

### <a id="s3-1"></a>**S3.1** A name belongs to its whole block

A `const` or `let` declared in a block `{ … }` or at the top level belongs to that whole block, also
above its declaration. It hides an outer variable of that name there. You cannot read or write it
above the declaration, or in its own first value:

```vl
print(k) // refused: `k` is used before it is assigned
const k: i32 = 4
```

```vl
const n = 7
function main() {
  const n = n * 2 // refused: `n` declared at 3:9 is used before its declaration
  print(n)
}
main()
```

**Three exceptions:**
- **Inside a nested function or lambda**, you can use it. [S3.2](#s3-2) says when that function may run.

```vl
const n = 7
function main() {
  function f() { return n }
  const n = 1
  print(f())
}
main() // prints 1
```

- **As a method name.** The `f` of `x.f(…)` skips a variable that the block declares further down
  ([expressions.md §E11.4](expressions.md#e11-4)).
- **A constant at the top level** can be read anywhere, if it has no annotation and its value is a
  constant ([expressions.md §E9.1](expressions.md#e9-1)). One with an annotation, or inside a block
  or function, cannot.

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

> Why: A name has one meaning in a block, so declaring the same name further out never changes what the
> block reads. A constant has its value from the start, so the order cannot matter. With an annotation, it
> is a value that is set where the declaration stands.

> Status: partial: a parameter's default value that names a variable of a block reads the module's variable of that name instead.

### <a id="s3-2"></a>**S3.2** Functions that use a variable declared further down

A function can use a top-level variable that is declared below it. But the top level may run the
function only after the variable has its value:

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

**What the function reaches.** Every top-level variable that it reads or writes counts, and so do
those of every function that it can call. Each must have its value on every path to that point
([S2.3](#s2-3)). The error names the variable, the calls that lead to it, and, where that would help,
the declaration to move up.

```vl
function w() { g.push(5) }
w() // refused: `g` may be read before its initializer runs
const g = [1, 2]
print(g.length)
```

**Conditions are not looked at.** Every call that is written counts, even one behind a literal `false`:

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

**When a variable has its value:**
- **A `let` without a first value** has one after the top level assigns it. An assignment inside a
  function does not count. It is still allowed, since it reads nothing:

```vl
let n: i32
function fill() { n = 5 }
function rd(): i32 { return n }
fill()
print(rd()) // refused: `n` may be read before it is assigned
```

- **Assigning a field or an element** reads the variable first, so it needs the value.
- **A constant** that can be read above its declaration ([S3.1](#s3-1)) has its value from the start.

**In a block or function**, the same goes for a local function or lambda that uses a `let` without a
first value ([S2.3](#s2-3)), or a variable declared further down ([S9.1](#s9-1)).

[S3.2a](#s3-2a) lists everything that counts as running a function.

> Why: You can tell from the text whether a program is accepted: which variables a function uses, and where the
> top level calls it. Stopping when the program runs would hide the bug on a path that is rarely taken.

### <a id="s3-2a"></a>**S3.2a** What counts as running a function

For [S3.2](#s3-2), the top level runs a function at each of these points:

- **A call** of a function, operator, getter or method, and a `\{…}` in a string that calls a
  function to print the value.
- **A function that is put where a function type is written:** passed, returned or stored there. It
  could be called from then on. Where no function type is written, only the calls count.
- **The end of the top level.** From then on the host can call everything that the entry module exports.
- **A call that can reach an `extern` function.** The host may call back, so this runs everything
  that the entry module exports. It does not count if the function's host contract says that it
  calls nothing back before it returns, as is so for every host function of std ([std.md STD2.7](std.md#std2-7)). So
  `const t0 = nowMillis()` is fine. An `extern` for a host function that a std module declares is
  that std function, whoever declares it. Any other `extern` counts.

```vl
function get(): i32 { return s }
const a = [get] // fine: no function type is written, and nothing calls `get` yet
const b: (() => i32)[] = [get] // refused: `s` may be read before its initializer runs
const s = ask()
print(a[0]())
function ask(): i32 {
  print("ask")
  return 2
}
```

**A function in the first value of a variable**, as its declaration writes it, can be called once the variable
has its value, not before. So it can use the variable, also if a function type is written:

```vl
const c: { n: i32, inc: () => void } = { n: 0, inc: () => { c.n += 1 } }
c.inc()
print(c.n) // prints 1
```

- The function is the first value itself, or a field or element of a literal there, at any depth.
- Where a function type is written, every other variable that it uses must have its value by then too.
- If the first value also calls the function, or passes it where a function type is written, that counts where
  it stands.

> Why: Until the first value is complete, only it holds the function, unless it calls it or passes it on itself.

> Status: partial: in a block or function, storing or passing a function counts also where no function type is
> written.

### <a id="s3-3"></a>**S3.3** One name, one meaning in a block

You cannot declare a name twice in one block. `_` declares none, so it can be repeated
([S2.7](#s2-7)). A block or function inside it can use the name again, and then hides the outer one
([S3.1](#s3-1)):

```vl
const x = 1
if true {
  const x = "s"
  print(x) // prints s
}
print(x) // prints 1
```

**The parameters of a function** and what is declared directly in its body are one block. This goes
for a function declared there too:

```vl
function f(x: i32): i32 {
  const x = 2 // refused: redeclared x
  return x
}
```

```vl
function outer(f: i32): i32 {
  function f(): i32 { return 2 } // refused: redeclared f
  return f()
}
```

A function in an inner block can use a parameter's name again.

**The variable of a `for` loop** is outside the loop's body, so the body can hide it:

```vl
for i in 0 until 1 {
  const i = 10
  print(i) // prints 10
}
```

**Two types** with one name in the same block or module are refused too. Types and variables do not
compete for names.

> Why: You can then see what a name means without looking at how it is used.

### <a id="s3-4"></a>**S3.4** A block as a statement

A block by itself runs once, with its own names:

```vl
function f() {
  {
    print(1)
  }
}
f() // prints 1
```

An empty block is refused:

```vl
function f() {
  {} // refused: an empty block does nothing; remove it
  print(1)
}
```

The body of a function, a lambda, an `if` or a loop may be empty.

**Where a value is expected,** the place decides what `{}` is:

- **After `=` in a declaration or an assignment, after `return` or `??`**, and as an argument, an element or a
  field, it is a record literal that leaves out every field ([records.md §T4.4](records.md#t4-4)).
- **After `=>`, and as a branch of an `if` or `match`**, it is an empty block, which gives no value. Write the empty
  record as `({})` there. A lambda whose result can be `null` gives `null` with an empty body
  ([expressions.md §E13.1](expressions.md#e13-1)).

```vl
type O = { a: i32 | null }
const o: O = {}
const f = (): O => ({})
print(o.a == null && f().a == null) // prints true
```

```vl
type O = { a: i32 | null }
function f(c: boolean): O { return if c {} else { a: 1 } } // refused: this gives no value
```

> Why: An empty block does nothing, so it is a mistake. Often an empty record was meant.

### <a id="s3-5"></a>**S3.5** Block or record?

Where both a block and a record could stand, as in the body of a lambda or the branch of an `if`,
`{` starts a record if a name follows and then a `:` or a `,`.

`{ name }` alone is a block with the value `name` in an `if` or a `match`. After a lambda's `=>` it
is a record ([expressions.md §E13.1](expressions.md#e13-1)).

> Why: No statement has a comma after a name, so this is certain to be a record. A lambda's block gives a
> value only through `return`, so `{ name }` would be useless there as a block.

## <a id="s4"></a>S4. `if`

### <a id="s4-1"></a>**S4.1** `if` and `else`

`if c { … }` runs its block when `c` is true. `else { … }` or `else if` follows the `}`, on the same
line or the next.

```vl
const n = 2
if n == 1 { print("a") } else if n == 2 { print("b") } else { print("c") } // prints b
```

`c` must be a `boolean`. No other value counts as true or false:

```vl
if 1 { print(1) } // refused: if-condition: expected boolean
```

Every body needs braces:

```vl
if false { print(1) } else print(2) // refused: an `else` body requires braces: `else { … }`
```

> Why: There is one way to write a body, for `if` and for `else`. A chain is an `else` followed by another
> `if`, so a word like `elseif` would only be a second way to write it.

## <a id="s5"></a>S5. Loops

### <a id="s5-1"></a>**S5.1** `while`

`while c { … }` runs its block as long as `c` is true. `c` must be a `boolean`. There is no `do …
while`.

```vl
let n = 0
while n < 3 { n += 1 }
print(n) // prints 3
```

### <a id="s5-2"></a>**S5.2** Counting with `for`

`for i in a to b` counts from `a` to `b`, and includes `b`. `a until b` stops before `b`. `step s`
counts in steps of `s`, which may be negative.

```vl
for i in 0 until 3 { print(i) } // prints 0, 1, 2
for i in 0 to 6 step 2 { print(i) } // prints 0, 2, 4, 6
for i in 3 to 0 step -1 { print(i) } // prints 3, 2, 1, 0
```

The start, the end and the step are `i32`. Each is evaluated once, before the loop starts.

```vl
const n: i64 = 3
for i in 0 to n { print(i) } // refused: for-range end: expected i32, got i64
```

> Why: In English, "to" includes the end. For indexes you want to stop before it, so that has its own word.

### <a id="s5-3"></a>**S5.3** Ranges that never run

If the start, end and step are all constants ([expressions.md §E9.1](expressions.md#e9-1)), a range
that counts the wrong way is refused. A constant step of 0 is always refused.

```vl
for i in 3 to 0 { print(i) } // refused: this range never runs: `3 to 0` counts up (step 1) from a start above its end
```

This is also so if a `const` holds the end: `3 to hi` with `const hi = 0` is the same range.

Every other range that has nothing to count is allowed, and runs zero times:

```vl
const xs = [1]
for i in 3 until xs.length { print(i) }
print("done") // prints done
```

```vl
for i in 2 until 2 { print(i) }
print("done") // prints done
```

`a to a` runs once.

> Why: A constant range that counts the wrong way is a mistake, and a loop that silently does nothing gives a
> wrong answer. A range that is computed may well be empty in a correct program, and `a until a` is such an
> empty range written out.

### <a id="s5-4"></a>**S5.4** Changing the counter

The variable of a range is new each time round. If the body assigns it, the next round counts on
from that value:

```vl
for i in 0 to 5 {
  print(i)
  i = i + 2
}
// prints 0, 3
```

### <a id="s5-5"></a>**S5.5** Walking a list

`for x in xs` runs its block for each element of `xs`, in order. `for x, i in xs` gives the index too.

```vl
for x, i in [10, 20] { print(x + i) } // prints 10, 21
```

**Assigning `x`** does not change the list:

```vl
const xs = [1, 2]
for x in xs {
  x = x * 10
  print(x)
}
print(xs[0])
// prints 10, 20, 1
```

**The list may change.** `xs` is evaluated once, but its length is read each time round, so an
element that you add is visited:

```vl
const xs = [1, 2]
for x in xs {
  if x == 1 { xs.push(9) }
  print(x)
}
// prints 1, 2, 9
```

### <a id="s5-6"></a>**S5.6** Walking a map or set

`for k in m` walks the keys of a map, and `for k, v in m` its keys and values. `for v in s` walks a
set. The order is that in which the entries were added.

**The body may change what it walks.** An entry that is deleted before its turn is skipped, and one
that is added is visited:

```vl
const m = Map<string, i32>()
m.set("a", 1)
m.set("b", 2)
for k in m { m.delete(k) }
print(m.length) // prints 0
```

**`m.keys()` and `m.values()`** give a new list. Walking it is walking a list ([S5.5](#s5-5)), so it
does not see entries that are added to the map later:

```vl
const m = Map<string, i32>()
m.set("a", 1)
for k in m.keys() {
  m.set("b", 2)
  print(k) // prints a
}
print(m.length) // prints 2
```

> Why: Changing a map while walking it is common, and people expect each entry that is still there to be
> visited once. `m.keys()` gives a list, so it behaves the same in the loop's head as in a variable.

### <a id="s5-7"></a>**S5.7** Walking a string

`for c in s` walks the code points of a string. Each is an `i32`. Bytes that are not valid UTF-8 give 65533
([types.md §T1.7](types.md#t1-7)).

```vl
for c in "ab" { print(c) } // prints 97, 98
```

`s.codePoints()` gives them as a list:

```vl
import { codePoints } from "std:str"

for c in "ab".codePoints() {
  print(c) // prints 97, 98
}
```

> Why: Programs and std use this loop. If VL gets a character type, it can take the place of the `i32`
> without changing the loop.

### <a id="s5-8"></a>**S5.8** New variables each time round

A loop's variable, and one declared in its body, is new each time round. A lambda made in one round
keeps the variable of that round:

```vl
const fs: (() => i32)[] = []
for i in 0 to 2 { fs.push(() => i) }
print(fs[0]()) // prints 0
print(fs[2]()) // prints 2
```

> Why: Lambdas share the variables around them. If all rounds had one variable, every lambda would see its
> last value.

## <a id="s6"></a>S6. Labels, `break` and `continue`

### <a id="s6-1"></a>**S6.1** `break` and `continue`

`break` leaves the innermost loop. `continue` goes on with its next round.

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

Both must be inside a loop of the same function. A `break` in a lambda does not reach a loop around
the lambda.

```vl
function f() { break } // refused: `break` is not inside a loop or labelled block of this function
```

### <a id="s6-2"></a>**S6.2** Labels

To jump out of an outer loop, give it a label: `@name` before `while`, `for` or `{`, on the same
line. Then write `break @name` or `continue @name` inside it.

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

A jump can only name a loop or block that it is inside.

### <a id="s6-3"></a>**S6.3** Labelled blocks

`@B { … }` is a block that runs once and that `break @B` leaves early. `continue @B` is refused.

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

**Inside a labelled block, a jump to a loop outside it needs a label.** A plain `break` or
`continue` whose loop is outside the block is refused:

```vl
for i in 0 to 3 {
  @B {
    if i == 1 { break } // refused: inside labelled block `@B`: write `break @B` to leave the block, or label the loop and write `break @L`
  }
}
```

Other languages' forms, `B: { … }`, `L: while`, `break :B` and `continue :L`, are refused, and the
error shows the one with `@`.

> Why: Both a label and a value can follow `break`, so the label has a mark of its own. If a plain `break`
> could leave a block, a block put inside a loop would silently catch a `break` meant for the loop.

### <a id="s6-4"></a>**S6.4** A loop as a value

`break v` leaves a loop with the value `v`. The loop is then an expression:

```vl
const xs = [3, 12, 40]
const found = for x in xs {
  if x > 10 { break x }
}
print(found) // prints 12
```

**Its type** is the one that its `break` values have together ([types.md §T3.6](types.md#t3-6)). If
the loop can end without a `break v`, `null` is added:

```vl
let i = 0
const v: i32 = while i < 9 { // refused: `v`: expected i32, got 4 | null
  i += 1
  if i == 4 { break i }
}
```

**`while true`**, with the literal `true`, ends only by a `break`, so it adds no `null`:

```vl
let i = 0
const v: i32 = while true {
  i += 1
  if i == 4 { break i * 2 }
}
print(v) // prints 8
```

**With a label**, `break @L v` gives the value to the loop `@L`. All such values count for its type.

```vl
const xs = [1, 5, 9]
const v = @L for x in xs {
  for y in xs {
    if x * y == 45 { break @L x }
  }
}
print(v) // prints 5
```

A labelled block takes `break @B v` in the same way ([expressions.md §E13.4](expressions.md#e13-4)).

- A loop has a value only through `break`. Its last expression is not one.
- A `break` with a value of type `void` is refused.

> Why: When a loop runs out, it has found nothing, and `null` says that, as for an `if` without `else`.
> `while true` never runs out, so a `null` there would make you test for something that cannot happen.
> A body can run many times or never, so its last expression cannot be the value.

## <a id="s7"></a>S7. `match`

### <a id="s7-1"></a>**S7.1** How `match` works

`match s { p => e, … }` runs the first arm whose pattern fits `s`, and only that one. A comma or a
new line separates arms. After `=>` comes an expression or a block. `s` is evaluated once.

```vl
let n = 0
function next(): i32 { n += 1; return n }
match next() {
  1 => print("one")
  _ => print("other")
}
print(n) // prints one, 1
```

**In an arm, VL knows what the test showed**, as in a chain of `if`s: this arm's pattern fits, and
those above it do not.

| pattern | same as | see |
| --- | --- | --- |
| a literal `p` | `s == p` | [narrowing.md §N2.3](narrowing.md#n2-3) |
| `null` | `s == null` | [narrowing.md §N2.1](narrowing.md#n2-1) |
| a type `T` | `s is T` | [narrowing.md §N2.2](narrowing.md#n2-2) |
| `_` | nothing fitted so far | |

If `s` is a field with a literal type, the record is narrowed too ([narrowing.md
§N2.4](narrowing.md#n2-4)):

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
    _ => c.y // refused: narrow with `is` first (no 'y' on Q)
  }
}
```

> Why: A `match` is a chain of `if`s ([narrowing.md §N4.2](narrowing.md#n4-2)), so an arm knows what the same
> `if` branch would.

### <a id="s7-2"></a>**S7.2** What you can match

You can match a union, an integer, a string or a `boolean` ([types.md §T3.2](types.md#t3-2)).

**For a string**, the patterns are string literals, compared byte for byte. You need a `_` arm,
because no list of strings is complete. [S7.5](#s7-5) says the same for integers.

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

**A float** is refused:

```vl
function f(x: f64): i32 {
  return match x { // refused: match scrutinee: expected a union, an integer or a string, got f64
    1.5 => 1
    _ => 2
  }
}
```

**A `boolean`:**

```vl
function f(b: boolean): i32 {
  return match b {
    true => 1
    false => 0
  }
}
print(f(true)) // prints 1
```

- A literal that is named twice is an unneeded arm ([S7.7](#s7-7)).
- If `s` is a type parameter, an `infer` name or the name of a walk, the `match` is about types
  ([functions.md §T9.11](functions.md#t9-11)).

### <a id="s7-3"></a>**S7.3** Matching a union of literals

The patterns are its literals, and `p | q` fits either. Together the arms must cover every member,
or there must be a `_` arm.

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

Every `match` on a type with a fixed set of members, such as a union of types or a `boolean`, must
cover them all or have a `_` arm.

### <a id="s7-4"></a>**S7.4** Matching a union of types

The patterns are type names, and `null` if the value may be `null`. In the arm of `T`, the value has
the members that fit `T` ([S7.1](#s7-1)).

```vl
function f(x: i32 | null): i32 {
  return match x {
    null => 0
    i32 => x + 1
  }
}
print(f(4)) // prints 5
```

**`T{a, b: c}`** also reads fields into constants for that arm: `a` gets field `a`, and `c` gets
field `b`.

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

### <a id="s7-4a"></a>**S7.4a** Matching a value that is already narrowed

If tests above have left only one member of the union, you can use the patterns for that member
([S7.2](#s7-2), [S7.5](#s7-5)):

```vl
function f(x: i32 | null): i32 {
  if x == null { return 0 }
  return match x { 1 => 10, 2 => 20, _ => 30 }
}
print(f(2)) // prints 20
```

If one of the arms is a type, the patterns are the types of the declared union.

**A pattern for a member that a test has ruled out** is allowed, and never fits. VL warns
(`dead-test`, [narrowing.md §N2.3](narrowing.md#n2-3), [diagnostics.md §D3.1](diagnostics.md#d3-1)).
This goes for types, literals, `const` names and `null`:

```vl
// diverges: see Status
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

**A pattern that no member of the declared union could fit** is refused, as it is without the test:

```vl
function k(x: "a" | "b" | null): i32 {
  if x == null { return 0 }
  return match x {
    "a" => 1
    "z" => 5 // refused: match pattern `"z"` is not a member of "a" | "b" | null
    _ => 2
  }
}
```

> Why: If only a test above makes an arm useless, the arm is unneeded code and not a mistake. Adding a test
> above a `match` then never breaks it.

> Status: partial: no warning is given for a type that the variable's first value ruled out, as in the first example. At a `const` such as `const v: Id | f64 = 5` for `type Id = new i64`, a pattern `5` is taken and never fits, where it is refused for a parameter.

### <a id="s7-5"></a>**S7.5** Matching an integer

For an `i32`, `i64`, `u32` or `u64`, the patterns are integer literals that fit the type. `0x10`
and `16` are the same pattern. You need a `_` arm:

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

> Why: An integer has too many values to list. Floats cannot be matched, because comparing them for equality
> is a trap: 0.1 + 0.2 is not 0.3.

> Status: partial: a pattern past the largest `i64` is refused.

### <a id="s7-6"></a>**S7.6** Names in patterns

A name in a pattern must be a type, or a `const` whose first value is a literal. The `const` fits
its value:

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

Any other name is refused:

```vl
function f(n: i32): string {
  return match n {
    MAGICK => "magic" // refused: unknown type 'MAGICK' — an arm of a `match` is a type
    _ => "?"
  }
}
```

**Without an annotation**, the `const` works as if you had written its literal there ([S2.4](#s2-4),
[types.md §T2.3](types.md#t2-3)). It is refused where the literal would be ([S7.4a](#s7-4a)):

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
  return match h { W => "w", _ => "o" } // refused: is not a member of 4294967295 | i32
}
```

**With an annotation**, it is the value that it has at that type ([expressions.md
§E9.1](expressions.md#e9-1)).

> Why: In some languages a new name in a pattern fits everything. If you then rename a constant, its arm
> silently catches every value. VL has no such patterns. Giving a literal a name never changes what it fits.

### <a id="s7-7"></a>**S7.7** Arms that never run

VL warns about an arm that can never run, because those above it cover it already.

**A literal** is covered by the same value, even if written in another way:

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

**A type** is covered if every member that fits it fits an arm above. So the arm of a record type
goes below those with more fields:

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

**An arm after `_`** never runs:

```vl
function f(n: i32): i32 {
  return match n {
    _ => 0
    1 => 1 // warns: redundant match arm
  }
}
print(f(1)) // prints 0
```

**A `_` when every member has an arm** never runs either:

```vl
type D = "a" | "b"
function f(d: D): i32 {
  return match d {
    "a" => 1
    "b" => 2
    _ => 3 // warns: this `_` arm can never run
  }
}
print(f("a")) // prints 1
```

This last warning matters most. If the type gets a new member later, such a `_` would silently take
it, and you would not hear that an arm is missing.

> Why: Such an arm is unneeded code and not a mistake, so it is allowed.

## <a id="s8"></a>S8. `return` and `never`

### <a id="s8-1"></a>**S8.1** `return`

`return e` leaves the function with the value `e`. A plain `return` names no value: it gives nothing, or
`null` as below.

**If the function has a return type**, other than `void`, it must return a value on every path:

```vl
function f(c: boolean): i32 {
  if c { return 1 } // refused: not all code paths return a value in 'f'
}
```

```vl
function f(): i32 { return } // refused: this function gives i32, so `return` needs a value
```

The exception is a return type that allows `null`, or, for a function with an `await`, a `Task` of one
([expressions.md §E18.2](expressions.md#e18-2)). Reaching the end then returns `null`, and so does a plain `return`.

**If the function has no return type**, a plain `return` is refused if another `return` in the function has a value,
and so is reaching the end ([expressions.md §E13.1](expressions.md#e13-1)):

```vl
function half(n: i32) {
  if n % 2 != 0 { return } // refused: this `return` has no value, and another one here has: write `return null`, or the result type of the function, `: i32 | null`
  return n ~/ 2
}
print(half(8))
```

**In a lambda whose place has a function type**, such as an argument, a plain `return` or reaching the end gives
`null` if the result type there allows `null`, or is a type parameter that nothing else makes a type without `null`.
A parameter without a type is no such place. Another `return` in the lambda may then have a value:

```vl
function call(f: () => i32 | null): i32 | null { return f() }
print(call(() => { return }) == null) // prints true
const halves = [8, 3].map((n) => { // an `(i32 | null)[]`
  if n % 2 != 0 { return }
  return n ~/ 2
})
print(halves[1]) // prints null
```

If no `return` in it has a value, such a lambda returns nothing where the result type is a type parameter, alone or
in a union ([types.md §T1.4](types.md#t1-4)).

In a function with an `await`, a plain `return` or reaching the end is also allowed if every other `return` gives only
`null`, as the awaited result of a function that returns nothing.

```vl
import { Task } from "std:task"

function save(t: Task<i32>) { print(await t) }
function ask(t: Task<i32>, c: boolean) { // gives a `Task<null>`
  if c { return }
  return await save(t)
}
```

**`return f()` where `f` returns nothing** is allowed in a function that returns nothing itself, or that has an `await`
and returns a `Task<null>`. It is refused in any other, also where a plain `return` gives `null`:

```vl
let count = 0
function bump() { count += 1 }
function tick(n: i32) {
  if n == 0 { return }
  return bump()
}
tick(1)
const t = tick(1) // refused: `tick(…)` returns no value (`void`), so it cannot initialize `t`
```

```vl
function save() { print("saved") }
function find(n: i32): i32 | null {
  if n > 0 { return n }
  return save() // refused: `save(…)` returns nothing, and a plain `return` gives `null`: call it on its own line, then write `return`
}
```

> Why: A plain `return`, or a path that reaches the end, can be a mistake where others return a value, and so can a
> call that was thought to have a result. A result type with `null`, or a place that takes `null`, says that it is
> meant.

In a body with braces, only `return` gives a value ([expressions.md §E13.1](expressions.md#e13-1)).

**Code after a `return`** in the same block never runs. It is allowed, and `vl check` warns:

```vl
function f(): i32 {
  return 1
  print("never")
}
print(f()) // prints 1
```

> Status: partial: `return f()` of nothing is not refused in a function with an `await` whose result is a
> `Task<i32 | null>`, if no other `return` gives a value but `null`. A plain `return` or reaching the end beside a
> value is refused in a lambda that another lambda returns, if the function type of its place has a type parameter.

### <a id="s8-2"></a>**S8.2** Code that never returns

A function whose return type is `never` does not come back: it stops the program, ends it as `exit` does, or runs
for ever. A path that ends in a call to one needs no `return`, and code after the call never runs:

```vl
import { panic } from "std:panic"

function g(x: i32 | null): i32 {
  if x == null { panic("no") }
  return x
}
print(g(3)) // prints 3
```

**These end a path:**
- a call of a function with the return type `never`: a declared one, an `extern function` or a
  function value;
- a call of `__trap__()`;
- a `while true` that no `break` leaves.

```vl
import { panic } from "std:panic"

function orElse(x: i32 | null, die: (m: string) => never): i32 {
  return x ?? die("none")
}
print(orElse(5, (m: string) => panic(m))) // prints 5
```

**A `never` function** must end every path in one of these ways:

```vl
function fail(): never { print("x") } // refused: `fail` is declared `never` but can return
```

`never` can only be a return type ([types.md §T1.5](types.md#t1-5)). VL never works it out for you:
a function without it does not end a path.

> Why: If VL worked it out, the type of a function would change when its body happens to stop the program, and
> others may rely on the type of an exported function.

### <a id="s8-2a"></a>**S8.2a** Stopping on a bug with `panic`

`panic(msg)` from `std:panic` stops the program with the message `panic at <file>:<line>:<col>:
<msg>` ([diagnostics.md §D6.1](diagnostics.md#d6-1)). It names the place of the call. `<file>` is
the module's path as `vl` was given it, and lines and columns count from 1. Its return type is
`never`.

**To name your own caller instead**, pass the place on:

```vl
import { PanicSite, panic } from "std:panic"

function fail(msg: string, at: PanicSite = __callsite__): never {
  panic(msg, at)
}
fail("stop") // traps
```

`panic` takes the place as a parameter with a default ([expressions.md
§E11.3a](expressions.md#e11-3a)), so you cannot use it as a `(string) => never`. Use a lambda: `(m:
string) => panic(m)`.

`panic` is built on `__trap__`, which belongs to the compiler ([modules.md §M5.3](modules.md#m5-3)).

> Why: A program can stop on a bug without an import from inside the compiler. The message says where, as that
> of `x!` does ([expressions.md §E8.8](expressions.md#e8-8)), because not every host prints the calls that
> led there. It goes out as the reason for the stop and not as printed text, so there is one channel for
> errors.

## <a id="s9"></a>S9. Declarations in a body

### <a id="s9-1"></a>**S9.1** Local functions

A `function` declared in a block can be used in that whole block, also above its declaration. It can
use the variables around it, call itself, and call other local functions that call it back.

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

Outside the block it does not exist:

```vl
function outer(c: boolean): i32 {
  if c {
    function g(): i32 { return 1 }
  }
  return g() // refused: undeclared identifier 'g'
}
```

**It must not run before the variables it uses have their values** ([S3.2](#s3-2)):

```vl
function late(): i32 {
  const r = g() // refused: `x` may be read before it is assigned
  let x = 5
  function g(): i32 { return x }
  return r
}
print(late())
```

> Why: A local function follows the same rule as one at the top level.

### <a id="s9-2"></a>**S9.2** Local types

A `type` declared in a block exists only there, and hides an outer type of that name.

```vl
type P = { x: i32 }
function f(): string {
  type P = { s: string }
  const p: P = { s: "in" }
  return p.s
}
print(f()) // prints in
```

**If a function returns a value of a local record type**, the caller sees a record with those
fields. VL never infers a local `new` type as a function's return type, so write the return type, or
move the type out of the function.

> Why: Functions can be declared in a body, so types can be too. A record type is its fields, so it can leave
> the function. A `new` type is its name, and the caller has no way to write that name.
