# Functions, generics and named types

Function types, generic functions and types, type aliases and nominal types, and `typeof` in a
type. The primitive, literal and union types are in [types.md](types.md), and records, lists and
maps in [records.md](records.md).

## <a id="t8"></a>T8. Functions

### <a id="t8-1"></a>**T8.1** Function types

`(a: A, b: B) => R` is the type of a function that takes an `A` and a `B` and returns an `R`.

```vl
function twice(f: (n: i32) => i32, x: i32): i32 { return f(f(x)) }
print(twice((k: i32) => k + 1, 1)) // prints 3
```

**Parameter names are only documentation.** Two function types that differ only in their parameter
names are the same type. This is why a call can name its arguments only when it calls a declared
function, not a function held in a variable.

```vl
const f = (n: i32) => n
f(n: 2) // refused: a call of a function value takes no argument by name
```

You may name some parameters and leave others unnamed. A keyword cannot be a parameter name, and a
name cannot be used twice in one list, except `_`.

```vl
type Visit = (node: i32, i32) => boolean
const v: Visit = (a: i32, b: i32) => a < b
print(v(1, 2)) // prints true
```

```vl
type D = (a: i32, a: i64) => i32 // refused: the parameter name `a` appears twice in this function type
```

**Optional parameters** **[planned]**. `b?: T` in a function type means that a call may leave the
argument out. When the argument is passed, it is a `T`.
- Optional parameters come last.
- An optional parameter with no name is written `_?: T`.
- Two function types are different types if a parameter is optional in one and required in the other.
- In the type of a declared function or lambda, an optional `b?: T` appears as `b?: T | null`, a
  default `b: T = e` as `b?: T`, and a rest parameter `...xs: T[]` as `xs?: T[]`. See
  [expressions.md §E11.3a](expressions.md#e11-3a).

> Why: If names were part of the type, two lambdas that differ only in a parameter's name could not
> be assigned to each other. `?` in a type adds no `null`, because the function that runs fills in
> its own default, while a declaration's `?` supplies the default `null` itself.

> Status: planned.

### <a id="t8-2"></a>**T8.2** Optional, default and rest parameters

A declared function or a lambda can have parameters that a call may leave out, and can collect any
number of arguments into a list. A call can leave out an optional or default
parameter whether it calls the function directly or through a function value. Only a direct call can
pass separate arguments to a rest parameter; through a function value, you pass one list
([expressions.md §E11.1](expressions.md#e11-1)).

```vl
function add(a: i32, b: i32 = 10): i32 { return a + b }
print(add(1)) // prints 11
print(add(1, b: 2)) // prints 3
function sum(...xs: i32[]): i32 { return xs.length }
print(sum(1, 2, 3)) // prints 3
print(sum(...[4, 5])) // prints 2
```

- **Optional**, `b?: T`: the same as `b: T | null = null`.
- **Default**, `b: T = e`: `e` is evaluated at each call that leaves `b` out, as if you had written it there.
  Names in `e` mean what they mean where the function is declared.
- **Default with no type**, `b = e`: each call gives `b` its type, as for any unannotated parameter
  ([T9.5](#t9-5)).
- **Rest**, `...xs: T[]`: collects the remaining arguments in a new list that nothing else holds. Only
  the last parameter can be one.
- **Spread**, `f(...list)`: passes a list's elements as separate arguments. A list can be spread only
  into a rest parameter, and only into one. VL does not know a list's length when it checks a program, so
  it could not tell whether the list has the right number of elements for ordinary parameters.

```vl
function scale(x, by = 10) { return x * by }
print(scale(2)) // prints 20
print(scale(3, 0.5)) // prints 1.5
function label(name, suffix = null) {
  if suffix == null { return name }
  return name + suffix
}
print(label("a")) // prints a
print(label("a", "!")) // prints a!
function add<T: i32 | f64>(a: T, b: T = 1): T { return a + b }
print(add(2.5)) // prints 3.5
```

To limit what a call may pass, write a type:

```vl
function scale(x, by: i32 = 10) { return x * by }
print(scale(3, 0.5)) // refused: constant 0.5 is a float, so i32 cannot hold it
```

> Why: A default says what a call gets when it leaves the argument out, not what a call may pass.

### <a id="t8-3"></a>**T8.3** Using a function where another function type is expected

A function can be used at another function type when every call that type allows is one the function
can take.

```vl
function f(x: i32 | null): i32 { return 1 }
const g: (x: i32) => i32 | null = f // a call is as if `(x: i32) => f(x)`
print(g(3)) // prints 1
let n = 1
const get = () => n
n = 2
print(get()) // prints 2
```

A function `f` fits a function type when all of these hold:
- `f` takes every parameter the type has, in the same order. A lambda may leave some out, as
  described below.
- Each argument the type accepts converts to `f`'s parameter. Above, an `i32` converts to
  `i32 | null`.
- `f`'s result converts to the type's result.
- A parameter that is optional in the type is optional in `f`.
- Any further parameter of `f` is one a call can leave out: optional, default or rest. A call
  through the type leaves it out, and `f` fills in its own default ([expressions.md
  §E11.3a](expressions.md#e11-3a)).

A call then behaves as if a small wrapper converted the arguments and the result, but the value is
still the same function ([T8.4](#t8-4)). A function sees later changes to the variables it captures,
as `get` does above.

**A lambda may leave parameters out.** Where a function type is written, a lambda written in place may
leave out parameters at the end, as if they were written `_`. On the right of `??`, the type of the
left side counts as written.

```vl
print(["a", "b"].map(() => 0).length) // prints 2
type Done = (name: string, size: i32) => void
function run(done: Done | null) {
  const call = done ?? (() => print("no callback"))
  call("a", 1)
}
run(null) // prints no callback
run((name) => print(name)) // prints a
```

A named function, or a lambda already in a variable, must take every parameter:

```vl
function zero(): i32 { return 0 }
const f: (a: i32) => i32 = zero // refused: `f`: expected (i32) => i32, got () => i32
```

Write `() => zero()` instead. A lambda passed for a type parameter may leave parameters out
if a written type argument, or the place of the call ([T9.6b](#t9-6b)), gives the function type:

```vl
function id<T>(x: T): T { return x }
const f: (a: i32) => i32 = id(() => 0)
print(f(1)) // prints 0
```

Where no function type is written, a function that is already in the variable, field, list or map counts as
one, if all its parameters have types and any other function there takes as many:

```vl
const steps = [(s: string) => s]
steps.push(() => "done")
print(steps[1]("a")) // prints done
```

A lambda has the parameters that it leaves out, so `steps[1] is () => string` is false here.

Anywhere else, a lambda must take every parameter. Examples are an argument for a parameter without a type,
an argument for a type parameter that nothing gives a function type, and one branch of an `if` whose other
branch gives the typed function:

```vl
function run(f) { return f(1) }
print(run(() => 3)) // refused: argument 1: wrong number of arguments: expected 0, got 1
```

```vl
function id<T>(x: T): T { return x }
const f = id(() => 0)
print(f(1)) // refused: wrong number of arguments: expected 0, got 1
```

> Status: partial: a lambda must still take every parameter in a list literal whose type is not written, beside
> a function with an optional, default or rest parameter, in a place that may also hold `null` or another value
> that is no function, where the list, map or record came through a parameter, and, inside a function, in a
> field, list or map of the function around it.

**A union of function types.** Of the members it fits, a function takes the one with the same parameters: as many,
and the same type wherever one is written ([types.md §T3.1a](types.md#t3-1a)). If there are several, it takes the one
with its result. If no member has the same parameters, it takes the only member it fits. If it fits several, or none,
it is refused.
A parameter `a?: i32` has the type `i32 | null`, or `i32` if only that agrees.

```vl
type F = ((a: i32) => string) | ((a: i32) => boolean)
const f: F = (_a) => "s"
print(f is (a: i32) => string) // prints true
type G = ((a: i32) => i32) | ((a: i32, b: i32) => i32)
const g: G = (a: i32, b?: i32) => a
print(g is (a: i32, b: i32) => i32) // prints true
```

A result that is not written counts if it is the same at every member that what is written allows, as that of
`(_a) => "s"` is. Otherwise a function with an unannotated parameter is refused. Below, `x + 1` is an `i32` at one
member and an `f64` at the other:

```vl
function ff(x) { return x + 1 }
const u: ((x: i32) => i32) | ((x: f64) => f64) = ff // refused: this function fits more than one member of the union
```

```vl
const u: ((x: i32) => i32) | ((x: f64) => f64) = (x: i32) => x + 1
print(u is (x: i32) => i32) // prints true
```

A lambda leaves parameters out only if what is written of it fits no member otherwise. Here `f` can, and `g` could be either:

```vl
type F = ((a: i32) => i32) | ((a: string, b: i32) => i32)
const f: F = (a: string) => a.length
print(f is (a: string, b: i32) => i32) // prints true
type G = ((a: i32) => i32) | ((a: i32, b: i32) => i32)
const g: G = () => 1 // refused: this function fits more than one member of the union
```

**Branches that give different functions.** If no type is written, the branches of an `if`, a `match` or
a block, or a function's returns, may give different functions. The value is the function that was chosen,
and an `is` test answers for that function ([narrowing.md §N2.2](narrowing.md#n2-2)). Every function that
the value may hold must accept a call, even one that was not chosen ([T9.14](#t9-14)).

```vl
function inc(x: i32): i32 { return x + 1 }
function name(x: i32): string { return "n" }
function pick(c: boolean) { return if c { inc } else { name } }
print(pick(true)(1)) // prints 2
print(pick(true) is (x: i32) => i32) // prints true
print(pick(false) is (x: i32) => i32) // prints false
```

```vl
function inc(x: i32): i32 { return x + 1 }
function up(s: string): string { return s + "!" }
function pick(c: boolean) { return if c { inc } else { up } }
print(pick(true)(1)) // refused: argument 1: expected string, got 1
```

> Why: A lambda written in place shows which parameters it takes, and a name does not. A value in a
> union holds one function, so choosing among several members it fits would be arbitrary.

> Status: partial: a call through a union of annotated function types whose parameters differ is refused as
> "not built yet: a call of a value", unless one of the types is one that all the others can be used as.
> A function that a test shows to be of a narrower type than its place is called at the place's type, and refused where
> the narrower type is expected, as "not built yet: a value that only a test shows to be of the type its place asks for".
> In a union that names the tested type itself, a function put there as another member is none of it: `u is S` is false for
> a `u: W | S` that got a `W`. A copy of `u` made past the test is an `S` if the function fits it. A test of `u` for an `S`
> that a test or an assignment before it ruled out is refused, as is a test between two function types in a record or a
> list that is tested as a whole, as "not built yet".
> For a parameter `f: (x: T) => (y: i32) => R`, `(x) => () => x` is refused, and `(x) => (_) => x` is not.
> A lambda that leaves parameters out is refused if only its unwritten result tells apart members of a union that take
> different numbers of parameters. A written result picks one: `(): string => "s"`.

### <a id="t8-4"></a>**T8.4** Comparing functions

`===` tests whether two values are the same function. `==` on functions is refused.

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

`==` is also refused when a function may sit in the same place on both sides: as a member of a union
or a nullable, a record field, a list element or a map value. The error suggests `===`. A comparison
such as `u == 5` or `cb == null` is fine, because the right side holds no function.

```vl
const xs = [(x: i32): i32 => x + 1]
print(xs == xs) // refused: `==` compares values, and … use `===` for identity
```

**When two functions are the same one.**
- A function stays the same function when it is passed, stored, read back, or used at another
  function type ([T8.3](#t8-3)). This holds for lambdas as well as named functions.
- A lambda that captures no local variable of a function around it is one function, however often it
  is evaluated. Reading a module-level variable is not capturing.
- A lambda that captures a local variable is a new function each time it is evaluated, even when it
  captures equal values.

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

> Why: Whether two functions behave alike cannot be decided. Using a function at another type changes
> how a call reaches it, not which function it is, so passing it through a wider parameter must not
> make it unequal to itself.

## <a id="t9"></a>T9. Generics

### <a id="t9-1"></a>**T9.1** Generic functions

A function can take type parameters: `function id<T>(x: T): T`. A call works out the type arguments
from its arguments, or you write them: `id<f64>(3)`.

```vl
function id<T>(x: T): T { return x }
print(id(3)) // prints 3
print(id("s")) // prints s
print(id<f64>(3)) // prints 3
```

Each call checks the function's body at that call's own types. If the body makes no sense at those
types, that call is refused. The exception is a branch chosen by type, which is checked only at the
calls that take it ([T9.11](#t9-11)).

```vl
function f<T>(x: T | null): i32 {
  if x == null { return 0 }
  return x + 1
}
print(f("s")) // refused: argument 1: operator '+' is not defined for string and i32
```

**Writing type arguments.** You can write type arguments after any expression that gives a generic
function: a name, a field, a list element, a call's result, or a value in parentheses. They fill the
declared type parameters in order. An unannotated parameter ([T9.5](#t9-5)) is not a declared type
parameter, so it takes none.

```vl
function id<T>(x: T): T { return x }
function mk() { return id }
const r = { f: id }
const fs = [id]
print(r.f<f64>(3) / 2.0) // prints 1.5
print(fs[0]<string>("s")) // prints s
print(mk()<f64>(5) / 2.0) // prints 2.5
```

**Writing only the first ones.** A call can leave out the last type arguments. It works those out as
[T9.6](#t9-6) says.

```vl
function pair<A, B>(a: A, b: B): { a: A, b: B } { return { a, b } }
const p = pair<f64>(3, "s") // `A` is written, and `B` is a `string`
print(p.a / 2.0) // prints 1.5
print(p.b) // prints s
```

If one that is left out is in neither a parameter's type nor the result's, nothing can say what it is,
and the call is refused:

```vl
function size<A, B>(_a: A): i32 { return 1 }
print(size<i32>(3)) // refused: `size` takes 2 type arguments, but the call gives 1, and nothing says what `B` is
```

Without a call, `f<A>` is the function `f` at those types, and all of them have to be written. You can
store or pass it, and it is refused where a call with those type arguments would be.

```vl
function id<T>(x: T): T { return x }
const s = id<string>
print(s("a")) // prints a
const fs = [id<f64>]
print(fs[0](1.5)) // prints 1.5
```

Type arguments are refused when:
- there are more of them than the function declares;
- the function is not generic, or is a built-in method;
- the value may hold several functions at that call, after narrowing, and their lists of type
  parameters differ, in the parameters or their order ([narrowing.md §N4.1](narrowing.md#n4-1)). The
  arguments then have no one order.

```vl
const inc = (x: i32) => x + 1
const g = inc<i32> // refused: `inc` is not generic, so it takes no type arguments
```

```vl
const inc = (x: i32) => x + 1
print(inc<i32>(3)) // refused: `inc` is not generic, so it takes no type arguments
```

Type arguments follow narrowing, but the type of the call's result does not: it counts every function
the value may hold ([T9.14](#t9-14)).

**`<` can also be a comparison.** It is one if what follows cannot be read as types up to a `>`, as in `a < b + 1`.
Otherwise the next thing on the line after the `>` decides:
- a `(`, with or without a space before it: `<…>` is type arguments, as in `f<A>(x)`;
- the end of the line, `)`, `]`, `}`, `,` or `;`: also type arguments, as in `[f<A>]`. After a call's
  result, such as `mk()<A>`, it is a comparison instead;
- a `.`: refused;
- anything else: a comparison.

To pass a comparison as an argument, put it in parentheses: `(o.n < b)`.

```vl
function two(a: boolean, b: boolean) { print(a && b) }
const o = { n: 1 }
const b = 2
const d = 3
two(o.n<b, d>(d)) // refused: wrong number of arguments: expected 2, got 1
```

> Why: A written `<T>` and an unannotated parameter mean the same thing, so they accept the same
> calls. Type arguments belong to the function's type, not to how the function is spelled, so every
> place that holds a generic function can take them. A list that leaves out a type which nothing can say
> is most likely too short by mistake.

> Status: partial: where the function's result type is not written, a call is accepted that leaves out a
> type argument which nothing can say.

### <a id="t9-2"></a>**T9.2** Bounds: what a type parameter must have

A bound limits which types a type parameter accepts. `<T: { n: i32 }>` accepts only types with a
stored field `n: i32`.

```vl
function get<T: { n: i32 }>(x: T): i32 { return x.n }
print(get({ n: 4, m: 1 })) // prints 4
```

```vl
function sum<T: { n: i32 }>(xs: T[]): i32 { return xs.length }
print(sum([1, 2])) // refused: i32 does not satisfy `{n:i32}`: no field `n: i32`
```

The function may write to the field, so a type that only converts to the one in the bound is not
enough: a variable with a field `n: i32` does not meet `{ n: i32 | null }`. Two cases do fit, as they do
wherever a record type is expected:
- a type that is stored the same way, such as `1 | 2` for `i32` ([records.md §T4.5a](records.md#t4-5a));
- a new record written in the call, whose fields take the bound's types
  ([records.md §T4.5](records.md#t4-5)).

If the function only reads the field, write `readonly` before it. The bound then also accepts a getter
`n`, and a field whose type converts to the one in the bound. A number still does not convert to
another number type ([records.md §T4.9](records.md#t4-9)).

```vl
function get<T: { readonly n: i32 | null }>(x: T): i32 { return x.n ?? 0 }
const p = { n: 4 }
print(get(p)) // prints 4
```

```vl
function get<T: { n: i32 | null }>(x: T): i32 { return x.n ?? 0 }
const p = { n: 4 }
print(get(p)) // refused: {n: i32} does not satisfy `{n:i32|null}`
```

**Methods.** A bound can also ask for a method: `<T: { show(): string }>`. A type meets it when
`x.show()` works on a value of that type and has that result. `show` can be a field that holds such a
function, or a function with a `self` parameter that is in scope at the call.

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

A function with a `self` parameter does not meet a bound that asks for a field:

```vl
type P = { m: i32 }
function n(self: P): i32 { return 3 }
function get<T: { n: i32 }>(x: T): i32 { return x.n }
const p: P = { m: 1 }
print(get(p)) // refused: P does not satisfy `{n:i32}`: no field `n: i32`
```

**A bound with a method is not a type.** It can limit a type parameter, but no value has it as its
type.

```vl
type Showable = { show(): string }
const s: Showable = { show: () => "x" } // refused: `Showable` constrains a type parameter and has no values
```

More details:
- The types in a bound are read where the bound is used, so `<T: { eq(T): boolean }>` asks for a
  method that takes another `T`.
- A bound can be a type alias. The alias's body is read where the alias is declared, so it cannot
  name `T`.
- When a generic function passes its own type parameter to a function with a bound, its callers must
  meet that bound too ([T9.7](#t9-7)).

> Why: A bound is met exactly when the matching field read or method call checks, so the two can
> never disagree. A value whose type is a method bound would have to look its methods up while the
> program runs, and VL compiles a separate version of a function for each type instead.

### <a id="t9-3"></a>**T9.3** Variables that hold a generic function

A `let` that starts with a generic function stays generic. You can later assign another generic
function of a compatible type to it, but not a function that works for only one type.

```vl
function id<T>(x: T): T { return x }
let g = id
g = (x: i32) => x + 1 // refused: cannot assign (i32) => _ to `g`: it keeps the generic type of its initializer
```

A generic function that comes back from a call is still generic, whether it is returned directly or
captured by a returned function. It can be called at several types.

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

A function can also receive a generic function and call it at several types. This works if the parameter
has no written type, or if its type is a type parameter with no bound, such as `F` ([T9.5](#t9-5)). The
body is checked for each function that is passed. If the body calls it with an argument that it cannot
take, passing it is refused ([T9.7](#t9-7)).

```vl
function report(log) {
  log("done")
  log(3)
}
report((v) => print("got \{v}")) // prints got done, got 3
```

```vl
function report(log) {
  log("done")
  log(3)
}
report((v: string) => print(v)) // refused: argument 1: expected string, got 3 (in `report`, at 3:7)
```

> Why: A call through the variable may use any type, so the variable cannot hold a function that
> accepts only one.

### <a id="t9-4"></a>**T9.4** Generic type aliases

A type alias can take type parameters.

```vl
type Pair<A, B> = { a: A, b: B }
const p: Pair<i32, string> = { a: 1, b: "s" }
print(p.b) // prints s
```

> Why: `Pair<i32, string>` is the alias's body with `A` and `B` replaced. It is the same type as
> that body written out, not a new one.

### <a id="t9-5"></a>**T9.5** Unannotated parameters

A parameter with no annotation accepts any type, as a type parameter `<T>` with no bound does. Each
call checks the function at that call's own argument types. This includes calls through a record field
or any other value that holds the function.

```vl
function inc(a) { return a + 1 }
print(inc(2)) // prints 3
print(inc(2.5)) // prints 3.5
const r = { f: inc }
print(r.f(4)) // prints 5
```

```vl
function tag(a) { return a + "!" }
print(tag(1)) // refused: operator '+' is not defined for i32 and string
```

A function that nothing calls still builds. Its unannotated parameters take the type the body
suggests, or `i32` if nothing does.

```vl
function tag(a) { return a + "!" }
const fs = { t: tag } // stored and never called: its body does not check at `i32`, and the program still builds
print("built") // prints built
```

A function that chooses a branch by type is an exception ([T9.11g](#t9-11g)).

**The parameter keeps its argument's type.** Assigning the parameter to a variable of another type
converts the value there and does not change the parameter, as for a variable that holds a literal
([types.md §T2.5](types.md#t2-5)). Below, `x` stays an integer, so `x ~/ 2` is allowed. A small integer is the
exception: an unannotated parameter that the function assigns to is an `i32` ([types.md §T1.3b](types.md#t1-3b)).

```vl
function half(x) {
  const m: f64 = x // converted here; `x` stays an i32
  return x ~/ 2
}
const n: i32 = 3
print(half(n)) // prints 1
print(half(3)) // prints 1
```

A literal argument, or a constant that stands for one ([types.md §T2.4](types.md#t2-4)), is different,
because it has no fixed type. It can take the type the body needs: see [T9.5a](#t9-5a) for whole
numbers and [T9.5b](#t9-5b) for the rest.

**Assigning to a nullable variable.** Assigning the parameter to a nullable variable, field or
element does not fix the parameter's type for other calls. An argument with a type of its own keeps it,
and a literal is built at the type the variable needs ([T9.5b](#t9-5b)).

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

**A parameter annotated with `T` works the same way.** This rule, [T9.5a](#t9-5a), [T9.5b](#t9-5b) and [T9.5c](#t9-5c)
also hold for a parameter annotated with a type parameter that has no bound, such as `T`, `T[]` or `{ v: T }`, when the
call does not write `T`. They hold for a function nothing calls, too. But a use in the body does not make a small
integer of a `T` that only a single number decides ([types.md §T1.3b](types.md#t1-3b)).
- If such an argument takes a type from the body, `T` is that type, and every other argument for
  `T` must convert to it. With `n: i32`, `f(1, n)` makes `T` an `i64` when the body assigns the first
  parameter to an `i64`.
- Otherwise `T` is found as [T9.6](#t9-6) says. An existing `{ x: i32 }` never becomes
  an `{ x: f64 }`.

> Why: Deleting a `<T>` that only one parameter uses changes a program only for small integers
> ([types.md §T1.3b](types.md#t1-3b)). A `T` that several
> parameters share also says that they agree. An assignment on one line must not turn an integer
> on another line into a float, so it converts the value and leaves the parameter alone.

### <a id="t9-5a"></a>**T9.5a** A whole-number argument can become an `i64`

A whole number passed to an unannotated parameter is normally an `i32`. It is an `i64` instead when the function needs
the parameter as an `i64`, and nothing needs it to be an `i32` or one of the types in [T9.5c](#t9-5c): a small integer,
a `u32`, a `u64`, or a union such as `1 | 2`.

```vl
function next(x) {
  const b: i64 = x
  return x + 1
}
function outer(x) { return next(x) }
const k = 2147483647
print(next(k)) // prints 2147483648
print(outer(k)) // prints 2147483648
```

**What needs an `i64`.** The function assigns, passes or returns the parameter where `i64` or
`i64 | null` is declared. It may do so directly or through an unannotated variable. Passing the
parameter on to an unannotated parameter that needs an `i64` is such a use too, through any number of
functions. Arithmetic on the parameter, as in `const b: i64 = x + 1`, `next(x + 1)` or `t += x`, is not,
and neither is passing on an `if` or a `match` that gives it.

**Which numbers this works for.** A literal, a constant ([types.md §T2.4](types.md#t2-4)), and
arithmetic on these. An `if`, a `match`, and a variable that is not a constant keep the type they have.
A hexadecimal, octal or binary literal is read as the type it gets, so `0xFFFFFFFF` is 4294967295 as an
`i64` and -1 as an `i32` ([types.md §T2.3](types.md#t2-3)).

**What keeps it an `i32`.** One use that would refuse an `i64` is enough, even if another use needs
an `i64`:
- an index, or the start or end of a range;
- a place declared `i32`, or arithmetic that goes to one;
- a comparison by `==` or `!=` with an `i32`, or with an `i32 | null`;
- a place declared `f64`, or arithmetic with a float ([types.md §T2.6](types.md#t2-6)).

Such a use counts wherever it is:
- in the function itself;
- in a function that the parameter is passed to;
- where the result of the call goes, also through a variable that is used in the same function, or out of
  the function that the call is in.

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

A type test does not keep it an `i32`, so `x is i32` is false for a number that became an `i64`.

**What a call gives or stores can become an `i64` too.** Then a use that needs an `i32` is refused where
the value was first
- put in a record or a list;
- passed through another function;
- put in a variable that begins with it, and read inside another function or in another module;
- put in a variable by an `if` or a `match` beside a literal, or returned by one;
- stored by the function in an unannotated variable from outside it.

```vl
function next(x) {
  const b: i64 = x
  return x + 1
}
const p = { a: next(1) }
print([10, 20, 30][p.a]) // refused: index: expected i32, got i64
let last = 0
function keep(x) {
  last = x // an i64, so `last` is one
  return next(x)
}
print(keep(2)) // prints 3
print([10, 20, 30][last]) // refused: index: expected i32, got i64
```

To fix that, write the type where the value is stored, as in `const p: { a: i32 } = { a: next(1) }` or
`let last: i32 = 0`.

> Why: A literal has no width of its own, so it takes the one the function needs, and arithmetic on an `i64`
> does not wrap at 32 bits. It stays a whole number either way, so `x ~/ 2` still works. Passing a
> parameter on counts as a use, so a function gives the same answer called directly or through one that
> only passes the number on.

> Status: partial: numbers whose types must agree with each other may all stay `i32`s. A number stays an `i32`
> if a function written in the call has the same type parameter, as in `ap(1, (v) => v)` for `ap<T>(x: T, f:
> (t: T) => T)`. It may also stay one if the function stores it in an unannotated variable, list, map or
> record field that holds an `i32`, which it may have from this number itself, or if only a function value
> that nothing calls needs the `i64`. Where the result keeps a number an `i32`, an unannotated variable that
> the function stored it in may be an `i64` all the same. Functions that call one another and pass very many
> whole numbers (about ten in each call) can be refused with a message that asks for the types of their
> parameters.

### <a id="t9-5b"></a>**T9.5b** Other literal arguments take the type the body needs

A list, record, number or function written in the call can be built at the type the body needs, as if
the parameter were annotated with it. Below, `[3]` is built as an `f64[]`.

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

**Which arguments this works for.** It works for a literal written in the call, and for a constant that
stands for a number, a string, `true` or `false` ([types.md §T2.4](types.md#t2-4)). It also works for a
variable with no annotation that holds nothing but a record literal ([records.md
§T4.5](records.md#t4-5)). It does not work for a variable that holds a list.

```vl
function halfOf(p) {
  const w: { x: f64 } = p
  return p.x / 2
}
const r = { x: 3 }
print(halfOf(r)) // prints 1.5
```

Any other value keeps its type, and is refused if the body needs another. To fix that, write the type
the function needs where the value is created, as in `const xs: f64[] = [3]`.

```vl
function first(l) {
  const fs: f64[] = l
  return l[0] / 2
}
const xs: i32[] = [3]
print(first(xs)) // refused: argument 1: `fs`: expected f64[], got i32[]
```

**Which type is used.** The first place in the body that the parameter goes to decides:
- If that place accepts the argument's own type, the parameter keeps it. A `3` that goes to an `f64`
  first stays an `i32`, because an `i32` converts to an `f64`.
- Otherwise the literal is built at that place's type, and the parameter has that type.
- A whole number is an exception. If any place needs a small or an unsigned integer, or a union of whole numbers such as
  `1 | 2`, that one decides, in any order ([T9.5c](#t9-5c)).

Every other place in the body must then accept the parameter's type.

**Which places count.** These do, if their declared type is a single type, with no type parameter,
unannotated parameter or undecided `null` in it:
- another function's parameter;
- an annotated variable or field;
- a declared result;
- the place the call's own result goes to, when the body returns the parameter
  ([records.md §T4.5](records.md#t4-5));
- a field or element of a literal that itself goes to such a place.

A type with `null`, such as `f64[] | null`, counts, and so does a union of literals, such as
`"a" | "b"`. Below, `[5]` is built as an `f64[]`:

```vl
let last: f64[] | null = null
function halfOfFirst(xs) {
  last = xs
  return xs[0] / 2
}
print(halfOfFirst([5])) // prints 2.5
```

These places do not count, and the next one decides:
- a union whose members are stored in different ways, such as `i32 | string` or `f64[] | string`;
- a function type, if the body also uses the parameter as a function of another type, or calls it with
  arguments that function type does not take.

A place that does not count is still checked against the type the parameter gets.

**Through several functions.** The body may have no place that counts, but pass the parameter itself to
another unannotated parameter. Then the first place in that function decides, and that function may
pass it on in the same way. If no function leads to a place, the literal keeps its own type.
- A place in the body itself always comes before these, even if it is further down.
- If the body passes the parameter to several functions, the first that leads to a place decides.

```vl
type Suit = "hearts" | "spades"
function play(suit) {
  const s: Suit = suit
  print(s)
}
function turn(suit) { play(suit) }
turn("hearts") // prints hearts
const card = "spades"
turn(card) // prints spades
```

> Why: A list or record is shared, so it cannot be converted when it reaches the body, and some
> numbers have no safe conversion. A literal is new, so it can be built at the right type from the
> start.

> Status: partial: at a place that is not a plain number type, only a name with a type annotation
> keeps its own type; any other argument takes the place's. A literal passed on to a function that
> is itself a parameter keeps its own type.
> A number literal is not built as an `f32` at an `f32 | null` place, and is refused there.

### <a id="t9-5c"></a>**T9.5c** A whole-number argument can become a small or an unsigned integer

A literal or a constant passed to an unannotated parameter takes another whole-number type if the function assigns,
passes or returns the parameter where that type is declared: a `u32` or a `u64` ([types.md §T1.8](types.md#t1-8)), a
small integer ([types.md §T1.3](types.md#t1-3)), or a union of whole numbers such as `1 | 2`. The type may have `| null`.
This works through any number of functions, as for an `i64` ([T9.5a](#t9-5a)). Arithmetic on the parameter is then that of
its type:

```vl
function next(x) {
  const u: u32 = x
  return x + 1
}
print(next(7)) // prints 8
print(next(4294967295)) // prints 0
```

- **A `u32` beside an `i64`.** A parameter that is needed as both is a `u32`, which converts to the other. So its
  arithmetic wraps at 32 bits:

```vl
function next(x) {
  const u: u32 = x
  const b: i64 = x
  return x + 1
}
print(next(4294967295)) // prints 0
```

- **Several of these types.** The parameter is the one that converts to all the others ([types.md §T2.6](types.md#t2-6),
  [§T1.3a](types.md#t1-3a)), in any order of the uses. So one needed as a `u32` and as a `u8` is a `u8`, whose
  arithmetic is that of an `i32`:

```vl
function before(x) {
  const u: u32 = x
  const b: u8 = x
  return x - 1
}
print(before(0)) // prints -1
```

- **Any other use** must take the type that the parameter gets, or the call is refused. A `u32` or a `u64` is no index, and
  a `u64` does not go to an `i64` or an `f64`. If none of several types converts to the others, such as a `u32` and an
  `i8`, the call is refused too:

```vl
function at(x) {
  const u: u32 = x
  return [10, 20][x]
}
print(at(1)) // refused: argument 1: index: expected i32, got u32
```

### <a id="t9-6"></a>**T9.6** How a call finds its type arguments

A call works out each type parameter that it does not write ([T9.1](#t9-1)) from its arguments.

```vl
function last<T>(_a: T, b: T): T { return b }
print(last("a", "b")) // prints b
const n: i32 = 7
print(last(0.5, n)) // prints 7
```

**Arguments with different types.** `T` is the one of their types that all the others convert to, whatever the order of
the arguments. In `last(0.5, n)`, `T` is `f64` ([types.md §T2.6](types.md#t2-6)). With a union, it is the same
([types.md §T3.1](types.md#t3-1)):

```vl
function last<T>(_a: T, b: T): T { return b }
const ages: (i32 | null)[] = [41, null]
const n: i32 = 7
print(last(ages[1], n) ?? 0) // prints 7
print(last(n, ages[1]) ?? 0) // prints 0
```

The result of a function argument counts too:

```vl
function f<T>(x: T, g: (i32) => T) { return g(2) }
const two: i32 = 2
print(f(two, (i) => i * 1.5)) // prints 3
```

What the function takes counts only if nothing else in the call says `T`, as a function takes a narrower value too:

```vl
function tap<T>(x: T, g: (T) => void): T { g(x); return x }
function show(v: i32 | null) { print(v ?? 0) }
const two: i32 = 2
print(tap(two, show) + 1) // prints 2, then 3
```

If the function has no written result, a list or record that is made in what it returns is built at the type that the
other arguments say. One that a variable holds already keeps its type ([records.md §T6.2](records.md#t6-2)):

```vl
function make<T>(f: () => T, _or: T): T { return f() }
const half: f64[] = [0.5]
print(make(() => [3], half)[0] + 0.5) // prints 3.5
make(() => { const xs = [3]; return xs }, half) // refused: argument 1: expected () => f64[], got () => i32[]
```

If none of the types takes all the others, the call is refused:

```vl
function f<T>(x: T, y: T) { return y }
const a: i64 = 2
print(f(a, 1.5)) // refused: constant 1.5 is a float, so i64 cannot hold it
```

A call never makes a union for `T`, although a list literal would. So an `i32` can't go with a `string`, nor with a bare
`null`. Write the union as the type argument, or at the place of the result ([T9.6b](#t9-6b)):

```vl
function pair<T>(a: T, b: T): T[] { return [a, b] }
const n: i32 = 2
const names: (string | null)[] = ["Ann"]
const xs = pair("Bob", names[0]) // a (string | null)[]
xs.push(null)
print(xs.length) // prints 3
print(pair<i32 | null>(n, null).length) // prints 2
const ys: (i32 | null)[] = pair(n, null)
print(ys.length) // prints 2
pair(n, "Bob") // refused: argument 2: expected i32, got "Bob"
pair(n, null) // refused: argument 2: expected i32, got null
```

**Literal arguments.** A literal may first take a type from the body ([T9.5](#t9-5),
[T9.5a](#t9-5a), [T9.5b](#t9-5b)). Beside a list, map, set or record of literal
types, see [T9.6a](#t9-6a).

**When the place needs another type.** If the place where the call's result goes refuses the type that
the arguments give, if the call is refused at that type, or if a hexadecimal number would be another
number at the place, the type parameters take their types from the place ([T9.6b](#t9-6b)).

**When a parameter's type is a union.** Of the types that members of a union such as `T | T[]` say, the member
that describes more of the argument decides ([T9.6c](#t9-6c)).

**When no argument says anything about it.** This is so if no parameter mentions the type parameter, or if
each argument for it is one of these:
- an empty `[]`
- a value that another member of a union accepts whole, as `null` does for `A | null`, or `5` for `A | i32`,
  where no member with the type parameter inside it decides ([T9.6c](#t9-6c))

The first of these that says something then decides:
1. The type expected where the call's result goes.
2. How the result is used later. Two uses that need different types are refused.
3. If neither does, it is `never`. A call that writes its first type arguments is refused instead
   where nothing can say the type ([T9.1](#t9-1)).

Each call is decided separately.

```vl
function mk<T>(): T[] { return [] }
const p = mk()
p.push(0.5) // this use decides
print(p.length) // prints 1
function mkId<A>(): (x: A) => A { return (x: A) => x }
print(mkId()(1.5)) // prints 1.5
function listOf<A>(v: A | null): A[] { return if v == null { [] } else { [v] } }
const names = listOf(null)
names.push("Ann") // this use decides
print(names[0]) // prints Ann
```

```vl
function mkId<A>(): (x: A) => A { return (x: A) => x }
const f = mkId()
print(f("s"))
print(f(1)) // refused: argument 1: expected string, got 1
```

A function with no declared result that returns a new list works the same way. Each call's list takes
its element type from how that call's result is used.

```vl
function mk() { return [] }
const p = mk()
p.push(0.5)
const q = mk()
q.push("s")
print(p.length + q.length) // prints 2
```

**When its argument is itself undecided.** The argument can be a generic function, as `gid` is below, or
a call whose own type parameter is still open, as in `id(mk())`. The type expected where the call's
result goes then decides.

```vl
function gid<T>(x: T): T { return x }
function sel<A>(f: (x: A) => A): (x: A) => A { return f }
const k: (x: f64) => f64 = sel(gid)
print(k(1.5)) // prints 1.5
```

**When it is `never`**, it disappears from a union in the result's type: `A | null` becomes `null`.

**The body must fit the type that was decided.** Below, the type of `y` decides that `A` is `boolean`, but
`G` would return the `i32`. The same holds when `A` is `never`.

```vl
function G<A>(v: A | i32): A { return v }
const y: boolean = G(5) // refused: `y`: expected boolean, got i32
```

**A generic function used as a value.** A generic function that is not called, but goes to a place
with a function type, takes its type arguments from that type. It does not matter where the function
is read from: a name, a field, or an element of a list. Inside a generic function, each call decides
for itself.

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
const f: (x: f64) => string = [gid][0] // refused: `f`: expected (f64) => string, got (T) => T
```

**When the expected type is itself open.** The expected type can be the type of a parameter that still
holds an undecided type parameter, as when `gid` is passed to `sel` above. Such a type decides nothing.
The same is true where nothing expects a type, as when a generic function is put in a list and called
from there. The value is then treated as the declared function: if a call to that function would be
refused, the same call through the value is refused too. It is never built at a guessed type.

```vl
function gid<T>(x: T): T { return x }
const fs = [gid]
print(fs[0](1.5)) // prints 1.5
print(fs[0]("a")) // prints a
```

> Why: Using the first argument's type would make the order of the parameters matter. A type
> parameter comes from what the program says, never from a guess, and where a function is read from
> does not change what runs. A union that nobody wrote would hide a wrong argument.

> Status: partial: a call that leaves a type parameter open is accepted where nothing expects its
> result at another type, as `G(5)` alone is for `function G<A>(v: A | i32): A`. The refusal of two
> conflicting uses does not name the use that decided the parameter. A literal list argument does not
> take the type that the others need beside a function's own list: `make(() => [3], [0.5])` is refused. Of two
> types that convert to each other, as `P` and `P | Q` where each `Q` is a `P`, the first is used. Of two functions that
> only take a `T`, the first decides, or the one that takes a wider number, a record with fewer fields, or the `string`
> of a literal type. The call is refused if the other takes less. Beside a value, what a function takes still makes `T`
> wider in those cases, if the function comes first, or if the value comes only from a function without a written
> result, as in `made(() => 2, show)` for `made<T>(x: () => T, g: (T) => void)`. A small integer beside a union
> counts as an `i32` ([types.md §T1.3b](types.md#t1-3b)), so an `i32` after a `u8 | null` makes `T` an `i32 | null`,
> which no argument has. In the other order the call is refused. A lambda whose result follows a type parameter keeps
> that of the first type tried: for `dep<A, B>(a: A, b: A, f: (A) => B): B` and an `m: i32 | null`, `dep(n, m, (x) => x)`
> is refused, and `dep(m, n, (x) => x)` is not.

### <a id="t9-6a"></a>**T9.6a** A literal beside a list of literal types

If the result of a call does not contain the type parameter, a literal written for it has to fit the
literal types that a list, map, set or record in the call holds. Below, `states` makes `T`
`"on" | "off"`, so `"onn"` is refused. To search for any string, pass a variable of type `string`, or
write `includes<string>(states, "onn")`:

```vl
function includes<T>(xs: readonly T[], x: T): boolean {
  for y in xs {
    if y == x { return true }
  }
  return false
}
const states: ("on" | "off")[] = ["on"]
const typed: string = "onn"
print(includes(states, typed)) // prints false
print(includes(states, "onn")) // refused: argument 2: expected "off" | "on", got "onn"; did you mean "on"?
const typo = "onn"
print(includes(states, typo)) // refused: argument 2: expected "off" | "on", got "onn"; did you mean "on"?
```

If the result contains it and the list, map, set or record is `readonly`, or the record's field is, the
literal widens the type, and the caller gets the wider type back:

```vl
function getOr<T>(m: readonly Map<string, T>, key: string, other: T): T {
  return m[key] ?? other
}
const sizes: Map<string, "small" | "large"> = Map()
print(getOr(sizes, "hat", "none")) // prints none
```

- Without `readonly`, the literal is refused even if the result contains the type parameter, because a
  value that can change never widens ([T6.2](records.md#t6-2), [T7.5](records.md#t7-5)).
- If the function has no written result type, the type it returns decides. It contains the type
  parameter if a part of it can hold the literal.
- Only an argument that is itself a literal, or a constant that stands for one ([types.md
  §T2.4](types.md#t2-4)), is checked. A literal inside a list or record, and an `if` with a literal in
  it, are accepted through `readonly`.
- A list of literals written in the call holds no literal types, so `includes(["on", "off"], "onn")` is
  accepted. `includes([states[0]], "onn")` is refused, because `states[0]` has the type `"on" | "off"`.
- If no list, map, set or record in the call holds the literal types, any literal is accepted.

> Why: A misspelt literal would otherwise widen the type, and the search would quietly find nothing.

### <a id="t9-6b"></a>**T9.6b** When the place of a call needs another type

The type parameters of a call take their types from the place where its result goes instead if, at the
types that the arguments give,
- the place refuses the result,
- the call, or a call or a lambda in its arguments, is refused, or
- a hexadecimal number in the arguments is not the number that it is at the place's type
  ([types.md §T2.3](types.md#t2-3)).

Every argument must go to its new type, and each bound must hold. Otherwise the call is refused, except for
a hexadecimal number (see below).

```vl
import { filled } from "std:array"

type P = { x: i32 }
const board: (P | null)[][] = filled(3, 0).map((_) => filled(3, null)) // each row is a `(P | null)[]`
board[0][1] = { x: 5 }
print(board[0][1]?.x ?? 0) // prints 5
const p: P = { x: 1 }
const row: (P | null)[] = filled(2, p) // `T` is `P | null`
row[0] = null
print(row[1]?.x ?? 0) // prints 1
```

```vl
function keep<T>(x: T): T { return x }
const a: i64 = 0xFFFFFFFF
const b: i64 = keep(0xFFFFFFFF) // `T` is `i64`: as an `i32` this would be -1
print(a == b) // prints true
```

- A call, a lambda, a list or a record written as an argument is built at the new type. A variable that
  is a list element, a field or the result of a lambda converts there, as in any assignment
  ([types.md §T2.6](types.md#t2-6)).
- A number that isn't a literal can go to a wider union, such as `i32 | null`, but the place never makes
  it another number type when it is itself passed for a type parameter, also in a nested call. Convert it
  in the call, as in `filled(2, k as f64)`.
- An existing list or record never changes its type ([records.md §T6.2](records.md#t6-2)).

```vl
import { filled } from "std:array"

const row: i32[] = [0, 0]
const grid: f64[][] = filled(3, row) // refused: `grid`: expected f64[][], got i32[][]
```

```vl
import { filled } from "std:array"

const k: i32 = 3
const g: f64[] = filled(2, k) // refused: `g`: expected f64[], got i32[]
```

**Where the place cannot decide a hexadecimal number.** The number is read for another type than the
place's if
- another argument or a bound gives the type parameter that type,
- the body assigns or passes the parameter itself where that type is declared, as in `const y: i32 = x`, or
- the place asks for two types for one type parameter, as an `{ readonly a: i64, readonly b: f64 }` does for a result
  `{ a: T, b: T }`. An `{ a: A, b: B }` that is a parameter with two type parameters does the same if the
  place says only one of them.

If another use in the body does not allow the place's type, such as `xs[x]` at an `i64`, the call is
refused ([T9.7](#t9-7)).

```vl
function last<T>(_a: T, b: T): T { return b }
const n: i32 = 7
const a: i64 = last(n, 0xFFFFFFFF) // `T` is the `i32` of `n`
print(a) // prints -1
```

An operand, a value before `as`, and an element of a list with no type asked for do not count as such a
place. For an `i64` `l`, `l + last(1, 0xFFFFFFFF)` is `l - 1`. Write `last<i64>(1, 0xFFFFFFFF)` there.

> Why: A list written at a place is built for it, and the same list made by a call should be too. A
> number passed by itself keeps its type, so that the place of a call does not turn whole-number
> arithmetic in the function into float arithmetic. A hexadecimal number has no
> fixed value until its type is known, so there the place decides, and `keep(0xFFFFFFFF)` is the number
> that `0xFFFFFFFF` is at that place.

> Status: partial: the place is not used for the value a method is called on, as in
> `filled(3, null).concat(…)`, for a place that is a union of several list types, or for an argument of a
> function with no declared result, such as `keep(0xFFFFFFFF)` for
> `function keep(x) { return x }`. Where the place takes the type that the arguments give, a variable or a literal passed by itself keeps its type though the call is refused at it:
> `half(7)` at an `f64`, for `function half<T>(x: T): T { return x / 2 }`. In `pair(k, null)` at an
> `(f64 | null)[]`, an `i32` variable `k` becomes an `f64`. A hexadecimal number that only a lambda gives,
> as in `run(() => 0xFFFFFFFF)`, or that stands beside a named generic function, as in `ap(0xFFFFFFFF, keep)`
> for `function ap<T>(a: T, f: (x: T) => T): T { return f(a) }`, is read as if no type were asked for.
> Two arguments whose types only the place's union takes are refused where the result is a `T` itself: an `i64` and a
> `string` passed to `last`, for an `i64 | string`, or `last(n, null)` for an `i32 | null`.

### <a id="t9-6c"></a>**T9.6c** When a parameter's type is a union

A parameter can take one of several types that have the type parameter in them, such as a value or a list of
values. The members of the union that the argument can belong to then say what `T` is:

```vl
function listOf<T>(_x: T | T[]): T[] { return [] }
const xs = listOf([1, 2]) // an i32[], so `T` is an i32
xs.push(3)
print(xs[0]) // prints 3
```

**Which member decides.** A member has a say if a value of the argument's type can pass the `is` test for it at
some `T`. `T` has to fit the whole call: every argument, its bound, and the place where the result goes. If several
types do, the first of these members decides:

1. A member with `T` inside it whose fields cover those of all the others: it names every field of the argument that
   another of them names. Only the names of the fields count, not their types.
2. Any other member with `T` inside it, also one that covers only some of the others.
3. A `T` by itself.

Each argument has its own order. Of the types that fit the whole call, two arguments may put different ones first.
These are then settled as the types of several arguments are ([T9.6](#t9-6)): the wider one of two number types is
used, and types that can't go together are refused.

The member that covers the fields decides, also against a wider number type:

```vl
type One<T> = { w: T }
type Many<T> = { v: T, w: f64 }
function list<T>(_x: One<T> | Many<T>): T[] { return [] }
const fs = list({ v: 1, w: 2.5 }) // an i32[], from `v`
fs.push(0.5) // refused: constant 0.5 is a float, so i32 cannot hold it
```

Another argument can rule out its type, and then the next member decides:

```vl
type One<T> = { v: T }
type Many<T> = { v: T[], many: boolean }
function pick<T>(_x: One<T> | Many<T>, or: T): T { return or }
const r = { v: [1, 2], many: true }
print(pick(r, 5)) // prints 5
print(pick(r, [6])[0]) // prints 6
```

**When members of the same step say different types.** These types are settled as those of several arguments are
([T9.6](#t9-6)): of two number types, the wider one is used.

```vl
type A<T> = { a: T }
type B<T> = { b: T }
function list<T>(_x: A<T> | B<T>): T[] { return [] }
const ab = { a: 1, b: 2.5 }
const fs = list(ab) // an f64[]
fs.push(0.5)
print(fs[0]) // prints 0.5
```

If arguments of these types can't go together, as an `i32` and an `i32[]` can't, the call is refused. Write the type
argument, as in `deep<i32>([[1]])`:

```vl
function deep<T>(_x: T[] | T[][]): T[] { return [] }
print(deep<i32>([[1]]).length) // prints 0
deep([[1]]) // refused: argument 1: expected i32[], got i32[][]
```

**A function or its result.** A `T` by itself comes last, so a function passed for `T | (() => T)` says `T` by its
result, written or not:

```vl
function or<T>(_x: T | (() => T), y: T): T { return y }
function listOf<T>(_x: T | (() => T)): T[] { return [] }
const xs = listOf(() => 1) // an i32[]
xs.push(3)
print(xs[0]) // prints 3
const n: i32 = 2
or(() => "s", n) // refused: argument 1: expected () => i32, got () => string
```

**A member without a type parameter.** Such a member has no say. If it takes the argument too, a `T` by itself has
none either, and a member with `T` inside it has one only if the other one asks for less. Below, `P` asks only for
`v`, so a `D<string>` makes `T` a `string`. The call is refused if not every value of the argument's type passes the
test for the member at the type decided. A written type argument, as in `get<string>(a, b)`, allows it.

```vl
type P = { v: i32 }
type D<T> = { v: i32, t: T }
function get<T>(x: P | D<T>, _y: P | D<T>): T | null {
  return if x is D<T> { x.t } else { null }
}
const a: D<string> = { v: 1, t: "a" }
const b: D<i32> = { v: 1, t: 2 }
print(get(a, a)) // prints a
get(a, b) // refused: argument 2: expected D<string>, got D<i32>
```

**Several type parameters by themselves.** An argument that fits only the union as a whole gives each of them its
type. Below, `A` and `B` are both `i32`.

```vl
function G<A, B>(v: A | B): A | B { return v }
print(G(5)) // prints 5
```

> Why: The member that describes more of the argument is most likely the one meant. Where none does, a guess
> would hide that the call can be read in two ways.

> Status: partial: for `T | ((a: i32) => T)`, a function that leaves the parameter out, as `() => 3` does, is the `T`
> itself. So `upd(n, () => 0)` is refused for `upd<T>(old: T, next: T | ((prev: T) => T))`, and so is
> `upd(1, (p) => p + 0.5)`. For a `T | ((x: A) => T)` whose `A` is a type parameter too, a function without a written
> result is a `T` as a whole. It says nothing for a union of function types alone, as `(() => T) | ((a: string) => T)`. An `i32[] | string[]`
> is refused at `T | T[]`. Where the first member says an `i32`, and a literal such as `0.5`, or the place for an
> argument whose type is written, needs an `f64`, the call is refused, and the next member isn't tried. If members of
> the same step, or two arguments, say an `i64` and an `f64`, `T` is one of the two, where the call should be refused.
> If members say a type and the same one with `null`, their order decides. The error of a refused call names one member,
> and not that there is a choice.

### <a id="t9-7"></a>**T9.7** What a body asks of its type parameters

A generic function needs no bound to use operators, fields or calls on its type parameters. What the
body does with a type parameter becomes a requirement, and each call is checked against it.

```vl
function add<U>(a: U, b: f64) { return a + b }
print(add(1, 2.5)) // prints 3.5
function getValue<U>(v: U) { return v.value }
print(getValue({ value: 7 })) // prints 7
```

```vl
function apply<F>(f: F, x: i32) { return f(x) }
function inc(x: i32): i32 { return x + 1 }
function up(s: string): string { return s }
print(apply(inc, 2)) // prints 3
print(apply(up, 2)) // refused: argument 1: expected string, got i32 (in `apply`
```

These are requirements:
- the operators and fields the body uses;
- the types that must combine into one, as the branches of an `if` do;
- the calls the body makes through a parameter;
- the bound of any generic function the body passes the type parameter to.

```vl
type Showable = { show(): string }
function describe<T: Showable>(x: T): string { return x.show() }
function twice<U>(x: U): string { return describe(x) }
type P = { n: i32 }
function show(self: P): string { return "P" }
const p: P = { n: 1 }
print(twice(p)) // prints P
```

A call inside another generic function is typed by the same requirements. There are no such
requirements on a type parameter that the function matches on, tests or walks the fields of
([T9.11](#t9-11)): what the body does with it is checked in the branch that each call takes
([T9.11e](#t9-11e)). A type parameter with a union bound that decides the `match` or test does keep
them.

> Why: Fixing the parameter to one type would refuse callers that the body works for.

### <a id="t9-8"></a>**T9.8** Generics that never stop growing

A generic function is refused when it calls itself at a larger type each time, such as `f<T>` calling
`f<T[]>`. This includes a call that goes through other functions. An unannotated parameter counts as
a type parameter ([T9.5](#t9-5)). A generic type alias that uses itself at a larger type is refused in
the same way.

```vl
function f<T>(u: T | null, n: i32) { // refused: this call to `f` binds … to a type built from itself, so every level of the recursion needs a new instance
  if n > 0 { f<T[]>(null, n - 1) }
}
f<i32>(null, 2)
```

```vl
type L<T> = { v: T, next: L<L<T>> | null } // refused: the generic type `L` uses itself at a larger type argument
const x: L<i32> = { v: 1, next: null }
```

Either is refused only if the program uses it at a known type: a function that is called or taken as a
value, or an alias that is written in a type. The use counts at the top level, in any function that is
not generic, and in a generic function that is itself used.

```vl
function g<T>(u: T | null, n: i32) { // nothing uses `g`
  if n > 0 { g<T[]>(null, n - 1) }
}
print(1) // prints 1
```

In a function that chooses a branch by type, only the branches that the calls take count
([T9.11g](#t9-11g)).

> Why: VL compiles a separate version of a function for each type, and this would need infinitely
> many. Stopping at some depth would make it depend on a program's input whether the program runs.

### <a id="t9-9"></a>**T9.9** Passing a union of lists or maps to a generic function

An argument may be a union of list or map types, such as `string[] | i32[]`, where each member would
work on its own. The call then runs the version of the function for the member the value holds. The
result is the union of those versions' results.

```vl
function h(c: boolean, t: string) {
  if c { return [t] }
  return [1]
}
function glen<T>(xs: T[]): i32 { return xs.length }
const q = h(true, "s")
print(glen(q)) // prints 1
```

At most two arguments of a call can be such unions. A call with more is refused.

> Why: The call means what it would mean for each member alone. The limit is there because two unions
> already need a version for every pair of members.

### <a id="t9-10"></a>**T9.10** Variables annotated with a type parameter

`let b: F = a1` inside a generic function gives `b` the type that `F` has in that call. `b` is
always the very value that was assigned to it, never another value of that type.

```vl
function mid<F>(a1: F, call: (f: F) => i32): i32 {
  const b: F = a1
  return call(b)
}
print(mid((x: i32) => x + 1, (f) => f(2))) // prints 3
```

If `F` is a generic function type in that call, `b` is generic too. If `F` is an ordinary function
type, calling `b` with other argument types is refused.

```vl
function mid<F>(a1: F, call: (f: F) => i32): i32 {
  const b: F = a1
  return call(b)
}
function cI32(x: i32): i32 { return x }
print(mid(cI32, (f) => f("s"))) // refused: argument 1: expected i32, got "s"
```

> Why: A type parameter means the same thing on a variable as on a parameter.

> Status: partial: the refusal does not name `F`.

### <a id="t9-11"></a>**T9.11** Choosing code by type

A generic function can branch on the type a call gives its type parameter. Each version
of the function keeps only the branch that its type takes. This is how a printer, a JSON encoder or a
fast path for one type can be written in VL. Such a function is called a *shape function*, and
[T9.11d](#t9-11d) defines the term exactly.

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

The parts of this rule are:
- [T9.11a](#t9-11a) `match T`, and [T9.11c](#t9-11c) `if T is X`;
- [T9.11b](#t9-11b) which types a pattern accepts, and [T9.11f](#t9-11f) naming a part of a type;
- [T9.11d](#t9-11d) which functions count as shape functions, and [T9.11g](#t9-11g) when they are
  checked and how they can be used;
- [T9.11e](#t9-11e) what a branch may do with a value of type `T`.

### <a id="t9-11a"></a>**T9.11a** `match` on a type

`match T { X => …, … }` takes the first arm whose pattern `T` fits ([T9.11b](#t9-11b)), as `kind`
does above.

- `T` is a type parameter of the function, a name bound by `infer` ([T9.11f](#t9-11f)), or the type
  name of a walk ([T9.12](#t9-12), [T9.12a](#t9-12a)).
- The patterns are types ([statements.md §S7.4](statements.md#s7-4)). The word `record` as a pattern
  accepts any one record type, and `union` any union, even if the program has a type of that name.
  `{}` is refused as a pattern, with "use `record`".
- The match ends with a `_` arm, unless `T` has a union bound ([T9.13](#t9-13)).
- An arm whose body is `refuse "message"` refuses any call that takes it, and shows the message.

```vl
function tag<T>(x: T): string {
  return match T {
    string => "s"
    _ => refuse "tag takes a string"
  }
}
print(tag(1)) // refused: tag takes a string
```

> Why: The arm is known when the function is compiled for a type, so checking the others would refuse
> correct code. The `_` arm is required because VL's set of number types can grow. `refuse` lets a
> library's author say at the call that a type is not supported, in place of a failure at run time.

### <a id="t9-11b"></a>**T9.11b** Which types fit a pattern

`T` fits the pattern `X` when `x is X` ([narrowing.md §N2](narrowing.md#n2)) would be true for every
value `x` of type `T`.

```vl
function keep<T>(x: T): T {
  return match T {
    i32 | string => x
    _ => refuse "keep takes i32 or string"
  }
}
print(keep("a")) // prints a
```

These cases differ:
- **A `new` type** ([T10.2](#t10-2)) fits only `_` and a pattern that names it. It does not fit its base
  type. Inside a list, map, set or record pattern it does, although a test of a value may be refused there
  ([narrowing.md §N2.2](narrowing.md#n2-2)). A name bound by `infer` can stand for a `new` type.
- **`record`** fits one record type, **`function`** one function type, and a **list, map or set**
  pattern one list, map or set type, `readonly` or not ([records.md §T4.9](records.md#t4-9)). A union
  of such types does not fit.
- **`union`** fits a type with two or more members, such as `T | null`, but not `boolean`. An arm for
  `(infer U) | null` has to stand before it, or `union` takes those types.
- **`never`** fits nothing, not even `_`, so the call is refused: "no arm of `f`'s match accepts
  `never`".
- **`_`** fits every other type.

> Why: `record` and the list, map and set patterns promise fields to walk or an element type, and a
> union of them has neither. `{}` would be a second way to write `record`, but would also accept a
> union of records.

### <a id="t9-11c"></a>**T9.11c** `if` on a type

`if T is X { … } else if T is Y { … } else { … }` asks the same question as a `match` arm. Each
version of the function keeps the first block whose test holds.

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

- `T is X` or `T !is X` must be the whole condition of an `if` or an `else if`. It is refused anywhere
  else.
- With `T !is X`, the `else` is the block where `T` fits `X`, as for `x !is O`
  ([narrowing.md §N2.2](narrowing.md#n2-2)).
- A block can be just `refuse "message"`.
- If a block always exits, the code after the `if` is not part of the versions that take that block.
- The chain ends with an `else`, unless `T` has a union bound ([T9.13](#t9-13)).

> Why: `if T is X` handles one type and leaves the rest to its `else`, while `match T` handles every
> type, as `if x is` and `match x` do for values.

### <a id="t9-11d"></a>**T9.11d** Shape functions

A *shape function* is a generic function that looks at the type of its type parameter, or passes that
type parameter to another shape function. Below, `tag` looks at `T`, so `wrap` is a shape function
too.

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

A function **looks at** a type parameter with a type `match`, a type test, or a walk
([T9.12](#t9-12), [T9.12a](#t9-12a)).

A function **passes it on** when it calls or names a shape function with a type argument that may
involve the type parameter. The type argument can be written, worked out from the arguments
([T9.6](#t9-6)), or taken from the expected type when the shape function is used as a value.
- An unannotated parameter ([T9.5](#t9-5)) counts as a type parameter, so
  `function log(v) { print(show(v)) }` is a shape function if `show` is.
- Inside a generic function, passing an unannotated lambda parameter to a shape function counts as
  passing the type parameter on, whatever type the lambda parameter turns out to have. Below, `v`
  makes `names` a shape function:

```vl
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

**The result must be annotated.** A shape function that looks at a type itself, and returns a value,
must declare its result type ([expressions.md §E13.1](expressions.md#e13-1)).

```vl
function first<T>(x: T) { // refused: `first` matches on its type parameter and returns a value
  return match T {
    (infer U) | null => "nullable"
    _ => "plain"
  }
}
```

If a name is both a type parameter of the function and a value in scope, using it in a type `match`
or test is refused.

> Why: A function built on `std:json` or `std:fmt` becomes a shape function with nothing extra to
> write. The result is annotated because a function that walks a recursive type calls itself while
> its own body is being checked, and that call needs the result first.

### <a id="t9-11e"></a>**T9.11e** Using a value inside a branch

In each call, `T` is one type, and a branch works with values of that type. The branch that the call
takes is checked with it. You can use every field, operator and method that the type has, in a `_` or
`else` branch too.

```vl
function double<T>(x: T): T {
  return match T {
    i32 | f64 => x * 2
    _ => refuse "double takes a number"
  }
}
print(double(3)) // prints 6
print(double(1.5)) // prints 3
```

```vl
function size<T>(x: T): i32 {
  return match T {
    i32 => 1
    _ => x.length
  }
}
print(size(7)) // prints 1
print(size("abc")) // prints 3
print(size(true)) // refused: argument 1: no field 'length' on boolean
```

**A value that goes to a `T`** must convert to the type `T` has in that call. That type can be
narrower than the pattern. Below, `x * 2` is an `i32`, and `T` is `1 | 2`:

```vl
function double<T>(x: T): T {
  return match T {
    i32 | f64 => x * 2
    _ => refuse "double takes a number"
  }
}
const k: 1 | 2 = 2
print(double(k)) // refused: argument 1: return: expected 1 | 2, got i32
```

**Writing through the value is refused.** This means assigning a field, an element or
a map entry, or calling a method that writes, such as `push`. A record that is still being built is not
yet a value, so its fields can be assigned ([statements.md §S2.3a](statements.md#s2-3a)). A field walk is the
exception: it can write `x.[f]`, because each write is checked against that field of `x` ([T9.12b](#t9-12b)).

**The type name of a walk** over a type parameter is different. Nothing is known about `F` in `for field f: F in T`
([T9.12](#t9-12)), or `M` in `for member M in T` ([T9.12a](#t9-12a)), until a `match` or a test on it says
what it fits. Until then you can pass such a value to a function, assign it, or compare it with `null`, and each call decides whether
that is right. An operator or a field on it is refused, with "match `F` first".

**With a union bound**, the body is checked once for each member and not at each call
([T9.13](#t9-13)). Code outside the branches follows the same rules as code inside them.

**A type parameter the function does not look at** ([T9.11d](#t9-11d)) follows [T9.7](#t9-7), even if the function passes it
to a shape function, or looks at another type parameter. The body can use operators and fields on it,
and each call is checked against them.

**Tests on values.** `x is P`, where `P` is a type parameter, an `infer` name or the type name of a
walk, tests against the type `P` has in that call ([narrowing.md §N2.7](narrowing.md#n2-7)).
- Where the test holds, `x` is a `P`. Where it fails, `x` keeps its type.
- A value does not fit a `new` type unless it already has that type ([T10.2](#t10-2)). Where only the name keeps
  it from fitting, the call may be refused ([narrowing.md §N2.2](narrowing.md#n2-2)).
- If every value of `x` fits in that call, or none does, the answer is a constant.
- In a function with type parameters, `P` can also be `typeof v`, where `v` is a variable of the function and has no
  written type. If the type of `v` depends on the call, a test that never holds in one call is `false` there, with no
  error or warning.
- In a branch for `(infer U) | null`, a value of type `T` that is not `null` is a `U`.

```vl
type Meters = new f64
function g<T>(x: f64): T | null {
  if x is T { return x }
  return null
}
print(g<Meters>(1.0) == null) // prints true
```

```vl
function same<A, B>(a: A, b: B): boolean {
  const m = b
  return a is typeof m
}
print(same("a", 2)) // prints false
```

```vl
function strings<T>(x: T): i32 {
  let n = 0
  for field f: F in T {
    if "" is F { n = n + 1 }
  }
  return n
}
print(strings({ a: "x", b: 1, c: "y" })) // prints 2
```

> Why: Fitting a pattern says what can be read from a `T`, not what can be stored in one: `T` may be
> `readonly` or have narrower fields than the pattern.

> Status: partial: a write through another variable that holds the value, or to a part of a part, is not
> refused but checked at each call.

### <a id="t9-11f"></a>**T9.11f** Naming a part of a type with `infer`

A pattern can give a name to a part of `T`, for use in the rest of its arm. Below, `U` is `T` without
`null`.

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

There are six such patterns, and `infer` is refused anywhere else, including in a function's
signature or a type alias:

| pattern | what the name stands for |
| --- | --- |
| `(infer E)[]` | the element type of a list |
| `Map<infer K, infer V>` | the key type and value type of a map ([records.md §T7.1](records.md#t7-1)) |
| `Set<infer E>` | the element type of a set ([records.md §T7.2](records.md#t7-2)) |
| `IdentityMap<infer K, infer V>` | the key type and value type of an identity map ([records.md §T7.6](records.md#t7-6)) |
| `IdentitySet<infer E>` | the element type of an identity set ([records.md §T7.6](records.md#t7-6)) |
| `(infer U) \| null` | `T` without `null`, when `T` accepts `null` and something else |

- **These patterns do not nest.** `Set<(infer E)[]>` is refused. Name the element type first, then
  `match` on that name.
- **In a map pattern**, the key or the value can be a written type instead: `Map<string, infer V>`
  fits only maps with `string` keys. The written type can use an `infer` name of an arm or `if` around
  this pattern, as `E` below.

```vl
function holds<T, U>(_xs: T, _m: U): string {
  return match T {
    (infer E)[] => match U {
      Map<string, E> => "yes" // `E` is the element type of `T`
      _ => "no"
    }
    _ => "not a list"
  }
}
print(holds([1], Map<string, i32>())) // prints yes
print(holds([1], Map<string, string>())) // prints no
```

- **A key's name** can be used as a key type of the same kind of map or set: of a `Map` or a `Set`
  ([records.md §T7.3](records.md#t7-3)), or of an `IdentityMap` or an `IdentitySet`
  ([records.md §T7.6](records.md#t7-6)).
- **The name hides** any type of the same name until the arm ends, such as a type parameter, a
  declared type, or an `infer` name of an arm around it ([statements.md §S3.3](statements.md#s3-3)).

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

- **`infer` is written once for each name.** Using the name again in the pattern, before or after,
  means the same type. `Map<infer K, K>` fits a map whose keys and values have one type.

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

```vl
function twice<T>(_x: T): string {
  return match T {
    Map<infer K, infer K> => "map" // refused: `K` is bound twice in this pattern; give each `infer` its own name
    _ => "other"
  }
}
```

> Why: `infer` shows which names are new. A name that the pattern does not introduce means what it
> means around the `match`. No type in a signature is computed from a type parameter (OPEN-QUESTIONS.md Q25).

### <a id="t9-11g"></a>**T9.11g** Checking and using shape functions

A shape function that chooses by a type parameter with a union bound is checked once, where it is
declared. Any other shape function is checked at each call.

**With a union bound**, as in the examples of [T9.13](#t9-13):
- A `match` must have an arm for every member of the bound. No branch may be `refuse`: leave the
  member out of the bound instead.
- Each branch is checked once for each member it handles, with the type parameter read as that
  member. An `else` handles the members that no earlier branch does.
- The function follows [T9.7](#t9-7). [T9.13](#t9-13) says when another generic function can pass its own
  type parameter to it.

```vl
function size<T: i32 | f64>(_x: T): i32 {
  return match T {
    i32 => 4
    f64 => 8
  }
}
function sizeOf<U>(x: U): i32 { return size(x) } // `U` has no bound
print(sizeOf(1)) // prints 4
print(sizeOf("a")) // refused: argument 1: string does not satisfy `i32|f64`
```

**Without one:**
- Whatever does not depend on a type parameter is checked at the declaration. Whatever does, or
  depends on an `infer` name or a walk's type name, is checked at each call that takes its branch,
  starting from the outermost call that is not itself in a shape function.
- An error lists the calls that led to it, and the branch taken or field walked:

```vl
function dflt<T>(): T {
  return match T {
    string => ""
    _ => refuse "dflt takes a string"
  }
}
const k: "b" = dflt() // refused: return: expected "b", got "" (in `dflt`
```

**Calling a shape function from inside one.** A shape function can call itself, or another shape function,
at any type. Often that is a part of its own type, such as the element type of a list:

```vl
function depth<T>(x: T): i32 {
  return match T {
    (infer E)[] => 1 + depth<E>(x[0])
    _ => 0
  }
}
print(depth([[1]])) // prints 2
```

It can also be a larger type. Below, `count(5)` calls `count([5])`, and a list takes the other branch, so the
calls end there:

```vl
function count<T>(x: T): i32 {
  return match T {
    (infer E)[] => x.length
    _ => count([x])
  }
}
print(count(5)) // prints 1
```

If the types would grow without end, the call is refused, as in any generic function ([T9.8](#t9-8)). Only
the branches that the calls take count, so `grow("a", 2)` would be accepted below:

```vl
function grow<T>(x: T, n: i32): i32 {
  return match T {
    string => 0
    _ => if n == 0 { 0 } else { grow([x], n - 1) } // refused: this call to `grow` binds one of its types to a type built from itself
  }
}
print(grow(1, 2))
```

**As a value.** A shape function can be stored or passed only where the expected type, or written type
arguments, decide all its type parameters. `xs.map(label)` works when `xs` is a `string[]`. It does
not satisfy a bound that asks for a method ([T9.2](#t9-2)), and a union of lists or maps cannot choose
a version of it ([T9.9](#t9-9)).

```vl
function name<T>(x: T): string {
  return match T {
    string => x
    _ => "?"
  }
}
const g = name // refused: `name` chooses its code by a type, and nothing says which one this value is for
```

**Never called.** A shape function that no call reaches is checked only at its declaration, against
its bound if it has one. Unlike other generic functions ([T9.5](#t9-5)), it is not built at a default
type, because that would take a branch no program asked for.

> Why: A union bound lists every type a call can give, so one check covers them all. A shape function
> cannot satisfy a method bound, because the function that has the bound was already checked, and a
> `refuse` would then appear inside it and not at the call that chose the type.

> Status: partial: a call is also refused where the types grow several times before a branch ends them, such as a
> function that calls itself with `T[]` and ends only at `i32[][][][]`.

### <a id="t9-12"></a>**T9.12** Walking a record's fields

`for field f: F in T { … }` repeats its block once for each field of the record type `T`.

```vl
function names<T>(x: T): string {
  let out = ""
  for field f: F in T { out = out + f.name }
  return out
}
const p: { b: i32, a: f64 } = { b: 1, a: 2.5 }
print(names(p)) // prints ab
```

`T` is any type that is one record: a type parameter, the name of a type, the `F` of a walk around it, or `typeof x`
for the type that `x` is declared with ([T11.1](#t11-1)). `: F` names the field's type. A walk that does not need the name leaves it out:

```vl
type Pos = { x: i32, y: i32 }
function sum(p: Pos): i32 {
  let n = 0
  for field f in Pos { n += p.[f] }
  return n
}
print(sum({ x: 2, y: 3 })) // prints 5
```

Each repeat is checked with its own field's type. In each one:

| form | meaning |
| --- | --- |
| `F` | the field's type; where `T` is a type parameter, nothing is known about it until a `match` or test on `F` ([T9.11e](#t9-11e)) |
| `f.name` | the field's name, as a string literal |
| `f.index` | the field's position in the walk, as an `i32` literal |
| `x.[f]` | reads the field from `x`, a value of type `T` |
| `x.[f] = v` | assigns the field of `x`, as `x.hp = v` would ([T9.12b](#t9-12b)) |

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
// diverges: see Status
function total<T>(x: T): i32 {
  let n = 0
  for field f: F in T { n = n + x.[f] } // refused: `F` is a walk name with no bound: match `F` first
  return n
}
```

**What a test shows.** `if x.[f] != null` narrows `x.[f]` as it would `x.hp`. `x` can also be a record whose type fits `T`, or a variable that a test shows to be a `T`.
`x.[f]` then has the type that naming the field gives there, as in `x.n`: `F` where the test narrows the field to it.
Where a list, map or record of a narrower type passes the test too, it is a union with that type, and is for reading
only ([narrowing.md §N1.2](narrowing.md#n1-2)). After a write or a call that may change what the test showed, `x.[f]`
is refused.

```vl
type A = { n: i32, a: i32 }
type B = { n: i32 | null, b: i32 }
function sum<M, T>(x: T): i32 {
  let n = 0
  if x is M {
    for field f: F in M {
      match F {
        i32 => {
          n = n + x.[f]
        }
        _ => {}
      }
    }
  }
  return n
}
const x: A | B = { n: 3, a: 1 }
print(sum<A, A | B>(x)) // prints 4
```

`f` is not a value: it has no other use than these, `typeof f.name` and `typeof f.index` ([T11.2](#t11-2)). In `x.[e]`, `e` must be the walk's own `f`, because this is
not a way to read or write a field by a computed name.

If the block always returns, the function needs no `return` after the walk, unless the record has no
fields.

**Order.** Fields come in the byte order of their names, not in the order you write them: `B` comes
before `a`, and `a` before `b`. The exception is a type declared with `flat type`, whose fields come in
the order they are declared ([records.md §T4.8](records.md#t4-8)).

**Building a record.** `{ for field f: F in T: e }` is a record of type `T` whose field `f` is `e`. Each
`e` must convert to its field's type, and they are evaluated in the order of the walk
([expressions.md §E10.1](expressions.md#e10-1)). It can be written wherever a value is expected,
including as an arm's body.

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

A record can also be built field by field ([statements.md §S2.3a](statements.md#s2-3a)). It must be of the type
walked:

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

**What is refused:**
- a walk where `T` is not one record type, or is a `new` type;
- a walk whose body holds a lambda or a nested function;
- a label on the walk. A walk is not a loop: `break` and `continue` in it act on the loop around it, and
  are refused if there is none;
- building a record with `let r: T` and `r.[f] = v` ([statements.md §S2.3a](statements.md#s2-3a)) if a field's type has
  a function type anywhere in it.

Reading such a field, assigning it in a finished record ([T9.12b](#t9-12b)), and building the record with
`{ for field f: F in T: … }` are accepted:

```vl
function sum<T>(x: T): i32 {
  let n = 0
  for field f: F in T {
    match F {
      i32 => {
        n = n + x.[f]
      }
      () => i32 => {
        n = n + x.[f]()
      }
      _ => {}
    }
  }
  return n
}
print(sum({ a: 1, onClick: () => 2 })) // prints 3
```

```vl
function copy<T>(x: T): T { return { for field f: F in T: x.[f] } }
print(copy({ a: 1, onClick: () => 2 }).onClick()) // prints 2
```

A call for a type that is not a record is refused:

```vl
function count<T>(x: T): i32 {
  let n = 0
  for field f: F in T { n = n + 1 }
  return n
}
print(count(3)) // refused: `for field` walks a record, and `i32` is not one
```

> Why: Records with the same fields in another order are one type
> ([records.md §T4.1](records.md#t4-1)), so the order of the walk cannot depend on how the type is
> written. `x.[f]` has its own spelling because `x.f` reads a field that is named `f`.

> Status: partial: a walk body that uses `F` or `x.[f]` with no match is checked at each call, not at the declaration. For `x.[f]`,
> a test counts only for a parameter or a variable of the same function, not for a variable of the module, a field, or
> a function inside the test.

### <a id="t9-12a"></a>**T9.12a** Walking a union's members

`for member M in T { … }` repeats its block once for each member of the union `T`, with `M` as the
member's type. Use it to handle whichever member a value holds, or to list a union's members.

```vl
type Circle = { r: i32 }
type Label = { text: string }

function show<T>(x: T): string {
  return match T {
    string => x
    i32 => "\{x}"
    record => {
      let out = ""
      for field f: F in T { out = out + f.name + "=" + show<F>(x.[f]) }
      out
    }
    union => {
      for member M in T {
        if x is M { return show<M>(x) }
      }
    }
    _ => "?"
  }
}
const shapes: (Circle | Label)[] = [{ r: 2 }, { text: "hi" }]
print(show(shapes[0])) // prints r=2
print(show(shapes[1])) // prints text=hi
```

`T` is any type that is a union: a type parameter, the name of a type, or `typeof x` ([T11.1](#t11-1)). `typeof x` is the
type that `x` is declared with, so to walk what a test left of it, pass `x` to a function. `x is M` makes `x` an `M`.
Where `T` is a type parameter, nothing is known about `M` itself until a `match` or a test on `M` ([T9.11e](#t9-11e)). If the tests in the block cover every member and
each one returns, as in `show`, the function needs no `return` after the walk.

```vl
function count<T>(): i32 {
  let n = 0
  for member M in T { n = n + 1 }
  return n
}
print(count<i32 | string | null>()) // prints 3
```

**The members.** `null` is a member, and `boolean` is one member. A union inside the union gives its own
members. `string | "a"` is just `string`, not a union ([types.md §T3.1](types.md#t3-1)). A record type
with more fields than another member is a member of its own, so a value can fit several members
([types.md §T3.1a](types.md#t3-1a)).

**Order.** The order is the same however the union is written, but which order it is may change. If a
value fits several members and the block returns at the first, the result depends on that order.

**What is refused:**
- a walk where `T` is not a union, or is a `new` type;
- a walk over a type parameter with a union bound, which is one of the listed types at a time
  ([T9.13](#t9-13));
- a walk whose body holds a lambda or a nested function;
- a label on the walk. A walk is not a loop: `break` and `continue` in it act on the loop around it, and
  are refused if there is none.

```vl
function count<T>(): i32 {
  let n = 0
  for member M in T { n = n + 1 }
  return n
}
print(count<string>()) // refused: `for member` walks a union, and `string` is not one
```

> Why: A union has no names to sort by, as fields do, so no order is promised.

> Status: partial: a walk body that uses `M` with no match is checked at each call, not at the declaration.

### <a id="t9-12b"></a>**T9.12b** Writing a record's fields

In a field walk, `x.[f] = v` assigns the field of `x` that the walk is at. It follows the rules of `x.hp = v`: `x`
needs a field of that name, `v` must convert to that field's type, and a `readonly` field is refused. A test on
`f.name` does not skip this check. `x` can have more fields than the type walked. So one function can copy some
fields into any record:

```vl
type Unit = { readonly id: i32, hp: i32, name: string }
function assign(self, c) {
  for field f in typeof c { self.[f] = c.[f] }
}
const u: Unit = { id: 1, hp: 5, name: "ann" }
u.assign({ hp: 9 })
print(u.hp) // prints 9
u.assign({ hp: "x" }) // refused: `self.hp`: expected i32, got string
u.assign({ id: 2 }) // refused: `id` is read-only in Unit, so this code may not write it
```

`assign` from `std:copy` does this too, and merges records further in ([std.md §STD3.15](std.md#std3-15)). `std/copy.vl` says what it writes.

A walk takes the fields of the type, not the ones you wrote. A field left out of a literal for a declared type is null
([records.md §T4.4](records.md#t4-4)), and is written too:

```vl
type Ent = { pos: i32 | null, sprite: string | null }
function assign(self, c) {
  for field f in typeof c { self.[f] = c.[f] }
}
const e: Ent = { pos: 1, sprite: "s" }
e.assign({ pos: 2 })
print(e.sprite == null) // prints false
const c: Ent = { pos: 3 }
e.assign(c)
print(e.sprite == null) // prints true
```

`c` has its own type before the walk, so a literal in it does not take its type from the field of `self`. Below,
`{ team: "red" }` holds a `string`:

```vl
type Unit = { hp: i32, team: "red" | "blue" }
function assign(self, c) {
  for field f in typeof c { self.[f] = c.[f] }
}
const u: Unit = { hp: 5, team: "blue" }
u.assign({ team: "red" }) // refused: `self.team`: expected "red" | "blue", got string
const red: "red" | "blue" = "red"
u.assign({ team: red })
```

> Why: Each write is checked against the field it writes, so a walk cannot change a `readonly` field or store a value
> of the wrong type. A name known only at run time could not be checked this way.

### <a id="t9-13"></a>**T9.13** Bounds that list the accepted types

`<T: A | B>` accepts a type argument that is one of the listed types. Use it to write one
generic function with a separate path for each type, checked once.

```vl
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

**Which arguments are accepted.** The argument's type must be exactly one of the members.
- It does not convert to a member: `<T: i64 | f64>` refuses an `i32` variable.
- A record member does not accept a record with more fields, unlike a bound that names fields
  ([T9.2](#t9-2)).
- A `new` type over a member is refused.
- A union of members is refused:

```vl
function sum<T: i32 | f64>(x: T): T { return x }
const v: i32 | f64 = 1
print(sum(v)) // refused: i32 | f64 does not satisfy `i32|f64`: the bound accepts one of its types at a time
```

- A literal written in the call takes the one member it fits, and is refused if it fits two. `1` fits
  `i32` and `i64`, but not `f64`. This looks at the literal as written, not at what an `is` test would
  say of it.

**Which bounds can be written.** The members cannot involve a type parameter, and cannot be bounds
that ask for a method. The list is not a union type ([types.md §T3.1](types.md#t3-1)), so
`<T: string | "a">` has two members, and [T3.1a](types.md#t3-1a) does not choose the member for a literal.

**Checking the body.** The whole body is checked once for each member, with `T` read as that member.
Code in a branch is checked only for the members that the branch handles ([T9.11g](#t9-11g)).
So outside such a branch, `x / 2` is refused if one member is an integer.

**Calls from another generic function.** That function can pass its own type parameter `U` if every type
that `U` can be is a member of this bound:
- **If the bound of `U` lists types too**, that is checked once, where the function is declared. In a branch
  on `U`, only the types that the branch handles count.
- **If `U` has no bound, or one that asks for fields or methods**, each call of that function is checked.

```vl
function kind<T: i32 | f64 | string>(_x: T): string {
  return match T {
    string => "text"
    _ => "number"
  }
}
function a<U: i32 | f64>(x: U): string { return kind(x) } // each type of `U` is a member
print(a(1.5)) // prints number
function b<U: i32 | boolean>(x: U): string { return kind(x) } // refused: boolean does not satisfy `i32|f64|string`
```

A `match` on such a type parameter must handle every member, and cannot refuse one:

```vl
function half<T: i32 | f64>(x: T): T {
  return match T {
    i32 => x ~/ 2
  }
} // refused: non-exhaustive match — missing f64
```

```vl
function inv<T: i32 | f64>(x: T): T {
  return match T {
    f64 => 1.0 / x
    i32 => refuse "no integer inverse" // refused: a choice by `T` can't refuse a type that its bound accepts
  }
}
```

> Why: Taking one member at a time keeps each branch exact: inside it, `T` is that member. A union of
> members would need the body to run for both, which no branch says. A `new` type is refused because
> a branch would use it as its base type, which only its own `as` may do ([T10.2](#t10-2)).

### <a id="t9-14"></a>**T9.14** Calling a value that may hold different functions

A variable, a field or a list element can hold one function now and another later. When you write no
function type for it, VL looks at every function it may hold to decide what a call gives.

```vl
function inc(a) { return a + 1 }
function half(a) { return a / 2.0 }
const xs = [inc, half]
print(xs[1](3)) // prints 1.5
xs.push((x) => x / 4.0)
```

That call may run `inc`, `half` or the function added on the last line, and two of them give an `f64`.
So the call gives an `f64`.

**If you write a function type**, a call has that type's result, and the rest of this rule does not
apply.

**The type of the call.** VL takes the result of each function for these arguments and combines them,
as it does for a function that returns different types from several places: numbers become the wider
type ([types.md §T3.6](types.md#t3-6)), and other types combine as
[expressions.md §E13.2](expressions.md#e13-2) says.

**Every function must accept the call.** If one of them cannot take the arguments, the call is
refused, even if that function would never run there. If you write the function type, each function
is checked where you put it there instead.

**If one of them returns nothing**, the call gives nothing. You can write it as a statement, but you
cannot read its result ([types.md §T1.4](types.md#t1-4)). Where another may give a `Task`, the call is refused, since nobody would
hear of it ([statements.md §S1.2a](statements.md#s1-2a)). A `let` follows [T9.15](#t9-15) instead.

**Which functions count.** Every function that the module may put there, wherever it does so:
- An assignment or a `push` after the call counts as much as one before it. An assignment to a variable
  does not make VL forget the functions it held earlier, although it does change what you read from the
  variable ([narrowing.md §N4.1](narrowing.md#n4-1)).
- If two variables, fields or elements may hold the same list, record or map, a write through one
  counts for the other:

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
print(ws[0](4, 5)) // refused: argument 2: expected string, got 5
```

- A write that an imported function makes through its parameter counts. It is part of that function's
  type ([modules.md §M7.1](modules.md#m7-1)).
- What other modules may add to an exported list is in [T9.14a](#t9-14a).

**An `is` test helps.** In the code that an `is` test guards, only the functions that fit the tested
type count ([narrowing.md §N4.1](narrowing.md#n4-1)).

> Why: The type of a call should not change when you move a line, or when an unrelated function that
> happens to fit is declared elsewhere. The price is that VL may count a function that can no longer
> be there. It never leaves out one that the module puts there.

### <a id="t9-14a"></a>**T9.14a** Adding functions to another module's list

A module can export a list of functions for other modules to add to. A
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
- `(_) => "x"` fits `(q: string) => q`, and so does `() => "x"`, because `q` has a type ([T8.3](#t8-3)).
  `() => 1` does not fit `(q) => 1`, because that `q` has none. It does if the export writes the list's type, as in
  `export const pages: ((q: string) => i32)[] = [(q) => 1]`.

```vl
// file: lib.vl
export const pages = [(q) => q]
// file: main.vl
import { pages } from "./lib"

pages.push((q: i32) => q + 1) // refused: push: expected (T) => T, got (i32) => T
```

If the list holds several functions:
- If they take the same parameters, they share one type, which returns the join of their results
  ([types.md §T3.6](types.md#t3-6)). `[(q: string) => 1, (q: string) => "a"]` holds
  `(string) => i32 | string`.
- If they need different things of a parameter, the shared type takes only what has them all.
  `[(q) => q.name, (q) => q.age]` takes a record with a `name` and an `age`.
- If one function annotates a parameter and another leaves it unannotated, the annotation counts for
  both. `[(q: i32) => q, (q) => q]` holds `(i32) => i32`. A type parameter such as `<T>` counts as no
  annotation.
- If their written parameter types differ, the list holds a union of function types. A new function
  has to fit one member, and [T8.3](#t8-3) says which one it takes.

An empty list takes its type from the exporting module's own uses ([records.md
§T6.1a](records.md#t6-1a)). If there are none, nothing can be added from outside until its type is
written.

A call through the list may then run a function its own module never saw. What such a call can change
is in [narrowing.md §N5.1a](narrowing.md#n5-1a).

> Why: An export has one type, whoever imports it ([modules.md §M7.1](modules.md#m7-1)). A list of functions is
> no exception: a function added to it is checked as a string added to an exported `string[]` is.

> Status: partial: adding from another module to a list whose functions have different written
> parameter types, or different results, is refused as "not built yet: a variable that holds one of several functions".

### <a id="t9-15"></a>**T9.15** A `let` that holds functions: do its calls give a value?

The first value of an unannotated `let` decides whether calls through it give a value. Later
assignments must respect that, as they respect an annotation
([statements.md §S2.2](statements.md#s2-2)).

**If the first function returns a value**, a function that returns nothing cannot be assigned later:

```vl
function inner(u) { print(u) }
function retV(v) { return v }
let m = retV
m = inner // refused: cannot assign (_) => void to `m`: it returns nothing
m(7)
```

The assignment is refused only if the program calls the variable, anywhere. Otherwise it is allowed. A call
through another variable, a list or a field that got the function from `m` then gives nothing, so its result
cannot be read.

Where the variable is used at a written function type, that use is checked instead. A type that gives nothing
accepts it, and a type that gives a value does not:

```vl
function inner(u) { print(u) }
function retV(v) { return v }
let m = retV
m = inner
function run(f: (n: i32) => void) { f(7) }
run(m) // prints 7
function get(f: (n: i32) => i32): i32 { return f(7) }
get(m) // refused: argument 1: expected (i32) => i32, got ((_) => void) | ((_) => i32)
```

**If the first function returns nothing**, any function can be assigned later, but the result of a call
can never be read. So if one of them may give a `Task`, the call is refused ([statements.md §S1.2a](statements.md#s1-2a)):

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

If the first value may be one of several functions, one that returns nothing is enough for calls to
give nothing:

```vl
function inner(u) { print(u) }
function retV(v) { return v }
function pick(c: boolean) {
  let m = if c { inner } else { retV } // calls give nothing: `inner` may be the first value
  print(m(3)) // refused: print expects a value
}
pick(true)
```

Only the first value decides. A later assignment is judged the same way whether it comes before or
after the calls ([T9.14](#t9-14)). Apart from this, later assignments follow [T8.3](#t8-3) and
[types.md §T1.4](types.md#t1-4). A `let` with no first value
([statements.md §S2.3](statements.md#s2-3)) follows [T9.14](#t9-14) instead.

> Why: If calls give a value, some caller may read it, so a function that returns nothing cannot be
> added. If calls give nothing, no caller reads a result, so a function that returns one can be added
> and its result is dropped, as in a call statement ([T1.4](types.md#t1-4)). A use at a written function type
> says itself whether a result is read, so it needs no rule for the variable.

> Status: partial: passing the variable to an unannotated parameter that the function calls is refused too,
> also where the result is dropped.

## <a id="t10"></a>T10. Aliases and nominal types

### <a id="t10-1"></a>**T10.1** Type aliases

`type N = T` makes `N` another name for `T`. The two are the same type everywhere.

```vl
type Id = i32
const a: Id = 3
const b: i32 = a
print(b) // prints 3
```

One thing differs: a method call on a value typed as `N` also looks for the method in the module that
declares `N` ([modules.md §M5.4](modules.md#m5-4)).

A `type` declared inside a function is visible only in that function. A `type` with no body is
refused.

```vl
type Point // refused: A type alias requires a body
```

### <a id="t10-2"></a>**T10.2** `new` types

`type N = new B` makes a type that is stored like `B` but is kept apart from it. Use it for values
that look alike and mean different things, such as an id and a count. It costs nothing when the
program runs.

```vl
type Meters = new f64
const m: Meters = 1.0
const n: Meters = 2.0
print(m + n) // prints 3
print((m as f64) / 2) // prints 0.5
```

- A value goes from `B` to `N`, back, or from one `new` type to another, only with `as`.
- A literal needs no `as`.
- An operator cannot mix two different `new` types:

```vl
type Meters = new f64
type Feet = new f64
const m: Meters = 1.0
const f: Feet = 2.0
print(m + f) // refused: operator '+' is not defined for Meters and Feet
```

**Generic `new` types.** Each set of type arguments makes a different type, so `Handle<Texture>` and
`Handle<Mesh>` do not mix.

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

**In a union.** A union cannot hold a `new` type together with its base, or two `new` types over the
same base. They look the same when the program runs, so `is` could not tell them apart.

```vl
type Handle<T> = new i32
function f(h: Handle<string> | i32): boolean { return h is i32 } // refused: `i32` and `Handle<string>` are the same at run time
```

```vl
type EntityId = new i32
type PlayerSlot = new i32
type Either = EntityId | PlayerSlot // refused: `EntityId` and `PlayerSlot` are the same at run time
```

A `new` type over one type can stand beside literals of that type. A value equal to one of those
literals is the literal, even if it was of the `new` type before ([T3.1a](types.md#t3-1a)). Tests, `match`
and casts then never find the `new` type in it:

```vl
type Id = new string
function f(x: Id | "none"): string {
  return if x is Id { "an id" } else { "none" }
}
print(f("a7")) // prints an id
print(f("none")) // prints none
print(f("none" as Id)) // prints none
```

A `new` type over several types cannot:

```vl
type N = new (i32 | string)
type U = N | "none" // refused: `"none"` and `N` are the same at run time
```

**In `==`, tests and casts.** If only the name of a `new` type could decide the answer, `==`
([expressions.md §E3.1a](expressions.md#e3-1a)), a test, a `match` pattern
([narrowing.md §N2.2](narrowing.md#n2-2)) or a cast ([expressions.md §E8.6](expressions.md#e8-6)) is refused. A test
of a value of one type is the exception: the types can answer it.

> Why: Passing one kind of id where another is expected is the mistake a `new` type exists to catch.
> A literal needs no `as` because it has no earlier meaning to confuse. A `new` type leaves no mark on
> a value, so beside a literal only the value itself can decide.

## <a id="t11"></a>T11. `typeof` in a type

### <a id="t11-1"></a>**T11.1** `typeof x` as a type

`typeof x`, written where a type is expected, is the type of the variable `x`. Use it to share a type
that was never written down.

```vl
const defaults = { size: 3, scale: 1.5 }
function area(c: typeof defaults): f64 { return c.scale * 2.0 }
let draft: typeof defaults = { size: 4, scale: 2.5 }
print(area(draft)) // prints 5
print(draft.size) // prints 4
```

**What can follow `typeof`.** A name, optionally followed by fields: `typeof cfg.theme`. A call, an
index, `?.` or any other expression is a parse error that says what is allowed. A name that is a type,
or that does not exist, is refused:

```vl
type Point = { x: i32 }
let p: typeof Point = { x: 1 } // refused: `Point` names a type, not a value
```

```vl
let a: typeof missing = 1 // refused: undeclared identifier 'missing'
```

**Which names it can see.** The name means what it would mean if you read it at that point:
- A module's own variables and functions are visible everywhere in the module, and imported ones in the
  module that imports them.
- A block's `const` or `let` hides outer names in the whole block, but using it before or inside its own
  declaration is refused, except in the body of a function written in that block
  ([statements.md §S3.1](statements.md#s3-1)).
- In a function's signature, a parameter is visible to the annotations after it and to the return
  type.

**It is not an operator on values.** `typeof` is a keyword only before a name where a type is expected
([lexical.md §L3.3](lexical.md#l3-3)). To ask what a value holds, use `is` ([T3](types.md#t3)).

> Why: Inference leaves types unwritten ([T2](types.md#t2)), including record types nobody wants to
> spell out. Only a name or a field is allowed, because any other expression would make a type depend
> on code that never runs.

> Status: partial: `typeof` of an unannotated variable is refused in a function that the variable's own first value calls.

### <a id="t11-2"></a>**T11.2** Which type `typeof` gives

`typeof x` is the type `x` was declared with. If it has no annotation, it is the type inferred for `x`
as a whole, including what its uses decide, such as a number's width or how a record is stored
([statements.md §S2.2](statements.md#s2-2), [T2.5](types.md#t2-5), [T4](records.md#t4)).

```vl
const cfg = { theme: "dark", size: 3 }
function paint(t: typeof cfg.size): i32 { return t * 2 }
print(paint(cfg.size)) // prints 6
```

**A test does not change it.** Inside `if v != null`, `v` is narrowed but `typeof v` is not
([narrowing.md](narrowing.md)). An assignment that narrows `v` does not change it
either.

```vl
let v: i32 | null = 3
if v != null {
  let w: typeof v = null
  print(w == null) // prints true
}
```

**An unannotated `const` with a constant value** gives that value's literal type if it is a string, a
whole number, `true` or `false` ([T2.4](types.md#t2-4), [T3.2](types.md#t3-2)). Any other constant
gives its default type ([T2.2](types.md#t2-2)).

```vl
const mode = "dark"
let m: typeof mode = "dark"
print(m) // prints dark
```

```vl
const mode = "dark"
let m: typeof mode = "light" // refused: `m`: expected "dark", got "light"
```

**A field.** `typeof x.f` is the type of field `f` in `x`'s record type, inferred fields included
([T4](records.md#t4)). A field of a nullable, a union, a list, a map or a set, or one that is a method,
is refused, and the error names it.

```vl
const c: { inner: { n: i32 } | null } = { inner: null }
let n: typeof c.inner.n = 1 // refused: `typeof c.inner.n`: `c.inner` is {n: i32} | null, which has no field `n`
```

**A walk's variable.** In `for field f in T`, `typeof f.name` is the field's name as a literal type, and
`typeof f.index` its position ([T9.12](#t9-12)). `f` itself is no value, so `typeof f` is refused.

```vl
function has<T, N>(): boolean {
  let found = false
  for field f in T {
    const k: typeof f.name = f.name
    if k is N { found = true }
  }
  return found
}
type Unit = { hp: i32, name: string }
print(has<Unit, "hp">()) // prints true
print(has<Unit, "hq">()) // prints false
```

```vl
type Unit = { hp: i32, name: string }
for field f in Unit {
  const k: typeof f = 1 // refused: `f` is a field walk's variable and has no type: write `typeof f.name` or `typeof f.index`
}
```

`typeof x` does not read the value of `x`, so `x` does not need a value yet
([statements.md §S2.3](statements.md#s2-3)).

> Why: A type should not depend on where in the function it is written.

### <a id="t11-3"></a>**T11.3** `typeof` of a function

`typeof f` is the type of the function `f`, including its result when that is inferred
([T8.1](#t8-1)).

```vl
function add(a: i32, b: i32) { return a + b }
const op: typeof add = (a: i32, b: i32) => a * b
print(op(3, 4)) // prints 12
```

**A generic function has no single type**, so `typeof` of one is refused. A function or lambda with an
unannotated parameter is generic too ([T9.5](#t9-5)). `typeof` is also refused for:
- a variable or a field that holds a generic function ([T9.3](#t9-3));
- a variable or a field that holds a record, list or map with a generic function anywhere inside it. What a
  function there returns does not count.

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

If the same variable, field, list or map also holds a function that is not generic, the generic one does not
stop `typeof`, which gives the type in [T9.14a](#t9-14a):

```vl
function id<T>(x: T): T { return x }
const fs = [id, (a: i32) => a]
const gs: typeof fs = fs
print(gs[0](3)) // prints 3
```

Add all its type arguments to choose one type ([T9.1](#t9-1)). They are refused after anything
that is not a generic function.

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

**A parameter, inside its own function**, gives the parameter's type in that call. This works for a
parameter annotated with a type parameter and for one with no annotation.

```vl
function first(a) {
  let b: typeof a = a
  return b
}
print(first(3)) // prints 3
print(first("s")) // prints s
```

> Why: An annotation names one type, and a generic function has a type for each set of type
> arguments.

> Status: partial: `typeof` of a parameter with no annotation is refused in the function's own signature.
> `typeof` of a record, list or map that holds a function, and whose own type is not written, is refused as "not
> built yet" as the type of a parameter or a result. Elsewhere, a place with such a type also takes a function
> of another type, and only a later use of it is refused.

### <a id="t11-4"></a>**T11.4** `typeof` does not affect the type it copies

Assigning to a variable typed `typeof x` has no effect on the type of `x`, although an ordinary use
of `x` can decide it ([statements.md §S2.2](statements.md#s2-2), [T2.5](types.md#t2-5)). Below,
`g(n)` makes `n` an `i64`, and `m` follows.

```vl
let n = 1
let m: typeof n = n
function g(x: i64): i64 { return x }
print(g(n)) // prints 1
const k: i64 = m
print(k) // prints 1
```

**Circular types are refused.** A type cannot depend on itself through `typeof`, whether through
annotations, first values or inferred results, at any depth. When only annotations form the circle, the
error shows the path; otherwise it names the variable.

```vl
const a: typeof b = 1
const b: typeof a = 2 // refused: `typeof a`: the type of `a` depends on itself (a → b → a)
```

`typeof f` inside the body of `f` is worked out as a recursive call to `f` is.

> Why: A variable typed `typeof x` takes `x`'s type, so letting it affect that type would be circular.
> In a circle any type would do, and the program does not say which.

> Status: partial: a circle through a lambda as first value is refused as "not built yet".

### <a id="t11-5"></a>**T11.5** Combining `typeof` with other types

`typeof x` can be used anywhere in a type, including in a type alias. It covers the whole name and
fields, so what follows applies to the result: `typeof xs[]` means `(typeof xs)[]`.

```vl
const xs = [1, 2]
let grid: typeof xs[] = [xs, [3]]
let maybe: typeof xs | null = null
print(grid.length) // prints 2
print(maybe == null) // prints true
```

```vl
const origin = { x: 0, y: 0 }
type Point = typeof origin
const p: Point = { x: 3, y: 4 }
print(p.y) // prints 4
```

- `readonly typeof xs` is the `readonly` form of the type of `xs`
  ([T4.9](records.md#t4-9), [T6.2](records.md#t6-2)).
- `&` and `|` apply last, as in `typeof x | null`.
- `typeof` of an imported variable is the type its own module gives it
  ([modules.md §M7.1](modules.md#m7-1)).

```vl
const ys: i32[] = [1, 2]
function total(v: readonly typeof ys): i32 { return v.length }
print(total(ys)) // prints 2
```

```vl
const r = { a: 1 }
const v: readonly typeof r = r
print(v.a) // prints 1
```
