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

> Status: not built (D18761). A function type cannot mark a parameter `b?: T` today.

> Why: In a type, `?` says only that the argument may be left out; passed, it is a `T`, and the
> function the value holds fills its own default, as OCaml's `?x:T` does. A declaration's `?` also
> supplies that default, `null`, which is why it adds `| null`. TypeScript differs: its `?` also
> admits an explicit `undefined`, lets optional and required parameters stand in for each other,
> and lets a function that takes fewer parameters stand for a type with more; VL refuses both, so a
> call never leaves out a parameter the function cannot fill or drops an argument it passes.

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
> does not, so a call can be compiled for its count (as C++'s variadic templates and Julia's
> specialization do) and the function always receives a list it alone holds. A list spreads only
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

> Status: a call through a union of annotated function types is refused as "called value is not
> a function", where every member takes the call's arguments (`pick(true)(3)` over
> `a(x: i32): i32` and `b(x: i64): i64`) and where one does not, which [T9.14](#t9-14) refuses naming the
> argument (D18930).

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
> A lambda that captures no local costs no allocation; JavaScript makes a new function object at
> each evaluation. Both halves fix a meaning a program can observe, so neither can be reversed
> later without changing what such a program prints.

> Status: a lambda delivered at a wider function type compares unequal to its source, and to
> itself delivered twice (D20035).
> A lambda whose only captures are local `const`s that fold to a number is one function today
> (D20037).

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

> Why: the type arguments belong to the callee's type, not its spelling, so every place that holds a
> generic function takes them. TypeScript takes them after any callee expression; Rust only on a
> path or a method name, and Rust, Kotlin and Swift have no generic function values, so VL follows
> TypeScript, its parse rule included. This is a one-way door: `o.n < b, d > (d)` in a call's
> arguments now reads as type arguments and is refused where it was two comparisons; parenthesise a
> comparison, `(o.n < b)`. The type arguments name the parameters of the function that runs, so the
> order check follows flow narrowing like any narrowing, and moving a write can change whether it
> passes; the result's type, which must hold for every function the callee may run, does not
> ([T9.14](#t9-14)). Checking the order against [T9.14](#t9-14)'s whole set would be the stricter
> reading; it is not taken because it would refuse calls whose one function flow already knows,
> which run correctly. The instantiation expression is TypeScript 4.7's (Rust spells the same
> instance `id::<i32>`), under a narrower follow set: an operator or operand after `>` keeps every
> `a < b > c` a comparison, and a call's result takes none, a deviation whose instance an annotation
> names instead (`const g: (x: i32) => i32 = mk()`). It names in place the instance a destination's
> annotation otherwise chooses (`const s: (x: string) => string = id`). It is a one-way door too:
> reversing it breaks `const s = id<string>`, and a `>` before a line end now ends a `<…>` run as
> type arguments.

> Status: an instantiation at the enclosing function's type parameters (`const f = id<U>` inside
> `function g<U>`) is refused as a value (D19887). At module level, an instance read at a converting
> annotation fails to build (D19874), and one whose type parameter appears only in its result is
> refused (D19875).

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
> through it check at any type while the binding holds a function of one, so the write is refused,
> as TypeScript does. Writing another generic of compatible type keeps every call through the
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

```vl
function inc(a) { return a + 1 }
print(inc(2)) // prints 3
print(inc(2.5)) // prints 3.5
const r = { f: inc }
print(r.f(4)) // prints 5
```

```vl
function tag(a) { return a + "!" }
const fs = { t: tag } // stored, never called: tag gets no instance; its body does not check at the i32 default (D16927), and the program still builds
print("built") // prints built
```

```vl
function tag(a) { return a + "!" }
print(tag(1)) // refused: operator '+' is not defined for i32 and string
```

> Why: An unannotated parameter and an unbounded `<T>` are one hole, so deleting `<T>` changes what
> a program means only where the body hands the parameter to a closed destination, below. A
> function no call instances still builds because an unconstrained hole has one default, and it
> applies here as it does everywhere else.

> Status: check leaves the uninstanced function's type open and the default is applied in
> emit (D16898). A body that does not check at the default is built with no body (D16927).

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

A hole parameter its body delivers to a closed destination of one representation is bound there
at each call, ahead of its argument, and the argument is delivered at that type as at an
annotated parameter: a literal argument is built at it ([records.md §T4.5](records.md#t4-5)).
Such a destination is a call's parameter, an annotated binding or field, a declared result, or
a slot of a fresh literal delivered to a closed type; one holding a hole, a type variable or an
open `null` is not closed. The first destination that binds the parameter binds it, and every
other must admit that type. A union of several representations other than a union of literals
is a choice, not a destination that binds, and so is an assignment into a nullable place
(above): there each call instances the function at its argument's own type. A function type
does not bind a hole the body also meets at another function type, or calls at an arity or
argument type it does not take. A declared `<T>` is never bound this way.

```vl
type W = { x: f64 }
function widen(p) {
  const w: W = p
  return w.x
}
print(widen({ x: 1 })) // prints 1
```

```vl
type W = { x: f64 }
function widenT<T>(p: T): f64 {
  const w: W = p // refused: {x: i32} is not W: they store field `x` differently (`i32` into `f64`), and a record is shared, not copied, so only a fresh record widens
  return w.x
}
print(widenT({ x: 1 }))
```

> Why: A hole has no declared type, so the first closed place its body hands it to is the only
> statement of the type it needs, and binding there lets a literal argument be built at it. A
> declared `<T>` promises a body that works at every type its callers pick, and that parametricity
> is worth more than the two spellings agreeing. A union destination has no one type to bind, so
> each call's argument decides it. The rule is one-way: reversing it would refuse `widen` above.

<a id="t9-6"></a>**T9.6** A call binds its callee's type parameters from its arguments. Where the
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

> Status: the conflict's refusal is the plain argument mismatch; it does not name the use that
> bound the parameter (D18619).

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

> Status: in a generic body, a read off a list literal keys one instance for every instance of
> the body, and the second traps (D19855); a read from a stored list or a member, and a call
> through a stored list bound by its destination, are refused at emit (D19914); a parameterless generic read at a list result builds an invalid
> module (D19915); a call through a value does not yet hold a list or function result open for
> its uses, and is refused, except that a function result read off a list takes uses at several
> types where they share `i32`'s representation, and is refused at emit otherwise (D19922); a
> result that is the parameter, or holds it in a union arm, a set, a map or a record field, is not
> yet held open for its uses, and the call is refused, whatever the callee's spelling (D19926); a call through a name bound to the
> generic is not bound by its destination or its result's uses, and is refused or built at `i32`
> (D19927), and in a generic body such a name read at the body's type is refused (D19854); a
> type variable bound only by an argument after the value is not yet seen, and the value, called
> or handed, is refused, whatever its spelling (D19933); a call through a value in a generic body
> is accepted when a type parameter of the body shares the open parameter's name (D19934); and a
> declared name handed in a generic body at a parameter the body's type binds is refused at emit
> at the body's second instance (D19935).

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
> how its callee is spelled. The instance rule is one-way: reversing it would refuse or re-type the first example
> above.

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
> un-annotated parameter ([T9.5](#t9-5)) accept the same calls. Permitting the call is one-way:
> withdrawing it would refuse `apply` above, and would make `<F>` and an un-annotated parameter
> disagree.
> Unlike Rust and TypeScript, which check a body against its declared bounds, the requirements
> are inferred from the body, as Zig's `anytype` is.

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
> shared boxed body, which ran 2 to 13 times slower than per-type copies
> ([`generics-model`](../architecture/proposals/generics-model.md)). The growth is a property of instantiation, so a
> function or alias the program does not instance has nothing to refuse. Relaxing this is free;
> withdrawing it would refuse programs that hold an unreached growing function, which compile
> today.

> Status: a lambda that grows its own un-annotated parameter is refused when the function around
> it is reached, whether or not anything calls the lambda (D18866). An un-annotated growing
> function taken as a value at a concrete type, bound or passed, passes the check and is refused
> at emit, where the `<T>` spelling is refused at check (D18867).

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

> Status: past two such arguments, the refusal says each member "would bind `A` differently",
> naming no cap (D18619).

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

> Status: the refusal does not name `F`, as "`cI32` is passed as `F`, but `mid` calls `F` with
> `string`" would (D18619).

> Why: A type parameter means one thing on a parameter and on a binding, and [T9.1](#t9-1) checks
> each call at its own type arguments.

<a id="t9-11"></a>**T9.11** **[planned]** A type match, `match T { X => …, … }`, has as its scrutinee a
type parameter, an `infer` name or a walk name ([T9.12](#t9-12)) of the enclosing function, and
types as its patterns
([statements.md §S7.4](statements.md#s7-4)). At an instance it takes the first arm whose type `T`
fits. `T` fits `X` when `x is X` ([narrowing.md §N2](narrowing.md#n2)) holds for every value `x` of
`T`, except where that would promise what the type lacks:
- a `new` type ([T10.2](#t10-2)) as `T` itself fits only `_` and a pattern that names it; an
  `infer` name may be bound to one;
- `record` fits one record type, `function` fits one function type, and a list, map or set
  pattern fits one list, map or set type, `readonly` or not ([records.md §T4.9](records.md#t4-9)),
  but none of them fits a union of those types;
- at `never`, no arm fits, `_` included, and the call is refused: "no arm of `f`'s match accepts
  `never`".

`_` fits any other type. `{}` as a
pattern is refused, with "use `record`". In a pattern, `record` is the word, not a type named
`record`. `refuse "message"` as an arm's body refuses a call that takes that arm and shows the
message. `refuse "message"` may also be the whole block of a type test's branch. An unbounded type
match ends with a `_` arm.

A type test, `if T is X { … } else if T is Y { … } else { … }`, asks the same fit as an arm.
- `T is X` is only the whole condition of an `if` or an `else if`: not under `!`, `&&` or `||`,
  not in a `while`, and not as a value. `T !is X` is refused.
- At each instance the chain is replaced by the block of the first branch whose test holds.
- Code after a branch that always exits is dead at the instances where its test holds.
- An unbounded chain ends with an `else`.

A shape function is a generic function whose body has a type match, a type test or a field walk
([T9.12](#t9-12)) on one of its own type parameters, or that passes one of its own type
parameters, or a type built from one, to a shape function. Passing is a call of, or a reference to, a
shape function whose type arguments, written or bound by [T9.6](#t9-6) (from an argument, a
receiver, the destination or the uses of the result), or by the expected type where the shape
function is named as a value, may name the parameter. The declaration alone decides it, so a lambda parameter with no annotation counts as naming it,
and an ordinary generic that calls a shape function this way is one too. A hole parameter
([T9.5](#t9-5)) counts as a type parameter, so `function log(v) { print(show(v)) }` is one. Its
result is annotated when it has a type match, test or walk of its own and returns a value
([expressions.md §E13.1](expressions.md#e13-1)). A name that is both one of
its type parameters and a value in scope is refused where a match or test reads it.

- **Narrowing.** Inside an arm or a branch, `T` gains the upper bound `X`, read-only where `X` has
  slots ([records.md §T4.9](records.md#t4-9)), as through a [T9.2](#t9-2) bound. A value `x: T` keeps the
  type `T`: a member, operator or call on it resolves through `X`, and `x` itself is returned or
  delivered as a `T`. Narrowing gives reads only: a write through a value of `T` (a field, element
  or entry store, or a member that writes, such as `push`) is refused there, since a `T` that fits
  `X` may be `readonly` or hold narrower fields. A record under construction is not yet a value
  ([statements.md §S2.3](statements.md#s2-3)), so its fields are assigned. A value delivered into
  `T` from elsewhere is still checked at each call, since fitting `X` does not make `X` fit `T`.
  In the `(infer U) | null` arm, a value of `T` that a test against `null` narrows is a `U`.
- **Value tests.** [N2.7](narrowing.md#n2-7)'s test against the type at the instance holds
  for an `infer` name and a walk name too. Where `x is P` holds, `x` is narrowed to `P`, and where
  it fails `x` keeps its type. A value never fits a `new` type it is not of, so at `P = Meters`
  an `f64` does not fit ([T10.2](#t10-2)). At an instance where every value of `x` fits, or none
  does, the test is a constant.
- **Opaque.** A type parameter the function matches, tests or walks has no bound outside its arms
  and branches, and neither has a walk name outside a match on it, nor `T` under `_` or an
  unbounded `else`. A value of such a type may only be delivered, compared with `null` (decided at
  each call), or passed to a function, and an operator or member on it is refused ("match `F`
  first"). A type parameter the function only passes to a shape function keeps [T9.7](#t9-7)'s
  requirements, checked at each call.
- **`infer` patterns.** There are four, and `infer` binds nowhere else: not in a signature and not
  in a type alias.
  - `(infer E)[]`: `E` is the element type.
  - `{[infer K]: infer V}`: `K` is the key type and `V` the value type
    ([records.md §T7.1](records.md#t7-1)). `K` is a key type by the map's own rule
    ([records.md §T7.3](records.md#t7-3)), so the pattern adds no bound. `{[string]: infer V}` is
    the pattern with its key fixed: it fits only a map keyed by `string`. `Map<infer K, infer V>`
    is the same pattern in [T7.1](records.md#t7-1)'s longer spelling.
  - `Set<infer E>`: `E` is the element type ([records.md §T7.2](records.md#t7-2)).
  - `(infer U) | null`: fits when `T` admits `null` and something else, and `U` is `T` without
    `null`.
  An `infer` name is a new binding: it hides any outer name of the type namespace (a type
  parameter of the function or of one enclosing it, an `infer` name an enclosing arm binds, or a
  declared type) until the arm ends, as [statements.md §S3.3](statements.md#s3-3) hides any outer
  name. A pattern binds each `infer` name once; written anywhere else in the pattern, before or
  after its `infer`, it names that binding, so `{[infer K]: K}` fits a map whose values have its
  keys' type. In the map pattern, the key or the value may instead be a written type: one that
  names no `infer` name, or the `infer` name the pattern binds itself.
- **Bounded.** When the scrutinee or the tested name has a union bound ([T9.13](#t9-13)), the match
  or chain is checked once, at the declaration.
  - A match's arms must cover every member, and neither a match nor a chain may `refuse`: a member
    that refuses is not a member.
  - An arm or branch is checked once per member it covers, with the parameter read as that member.
    An `else` is the members no earlier branch covers.
  - The function keeps [T9.7](#t9-7), and a caller's own type parameter that carries the bound may
    be passed to it.
- **Unbounded.** Otherwise the body is checked once, at the declaration. A relation anywhere in it
  whose types involve one of the function's type parameters, a walk name or an `infer` name is
  checked at each call whose types reach it, starting from the outermost call outside every shape
  function, and the refusal is reported along that chain of calls. Inside a shape function with a
  type match, test or walk of its own, a call to a shape function at a type built from its own type
  parameters, walk names or `infer` names is at a part of the call's types, or it is refused
  ([T9.8](#t9-8)). A generic that only passes its type parameter on is not limited this way:
  `toJson([x])` in it is a closed call at its own instance. The parts of a type are the type
  itself, a record's field types, a list's element type, a map's key and value types, a set's
  element type, a nullable's type without `null`, and the parts of each of these. A type has
  finitely many parts, since a generic type that uses itself at a larger type argument is refused
  ([T9.8](#t9-8)). VL has no tuples ([records.md §T6.3](records.md#t6-3)), and an optional field
  is a field of a nullable type ([records.md §T5.1](records.md#t5-1)), so the list is complete.
- **Refusals.** A refusal at a call names the call chain that reached it and the step that produced
  it: the arm or branch taken and the field walked. A shape function named where the expected
  type or explicit type arguments fix every one of its type parameters, binding them as
  [T9.6](#t9-6) binds from the destination, is its instance at those types and is a value there:
  `xs.map(label)` with `xs: string[]`. Anywhere else a shape function is not a value. It does not
  satisfy a method bound ([T9.2](#t9-2)), and [T9.9](#t9-9) dispatches to none.
- **Uncalled.** A shape function no call reaches is checked at its declaration only, against its
  bound if it has one. This is an exception to [T9.5](#t9-5)'s build at the default: there is no
  instance to build, and the default would take an arm no program asked for.

It exists so that a function directed by its argument's type, such as a codec, a printer or a fast
path for one type, can be written in VL.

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
function width<T>(x: T): i32 {
  if T is i32 { return 4 }
  else if T is f64 { return 8 }
  else { return 0 }
}
print(width(1)) // prints 4
print(width("s")) // prints 0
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

```vl
function first<T>(x: T) { // refused: `first` matches on its type parameter and returns a value, so its result is annotated: write `): <type>`
  return match T {
    (infer U) | null => "nullable"
    _ => "plain"
  }
}
```

```vl
// diverges: D18835
function dflt<T>(): T {
  return match T {
    string => ""
    _ => refuse "dflt takes a string"
  }
}
const k: "b" = dflt() // refused: return: expected "b", got "" (the body of `dflt`; T = "b")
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

```vl
// diverges: D18835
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
function keep<T>(x: T): T {
  return match T {
    i32 | string => x
    _ => refuse "keep takes i32 or string"
  }
}
print(keep("a")) // prints a
```

```vl
// diverges: D18835
function double<T>(x: T): T {
  return match T {
    i32 | f64 => x * 2
    _ => refuse "double takes a number"
  }
}
print(double(3)) // refused: return: expected i32, got i32 | f64 (the body of `double`; T = i32); write one arm per type, or bound `T` by the union
```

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
    {[infer K]: infer K} => "map" // refused: `K` is bound twice in this pattern; give each `infer` its own name
    _ => "other"
  }
}
```

```vl
function same<T>(_x: T): string {
  return match T {
    {[K]: infer K} => "same" // `K` before its `infer` names the same binding
    _ => "other"
  }
}
const m: {[string]: string} = Map()
print(same(m)) // prints same
```

```vl
// diverges: D18835
function name<T>(x: T): string {
  return match T {
    string => x
    _ => "?"
  }
}
const g = name // refused: a shape function is a value only where its type parameters are fixed, and nothing fixes `T` here
```

```vl
// diverges: D18835
function strings<T>(x: T): i32 {
  let n = 0
  for field f: F in T {
    if "" is F { n = n + 1 }
  }
  return n
}
print(strings({ a: "x", b: 1, c: "y" })) // prints 2
```

```vl
type Meters = new f64
function g<T>(x: f64): T | null {
  if x is T { return x }
  return null
}
print(g<Meters>(1.0) == null) // prints true
```

> Status: partly built (D18835). A type match or type test over an unbounded type parameter is
> built, with `refuse`, at a call and through a generic that passes its type parameter on, and a
> match's `infer` patterns with it; in a list `infer` or `string` arm a value of `T` is read
> through the pattern. A map or set arm's reads go through the instance only. Not built: an
> `infer` pattern in a type test, an `infer` name as a value test's type (D19688), a list, map or set `infer` name bound to a sub-word integer (D19711), a
> loop over `T` in an arm a call does not take (D19712), a bounded subject ([T9.13](#t9-13)), a shape function or a passer that holds a
> lambda or nested function, a call whose vector a hole parameter or a hole-typed lambda leaves
> open, and a shape function as a value at a reference where the check records no vector for it
> (among them an open use, a callback whose result type is the callee's own type parameter,
> `xs.map(sq)`, and an `if` or `match` arm) or whose body calls another shape function; each is
> refused as not built yet. A record literal in an arm no instance takes can still fail to build.
> A match whose value is returned takes the instance's arm, and `std:math` is written so; one bound
> to a local, passed as an argument or under `??` still joins its arms (D19647).

> Cost: an untaken arm is not built, so a match costs nothing at run time. In an arm with several
> members (`i32 | f64 => x * 2`), an operator on a value of the scrutinee's type resolves through
> the union at every instance, so it computes at the union even where `T` is `i32`; one arm per
> type computes at that type. Once built, `tests/vl-scaling/scaling_shape.test.vl` case "type match: an
> untaken arm emits nothing" holds it.

> Why: Each instance is compiled separately ([T9.1](#t9-1)), so the arm an instance takes is a
> constant there. Checking an arm against an instance that never takes it would refuse correct
> code. A value test narrows one value; a type test needs no value (as in `zero<T>()` below),
> asks about every value of `T`, and binds `infer` names. Unlike TypeScript's conditional types, a
> union asks about all its members at once rather than distributing over them.
>
> Both forms exist, as they do for values: `if T is X` specializes one type and leaves the rest to
> its `else`, and `match T` dispatches over every type.
>
> Narrowing is an upper bound only, as TypeScript's checker holds when it refuses `""` returned as
> a `T` constrained to `string`: fitting `X` does not make `X` fit `T`, so a delivery into `T`
> stays a per-call check. A walk name has no bound, so what a walk does with a field is decided
> by a match on its type, once.
>
> The exceptions keep an arm honest. A `new` type is reached only through its own `as`, so no arm
> treats it as its base. `record` and a list, map or set pattern promise a walk or an element
> type, which a union of them does not have. `{}` is refused as a pattern because it would be a
> second spelling of `record` that also fits a union of records.
>
> An `infer` name hides a type parameter or an enclosing `infer` name it reuses, as a nested type
> parameter hides an outer one ([S3.3](statements.md#s3-3)): the `infer` keyword marks the name as a
> new binding, so a pattern never reads it as the outer type.
> TypeScript's `infer U` hides an outer `U` the same way; Rust refuses a generic parameter that
> shadows another outside a nested item, but VL's `infer` keyword already marks the binding as new,
> so hiding cannot be misread.
> Unlike TypeScript, where an `infer` name is in scope only in the true branch, a VL `infer` name
> written again in its pattern names the binding, wherever it is written, so `{[infer K]: K}` asks
> that a map's keys and values have one type, a test TypeScript can only write with a second
> conditional. A pattern binds each name once, as one
> scope binds a name once: TypeScript merges the candidates of a repeated `infer`, and VL's binding
> is one part of `T`.
>
> An unbounded match ends with `_`, and an unbounded chain with `else`, because the set of
> primitive types and kinds can grow: `u32` and `u64` are ruled and not built
> ([types.md §T1.1](types.md#t1-1)), and a match that lists today's primitive types would silently
> stop covering them. Rust's `#[non_exhaustive]` makes the same demand of a match over another
> crate's enum. With that case mandatory, `refuse` is what makes an unsupported type a refusal at
> the call rather than a run-time fallback. It gives the library author's message, as
> `static_assert`, `@compileError` and Nim's `{.error.}` do in the other languages that check per
> instance.
>
> A function type is matched only as `function`, with no pattern for its parameters or result:
> destructuring one, as TypeScript's `Parameters<T>` does, computes a type from a type, and
> refusing it keeps that door open.
>
> An `infer` name is a part of `T` at one instance and is never written in a signature, so no type
> is computed from a type parameter ([OPEN-QUESTIONS.md Q25](OPEN-QUESTIONS.md#q25) stays at (a)).
> Parts are finite and linear in a type's size, so the instances a program reaches are too.
>
> A generic that hands its own type parameter to a shape function becomes one, so a library
> written over `std:json` or `std:fmt` needs no marker. The cost is the one C++ templates and Zig's
> `anytype` pay: an error in such a body is reported at the instance a call reaches, along its call
> chain, not at the generic's declaration. A trait bound, as Rust declares, is the alternative
> that would check the generic once. A shape function does not satisfy a method bound even at
> fixed types: the bound promises that the bounded generic's body was checked once against it, and
> a shape function's refusal would arise inside that body, at an instance, instead of at the call
> that fixed the types. A union bound gives back checking once for a closed set of
> types: the declaration shows every case the calls can take, as a C++ concept or a D constraint
> does, so it admits no `refuse`. The result is annotated because a
> call that reaches the function while its own body is being checked, as a walk over a recursive
> type does, needs the result first.
>
> Rust and Swift derive a codec per declared type and check it against a trait. A shape function
> is written once for every shape, with no trait to resolve; a per-type override, where one is
> wanted, is the exception the shape function asks for, not the rule.

Dropping unchosen arms and branches is a one-way door: undoing it would refuse every shape
function whose unchosen arm is wrong at some instance, and so is making a generic that calls one a
shape function too. Which arm a type fits is one-way as well: relaxing the union, `new` or
distribution exceptions would change which arm existing programs take. A shape function as a
value at fixed types, and the narrowing a value test on a type parameter gives, are one-way too:
withdrawing either would refuse programs that use them. An `infer` name hiding a name in scope is one-way as well: refusing it again
would refuse the `pick` example, and reading the name as the outer type would change what it means
in an arm. So is an `infer` name written again in its pattern: reading it as the outer name
instead would change which arm `{[infer K]: K}` takes. A shape function as a value where a type parameter is left open, a lambda in a walk and a function value read by
a walk are refused so that their meaning can be chosen later.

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
// diverges: D18835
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


> Status: partly built (D18835): field walks, a match or test on `F`, `r.[f] = v` and the record
> walk literal run; a walk body that uses `F` with no match is refused per field, not at its
> template.

> Cost: a walk costs nothing at run time: each copy reads its field at a static position. A
> record under construction is one local and one assigned bit per field until it is finished,
> and `finish r` tests the bits and builds the record once. The code grows with the fields walked,
> at each instance. A walk over a walk name is refused, so nesting goes through a call, which the
> instances share. Once built, `tests/vl-scaling/scaling_shape.test.vl`
> case "field walk: code linear in fields" holds it.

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
> no function value, so it is not refused. The order fixes what a walk's output is, so
> it is a one-way door.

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
// diverges: D18835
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
// diverges: D18835
function half<T: i32 | f64>(x: T): T {
  return match T {
    i32 => x / 2
  }
} // refused: `half`'s match has no arm for `f64`, a member of its bound
```

```vl
// diverges: D18835
function inv<T: i32 | f64>(x: T): T {
  return match T {
    f64 => 1.0 / x
    i32 => refuse "no integer inverse" // refused: a bounded match cannot refuse a member; drop `i32` from the bound
  }
}
```

```vl
// diverges: D18835
function sum<T: i32 | f64>(x: T): T { return x }
const v: i32 | f64 = 1
print(sum(v)) // refused: `i32 | f64` is a union of the bound's members; the bound admits one member
```

> Status: not built (D18835); a union bound is refused today ("`i32|f64` is not a bound").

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
an importer's write into a slot whose function type the exporter does not write may write only a
function the exporter's set holds, since that set is the export's layout, and one into a slot with a
written function type is checked against that type), wherever it is written: a write
after the call counts, and a write through a list, record or map counts for every container that
value may name, so the set does not depend on the order the program is written in. This holds at a
binding read by name too: a call is typed by every write to its callee, not the most recent one
([narrowing.md §N4.1](narrowing.md#n4-1) narrows what the callee reads as a value, not the set a
call through it may run). The set may
hold a function that never runs at that call: it widens the call's type, and if it cannot take the
call's arguments the call is refused. It never leaves one out. When a function the set may hold returns nothing, the call gives nothing and is a statement ([types.md §T1.4](types.md#t1-4)): reading its result is refused. A `let` keeps its initialiser's seed instead ([T9.15](#t9-15)). An `is` test on the callee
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

Both halves are one-way doors, as [statements.md §S2.3](statements.md#s2-3)'s is. Typing a call
only by the functions written before it would refuse a program that writes a wider function into
the set after the call, so counting later writes cannot be undone without refusing programs this
rule accepts. Counting a write through every container a value may name refuses some programs
whose extra function never runs at the call, as the second and third examples are; a more precise
set would accept them, but it would also narrow the type of calls in programs accepted today.
A function counted but never run still costs at run time: the call dispatches over every function
in the set and returns their join.

> Status: a function written into the set after the call, whose result is wider than the call's
> type from the functions before it, is refused at the call ("write the lambda before this call",
> D18931). A call through a set at a generic's open argument types refuses at emit where the set is
> wider than one member's result (D19113). A list or record held in a literal and written through
> an alias refuses at emit (D19111). A `let` of a function
> called before a lambda of a wider result is assigned to it is refused at the call, typed by its
> initialiser's signature rather than at the join (D19116). A value may name every container that
> ever reaches it, whatever the order, so re-pointing a binding or field does not end its earlier
> alias: examples 2 and 3 above are refused though no function of the other set reaches the call
> (D19137). A call through a set whose own holder the pass typed at the read's set while another
> container it reads keeps a narrower set refuses at emit (D19138). A list written through a
> parameter with a function of another result refuses at emit though nothing calls it (D19139). A
> call an `is` test on a written binding of un-annotated functions guards refuses at emit (D19140).

> Why: A call's type is part of what the program means, so it is decided at check from the
> functions that may run there, not from the declarations that happen to fit its type, which an
> unrelated function could change, and not from the order the program writes them in, which would
> make moving a line change whether a program compiles. Counting a write through any alias of a
> container makes the set order-free; the price is precision where a binding is re-pointed after a
> write, never a function left out. Crystal types an instance variable at the union of the
> assignments in its class's methods (it declines to infer from callers), and a call on a union at
> the union of its members' results, refusing one a member cannot take; VL counts every write in
> the module, through aliases too. TypeScript types a call through a union of function types at
> the union of their results, but from the declared type. Both type a local by its latest
> assignment; VL types a call through one by every write, so moving a line never changes whether
> it compiles.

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

> Status: the read refusal names `void | i32`, a type [types.md §T1.4](types.md#t1-4) says does
> not exist, and the write refusal says "must return one type", which a binding seeded with
> nothing does not require (D19146).

> Why: a call through the binding has one result for its callers. A binding seeded with a value
> has callers that may read one, so a function that returns nothing cannot join it. A binding
> seeded with nothing has no such caller, so a function that returns a value joins it with its
> result dropped, as a call statement drops one ([T1.4](types.md#t1-4)). Accepting the value write is one-way:
> reversing it refuses a program that writes `retV` into a binding seeded with `inner`. Both
> refusals can be relaxed later. TypeScript lets a contextual `() => void` type hold a function that
> returns a value and ignores the result; Crystal drops a captured block's result where its proc
> type returns nothing; Rust gives each function its own type, so neither write compiles.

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

> Status: a variable delivered across a brand without `as` is refused, as the rule
> requires, but the message calls the conversion lossy (D4053).

A generic nominal type is branded per instance: `Handle<Texture>` and `Handle<Mesh>` are
distinct types. Brands are erased at run time, so a union of a nominal type and its base, which
`is` could not tell apart, is refused.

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

> Why: A handle to one kind of resource passed where another kind is expected is the mistake a
> nominal type exists to catch, and a brand that cost a run-time tag would not be free.

## <a id="t11"></a>T11. `typeof` in a type

<a id="t11-1"></a>**T11.1** `typeof x`, written where a type is expected, is the type of the value
binding `x`. It exists so a second place can share a type that inference left unwritten. Its
operand is a name, optionally followed by field steps (`typeof cfg.theme`); a call, an index, a
`?.` step or any other expression is a parse error, naming what an operand may be. The name resolves as a read of it at that
position would ([S1](statements.md)): a block binding is visible from its declaration on, a module
binding and a function everywhere in its module, an imported binding in the importing module, and
in a function signature each parameter is visible to the annotations after it and to the return
type. A name that resolves to a type, or to nothing, is refused.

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

> Why: Inference leaves types unwritten ([T2](types.md#t2)), including record shapes nobody wants to spell
> out; `typeof` names one by the binding it came from, so a second place shares it without copying
> the spelling. The operand is a name or a field path, as in TypeScript's and Flow's type-position
> `typeof`. An arbitrary expression, as C++'s `decltype` and Zig's `@TypeOf` take, would make a
> type depend on inference over code that never runs. Indexing is a later, additive widening, and
> it will index the type (`(typeof xs)[i]`, as TypeScript's indexed access does), never take the
> type of the expression `xs[i]`. A value `typeof`, as JavaScript has, would be a second spelling
> of `is`.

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

> Status: `typeof` of a negated integer or boolean constant is refused until [T3.2](types.md#t3-2) builds those
> literal types (D18502).

> Status: `typeof` of a binding whose type comes from what is later written to it (an empty list,
> `Map()`, `Set()`, `null` or no initialiser, [S2.2](statements.md#s2-2)) is refused, naming the
> binding, until [S2.2](statements.md#s2-2)'s solve is built (D18685).

> Why: A type does not depend on where in the flow it is written, so `typeof` reads the binding's
> type, never the narrowed type of one read, as C++'s `decltype` of a name gives the entity's
> declared type. A constant is its value written in place ([T2.4](types.md#t2-4)), so the type naming it is
> that value's literal type, as TypeScript gives a `const` of a literal; Flow gives a `let` of a
> literal its base type. Both doors are one-way. Reading the narrowed type would refuse
> `if v != null { let w: typeof v = null }` above, and giving a constant its base type would refuse
> `const mode = "dark"; let m: typeof mode = mode; function f(s: "dark" | "x"): string { return s }; print(f(m))`.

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

> Status: `typeof f<A>` of a generic function whose return is inferred is refused in a binding or
> parameter annotation, though it runs in a `type` alias (D19884); `typeof r.f<A>` through a
> binding whose type holds the generic is refused as `typeof r` (D19881).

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

> Status: in a signature, `typeof` of an unannotated parameter (`function g(a, b: typeof a)`) is
> refused; write a type parameter (D18684). A nested function's or lambda's signature naming,
> through `typeof`, a binding whose type is a type variable of the function around it
> (`function f(a) { const g = (x: typeof a) => x }`) is refused too (D18686); writing the type
> parameter itself runs. Where the refusal is met while a return type is inferred, it surfaces as
> "cannot infer a return type".

> Why: A type annotation names one type, and a generic function stands for one type per
> instantiation; a generic type in an annotation exists in VL only as an inferred binding type
> ([T9.3](#t9-3)). The refusal reads the resolved type, so naming the same function through a
> binding or a field cannot get past it. An instantiation form (`typeof id<i32>`) is the additive
> widening. A parameter's hole is bound wherever the parameter is visible, so naming it is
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

> Status: a named nested function's signature naming, through `typeof`, a local its block
> declares (`const c = 4; function inner(x: typeof c)`) is refused, since the function binds before
> the local does (D18687). A cycle through a lambda initialiser (`const h = () => k;
> const k: typeof h = h`) is refused as "cannot infer a return type", not naming the binding.

> Why: The place takes `x`'s type, so a delivery to it would only restate that type; counting it as
> a use would make `x`'s type an equation over itself. A cycle has every type as a solution, and
> the program states none; TypeScript refuses the same cycle.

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
let v: readonly typeof r = r // refused: `readonly typeof r`: `readonly` describes a list
```

> Status: `readonly` over anything but a list is not built ([T4.9](records.md#t4-9)), so `readonly typeof r`
> of a record is refused.

> Why: One atom under the existing precedence adds no grammar rule a reader must learn, and the
> suffix binding is TypeScript's. It is one-way: once `typeof xs[]` means `(typeof xs)[]`, reading
> it as the type of `xs[]` would change every such annotation. An export's type is already in its
> module's interface, so `typeof` of an import reads it there and needs no annotation on the export.
