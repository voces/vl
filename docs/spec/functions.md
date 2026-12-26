# Functions, generics and named types

Function types, generic functions and types, type aliases and nominal types, and `typeof` in a
type. The primitive, literal and union types are in [types.md](types.md), and records, lists and
maps in [records.md](records.md).

## <a id="t8"></a>T8. Functions

<a id="t8-1"></a>**T8.1** `(a: A, b: B) => R` is the type of a function that takes an `A` and a `B` and returns an `R`.

```vl
function twice(f: (n: i32) => i32, x: i32): i32 { return f(f(x)) }
print(twice((k: i32) => k + 1, 1)) // prints 3
```

Parameter names in a function type are documentation only: two function types that
differ only in their names are the same type. So named arguments work only in a call to a
declared function.

```vl
const f = (n: i32) => n
f(n: 2) // refused: named arguments work only on declared functions, not on a function value
```

A function type may name some of its parameters and not others. A keyword cannot be a name, and
one list cannot name the same parameter twice; `_` may repeat. A half-named type such as
`(node: i32, i32) => boolean` compiles, and once programs use one this cannot be taken back.

```vl
type Visit = (node: i32, i32) => boolean
const v: Visit = (a: i32, b: i32) => a < b
print(v(1, 2)) // prints true
```

```vl
type D = (a: i32, a: i64) => i32 // refused: the parameter name `a` appears twice in this function type
```

> Why: If names were part of the type, every lambda would need them, and two closures that differ
> only in a parameter's spelling could not be assigned to each other. Since a name is
> documentation only, naming just the parameters worth naming loses nothing.

A parameter marked `b?: T` in a function type may be left out by a call through a value of that
type; passed, it is a `T`. The marked parameters come last. A declared function's or a lambda's
optional `b?: T`, default `b: T = e` and rest `...xs: T[]` appear in its type as `b?: T | null`,
`b?: T` and `xs?: T[]` ([expressions.md §E11.3](expressions.md#e11-3)).

An unnamed marked parameter is written `_?: T`. Two function types that differ only in whether a
parameter is marked are different types.

> Status: planned.

> Why: In a type, `?` says only that the argument may be left out; passed, it is a `T`, and the
> function the value holds fills its own default. A declaration's `?` also supplies that default,
> `null`, which is why it adds `| null`. Optional and required parameters do not stand in for each
> other, and a function that takes fewer parameters does not stand for a type with more, so a call
> never leaves out a parameter the function cannot fill or drops an argument it passes.

<a id="t8-2"></a>**T8.2** A parameter of a declared function or a lambda can be optional, have a default, or
collect the rest of the arguments. A call may leave out an optional or defaulted parameter,
directly or through a function value ([expressions.md §E11.1](expressions.md#e11-1)).

```vl
function add(a: i32, b: i32 = 10): i32 { return a + b }
print(add(1)) // prints 11
print(add(1, b: 2)) // prints 3
function sum(...xs: i32[]): i32 { return xs.length }
print(sum(1, 2, 3)) // prints 3
print(sum(...[4, 5])) // prints 2
```

An optional `b?: T` is `b: T | null = null`. A default `b: T = e` is evaluated at each call
that leaves `b` out, with its names meaning what they mean where the function is declared. Only
the last parameter can be a rest parameter `...xs: T[]`. `f(...list)` spreads a list into a rest
parameter, and only into one.

> Why: A rest parameter fixes the argument count at every direct call, which a list parameter
> does not, so a call can be compiled for its count, and the function always receives a list it alone holds. A list spreads only
> into a rest parameter because VL has no tuple type, and a list's length is not known when the
> program is checked.

<a id="t8-3"></a>**T8.3** A function can be used as another function type when each argument of that type
converts to the function's parameter, and the function's result converts to that type's result;
a call through it behaves exactly as a call through a hand-written wrapper would, and the value is
still the function itself ([T8.4](#t8-4)). Each parameter of the type must be one the function takes
at that position, a parameter the type marks `?` one the function marks `?`, and each parameter the
function takes beyond the type's one it marks `?`; a call that leaves a parameter out reaches the
function with it left out, and the function fills its own default
([expressions.md §E11.3](expressions.md#e11-3)). When a function fits several members of a union
of function types only through its `?` tail, it takes the member of its full arity, and is refused
if there is none ([T3.1](types.md#t3-1)). A closure sees later changes to the variables it captures.

```vl
function f(x: i32 | null): i32 { return 1 }
const g: (x: i32) => i32 | null = f // a call is as if `(x: i32) => f(x)`
print(g(3)) // prints 1
let n = 1
const get = () => n
n = 2
print(get()) // prints 2
```

A function with an un-annotated parameter, used as a union of function types, takes the
one member it fits. If it fits several it is refused ([T3.1](types.md#t3-1)); if it fits none, as any
mismatch is.

```vl
function str(_a) { return "s" }
type F = ((a: i32) => string) | ((a: i32) => boolean)
const k: F = str
print(if k is (a: i32) => string { k(1) } else { "b" }) // prints s
```

```vl
function ff(x) { return x + 1 }
const u: ((x: i32) => i32) | ((x: f64) => f64) = ff // refused: this function fits more than one member of the union
```

A lambda written where such a union is expected follows the same rule. Its un-annotated body is
typed by whichever member it is built at, so only its number of parameters and its annotations
pick a member. With an un-annotated parameter it is refused when more than one member matches its
parameter count, its annotated parameters and its annotated result, whatever the member order.

```vl
const u: ((x: i32) => i32) | ((x: f64) => f64) = (x) => x + 1 // refused: this function fits more than one member of the union
```

```vl
const u: ((x: f64) => f64) | ((x: i32) => i32) = (x) => x + 1 // refused: this function fits more than one member of the union
```

```vl
type F = ((a: i32) => string) | ((a: i32) => boolean)
const k: F = (_a) => "s" // refused: this function fits more than one member of the union
```

```vl
type F = ((a: i32) => string) | ((a: i32) => boolean)
const k: F = (_a): string => "s"
print(if k is (a: i32) => string { k(1) } else { "b" }) // prints s
```

```vl
const u: ((x: i32) => i32) | ((x: f64) => f64) = (x: i32) => x + 1
print(u is (x: i32) => i32) // prints true
```

When an `if`, a `match`, a block or a function's returns can produce different functions and no
type is written, functions with the same parameter types combine into one function type whose
result is the union of theirs; an `is` test for one branch's own signature can then never be
true, and warns. Functions with different parameter types combine into a union of function
types; a call through it is typed by [T9.14](#t9-14), and is refused when a member cannot take the
call's arguments. This is provisional: a function
carries no runtime tag today, and if it gains one the `is` answer changes.

```vl
function inc(x: i32): i32 { return x + 1 }
function name(x: i32): string { return "n" }
function pick(c: boolean) { return if c { inc } else { name } }
print(pick(true)(1)) // prints 2
```

> Why: A union value holds one function, so picking among several members it fits would be
> arbitrary. Refusing every such spelling alike is the safe choice and can be relaxed later on
> request. A lambda's body cannot pick the member, because checking it at each member would make
> the choice depend on which members its body happens to type-check at.

> Status: partial: a call through a union of annotated function types is refused as "called value is not a function".

<a id="t8-4"></a>**T8.4** Functions cannot be compared with `==`; `===` tests whether two values are the
same function.

```vl
const f = (x: i32): i32 => x + 1
const a: ((x: i32) => i32) | null = f
print(a == null) // prints false
print(f === f) // prints true
```

```vl
const f = (x: i32): i32 => x + 1
print(f == f) // refused: `==` compares values, and a function has none
```

`==` is refused whenever both sides can hold a function in the same place: the values
themselves, a union member, the inside of a nullable, a record field, a list element or a map
value. The error points at `===`. `u == 5` and `cb == null` stay legal.

```vl
const xs = [(x: i32): i32 => x + 1]
print(xs == xs) // refused: `==` compares values, and a list of functions has none
```

A function keeps its identity through every conversion ([T8.3](#t8-3)) and every move. A value
used at another function type, passed, stored, or read back out of a list, record or map is `===`
to the function it came from, a lambda as much as a named function. A lambda that captures no
local variable of an enclosing function is one function wherever it is evaluated; a module-level
binding is not a capture. Each evaluation of a lambda that captures a local makes a new function,
even with equal captures.

```vl
function inc(x: i32): i32 { return x + 1 }
function same(a: (x: i32) => i32 | f64, b: (x: i32) => i32 | f64): boolean {
  return a === b
}
print(same(inc, inc)) // prints true
const g: (x: i32) => i32 | f64 = inc
print(g === inc) // prints true
const mk = (n: i32) => (x: i32): i32 => x + n
print(mk(1) === mk(1)) // prints false
const mk0 = () => (x: i32): i32 => x
print(mk0() === mk0()) // prints true
```

> Why: Whether two functions behave the same cannot be decided, and comparing what they capture
> would be a third kind of equality. A conversion changes how a call reaches the function, not
> which function it is; if it made a new one, a value would compare unequal to itself after
> passing through a wider parameter, and identity would depend on the types a reference crossed.
> A lambda that captures no local costs no allocation.

> Status: partial: a lambda delivered at a wider function type compares unequal to its source and to itself delivered twice, and a lambda whose only captures are local `const`s that fold to a number is one function.

## <a id="t9"></a>T9. Generics

<a id="t9-1"></a>**T9.1** A function may take type parameters, `function id<T>(x: T): T`. Type arguments
are inferred from the call or written `id<f64>(3)`. Each call is checked at its own type
arguments, and a body that is invalid at those arguments is refused at that call. A shape
function's untaken arm is not part of the body at that call ([T9.11](#t9-11)).

```vl
function id<T>(x: T): T { return x }
print(id(3)) // prints 3
print(id("s")) // prints s
print(id<f64>(3)) // prints 3
```

```vl
function f<T>(x: T | null): i32 {
  if x == null { return 0 }
  return x + 1
}
print(f("s")) // refused: operator '+' is not defined for string and i32 (the body of `f`, used at 3:10)
```

> Why: An explicit `<T>` with no bound is an open hole, exactly as an unannotated parameter is, so
> two spellings of one generic get one verdict; a union containing `T` is checked the same way, at
> each call's own type. The refusal is the one the argument earns at the call, stating expected
> and got, so it reports the disagreement found rather than teaching the feature.

Explicit type arguments may follow any callee that is a declared generic function's name, or
whose type is a generic function's: a member, an element, a call's result or a parenthesised
value. They fix that function's declared type parameters in its declared order, as inference
would have. A parameter left un-annotated ([T9.5](#t9-5)) is no declared type parameter and takes
none. A `<…>` run is read as type arguments when it closes with `>` directly followed by `(`,
or, after anything but a call's result, by a token that cannot continue an expression (a line
end, `)`, `]`, `}`, `,` or `;`), and refused before a `.`; otherwise `<` is a comparison. With no
call, `f<A>` is an instantiation expression: the function value `f` reads, at the type its type
arguments bind, as a read of `f` delivered to that type is, under the same refusals as a call's.
A callee whose type is a concrete function, or a built-in method, is refused, naming that it is
not generic. So is a callee whose functions at the call, as flow
narrows them ([narrowing.md §N4.1](narrowing.md#n4-1)), declare different type-parameter lists,
since its arguments have no one order; the call's result is still typed by the whole set
([T9.14](#t9-14)).

```vl
function id<T>(x: T): T { return x }
function mk() { return id }
const r = { f: id }
const fs = [id]
print(r.f<f64>(3) / 2.0) // prints 1.5
print(fs[0]<string>("s")) // prints s
print(mk()<f64>(5) / 2.0) // prints 2.5
```

```vl
function id<T>(x: T): T { return x }
const s = id<string>
print(s("a")) // prints a
const fs = [id<f64>]
print(fs[0](1.5)) // prints 1.5
```

```vl
const inc = (x: i32) => x + 1
const g = inc<i32> // refused: `inc` is not generic, so it takes no type arguments
```

```vl
const inc = (x: i32) => x + 1
print(inc<i32>(3)) // refused: `inc` is not generic, so it takes no type arguments
```

```vl
function two(a: boolean, b: boolean) { print(a && b) }
const o = { n: 1 }
const b = 2
const d = 3
two(o.n<b, d>(d)) // refused: wrong number of arguments: expected 2, got 1
```

> Why: The type arguments belong to the callee's type, not its spelling, so every place that holds a
> generic function takes them. They name the parameters of the function that runs, so the order
> check follows flow narrowing like any narrowing; the result's type, which must hold for every
> function the callee may run, does not ([T9.14](#t9-14)). An operator or operand after `>` keeps
> every `a < b > c` a comparison; inside a call's arguments, parenthesise a comparison, `(o.n < b)`.

> Status: partial: an instantiation at the enclosing function's type parameters is refused as a value, and at module level an instance read at a converting annotation, or one whose type parameter appears only in its result, is refused.

<a id="t9-2"></a>**T9.2** A bound `<T: { n: i32 }>` admits only a type with a stored field `n: i32`.

```vl
function get<T: { n: i32 }>(x: T): i32 { return x.n }
print(get({ n: 4, m: 1 })) // prints 4
```

```vl
function sum<T: { n: i32 }>(xs: T[]): i32 { return xs.length }
print(sum([1, 2])) // refused: i32 does not satisfy `{n:i32}`: no field `n: i32`
```

> Why: A bound member is satisfied exactly when the matching field read checks on that type, so
> satisfaction is not a second rule that could disagree with field access.

A bound may also name a method, `<T: { show(): string }>`. It is satisfied when `x.show()`
checks on the type with that result: a field holding such a function, or a `self`-function in
scope at the call. A field bound is satisfied only by a stored field. A bound's member types are
read where the bound is used, so `<T: { eq(T): boolean }>` takes another `T`; a bound alias's
body is read in its own scope and cannot name the parameter.

```vl
type P = { n: i32 }
function show(self: P): string { return "P" }
function describe<T: { show(): string }>(x: T): string { return x.show() }
const p: P = { n: 1 }
print(describe(p)) // prints P
type Q = { show: () => string }
const q: Q = { show: () => "Q" }
print(describe(q)) // prints Q
```

```vl
type P = { m: i32 }
function n(self: P): i32 { return 3 }
function get<T: { n: i32 }>(x: T): i32 { return x.n }
const p: P = { m: 1 }
print(get(p)) // refused: P does not satisfy `{n:i32}`: no field `n: i32`
```

A bound with a method member is not a type: it constrains a type parameter and has no values.
A type parameter handed to another generic's bounded parameter takes that bound as a
requirement ([T9.7](#t9-7)).

```vl
type Showable = { show(): string }
const s: Showable = { show: () => "x" } // refused: `Showable` is a BOUND, not a type
```

> Why: A method bound means `x.m(a)` type-checks, so satisfaction is the existing call resolution
> and cannot disagree with it. A value of a bound type would need dynamic dispatch, which a
> language that compiles one instance per type does not build.

<a id="t9-3"></a>**T9.3** A `let` initialised with a generic function keeps the generic type. Another
generic function of a compatible type may be stored in it. A concrete function may not.

```vl
function id<T>(x: T): T { return x }
let g = id
g = (x: i32) => x + 1 // refused: cannot assign (i32) => i32 to `g`: it keeps the generic type of its initializer
```

> Why: A concrete function written into a binding that holds a generic one would let later calls
> through it check at any type while the binding holds a function of one, so the write is refused. Writing another generic of compatible type keeps every call through the
> binding sound.

A generic function value a call hands back, directly or captured in a closure, keeps its generic
type and may be called at several types. A callee that calls the value itself fixes its type
inside that callee.

```vl
function a<T>(x: T): T { return x }
function pass<F>(f: F): F { return f }
const p = pass(a)
print(p(3)) // prints 3
print(p("s")) // prints s
```

```vl
function a<T>(x: T): T { return x }
function wrap<F>(f: F) { return () => f }
const w = wrap(a)
print(w()(3)) // prints 3
print(w()("s")) // prints s
```

<a id="t9-4"></a>**T9.4** A type alias may take type parameters.

```vl
type Pair<A, B> = { a: A, b: B }
const p: Pair<i32, string> = { a: 1, b: "s" }
print(p.b) // prints s
```

> Why: A generic alias is substitution: `Pair<i32, string>` is its body with each parameter
> replaced, the same type as that expansion and not a new nominal type.

<a id="t9-5"></a>**T9.5** A parameter with no annotation is an open hole, as an unbounded `<T>` is. Each call
instances the function at its own argument types, including a call through a record field or
other value the function flows into. A function no call instances still builds: its hole
parameters take the default the hole would take at check (`i32` when unconstrained). A shape
function is the exception ([T9.11](#t9-11)).

Everything this rule and [T9.5a](#t9-5a) say of a parameter with no annotation holds of one
annotated with an unbounded type parameter `T`, or with a type that holds it, such as `T[]` or
`{ v: T }`, where the call writes no type argument. A function no call instances is included. `T` is
bound to the type the literal takes, and every other argument that binds `T` must be deliverable at
that type. Otherwise `T` is bound from the arguments alone ([T9.6](#t9-6)). So with `n: i32`,
`f(1, n)` binds `T` to `i64` where the body delivers the first parameter to an `i64`, and an existing
`{ x: i32 }` never becomes an `{ x: f64 }`.

```vl
function inc(a) { return a + 1 }
print(inc(2)) // prints 3
print(inc(2.5)) // prints 3.5
const r = { f: inc }
print(r.f(4)) // prints 5
```

```vl
function tag(a) { return a + "!" }
const fs = { t: tag } // stored, never called: tag gets no instance; its body does not check at the i32 default, and the program still builds
print("built") // prints built
```

```vl
function tag(a) { return a + "!" }
print(tag(1)) // refused: operator '+' is not defined for i32 and string
```

> Why: An unannotated parameter and an unbounded `<T>` that names only that parameter are one hole, so
> deleting such a `<T>` never changes what a program means. A `T` that several parameters share also
> says that they agree. A function no call instances still builds because an unconstrained hole has one default, and it
> applies here as it does everywhere else.

> Status: partial: a body that does not check at the default is built with no body.

A hole parameter assigned into a nullable place stays open, and each instance writes
it at its own type; the place's type does not infer the parameter's.

```vl
let s: string | null = null
function g(x) {
  s = x
  return 0
}
g("abc")
if s != null {
  print(s.length) // prints 3
}
```

> Why: A nullable place admits every instance's own type, so it holds no one type to bind.

A hole parameter keeps its argument's own type where its body can deliver that type. The delivery
converts the value there and leaves the parameter alone, as a use of the other kind does for a
literal binding ([types.md §T2.5](types.md#t2-5)). An integer literal argument may take an `i64`
instead ([T9.5a](#t9-5a)).

```vl
function half(x) {
  const m: f64 = x // converted here; `x` stays an i32
  return x / 2
}
const n: i32 = 3
print(half(n)) // prints 1
print(half(3)) // prints 1
print(half(3.0)) // prints 1.5
```

A fresh literal whose own type the *closed destination* does not admit is built at that destination
instead, as at an annotated parameter: a list, record, number or function literal, or a binding
that holds only a record literal ([records.md §T4.5](records.md#t4-5)). The parameter then has
the destination's type. An existing value there is refused.

A closed destination has one representation, and is a call's parameter, an annotated binding or
field, a declared result, the destination of the call's result where the body hands the parameter back
([records.md §T4.5](records.md#t4-5)), or a slot of a fresh literal delivered to a closed type; one holding a
hole, a type variable or an open `null` is not closed. Only the first in the
body is consulted: the parameter keeps its argument's type if that destination admits it, and
otherwise the literal is built there. Every other must admit the resulting type. These are passed over:
- a union of several representations, other than a union of literals or a type with `null`;
- an assignment into a nullable place (above);
- a function type, for a hole the body also meets at another function type, or calls at an arity
  or argument type it does not take.

```vl
type W = { x: f64 }
function halfOf(p) {
  const w: W = p
  return p.x / 2 // the literal was built as a W
}
print(halfOf({ x: 3 })) // prints 1.5
function first(l) {
  const fs: f64[] = l
  return l[0] / 2
}
print(first([3])) // prints 1.5
```

```vl
function first(l) {
  const fs: f64[] = l // refused: i32[] is not f64[]
  return l[0] / 2
}
const xs: i32[] = [3]
print(first(xs))
```

> Why: A delivery on one line must not turn another line's integer division into a float one, so it
> converts the value and leaves the parameter alone. A list or record is shared and cannot be
> converted there, and a number whose type the destination does not admit has no implicit
> conversion, so a literal of either is built at the type it will be delivered at.

> Status: partial: a parameter annotated `T` takes no type from the body. At a destination that is not a plain number type, only a name with a type
> annotation keeps its own type; any other argument takes the destination's. A call above the
> declaration, of a function with a declared result or through an alias, misses a destination the
> body assigns to; above a nested function's declaration, it misses every destination.

<a id="t9-5a"></a>**T9.5a** An integer literal passed to a parameter with no annotation is an `i64`,
where it would be an `i32`, if the body delivers the parameter to an `i64` and no use needs the
`i32`. This is an exception to [T9.5](#t9-5), which leaves the parameter at its argument's type.
- **Literal:** a number written in the call, negated or in arithmetic over literals too. An `if` or
  `match` is not one, and neither is an expression that reads a name. A name keeps its type, a
  `const` included ([types.md §T2.4](types.md#t2-4)).
- **Radix literal:** read at the `i64`, so `0xFFFFFFFF` is 4294967295.
- **Delivered:** bound, assigned, passed or returned where an `i64` or `i64 | null` is declared,
  directly or through a binding with no annotation. Arithmetic does not count: `const b: i64 = x +
  1` and `t += x` leave `x` an `i32`. Nor does passing the parameter on to one with no annotation.
- **Needs the `i32`:** a use that an `i64` is refused at: an index, a range bound, an `i32`
  destination or arithmetic delivered to one, and an `f64` destination or arithmetic with a float
  ([types.md §T2.6](types.md#t2-6)). It may be a use of the parameter, in the body or in a function
  it is passed to, or a use of the call's result, directly or through a binding or another
  function's result. A type test is not one, so `x is i32` is false of a widened literal.
- **Unknown callee:** a call through a parameter has no body to read, so its literal stays an `i32`.

```vl
function next(x) {
  const b: i64 = x
  return x + 1
}
print(next(2147483647)) // prints 2147483648
const k = 2147483647
print(next(k)) // prints -2147483648
```

```vl
function at(x) {
  const b: i64 = x
  return [10, 20][x] // an index is an i32, so `x` is one
}
print(at(1)) // prints 20
function next(x) {
  const b: i64 = x
  return x + 1
}
const r: i32 = next(2147483647) // the result is needed at an i32, so `x` is one
print(r) // prints -2147483648
```

> Why: A literal has no width of its own to keep, so it takes the one the body asks for, and
> arithmetic on it does not wrap at 32 bits unless a use needs the `i32`. Its kind never changes, so
> an integer division stays one. A use that needs an `i32` wins, so no call is refused for a width
> its literal does not show.

> Status: partial: a literal passed to a parameter annotated `T` stays an `i32`. A delivery from an arm of an `if`, `match` or `??` does not count. A call above
> the declaration, of a function with a declared result or through an alias, misses a destination
> the body assigns to; above a nested function's declaration, it misses every destination. A
> literal passed in a recursive call, direct or through another function, stays an `i32`. Where
> one call needs the `i32`, every call of the function keeps it. Literals whose types must agree
> with each other may all stay `i32`s where any call needs one. A width that check accepts and the
> build cannot yet lower is not taken back. Where one literal must be an `i64` and another an
> `i32`, the program may be refused. Each parameter that needs an `i32` is one or more further
> checks of the program, so many of them make a check slow.

<a id="t9-6"></a>**T9.6** A call binds its callee's type parameters from its arguments. A literal argument
may first take a type from the body ([T9.5](#t9-5), [T9.5a](#t9-5a)). Where the
arguments' uses of one parameter differ only by a lossless numeric widening (`i32` to `i64` or
`f64`, `f32` to `f64`), the parameter binds at the wider type, whatever the argument order. An
argument that only a union of type parameters admits binds every one of them to its type.

```vl
function f<T>(x: T, g: (i32) => T) { return g(2) }
const two: i32 = 2
print(f(two, (i) => i * 1.5)) // prints 3
function G<A, B>(v: A | B): A | B { return v }
print(G(5)) // prints 5
```

```vl
function f<T>(x: T, y: T) { return y }
const a: i64 = 2
print(f(a, 1.5)) // refused: argument 2: expected i64, got 1.5
```

A parameter no argument binds is bound by the call's destination. Failing that, a parameter
only the result names is bound by the uses of the result, each call separately; with no use, it
stays open, as a parameter a call leaves open does (below). Two uses asking two types are
refused.

```vl
function gid<T>(x: T): T { return x }
function sel<A>(f: (x: A) => A): (x: A) => A { return f }
const k: (x: f64) => f64 = sel(gid)
print(k(1.5)) // prints 1.5
function mkId<A>(): (x: A) => A { return (x: A) => x }
print(mkId()(1.5)) // prints 1.5
function mk<T>(): T[] { return [] }
const p = mk()
p.push(0.5)
print(p.length) // prints 1
```

```vl
function mkId<A>(): (x: A) => A { return (x: A) => x }
const f = mkId()
print(f("s"))
print(f(1)) // refused: argument 1: expected string, got 1
```

A generic function read with no call and delivered to a function type is that type's instance,
wherever it is read from: a name, a member, an element of a stored list or of a list literal
written in place. In a generic body each instance delivers its own. A parameter whose type names
a type variable its call has not bound decides nothing. Such a value, called or handed to such a
parameter, is judged by its type by the rule above, as its declaration's call is: whatever the
callee's spelling, the same parameter is refused, never built at a guessed type.

```vl
function nothing<A>(_x: i32): A | null { return null }
const f: (t: i32) => string | null = [nothing][0]
print(f(3) == null) // prints true
const c = f(3) == null
const g: (t: i32) => f64 | null = (if c { [nothing] } else { [nothing] })[0]
print(g(3) == null) // prints true
```

```vl
function gid<T>(x: T): T { return x }
const f: (x: f64) => string = [gid][0] // refused: `f`: expected (x: f64) => string, got (T) => T
```

> Status: partial: the conflict's refusal does not name the use that bound the parameter, and many reads with no call are refused or fail to build: in a generic body, from a stored list or member, through a value whose result or parameter must stay open for its uses, and through a name bound to the generic.

A parameter a call leaves open, one a union member admits whole (`v: A | i32` called with
`5`) or one an empty `[]` meets, is `never` at that call: in the result's type, where a member
that becomes `never` drops, and in the check of the body's return.

```vl
function G<A>(v: A | i32): A { return v }
const y: boolean = G(5) // refused: return: expected never, got i32
```

An un-annotated function returning a fresh list is the same case: each call's list takes its
element type from that call's uses.

```vl
function mk() { return [] }
const p = mk()
p.push(0.5)
const q = mk()
q.push("s")
print(p.length + q.length) // prints 2
```

> Why: Binding at the first use would make two declarations that differ only in parameter order
> accept different programs, and the widening edges are ones every numeric context already takes.
> A type parameter's binding comes from the facts at the call, never from a guess, and the minimal
> binding for an open parameter is `never`, which no value needs. A generic value's instance is
> chosen by the type it is delivered to, as an annotation chooses a name's, so where it is read
> from cannot change what runs, and a value is judged by its declaration's rule, so neither can
> how its callee is spelled.

<a id="t9-7"></a>**T9.7** A type parameter carries the requirements its body places on it: the operators,
fields and joins the body uses, the calls the body makes through it, and the bound of any generic
parameter the body hands it to. A
call is checked against them, and a call inside a generic body is typed by them. A shape
function's matched, tested or walked type parameters are not, unless a union bound decides its
match or test ([T9.11](#t9-11)).

```vl
function add<U>(a: U, b: f64) { return a + b }
print(add(1, 2.5)) // prints 3.5
function getValue<U>(v: U) { return v.value }
print(getValue({ value: 7 })) // prints 7
```

```vl
type Showable = { show(): string }
function describe<T: Showable>(x: T): string { return x.show() }
function twice<U>(x: U): string { return describe(x) }
type P = { n: i32 }
function show(self: P): string { return "P" }
const p: P = { n: 1 }
print(twice(p)) // prints P
```

```vl
function apply<F>(f: F, x: i32) { return f(x) }
function inc(x: i32): i32 { return x + 1 }
function up(s: string): string { return s }
print(apply(inc, 2)) // prints 3
print(apply(up, 2)) // refused: `up` is passed as `F`, but `apply` calls `F` with `i32`
```

> Why: A parameter forced to one concrete type would refuse callers the body serves; its
> requirements are exactly what a call must meet. A call is a use like an operator, so `<F>` and an
> un-annotated parameter ([T9.5](#t9-5)) accept the same calls.

<a id="t9-8"></a>**T9.8** A generic function that calls itself, directly or through other calls, at a type built from its own type parameter,
and a generic alias that names itself at a larger argument, are refused. An un-annotated parameter
counts, since it is a type parameter ([T9.5](#t9-5)). Either is refused only where the program
instances it: where it is called or taken as a value at a concrete type, at the top level or in a
body the program instances, and every non-generic function's body counts. A function or alias the
program does not instance is not refused. An unbounded shape function calls a shape function only
at a part of its instance's types ([T9.11](#t9-11)).

```vl
function f<T>(u: T | null, n: i32) { // refused: binds `T` to a type built from itself
  if n > 0 { f<T[]>(null, n - 1) }
}
f<i32>(null, 2)
```

```vl
function g<T>(u: T | null, n: i32) { // the program does not instance `g`
  if n > 0 { g<T[]>(null, n - 1) }
}
print(1) // prints 1
```

```vl
type L<T> = { v: T, next: L<L<T>> | null } // refused: the generic type `L` uses itself at a larger type argument
const x: L<i32> = { v: 1, next: null }
```

> Why: Each instance is compiled separately, and these need infinitely many. Capping the depth
> would make whether a program runs depend on its input. A uniform representation for them is a
> shared boxed body, which ran 2 to 13 times slower than per-type copies on three measured
> kernels. The growth is a property of instantiation, so a
> function or alias the program does not instance has nothing to refuse.

> Status: partial: a lambda that grows its own un-annotated parameter is refused when the function around it is reached, and an un-annotated growing function taken as a value at a concrete type is refused at build.

<a id="t9-9"></a>**T9.9** A generic call whose argument is a union of list or map types, each member of
which binds the type parameter, dispatches at run time on the value's member: each member's value
goes to the instance it binds, and the result is the union of those instances' results. At most
two such arguments are dispatched per call; past two, the call is refused.

```vl
function h(c: boolean, t: string) {
  if c { return [t] }
  return [1]
}
function glen<T>(xs: T[]): i32 { return xs.length }
const q = h(true, "s")
print(glen(q)) // prints 1
```

> Status: partial: past two such arguments the refusal names no cap.

> Why: Each member binds the parameter cleanly, so the call means what it means at that member.
> The dispatch over two arguments is the product of their members, which is why it is capped.

<a id="t9-10"></a>**T9.10** A binding annotated with a type parameter, `let b: F = a1`, has the type `F`
is bound to at that call: one type per instance, polymorphic when `F` is bound to a generic
signature. It holds what is written to it, never another value of that type.

```vl
function mid<F>(a1: F, call: (f: F) => i32): i32 {
  const b: F = a1
  return call(b)
}
print(mid((x: i32) => x + 1, (f) => f(2))) // prints 3
```

When `F` is bound to a concrete function type, a call through the binding at another type is
refused.

```vl
function mid<F>(a1: F, call: (f: F) => i32): i32 {
  const b: F = a1
  return call(b)
}
function cI32(x: i32): i32 { return x }
print(mid(cI32, (f) => f("s"))) // refused: argument 1: expected i32, got "s"
```

> Status: partial: the refusal does not name `F`.

> Why: A type parameter means one thing on a parameter and on a binding, and [T9.1](#t9-1) checks
> each call at its own type arguments.

<a id="t9-11"></a>**T9.11** **[planned]** A generic function can branch on the type a call gives its type parameter,
with a type match or a type test. Each instance keeps only the arm or branch its types take. It
exists so that a function directed by its argument's type, such as a codec, a printer or a fast
path for one type, can be written in VL.

<a id="t9-11a"></a>**T9.11a** A type match, `match T { X => …, … }`, takes at each instance the first arm whose
pattern `T` fits ([T9.11b](#t9-11b)).

- **Scrutinee:** a type parameter, an `infer` name or a walk name ([T9.12](#t9-12)) of the enclosing
  function. The patterns are types ([statements.md §S7.4](statements.md#s7-4)).
- **`refuse`:** `refuse "message"` as an arm's body refuses a call that takes that arm and shows
  the message.
- **`record`:** in a pattern, `record` is the word, not a type named `record`. `{}` as a pattern is
  refused, with "use `record`".
- An unbounded type match ends with a `_` arm.

```vl
function kind<T>(x: T): string {
  return match T {
    string => "text " + x
    i32 | f64 => "number"
    _ => "other"
  }
}
print(kind("a")) // prints text a
print(kind(2)) // prints number
print(kind(true)) // prints other
```

```vl
function tag<T>(x: T): string {
  return match T {
    string => "s"
    _ => refuse "tag takes a string"
  }
}
print(tag(1)) // refused: tag takes a string
```

> Why: Each instance is compiled separately ([T9.1](#t9-1)), so the arm an instance takes is a constant
> there, and checking an arm against an instance that never takes it would refuse correct code. An
> unbounded match ends with `_` because the set of primitive types can grow (`u32` and `u64` are
> ruled and not built, [types.md §T1.1](types.md#t1-1)); `refuse` then makes an unsupported type a refusal at the
> call, with the library author's message, rather than a run-time fallback.

<a id="t9-11b"></a>**T9.11b** `T` fits `X` when `x is X` ([narrowing.md §N2](narrowing.md#n2)) holds for every value `x` of `T`,
except where that would promise what the type lacks.

- **`new` types:** a `new` type ([T10.2](#t10-2)) as `T` itself fits only `_` and a pattern that names it.
  An `infer` name may be bound to one.
- **Kinds:** `record` fits one record type, `function` fits one function type, and a list, map or
  set pattern fits one list, map or set type, `readonly` or not ([records.md §T4.9](records.md#t4-9)). None of them
  fits a union of those types.
- **`never`:** at `never`, no arm fits, `_` included, and the call is refused: "no arm of `f`'s
  match accepts `never`".
- `_` fits any other type.

```vl
function keep<T>(x: T): T {
  return match T {
    i32 | string => x
    _ => refuse "keep takes i32 or string"
  }
}
print(keep("a")) // prints a
```

> Why: A `new` type is reached only through its own `as`, so no arm treats it as its base. `record`
> and a list, map or set pattern promise a walk or an element type, which a union of them does not
> have; `{}` would be a second spelling of `record` that also fits a union of records.

<a id="t9-11c"></a>**T9.11c** A type test, `if T is X { … } else if T is Y { … } else { … }`, asks the same fit
as an arm, and each instance keeps the block of the first branch whose test holds.

- A type test, `T is X` or `T !is X`, is the whole condition of an `if` or an `else if`, and is
  refused anywhere else. `T !is X` puts the fit in its `else`, as `x !is O` does
  ([narrowing.md §N2.2](narrowing.md#n2-2)).
- `refuse "message"` may be the whole block of a branch.
- Code after a branch that always exits is dead at the instances where its test holds.
- An unbounded chain ends with an `else`.

```vl
function width<T>(x: T): i32 {
  if T is i32 { return 4 }
  else if T is f64 { return 8 }
  else { return 0 }
}
print(width(1)) // prints 4
print(width("s")) // prints 0
```

```vl
function put<T>(x: T, out: string[]) {
  if T is string { out.push(x) } else { out.push("?") }
}
const out: string[] = []
put("a", out)
put(1, out)
print(out.length) // prints 2
```

> Why: A value test narrows one value; a type test needs no value, asks about every value of `T`,
> and binds `infer` names. `if T is X` specializes one type and leaves the rest to its `else`, and
> `match T` dispatches over every type, as `if x is` and `match x` do for values.

<a id="t9-11d"></a>**T9.11d** A generic function is a *shape function* if its body inspects one of its type
parameters, or hands one on to a shape function.

- **Inspects:** a type match, a type test or a field walk ([T9.12](#t9-12)) on the parameter.
- **Hands on:** calls or names a shape function with a type argument that may name the parameter
  or a type built from it, whether the argument is written, bound by [T9.6](#t9-6), or taken from the
  expected type where the shape function is named as a value. The declaration alone decides
  this, so a lambda parameter with no annotation counts as naming it.
- **Holes:** a hole parameter ([T9.5](#t9-5)) counts as a type parameter, so
  `function log(v) { print(show(v)) }` is a shape function.
- **Result:** a shape function with a type match, test or walk of its own that returns a value
  annotates its result ([expressions.md §E13.1](expressions.md#e13-1)).
- A name that is both one of its type parameters and a value in scope is refused where a match or
  test reads it.

```vl
function first<T>(x: T) { // refused: `first` matches on its type parameter and returns a value
  return match T {
    (infer U) | null => "nullable"
    _ => "plain"
  }
}
```

```vl
function tag<T>(x: T): string {
  return match T {
    string => "s"
    _ => "?"
  }
}
function wrap<U>(x: U): string { return "[" + tag(x) + "]" }
print(wrap("a")) // prints [s]
```

```vl
// diverges: see Status
function kind<T>(x: T): string {
  return match T {
    string => "text"
    _ => "other"
  }
}
function names<U>(xs: U[]): string[] {
  return xs.map((v) => kind(v)) // `names` passes `U`: `v` has no annotation
}
print(names(["a"])[0]) // prints text
```

> Why: A generic that hands its own type parameter to a shape function becomes one, so a library
> written over `std:json` or `std:fmt` needs no marker; an error in its body is reported at the
> instance a call reaches, along its call chain. The result is annotated because a call that
> reaches the function while its own body is being checked, as a walk over a recursive type does,
> needs the result first.

<a id="t9-11e"></a>**T9.11e** Inside an arm, or a branch where `T` fits `X`, `T` is bounded by `X` for
reads only. Outside its arms and branches, a type parameter the function matches, tests or walks
has no bound.

- **Narrowing:** `T` gains the upper bound `X`, read-only where `X` has slots ([records.md §T4.9](records.md#t4-9)),
  as through a [T9.2](#t9-2) bound. A value `x: T` keeps the type `T`: a member, operator or call on it
  resolves through `X`, and `x` itself is returned or delivered as a `T`.
- **Reads only:** a write through a value of `T` (a field, element or entry store, or a member
  that writes, such as `push`) is refused, since a `T` that fits `X` may be `readonly` or hold
  narrower fields. A record under construction is not yet a value ([statements.md §S2.3](statements.md#s2-3)), so its
  fields are assigned.
- **Deliveries into `T`:** a value delivered into `T` from elsewhere is still checked at each
  call, since fitting `X` does not make `X` fit `T`.
- **`(infer U) | null`:** in that arm, a value of `T` that a test against `null` narrows is a `U`.
- **Value tests:** [narrowing.md §N2.7](narrowing.md#n2-7)'s test against the type at the instance holds for an `infer`
  name and a walk name too. Where `x is P` holds, `x` is narrowed to `P`, and where it fails `x`
  keeps its type. A value never fits a `new` type it is not of, so at `P = Meters` an `f64` does
  not fit ([T10.2](#t10-2)). At an instance where every value of `x` fits, or none does, the test is a
  constant.
- **Opaque:** the same holds for a walk name outside a match on it, and for `T` under `_` or an
  unbounded `else`. A value of such a type may only be delivered, compared with `null` (decided at each
  call), or passed to a function. An operator or member on it is refused ("match `F` first").
- A type parameter the function only passes to a shape function keeps [T9.7](#t9-7)'s requirements,
  checked at each call.

```vl
// diverges: see Status
function double<T>(x: T): T {
  return match T {
    i32 | f64 => x * 2
    _ => refuse "double takes a number"
  }
}
print(double(3)) // refused: return: expected i32, got i32 | f64
```

```vl
type Meters = new f64
function g<T>(x: f64): T | null {
  if x is T { return x }
  return null
}
print(g<Meters>(1.0) == null) // prints true
```

```vl
// diverges: see Status
function strings<T>(x: T): i32 {
  let n = 0
  for field f: F in T {
    if "" is F { n = n + 1 }
  }
  return n
}
print(strings({ a: "x", b: 1, c: "y" })) // prints 2
```

> Why: Narrowing is an upper bound only: fitting `X` does not make `X` fit `T`, so a delivery into
> `T` stays a per-call check. A walk name has no bound, so what a walk does with a field is decided
> by a match on its type, once.

<a id="t9-11f"></a>**T9.11f** An `infer` pattern binds a part of `T` to a new name for the rest of its arm.
There are four, and `infer` binds nowhere else: not in a signature and not in a type alias.

- `(infer E)[]`: `E` is the element type.
- `Map<infer K, infer V>`: `K` is the key type and `V` the value type ([records.md §T7.1](records.md#t7-1)). `K` is a
  key type by the map's own rule ([records.md §T7.3](records.md#t7-3)), so the pattern adds no bound.
  `Map<string, infer V>` is the pattern with its key fixed: it fits only a map keyed by `string`.
- `Set<infer E>`: `E` is the element type ([records.md §T7.2](records.md#t7-2)).
- `(infer U) | null`: fits when `T` admits `null` and something else, and `U` is `T` without
  `null`.

The name it binds:

- **Hides:** an `infer` name hides any outer name of the type namespace (a type parameter of the
  function or of one enclosing it, an `infer` name an enclosing arm binds, or a declared type)
  until the arm ends, as [statements.md §S3.3](statements.md#s3-3) hides any outer name.
- **Once:** a pattern binds each `infer` name once. Written anywhere else in the pattern, before or
  after its `infer`, it names that binding, so `Map<infer K, K>` fits a map whose values have its
  keys' type.
- **Written types:** in the map pattern, the key or the value may instead be a written type: one
  that names no `infer` name, or the `infer` name the pattern binds itself.

```vl
function label<T>(x: T): string {
  return match T {
    (infer U) | null => if x == null { "none" } else { label<U>(x) }
    string => x
    _ => "?"
  }
}
const f: (s: string | null) => string = label
print(f("a")) // prints a
print(f(null)) // prints none
```

```vl
function pick<T, U>(x: T, d: U): string {
  return match T {
    (infer U) | null => if x == null { "none" } else {
      const y: U = x // this `U` is the arm's, hiding `pick`'s
      y
    }
    _ => "plain"
  }
}
const a: string | null = "a"
print(pick(a, 1)) // prints a
```

```vl
function twice<T>(_x: T): string {
  return match T {
    Map<infer K, infer K> => "map" // refused: `K` is bound twice in this pattern; give each `infer` its own name
    _ => "other"
  }
}
```

```vl
function same<T>(_x: T): string {
  return match T {
    Map<K, infer K> => "same" // `K` before its `infer` names the same binding
    _ => "other"
  }
}
const m = Map<string, string>()
print(same(m)) // prints same
```

> Why: The `infer` keyword marks the name as a new binding, so a pattern never reads it as the
> outer type. An `infer` name is a part of `T` at one instance and is never written in a signature,
> so no type is computed from a type parameter (OPEN-QUESTIONS.md Q25); parts are finite and linear
> in a type's size, so the instances a program reaches are too.

<a id="t9-11g"></a>**T9.11g** A shape function whose scrutinee has a union bound is checked once, at its
declaration. Any other is checked at each call that reaches it.

- **Bounded:** when the scrutinee or the tested name has a union bound ([T9.13](#t9-13)), the match or chain
  is checked once, at the declaration.
  - A match's arms must cover every member, and neither a match nor a chain may `refuse`: a member
    that refuses is not a member.
  - An arm or branch is checked once per member it covers, with the parameter read as that member.
    An `else` is the members no earlier branch covers.
  - The function keeps [T9.7](#t9-7), and a caller's own type parameter that carries the bound may be
    passed to it.
- **Unbounded:** otherwise the body is checked once, at the declaration. A relation anywhere in it
  whose types involve one of the function's type parameters, a walk name or an `infer` name is
  checked at each call whose types reach it, starting from the outermost call outside every shape
  function, and the refusal is reported along that chain of calls.
- **Parts only:** inside a shape function with a type match, test or walk of its own, a call to a
  shape function at a type built from its own type parameters, walk names or `infer` names is at a
  part of the call's types, or it is refused ([T9.8](#t9-8)). A generic that only passes its type
  parameter on is not limited this way: `toJson([x])` in it is a closed call at its own instance.
  The parts of a type are the type itself, a record's field types, a list's element type, a map's
  key and value types, a set's element type, a nullable's type without `null`, and the parts of
  each of these. A type has finitely many parts, since a generic type that uses itself at a larger
  type argument is refused ([T9.8](#t9-8)). VL has no tuples ([records.md §T6.3](records.md#t6-3)), and an optional field is a
  field of a nullable type ([records.md §T5.1](records.md#t5-1)), so the list is complete.
- **Refusals:** a refusal at a call names the call chain that reached it and the step that produced
  it: the arm or branch taken and the field walked.
- **As a value:** a shape function named where the expected type or explicit type arguments fix
  every one of its type parameters, binding them as [T9.6](#t9-6) binds from the destination, is its
  instance at those types and is a value there: `xs.map(label)` with `xs: string[]`. Anywhere else
  a shape function is not a value. It does not satisfy a method bound ([T9.2](#t9-2)), and [T9.9](#t9-9) dispatches
  to none.
- **Uncalled:** a shape function no call reaches is checked at its declaration only, against its
  bound if it has one. This is an exception to [T9.5](#t9-5)'s build at the default: there is no instance
  to build, and the default would take an arm no program asked for.

```vl
// diverges: see Status
function dflt<T>(): T {
  return match T {
    string => ""
    _ => refuse "dflt takes a string"
  }
}
const k: "b" = dflt() // refused: return: expected "b", got "" (the body of `dflt`; T = "b")
```

```vl
// diverges: see Status
function name<T>(x: T): string {
  return match T {
    string => x
    _ => "?"
  }
}
const g = name // refused: a shape function is a value only where its type parameters are fixed
```

> Why: A union bound shows every case the calls can take at the declaration, so it checks once and
> admits no `refuse`. A shape function does not satisfy a method bound because the bound promises
> that the bounded generic's body was checked once against it, and a shape function's refusal would
> arise inside that body instead of at the call that fixed the types.

> Status: partial: not built are `T !is X`, an `infer` pattern in a type test, a bounded subject, a shape function as a value where the check records no vector for it, and a passer that holds a lambda; a match bound to a local, passed or under `??` joins its arms.

<a id="t9-12"></a>**T9.12** **[planned]** `for field f: F in T { … }` repeats its block once per field of
`T`, where `T` is a type parameter or an `infer` name that is a record at the instance. Fields
come in ascending byte order of their names (so `B` before `a`), or, for a flat record
([records.md §T4.8](records.md#t4-8)), in declaration order.

In each copy:
- `F` names the field's type, opaque until a match or test on it ([T9.11](#t9-11)), whose arms
  are decided per field;
- `f.name` is its name as a string literal;
- `f.index` is its position in that order, as an `i32` literal;
- `x.[f]` reads field `f` of a value `x` of type `T`;
- `r.[f] = v` assigns field `f` of a record of type `T` under construction
  ([statements.md §S2.3](statements.md#s2-3)), with `v` delivered to `F`.

`f` is not a value and is used only in those forms. `x.[e]` with any other `e` is refused,
since it is not computed field access, and a value's `x.[f]` is never written.

A record literal `{ for field f: F in T: e }` builds a value of type `T`, with each `e` delivered
to its field's type `F`, and the `e`s evaluated in the walk's order, as
[expressions.md §E10.1](expressions.md#e10-1) evaluates a literal's fields in written order. It is a record literal wherever a value is expected, an arm's body
included.

The walk is refused:
- at an instance where `T` is not one record type, or is a `new` type;
- over a walk name;
- where it reads `x.[f]`, or builds or assigns field `f`, and `F` holds a function type
  anywhere in it: as itself, or as a member, element, value or field. The refusal is "`x.[f]` at
  field `onClick` reads a function value, which a walk does not carry yet; a walk that reads only
  `f.name` or `f.index` is accepted". A walk that reads only those is not refused;
- when its body holds a lambda or a nested function declaration.

```vl
function names<T>(x: T): string {
  let out = ""
  for field f: F in T { out = out + f.name }
  return out
}
const p: { b: i32, a: f64 } = { b: 1, a: 2.5 }
print(names(p)) // prints ab
```

```vl
function zero<T>(): T {
  return match T {
    i32 => 0
    string => ""
    record => { for field f: F in T: zero<F>() }
    _ => refuse "zero knows i32, string and records"
  }
}
const z: { n: i32, s: string } = zero()
print(z.n) // prints 0
```

```vl
// diverges: see Status
function total<T>(x: T): i32 {
  let n = 0
  for field f: F in T { n = n + x.[f] } // refused: `F` is a walk name with no bound: match `F` first
  return n
}
```

```vl
function total<T>(x: T): i32 {
  let n = 0
  for field f: F in T {
    n = n
      + match F {
      i32 => x.[f]
      _ => 0
    }
  }
  return n
}
print(total({ a: 1, b: 2, s: "x" })) // prints 3
```

```vl
function count<T>(x: T): i32 {
  let n = 0
  for field f: F in T { n = n + 1 }
  return n
}
print(count(3)) // refused: `for field` walks a record, and `i32` is not one
```

```vl
function fill<T>(v: i32, d: T): T {
  let r: T
  for field f: F in T {
    match F {
      i32 => {
        r.[f] = v
      }
      _ => {}
    }
  }
  return (finish r ?? d)
}
print(fill(7, { a: 0, b: 0 }).b) // prints 7
```


> Status: partial: a walk body that uses `F` with no match is refused per field, not at its template.

> Why: Two spellings of a record with the fields in another order are one type
> ([records.md §T4.1](records.md#t4-1)), so the walk takes the one order that does not depend on
> the spelling. A flat record is identified by its declaration, so its order is the declared one. A
> record walk evaluates its fields in that order too, so a decoder that reads a stream field by
> field can build the record in one walk.
> `x.[f]` is a spelling of its own because `x.f` reads a field literally named `f`. On a value it
> only reads: a value of `T` is built whole, by a record walk or by finishing a record under
> construction, so a `readonly` field ([records.md §T4.9](records.md#t4-9)) is never written
> once a program can read it, and no type other than `T` is computed. A
> lambda or nested function in a walk body would be one function per field, and a function value
> read through `x.[f]` a different function representation per field; both are refused rather than
> given a meaning the rest of the language has not settled. A walk over the names alone delivers
> no function value, so it is not refused.

<a id="t9-13"></a>**T9.13** **[planned]** A union bound, `<T: A | B | …>`, admits a type argument that is
one of its members. Its members are closed types: they name no type parameter. Each member is a
type and admits only itself, so a record member does not admit a wider record, as a
[T9.2](#t9-2) bound does, and a bound with a method member may not be a member.
- A literal argument fits a member by its own type when the call binds `T`, so `1` fits `i32` and
  `i64` but not `f64`; this is the literal at binding, not what `is` later sees of the value. It
  adopts the one member it fits, and a literal that fits two members is refused.
- An argument whose type is not a member does not widen into one, so `<T: i64 | f64>` refuses an
  `i32` variable.
- A union of members is refused as an argument, and so is a `new` type over a member.
- A bound's members are not a union type ([types.md §T3.1](types.md#t3-1)): they are not absorbed,
  so `<T: string | "a">` has two members, and a literal is not placed by [T3.1](types.md#t3-1)'s choice of member.
- A call is checked against the bound, and a type parameter carrying the bound may be passed where
  the bound is required.
- The body, outside and inside a type match or test over the parameter, is checked once per
  member ([T9.11](#t9-11)).

It exists for one generic body with a path chosen per type, such as a fast path at one width,
checked once.

```vl
// diverges: see Status
function sum<T: i32 | f64>(xs: T[]): T {
  return match T {
    i32 => {
      let s = 0
      for x in xs { s = s + x }
      s
    }
    f64 => {
      let s = 0.0
      for x in xs { s = s + x }
      s
    }
  }
}
print(sum([1, 2, 3])) // prints 6
print(sum([0.5, 0.25])) // prints 0.75
```

```vl
// diverges: see Status
function half<T: i32 | f64>(x: T): T {
  return match T {
    i32 => x / 2
  }
} // refused: `half`'s match has no arm for `f64`, a member of its bound
```

```vl
// diverges: see Status
function inv<T: i32 | f64>(x: T): T {
  return match T {
    f64 => 1.0 / x
    i32 => refuse "no integer inverse" // refused: a bounded match cannot refuse a member; drop `i32` from the bound
  }
}
```

```vl
// diverges: see Status
function sum<T: i32 | f64>(x: T): T { return x }
const v: i32 | f64 = 1
print(sum(v)) // refused: `i32 | f64` is a union of the bound's members; the bound admits one member
```

> Status: planned.

> Why: A bound is a set of types the body is written for. A member taken whole keeps every arm
> exact, because inside the arm the parameter is that member. A union of members would need the
> body to distribute, which no arm states. So a bound refuses `i32 | f64` as an argument, where a
> pattern `i32 | f64` fits it: a pattern asks whether every value fits, and a bound asks which one
> member the body is checked at. That is also why its members are not absorbed or chosen as a
> union's are: each is a case the body is written for. A `new` type over a member is refused as an
> argument because the body's arm for the member would treat the brand as its base, which [T10.2](#t10-2)
> allows only through the brand's own `as`.

<a id="t9-14"></a>**T9.14** A call through a value that may hold more than one function has the type
the returns of one function with no written return type would have: the join, by
[types.md §T3.6](types.md#t3-6) for numbers and [expressions.md §E13.2](expressions.md#e13-2) for
the rest, of each function's result at the call's argument types. A call through a value whose
function type is written has that type's result; the set types a call only where no function type
is written. The functions are every one that
may reach the called value by any write or delivery in the module ([modules.md §M7.1](modules.md#m7-1):
an importer's write into a slot of an export follows [T9.14a](#t9-14a)), wherever it is written: a write
after the call counts, and a write through a list, record or map counts for every container that
value may name, so the set does not depend on the order the program is written in. This holds at a
binding read by name too: a call is typed by every write to its callee, not the most recent one
([narrowing.md §N4.1](narrowing.md#n4-1) narrows what the callee reads as a value, not the set a
call through it may run). The set may
hold a function that never runs at that call: it widens the call's type, and if it cannot take the
call's arguments the call is refused. It never leaves out a function the module itself puts there. When a function the set may hold returns nothing, the call gives nothing and is a statement ([types.md §T1.4](types.md#t1-4)): reading its result is refused. A `let` keeps its initialiser's seed instead ([T9.15](#t9-15)). An `is` test on the callee
narrows the set, for the calls it guards, to the functions that fit the tested type; a write does
not ([narrowing.md §N4.1](narrowing.md#n4-1)). A write an imported function makes through a
parameter counts, as part of that function's type from its own module
([modules.md §M7.1](modules.md#m7-1)).

```vl
function inc(a) { return a + 1 }
function half(a) { return a / 2.0 }
const xs = [inc, half]
print(xs[1](3)) // prints 1.5
xs.push((x) => x / 4.0)
```

```vl
function inc(a) { return a + 1 }
function half(a) { return a / 2.0 }
const xs = [inc]
let ys = [inc]
ys[0] = half // ys may name xs's list, so xs[0] may hold half
ys = xs
const r: i32 = xs[0](3) // refused: `r`: expected i32
```

```vl
function pick<A, B>(a: A, _b: B): A { return a }
const ws = [pick]
const n = { xs: ws }
n.xs = [pick]
n.xs[0] = (x, _y: string) => x // n.xs may name ws's list
print(ws[0](4, 5)) // refused: argument 2: a function this call may run
```

A function counted but never run still costs at run time: the call dispatches over every function
in the set and returns their join.

> Status: partial: a call before a write of a function with a wider result is refused at the call, and re-pointing a binding or field does not end its earlier alias, so examples 2 and 3 above are refused.

> Why: A call's type is part of what the program means, so it is decided at check from the
> functions that may run there, not from the declarations that happen to fit its type, which an
> unrelated function could change, and not from the order the program writes them in, which would
> make moving a line change whether a program compiles. Counting a write through any alias of a
> container makes the set order-free; the price is precision where a binding is re-pointed after a
> write, never a function left out.

<a id="t9-14a"></a>**T9.14a** A module can export a list of functions for other modules to add to. A
function can be added when it fits the type of the functions in the list.

```vl
// file: lib.vl
export const pages = [(q: string) => q]
export function serve(q: string) {
  for p in pages { print(p(q)) }
}
// file: main.vl
import { pages, serve } from "./lib"

pages.push((q: string) => q + "!")
serve("a") // prints a, a!
```

```vl
// file: lib.vl
export const pages = [(q: string) => q]
// file: main.vl
import { pages } from "./lib"

pages.push((n: i32) => "\{n}") // refused: expected (string) => string
```

The same holds for a function in a map or a record field.

The type is the one written on the list. If none is written, it is the one inferred from the exporting
module alone, as for every export. A function whose parameters have no types has a full type too:

| in the list | type | what it means |
|---|---|---|
| `(q) => q` | `<T>(T) => T` | takes anything and returns a value of the same type |
| `(q) => q.name` | `<T>({ name: T }) => T` | takes a record with a `name` and returns what `name` holds |
| `(a, b) => a + b` | no way to write it yet | takes two values that can be added and returns the type of their sum |

A function *fits* when it can be used as that type ([T8.3](#t8-3)): it takes everything the type takes,
and what it returns can be used as what the type returns. This counts everything the type takes, not
only what the program passes:
- `(x) => x` fits `(q) => q`. `(x: i32) => x + 1` does not, because it takes only an `i32`.
- `(q) => q.name + "!"` does not fit `(q) => q.name`, because a `name` that is a number cannot be
  added to a string.
- `(a, b) => a * b` does not fit `(a, b) => a + b`, because strings can be added but not multiplied.

```vl
// file: lib.vl
export const pages = [(q) => q]
// file: main.vl
import { pages } from "./lib"

pages.push((q: i32) => q + 1) // refused: cannot write a lambda into a container an export holds
```

If the list holds several functions:
- If they take the same parameters, they share one type, which returns the join of their results
  ([types.md §T3.6](types.md#t3-6)). `[(q: string) => 1, (q: string) => "a"]` holds
  `(string) => i32 | string`.
- If they need different things of a parameter, the shared type takes only what has them all.
  `[(q) => q.name, (q) => q.age]` takes a record with a `name` and an `age`.
- If a parameter's type is written in one function and not in another, the written type counts for
  both. A type parameter such as `<T>` counts as not written.
- If their written parameter types differ, the list holds a union of function types. A new function has
  to fit one member. If it fits several, [types.md §T3.1](types.md#t3-1) picks the one of its own type; a
  function with a parameter type not written is refused.

An empty list takes its type from the exporting module's own uses ([records.md §T6.1](records.md#t6-1)). If
there are none, nothing can be added from outside until its type is written.

A call through the list may then run a function its own module never saw. What such a call can change
is in [narrowing.md §N5.1a](narrowing.md#n5-1a).

> Why: An export has one type, whoever imports it ([modules.md §M7.1](modules.md#m7-1)). A list of functions is
> no exception: a function added to it is checked as a string added to an exported `string[]` is.

> Status: partial: where no function in the list has all its parameter types written, only a function the list already holds can be added.

<a id="t9-15"></a>**T9.15** An un-annotated `let` of functions keeps, from its initialiser,
whether its calls return a value, as an annotated one keeps its type
([statements.md §S2.2](statements.md#s2-2)). Its later writes then follow [T8.3](#t8-3) and
[types.md §T1.4](types.md#t1-4). This is the `let` exception to [T9.14](#t9-14)'s void case, and a
seed rule like [T9.3](#t9-3)'s.
- **Seeded with a value.** If every function the initialiser may hold returns a value, the binding
  is seeded with a value. A write of a function that returns nothing is then refused, at that
  write, wherever a call may run it: a call through the binding, or a delivery of it into a
  function type. A binding nothing calls or delivers keeps no value a caller reads.
- **Seeded with nothing.** Otherwise the binding is seeded with nothing, and it takes a write of a
  function that returns a value. Its calls follow [T9.14](#t9-14)'s void case: each is a statement, whatever
  function runs, and reading a call's result is refused.
- **No initialiser.** A `let` with no initialiser ([planned], [statements.md §S2.3](statements.md#s2-3)) has no seed, and [T9.14](#t9-14)'s void case applies.

Which function is the initialiser is the one position that decides the seed. A write before or
after a call counts the same, as in [T9.14](#t9-14).

```vl
function inner(u) { print(u) }
function retV(v) { return v }
let m = retV
m = inner // refused: cannot write 'inner' to 'm'
m(7)
```

```vl
function inner(u) { print(u) }
function retV(v) { print("R"); return v }
let k = inner
k = retV
k(7) // prints R
```

```vl
function inner(u) { print(u) }
function retV(v) { return v }
let k = inner
k = retV
print(k(3)) // refused: print expects a value
```

```vl
function inner(u) { print(u) }
function retV(v) { return v }
function pick(c: boolean) {
  let m = if c { inner } else { retV } // seeded with nothing: inner returns nothing
  print(m(3)) // refused: print expects a value
}
pick(true)
```

> Status: partial: the read refusal names `void | i32`, and the write refusal says "must return one type".

> Why: a call through the binding has one result for its callers. A binding seeded with a value
> has callers that may read one, so a function that returns nothing cannot join it. A binding
> seeded with nothing has no such caller, so a function that returns a value joins it with its
> result dropped, as a call statement drops one ([T1.4](types.md#t1-4)).

## <a id="t10"></a>T10. Aliases and nominal types

<a id="t10-1"></a>**T10.1** `type N = T` makes `N` another name for `T`. They are the same type everywhere,
with one exception: a method call on a value typed through `N` also searches the module declaring
`N` ([modules.md §M5.4](modules.md#m5-4)).
A bodyless `type N` is refused. A `type` declared in a function body is scoped to that
body.

```vl
type Id = i32
const a: Id = 3
const b: i32 = a
print(b) // prints 3
```

```vl
type Point // refused: A type alias requires a body
```

> Why: An alias is another name for its type, so the two are interchangeable everywhere, and a
> message still names the spelling written at that position. A nested named `function` is legal in
> a body, so a `type` is too, scoped as a binding is; a bodyless `type` is refused rather than
> read as an alias of itself.

<a id="t10-2"></a>**T10.2** `type N = new B` makes a nominal type with `B`'s representation. A value crosses
between `N` and `B`, or between two nominal types, only through `as`. An operator does not
mix two different nominal types. It exists to keep apart values that share a representation but
not a meaning, such as an id and a count, at no run-time cost. A literal is admitted directly.

```vl
type Meters = new f64
const m: Meters = 1.0
const n: Meters = 2.0
print(m + n) // prints 3
print((m as f64) / 2) // prints 0.5
```

```vl
type Meters = new f64
type Feet = new f64
const m: Meters = 1.0
const f: Feet = 2.0
print(m + f) // refused: operator '+' mixes Meters and Feet
```

> Why: A nominal type is a check-time brand with no run-time trace: it shares its base's
> representation, so declaring one costs no wasm type. A literal needs no `as` because it has no
> earlier identity to confuse.

> Status: partial: the refusal calls the conversion lossy.

A generic nominal type is branded per instance: `Handle<Texture>` and `Handle<Mesh>` are
distinct types. Brands are erased at run time, so `is` could not tell a nominal type from its
base, or from another nominal type over the same base. A union of either pair is refused.

```vl
type Handle<T> = new i32
const h: Handle<string> = 4
print(h as i32) // prints 4
```

```vl
type Texture = { t: i32 }
type Mesh = { m: i32 }
type Handle<T> = new i32
const h: Handle<Texture> = 1
const m: Handle<Mesh> = h // refused: `m`: expected Handle<Mesh>, got Handle<Texture>
```

```vl
type Handle<T> = new i32
function f(h: Handle<string> | i32): boolean { return h is i32 } // refused: union members 'Handle<string>' and 'i32' have the same runtime representation
```

```vl
type EntityId = new i32
type PlayerSlot = new i32
type Either = EntityId | PlayerSlot // refused: union members 'EntityId' and 'PlayerSlot' have the same runtime representation
```

> Why: A handle to one kind of resource passed where another kind is expected is the mistake a
> nominal type exists to catch, and a brand that cost a run-time tag would not be free.

## <a id="t11"></a>T11. `typeof` in a type

<a id="t11-1"></a>**T11.1** `typeof x`, written where a type is expected, is the type of the value
binding `x`. It exists so a second place can share a type that inference left unwritten. Its
operand is a name, optionally followed by field steps (`typeof cfg.theme`); a call, an index, a
`?.` step or any other expression is a parse error, naming what an operand may be. The name
resolves as a read of it at that position would. A block's `const` or `let` is visible in its whole
block, and is refused above its declaration and within it, except in the body of a function written
in that block ([statements.md §S3.1](statements.md#s3-1)). A module binding and a function are
visible everywhere in their module, and an imported binding in the importing module. In a function
signature, each parameter is visible to the annotations after it and to the return type. A name
that resolves to a type, or to nothing, is refused.

```vl
const defaults = { size: 3, scale: 1.5 }
function area(c: typeof defaults): f64 { return c.scale * 2.0 }
let draft: typeof defaults = { size: 4, scale: 2.5 }
print(area(draft)) // prints 5
print(draft.size) // prints 4
```

```vl
type Point = { x: i32 }
let p: typeof Point = { x: 1 } // refused: `typeof Point`: `Point` names a type, not a value
```

```vl
let a: typeof missing = 1 // refused: `typeof missing`: cannot find name `missing`
```

`typeof` is a word only in this position: before a name where a type is expected
([lexical.md §L3.3](lexical.md#l3-3)). There is no `typeof` value operator: an `is` test asks what
a value holds ([T3](types.md#t3)), so a second spelling of that question would not earn its place.

> Status: partial: a function that names `typeof` an un-annotated binding of its block, whose own
> initialiser holds that function or calls it, directly or through another, can be refused or fail to build.

> Why: Inference leaves types unwritten ([T2](types.md#t2)), including record shapes nobody wants to spell
> out; `typeof` names one by the binding it came from, so a second place shares it without copying
> the spelling. The operand is a name or a field path: an arbitrary
> expression would make a type depend on inference over code that never runs. Indexing, when it
> is added, indexes the type (`(typeof xs)[i]`), never the expression `xs[i]`. A value `typeof`
> would be a second spelling of `is`.

<a id="t11-2"></a>**T11.2** `typeof x` is `x`'s binding type: its annotation when it has one, and
otherwise the type it is inferred to hold at every read ([statements.md §S2.2](statements.md#s2-2)),
including a width or a record storage its uses choose ([T2.5](types.md#t2-5), [T4](records.md#t4)). It is never a
narrowing: a test or write that narrows `x` ([narrowing.md](narrowing.md)) does not change
`typeof x`, wherever the `typeof` stands. A field step `.f` is the type of field `f` of the record
type before it, as that record's type holds it, inferred fields included ([T4](records.md#t4)); a step
through a nullable, a union, a list, a map, a set or a method is refused, naming the step. An
unannotated `const` of an exact constant ([T2.4](types.md#t2-4)) is its value's literal type where
[T3.2](types.md#t3-2) has one (a string, an integer, `true` or `false`), and otherwise its default type
([T2.2](types.md#t2-2)).
`typeof x` does not read `x`'s value, so `x` need not be assigned where it stands
([statements.md §S2.3](statements.md#s2-3)).

```vl
const mode = "dark"
let m: typeof mode = "dark"
print(m) // prints dark
```

```vl
const mode = "dark"
let m: typeof mode = "light" // refused: `m`: expected "dark", got "light"
```

```vl
let v: i32 | null = 3
if v != null {
  let w: typeof v = null
  print(w == null) // prints true
}
```

```vl
const cfg = { theme: "dark", size: 3 }
function paint(t: typeof cfg.size): i32 { return t * 2 }
print(paint(cfg.size)) // prints 6
```

```vl
const c: { inner: { n: i32 } | null } = { inner: null }
let n: typeof c.inner.n = 1 // refused: `typeof c.inner.n`: `c.inner` is {n: i32} | null, which has no field `n`
```

> Status: partial: `typeof` of a negated integer or boolean constant, and of a binding typed by its later writes ([S2.2](statements.md#s2-2)), is refused.

> Why: A type does not depend on where in the flow it is written, so `typeof` reads the binding's
> type, never the narrowed type of one read. A constant is its value written in place ([T2.4](types.md#t2-4)), so the type naming it is
> that value's literal type.

<a id="t11-3"></a>**T11.3** A `typeof` whose type holds a type variable not bound where it stands
is refused, whatever the operand: a generic function ([T9.1](#t9-1)), a binding that keeps one's
generic type ([T9.3](#t9-3)), a function or lambda with an unannotated parameter
([T9.5](#t9-5)), or a record field holding one. Type arguments after an operand whose type is a
generic function's, `typeof f<A>`, bind its type parameters as at a call ([T9.1](#t9-1)), so the
operand names that instance's function type; after any other operand they are refused. A named
function otherwise gives its function type
([T8.1](#t8-1)), its return included when inferred. Inside a function, `typeof p` of a parameter is
its type there: its annotation, a type parameter included, or for an unannotated parameter its
hole, so `function f(a) { let b: typeof a = a }` types `b` at each instance as `a` is.

```vl
function add(a: i32, b: i32) { return a + b }
const op: typeof add = (a: i32, b: i32) => a * b
print(op(3, 4)) // prints 12
```

```vl
function id<T>(x: T): T { return x }
type F = typeof id<i32>
const g: F = id
print(g(4)) // prints 4
```

```vl
const x = 1
type F = typeof x<i32> // refused: `x` is not generic, so it takes no type arguments
```

> Status: partial: `typeof f<A>` of a generic whose return is inferred is refused in a binding or parameter annotation, and `typeof r.f<A>` through a binding holding the generic is refused as `typeof r`.

```vl
function id<T>(x: T): T { return x }
let g = id
const h: typeof g = id // refused: `typeof g`: `g` holds a generic function, so it names no one type here
```

```vl
function id<T>(x: T): T { return x }
const r = { f: id }
let h: typeof r.f = id // refused: `typeof r.f`: `r.f` holds a generic function
```

```vl
function first(a) {
  let b: typeof a = a
  return b
}
print(first(3)) // prints 3
print(first("s")) // prints s
```

> Status: partial: in a signature, `typeof` of an un-annotated parameter, or of a binding typed by a type variable of the function around it, is refused; write the type parameter.

> Why: A type annotation names one type, and a generic function stands for one type per
> instantiation; a generic type in an annotation exists in VL only as an inferred binding type
> ([T9.3](#t9-3)). The refusal reads the resolved type, so naming the same function through a
> binding or a field cannot get past it. A parameter's hole is bound wherever the parameter is visible, so naming it is
> deleting `<T>` from `function f<T>(a: T) { let b: T = a }`, which [T9.5](#t9-5) says changes nothing.

<a id="t11-4"></a>**T11.4** A place typed with `typeof x` is not one of `x`'s uses: a delivery or a
write to it does not choose `x`'s type ([statements.md §S2.2](statements.md#s2-2),
[T2.5](types.md#t2-5)). A `typeof` whose resolution needs itself is refused, naming the cycle: a binding
typed by `typeof` of itself, or bindings whose annotations, initialisers or inferred returns
reach each other through `typeof`, at any depth inside a type. Where annotations form the cycle, the refusal names
its path; through an initialiser, it names the binding. `typeof f` inside the body of `f` is resolved as a recursive call to `f` is.

```vl
let n = 1
let m: typeof n = n
function g(x: i64): i64 { return x }
print(g(n)) // prints 1
const k: i64 = m
print(k) // prints 1
```

```vl
const a: typeof b = 1
const b: typeof a = 2 // refused: `typeof a`: the type of `a` depends on itself (a → b → a)
```

> Status: partial: a named nested function's signature naming a local of its block through `typeof` is refused, and a cycle through a lambda initialiser is refused as "cannot infer a return type".

> Why: The place takes `x`'s type, so a delivery to it would only restate that type; counting it as
> a use would make `x`'s type an equation over itself. A cycle has every type as a solution, and
> the program states none.

<a id="t11-5"></a>**T11.5** `typeof x` is a type atom, so it composes with every type operator
under the usual precedence. Its operand ends at its name path, so a following `[]` applies to the
whole `typeof xs`: `typeof xs[]` is `(typeof xs)[]`. `readonly typeof xs` marks the type `xs` has
([T4.9](records.md#t4-9), [T6.2](records.md#t6-2)); `&` and `|` bind looser (`typeof x | null`). It takes no type
arguments. Across modules, `typeof` of an imported binding is the type its module gives it
([modules.md §M7.1](modules.md#m7-1)). A `typeof` is written in a type alias's body as anywhere
else.

```vl
const xs = [1, 2]
let grid: typeof xs[] = [xs, [3]]
let maybe: typeof xs | null = null
print(grid.length) // prints 2
print(maybe == null) // prints true
```

```vl
const ys: i32[] = [1, 2]
function total(v: readonly typeof ys): i32 { return v.length }
print(total(ys)) // prints 2
```

```vl
const origin = { x: 0, y: 0 }
type Point = typeof origin
const p: Point = { x: 3, y: 4 }
print(p.y) // prints 4
```

```vl
const r = { a: 1 }
let v: readonly typeof r = r // refused: `readonly typeof r`: `readonly` describes a list, a map or a set
```

> Status: partial: `readonly typeof r` of a record is refused, since `readonly` applies only to lists, maps and sets ([T4.9](records.md#t4-9)).

> Why: One atom under the existing precedence adds no grammar rule a reader must learn. An export's type is already in its
> module's interface, so `typeof` of an import reads it there and needs no annotation on the export.
