# Narrowing

A test such as `x != null` or `x is T` gives `x` a narrower type in the code that runs only
when the test held, and in the code that runs only when it failed. This chapter says which
tests narrow, where the narrower type holds, and what ends it. The `is` operator itself is
in [types.md](types.md) [§T3.4](types.md#t3-4), and the `match` arm types in [statements.md](statements.md)
[§S7.4](statements.md#s7-4). A `match` narrows its scrutinee in each arm as
[statements.md §S7.1](statements.md#s7-1) says. VL has no `?:`
conditional operator; an `if` with an `else` is an expression and narrows as [N3.1](#n3-1) says.

```vl
function f(x: i32 | null): i32 { return if x != null { x } else { 0 } }
print(f(5)) // prints 5
```

## <a id="n1"></a>N1. Places

<a id="n1-1"></a>**N1.1** A narrowing is a fact about a place. A place is a binding's name, a field path
built on one (`o.v`, `a.b.c`), or a list element at a constant index (`xs[0]`). A constant index
is a literal, a constant expression, or a `const` whose value is known. An element at any other
index is not a place and does not narrow.

A write that may change the tested element ends the fact, through any name of the list. `xs[1] = null`
cannot change `xs[0]`, so the fact holds. `xs.pop()` may, because the length of a list is not tracked.

```vl
type O = { v: i32 | null }
function f(o: O): i32 {
  if o.v != null { return o.v + 1 }
  return 0
}
print(f({ v: 4 })) // prints 5
```

```vl
function f(xs: (i32 | null)[], i: i32): i32 {
  if xs[i] != null { return xs[i] + 1 } // refused: operator '+' is not defined for i32 | null and i32
  return 0
}
```

```vl
const xs: (i32 | null)[] = [1, 2]
if xs[0] != null {
  xs[1] = null
  print(xs[0] + 1) // prints 2
}
```

```vl
const xs: (i32 | null)[] = [1, 2]
if xs[0] != null {
  xs.pop()
  print(xs[0] + 1) // refused: operator '+' is not defined for i32 | null and i32
}
```

**[planned]** An index that is not constant narrows too, as part of the IR narrowing work: when it
is a `const` or a `let` not reassigned between the test and the read. That narrowing ends at any
write to the container at any index, at a rebinding of the container, and at a call that may write
it; `m[k]` on a map follows the same rule.

> Why: An element is a place only because every write that can change it ends its fact: a write
> to the container at an index that may be the same, a rebinding of the container, and a call that
> may write it. Narrowing an element without all three would let a checked program read a stale value.

> Status: planned.

<a id="n1-2"></a>**N1.2** A narrowing changes the type a place READS at. It never changes what the place
accepts: a write is checked against the declared type ([N4.1](#n4-1)).

A record, list or map narrowed by `is` to a type narrower than its declared type, whether or
not the two store alike ([records.md §T4.5](records.md#t4-5)), is read at the narrowed type, and is never delivered as it: not bound, passed,
pushed, assigned, returned, or placed in a literal at the narrowed type. The refusal names a
copy, which is delivered instead. An un-annotated binding of the narrowed place takes the
declared type.

```vl
type A = { x: i32 }
type B = { x: 1 | 2 }
const keep: B[] = []
function stash(a: A) {
  if a is B { keep.push({ x: a.x }) }
}
stash({ x: 2 })
stash({ x: 7 })
print(keep.length) // prints 1
```

```vl
type A = { x: i32 }
type B = { x: 1 | 2 }
const keep: B[] = []
function stash(a: A) {
  if a is B { keep.push(a) }
} // refused: 'a' is narrowed by `is` only for reading its fields; it is still declared A and a later write may widen it, so it cannot be delivered as B
```

```vl
type K = 1 | 2
function f(xs: i32[]): K[] {
  if xs is K[] { return xs } // refused: 'xs' is narrowed by `is` only for reading its elements
  return []
}
```

> Why: A record, list or map is shared, not copied. The narrowing is a fact about its contents
> now, and a holder of the declared type may write a value the narrowed type does not allow after
> the narrowed scope ends, so a delivered narrowed value could later hold that value. A correct
> program with no such write is refused too, and spells the copy.

## <a id="n2"></a>N2. Tests that narrow

<a id="n2-1"></a>**N2.1** `x != null` narrows `x` to its type without `null` where the test holds, and to
`null` where it fails. `x == null` is the same test reversed.

```vl
function len(s: string | null): i32 {
  if s == null { return 0 }
  return s.length
}
print(len("abc")) // prints 3
```

<a id="n2-2"></a>**N2.2** `x is T` narrows `x` to the members of its type that fit `T` where the test holds,
and to the members left over where it fails. `x !is T` is the same test reversed.

```vl
function f(x: i32 | string): i32 {
  return if x is i32 { x + 1 } else { x.length }
}
print(f("abc")) // prints 3
```

`x is T` is true exactly when the value fits `T`, not when its declared type is `T`. A
record value with the same field names as a record type fits it when each field's value
fits that type's field. A record with more fields than the type fits it too
([types.md §T3.4](types.md#t3-4)).

```vl
type A = { x: i32 }
type B = { x: 1 | 2 }
function f(v: A | B): string {
  if v is B { return "B" }
  return "A"
}
const a: A = { x: 1 }
print(f(a)) // prints B
```

> Why: VL's records are structural, with same-shape records one type, so an `is` that answered by
> declared type would need a hidden tag on every record and would contradict that.

A record target `T` must be within an arm `x` is known to be in: some record arm of `x`'s declared
or narrowed type has each of `T`'s fields. `T` may be narrower than that arm without being a
member, and the test checks the value. A target with a field no such arm has makes the test a
type error. Casts ([expressions.md §E8.6](expressions.md#e8-6)) and `match` patterns follow the
same rule. Over a type parameter or a parameter with no annotation, the rule applies at each
instance, and the refusal names the call.

```vl
type A = { n: i32 | string }
type B = { n: string }
type C = { m: i32 }
function g(u: A | C): string {
  if u is B { return u.n }
  return "no"
}
const s: A | C = { n: "s" }
const one: A | C = { n: 1 }
print(g(s)) // prints s
print(g(one)) // prints no
```

```vl
type A = { v: i32 }
type C = { v: i32, s: string }
function f(a: A): boolean {
  return a is C // refused: `is C` over A: C is within no arm of A
}
```

> Why: A test chooses among values the operand's arms can hold. A field no arm declares is one no
> value is known to carry, so the test would widen the record to a field its type does not
> promise.

> Status: partial: an `is` whose target contains no arm's fields checks clean, and a cast to a target that shares an arm's field names but no value with it is refused as not a member.

Over a list, `xs is K[]` is true when every element fits `K`, at every nesting depth, whatever
list type stores the elements. An empty list fits `K[]` when it is open
([records.md §T6.1](records.md#t6-1)) or its own element type shares a value with `K`, whatever
the declared type of the place that holds it. Over a map typed
`Map<K, V1>`, `m is Map<K, V2>` with `V2` narrower than `V1` is true when every value is a `V2`,
whatever map type stores the values, a union of map types included; an empty map passes. Where
the test holds, elements and values read at the narrowed type until a write that may store a
value outside it: a write through the place or any alias of it, or a call that may write it
([N5.1](#n5-1)). A write of a value that fits keeps the narrowing. A key read still answers
`V2 | null`.

```vl
type K = 0 | 1
const b: i32[] = [5, 6]
const c: i32[] = [0, 1]
const e: i32[] = []
print(b is K[]) // prints false
print(c is K[]) // prints true
print(e is K[]) // prints true
const s: string[] = []
print(s is K[]) // prints false
```

```vl
type K = 1 | 2
const a: u8[] = [1, 2]
const q: u8[] | K[] = a
print(q is K[]) // prints true
```

```vl
const w: Map<string, string | null> = Map()
w["a"] = "x"
print(w is Map<string, string>) // prints true
```

```vl
type K = 1 | 2
function f(xs: i32[]): i32 {
  if xs is K[] {
    xs.push(5)
    const j: K = xs[0] // refused: `j`: expected K (1 | 2), got i32 — 'xs' is no longer narrowed to K[]
    return j
  }
  return 0
}
```

The test costs a loop over the elements or values, paid only where the static types cannot
answer it.

> Why: A list or map fits a type when its contents do, as a record fits when its fields do. The
> elements decide, not how they are stored. An empty list has only its element
> type to go by: a fixed one can never become a `K[]` it shares no value with, and an open one can
> become any. The narrowing ends at the first write that might add
> a non-`K`, and where the checker cannot tell whether a write reaches the container it ends too.

> Status: partial: over a union of map types `is` reads the member the value was delivered as, over a member stored apart from the pattern the then arm reads at the member's type, and a Json value's narrowing ends at every write that may reach it.

<a id="n2-3"></a>**N2.3** `x is L`, for a literal or a union of literals `L`, narrows a literal union the same
way. A compare `x == L` against one literal narrows exactly as `x is L` does, and `x != L` as
its negation.

```vl
type K = "a" | "b" | "c"
function f(k: K): string {
  if k is "a" { return "A" }
  const j: "b" | "c" = k
  return j
}
print(f("c")) // prints c
```

The narrowing covers the then-branch, the else-branch, the fall-through
after an exiting guard, and `!=` reversed, and composes under `&&`, `||` and `!` wherever
`is` does. As with `is`, a later compare or `match` arm naming a member narrowed away is
the `dead-test` warning ([expressions.md §E3.1](expressions.md#e3-1)).

> Why: `x is L` reads as `x == L` with narrowing, and one spelling that narrows beside one that
> does not would be a trap.

Over a number, what `x is L` tests and what it narrows `x` to are [types.md §T3.3](types.md#t3-3)'s.

<a id="n2-4"></a>**N2.4** A compare of a record's literal-typed field with a literal, `c.kind == "m"`, narrows
`c` to the members of its union whose field can hold that literal, and where it fails, to the
members whose field can hold another value.

```vl
type M = { kind: "m", x: i32 }
type Q = { kind: "q" }
function f(c: M | Q): i32 {
  if c.kind == "m" { return c.x }
  return 0
}
print(f({ kind: "m", x: 6 })) // prints 6
```

<a id="n2-5"></a>**N2.5** `!` swaps where a test's facts hold. `a && b` checks and runs `b` with `a`'s facts,
and holds the facts of both where it is true. `a || b` checks and runs `b` with the facts of
`a` failing, and holds the facts of both failing where it is false.

```vl
type P = { y: i32 | null }
function f(x: P | null): i32 {
  if x != null && x.y != null && x.y > 0 { return x.y }
  return 0
}
print(f({ y: 4 })) // prints 4
```

```vl
function f(a: i32 | null, b: i32 | null): i32 {
  if a == null || b == null { return 0 }
  return a + b
}
print(f(2, 3)) // prints 5
```

<a id="n2-6"></a>**N2.6** `x?.y is T` narrows `x` to non-null and `x.y` to `T` where it holds. `x?.y != null`
narrows `x` to non-null and `x.y` to its type without `null`.

```vl
type I = { y: i32 | string }
function f(x: I | null): i32 {
  if x?.y is i32 { return x.y + 1 }
  return 0
}
print(f({ y: 4 })) // prints 5
```

```vl
type I = { y: i32 | null }
function f(x: I | null): i32 {
  if x?.y != null { return x.y + 1 }
  return 0
}
print(f({ y: 4 })) // prints 5
```

<a id="n2-7"></a>**N2.7** Inside a generic function, `y is T` tests against the type `T` is instantiated at.
At a `new` type, a value of another type does not fit ([functions.md §T9.11](functions.md#t9-11),
[T10.2](functions.md#t10-2)).

```vl
function pick<T>(x: T, y: T | null): T {
  if y is T { return y }
  return x
}
print(pick(1, null)) // prints 1
print(pick(1, 5)) // prints 5
```

## <a id="n3"></a>N3. Where a fact holds

<a id="n3-1"></a>**N3.1** A test's facts hold in the branch that runs when the test held, and its reversed
facts in the `else` branch. The test of an `else if` starts from the facts of the tests
before it failing.

<a id="n3-2"></a>**N3.2** When a branch always exits, by `return`, `break`, `continue` or a call that never
returns ([statements.md §S8.2](statements.md#s8-2)), the facts of the other branch hold after the `if`, to the end
of the enclosing block. Successive guards add up. Every construct of [N4.2](#n4-2) is read the
same way: past it, a place reads at the union of the types the paths that fall through leave it at,
a path starting from the facts its test or arm pattern gives it.

```vl
type A = { kind: "a", n: i32 }
type B = { kind: "b", s: string }
type C = { kind: "c", z: i32 }
function f(u: A | B | C): i32 {
  if u is A { return u.n }
  if u is B { return u.s.length }
  return u.z
}
print(f({ kind: "c", z: 9 })) // prints 9
```

```vl
function f(x: string | i32): i32 {
  if x is string { return 1 }
  if x is i32 { return 2 }
  return x.length
}
print(f(2)) // prints 2
```

```vl
function g(x: i32 | null): i32 {
  match x {
    null => {
      return 0
    }
    _ => {}
  }
  return x + 1
}
print(g(4)) // prints 5
```

```vl
function h(x: i32 | null, c: boolean): i32 {
  match x {
    null => {
      if c { return 0 }
    }
    _ => {}
  }
  return x + 1 // refused: operator '+' is not defined for i32 | null and i32
}
```

```vl
import { panic } from "std:panic"

function k(x: i32 | null, y: string | null): i32 {
  x != null || panic("no")
  y ?? panic("no")
  return x + y.length
}
print(k(1, "ab")) // prints 3
```

> Why: a `match` is an `if` chain over its arms ([N4.2](#n4-2)), so it reads past an exiting
> arm as the `if` does past an exiting branch.

```vl
const xs: (i32 | null)[] = [1, null, 3]
let t = 0
for x in xs {
  if x == null { continue }
  t += x
}
print(t) // prints 4
```

<a id="n3-3"></a>**N3.3** A `while` condition's facts hold in its body, and are tested again before every
iteration.

```vl
let y: i64 | boolean = 3
while y is i64 {
  print(y + 1)
  y = true
}
print(y)
// prints 4, true
```

<a id="n3-4"></a>**N3.4** A chain of `if` and `else if` whose tests leave the tested place no member
has no path past its last branch. A function may end in such a chain without a final value. Writing
the last test explicitly, rather than a bare `else`, is the exhaustive spelling: adding a member to
the union makes the chain fail to compile wherever its value has a declared type, or where it ends a
function in statement position; with an inferred result the type silently gains `| null`. An `else`
would silently take the new member. No lint discourages it, and a test that narrowing has already
decided costs nothing at run time (**[planned]**).

```vl
type A = { kind: "a", n: i32 }
type B = { kind: "b" }
function f(u: A | B): i32 { return if u is A { u.n } else if u is B { 0 } }
print(f({ kind: "a", n: 3 })) // prints 3
```

> Status: planned.

<a id="n3-5"></a>**N3.5** A list or set place `k` is known non-empty inside `if k.length > 0` or
`while k.length > 0` (also `!= 0`, `>= 1` and `0 < k.length`), and after a statement `k.push(…)`
that pushes at least one value (an argument that is not a spread), or `k.add(…)` on a set
([records.md §T7.2](records.md#t7-2)), for the rest of the block or function body it stands in. Where
a list `k` is known non-empty, the first `k.pop()` has the element type, not `T | null`. A second
pop, a write to `k`, or any call that may change `k` ends that fact. The fact ends with the block
the push or add stands in, so one in a branch, a loop body, a nested block or a function value
proves nothing after that block. It holds only where the built-in `push`, `add` and `pop` take the
calls: a `self`-function that shadows one ([expressions.md §E11.6](expressions.md#e11-6)) has its
own result type. No set read is typed `T | null` today, so a set's fact changes no
type yet; it binds any such read the language adds.

```vl
function f(k: i32[]): i32 {
  if k.length > 0 { return k.pop() + 1 }
  return 0
}
print(f([4])) // prints 5
```

```vl
function g(k: i32[], v: i32): i32 {
  k.push(v)
  return k.pop() + 1
}
print(g([], 4)) // prints 5
```

```vl
function h(k: i32[], v: i32): i32 {
  if v > 0 { k.push(v) }
  return k.pop() + 1 // refused: operator '+' is not defined for i32 | null and i32
}
```

> Why: A pop on a list just tested non-empty, or just pushed to, cannot return `null`, so typing it
> `T | null` would force a check that can never fail, or an `x!` that asserts nothing. A push is a
> write that establishes the fact, as [N4.1](#n4-1) lets a write establish the type it stores: a
> list pushed to is not empty, as a set added to is not. Only the
> first pop is proven, since it may empty the list; facts are not counted, so two pushes still prove
> one pop. The fact is consumed by a pop rather than joined, so it does not meet at joins as
> [N4.2](#n4-2)'s types do.

> Status: partial: any call ends the fact, including one that cannot change `k`, and a push at a module's top level does not open it.

## <a id="n4"></a>N4. Writes

<a id="n4-1"></a>**N4.1** A write to a narrowed place is checked against the place's declared type. It then
narrows the place to the type of the value written, for the reads after it. A write of a
value the declared type does not admit is refused, and the message names the declared type. A call
through the place is typed as [functions.md §T9.14](functions.md#t9-14) types it: by every write to
it where no function type is written, not by the narrowed read.

```vl
let x: i64 | boolean = 3
if x is i64 {
  print(x + 1)
  x = true
  print(x)
}
// prints 4, true
```

```vl
let x: i64 | boolean = 3
if x is i64 {
  x = "s" // refused: `x`: expected i64 | boolean, got "s"
}
```

> Why: An annotation bounds what may be written; it does not fix what a read sees. A read takes
> the most recent write's type, not the join of all writes, so
> `let x = null; const y: string | null = x; x = 5` delivers a `null` soundly.

> Status: partial: a write of `null` does not narrow the place to `null`, and a write of an integer literal that is a member of a union beside a number member narrows to the declared type past its null.

<a id="n4-2"></a>**N4.2** After a construct with more than one path, a place reads at the union of the types
each path through it left it at. The value is not converted, so numbers of two types stay two members,
unlike at a join ([types.md §T3.6](types.md#t3-6)). Such a construct is any that may choose or skip code: an `if`;
a `match`, whose arms are its paths; the right operand of `&&`, `||` and `??` and the rest of a
`?.` chain, each of which runs on one path only; a labelled block a `break` may leave early; and a
loop body, which may run zero times. A path that always exits contributes nothing. A path that
runs none of the construct's code keeps the place as it was before the construct, as the path
past an `if` with no `else` does. The rule holds wherever the construct stands, as a statement or
inside an expression.

```vl
function f(s: string | null): i32 {
  let t = s
  if t == null { t = "fresh" }
  return t.length
}
print(f(null)) // prints 5
```

```vl
function f(c: boolean): boolean {
  let x: i64 | boolean = 3
  if x is i64 {
    if c { x = true }
    return x // refused: return: expected boolean, got i64 | boolean
  }
  return false
}
```

```vl
function g(a: i32, c: boolean): i32 {
  let t = null
  match a {
    9 => {
      t = 5
    }
    _ => {}
  }
  c && (t = 7) > 0
  return t ?? -1
}
print(g(9, false)) // prints 5
print(g(1, true)) // prints 7
print(g(1, false)) // prints -1
```

> Why: One general rule replaces special cases such as `if x == null { x = 0 }`: each path
> through the construct carries its own facts and the place reads at their meet afterwards. A
> `match` is an `if` chain over its arms and a short circuit an `if` with no `else`, so a rule
> for `if` alone would leave a write in either reading as if it had run on every path, or on none.
> A fact a
> call or alias write may have ended on any path stays ended after the join, which is sound and
> deliberately imprecise.

## <a id="n5"></a>N5. What ends a fact

<a id="n5-1"></a>**N5.1** A call ends a fact about a place when a function that writes the place may run
during it. Such a function is a closure that assigns the place, a function that calls one,
or, for a module binding or a field, any function that writes it. A call that cannot reach
such a function keeps the fact. Code after the call reads the place at its declared type
until a new test.

```vl
let v: f64 | boolean = 1.5
const k = () => {
  return v = true
}
if v is f64 {
  k()
  print(v * 2.0) // refused: operator '*' is not defined for f64 | boolean and f64 — 'v' is no longer narrowed to f64: the call to 'k' on line 6 may reassign it
}
```

```vl
let v: f64 | boolean = 1.5
const k = () => {
  return v = true
}
if v is f64 {
  k()
  if v is f64 { print(v) } else { print("flipped") }
}
// prints flipped
```

```vl
type O = { v: i32 | null }
function clr(o: O) { o.v = null }
function f(o: O): i32 {
  if o.v != null {
    clr(o)
    return o.v + 1 // refused: 'o.v' is no longer narrowed to i32: the call to 'clr' on line 5 may reassign it
  }
  return 0
}
```

```vl
let v: i32 | null = 1
function clr() { v = null }
function outer() { clr() }
function f(): i32 {
  if v != null {
    outer()
    return v + 1 // refused: 'v' is no longer narrowed to i32: the call to 'outer' on line 6 may reassign it
  }
  return 0
}
```

```vl
let v: i32 | null = 1
function noop(): i32 { return 3 }
function f(): i32 {
  if v != null {
    noop()
    return v + 1
  }
  return 0
}
print(f()) // prints 2
```

A read later in the same statement as such a call is refused.

> Why: A narrowed read is a representation decision (the value is read unboxed as the narrowed
> member), so keeping a narrowing across a call that may reassign the binding would trap. Only a call that may reach a writer ends it, so
> an unrelated callback such as `xs.map((x) => x + 1)` keeps the narrowing.

<a id="n5-1a"></a>**N5.1a** A module can be handed a function it cannot see: as an argument, inside a list
or record it shares, or as a method of a type it does not know. Calling one ends what a test showed
about anything other modules could change.

```vl
// file: lib.vl
let v: i32 | null = 1
export function clear() { v = null }
export function get(f: () => void): i32 {
  if v != null {
    f() // may call clear
    return v // refused: return: expected i32, got i32 | null
  }
  return 0
}
// file: main.vl
import { clear, get } from "./lib"

print(get(() => { clear() }))
```

To keep the value, give it a name before the call:

```vl
// file: lib.vl
let v: i32 | null = 1
export function clear() { v = null }
export function get(f: () => void): i32 {
  if v != null {
    const now = v
    f()
    return now
  }
  return 0
}
// file: main.vl
import { clear, get } from "./lib"

print(get(() => { clear() })) // prints 1
```

Other modules could change:
- a `let` of the module that is exported, or that a function other modules can reach writes;
- a parameter or a local `let` that a closure writes, once that closure has been handed on;
- what a record, list or map holds, unless no other module can reach it. This includes what `is` or a
  length test showed.

Any other test of a parameter, a `const` or a local `let` itself keeps holding, such as `p != null`. So
does `c.kind == "m"` where that record's `kind` can hold nothing else.

The same holds when the module calls its own function, and that one calls the function handed in. A
function that a module imports by name is not such a function: its own module
says what it changes and whether it runs functions it was handed.

> Why: A module checks the same whoever imports it, and an error is in the module that has to change
> ([modules.md §M7.1](modules.md#m7-1)).

> Status: partial: such a call ends a test only where some module of the program hands in a function that writes the place.

<a id="n5-2"></a>**N5.2** Inside a loop, a fact from outside the loop that a write in the loop may falsify is
refused at its reads, since a read before the write runs again after it. A test inside the
loop narrows each iteration.

```vl
function f(x: i32 | null): i32 {
  let v = x
  if v != null {
    let t = 0
    for i in 0 until 2 {
      t += v // refused: 'v' is no longer narrowed to i32: the assignment to 'v' on line 7 in the loop around this read may reassign it
      v = null
    }
    return t
  }
  return 0
}
```

<a id="n5-3"></a>**N5.3** A closure used locally by name keeps the facts it captured. A closure that
escapes, by being returned, stored, or passed to a function, loses every captured fact about a
field, element or map-value path, and every captured fact about a name assigned anywhere. A
record, list or map narrowed by `is` ([N1.2](#n1-2)) is narrowed by what its fields, elements or
values hold, whether or not the two types store alike, so an escaping closure loses that
narrowing as it loses their paths.

```vl
type O = { v: i32 | null }
function f(o: O): i32 {
  if o.v != null {
    const g = () => o.v + 1
    return g()
  }
  return 0
}
print(f({ v: 1 })) // prints 2
```

```vl
type O = { v: i32 | null }
function f(o: O): () => i32 {
  if o.v != null {
    return (): i32 => o.v + 1 // refused: 'o.v' is not narrowed inside the function on line 4
  }
  return (): i32 => 0
}
```

```vl
type A = { n: i32 | string }
type B = { n: string }
function f(u: A): string {
  if u is B {
    const g = (): string => u.n
    return g()
  }
  return "no"
}
print(f({ n: "s" })) // prints s
```

```vl
type A = { n: i32 | string }
type B = { n: string }
function f(u: A): () => string {
  if u is B {
    return (): string => u.n // refused: 'u' is not narrowed inside the function on line 5
  }
  return (): string => "no"
}
```

> Why: An escaped closure may run after the function that made it has returned, when any holder
> of the object may have written a captured path, so no analysis of that function bounds it. A
> closure used locally by name runs while that analysis still holds. `u is B` above proves only
> that `u.n` holds a string, which a write through another reference to `u` undoes, so the name
> is lost as the path `u.n` is.

> Status: partial: without the `: i32` annotation, the escaping `o.v` lambda above is reported with two more errors, naming `<error>` and `''`.
