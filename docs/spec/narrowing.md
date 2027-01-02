# Narrowing

After a test such as `x != null` or `x is T`, VL knows more about `x`. In the code that runs only when
the test held, `x` has a narrower type, and in the code that runs only when it failed, it has the types
that are left. This is called *narrowing*. This chapter says which tests narrow, where the narrower
type holds, and what ends it.

```vl
function f(x: i32 | null): i32 { return if x != null { x } else { 0 } }
print(f(5)) // prints 5
```

The `is` operator itself is described in [types.md §T3.4](types.md#t3-4). The types in `match` arms are
described in [statements.md §S7.4](statements.md#s7-4), and how a `match` narrows its value in
[statements.md §S7.1](statements.md#s7-1).

## <a id="n1"></a>N1. What can be narrowed

### <a id="n1-1"></a>**N1.1** Variables, fields and elements at a fixed index

You can narrow a variable (`x`), a field of a variable (`o.v`, `a.b.c`), or a list element at a
constant index (`xs[0]`). This chapter calls each of these a *place*.

```vl
type O = { v: i32 | null }
function f(o: O): i32 {
  if o.v != null { return o.v + 1 }
  return 0
}
print(f({ v: 4 })) // prints 5
```

A constant index is a literal, a constant expression, or a `const` whose value is known. An element at
any other index does not narrow. To test one and use it, put it in a variable first.

```vl
function f(xs: (i32 | null)[], i: i32): i32 {
  if xs[i] != null { return xs[i] + 1 } // refused: operator '+' is not defined for i32 | null and i32
  return 0
}
```

**Writes to the list.** A write that may change the tested element changes the type that you read, even when
it goes through another variable that holds the same list ([N4.3](#n4-3)). A write to another constant index
does not.

```vl
const xs: (i32 | null)[] = [1, 2]
if xs[0] != null {
  xs[1] = null
  print(xs[0] + 1) // prints 2
}
```

`pop` may remove the tested element, because VL does not track how long a list is:

```vl
const xs: (i32 | null)[] = [1, 2]
if xs[0] != null {
  xs.pop()
  print(xs[0] + 1) // refused: operator '+' is not defined for i32 | null and i32
}
```

**Other indexes** **[planned]**. `xs[i]` will narrow too, when `i` is a `const`, or a `let` that is not
assigned between the test and the read. So will `m[k]` on a map. A write to the
list or map at any index may change it, and [N4.3](#n4-3) says which type it has then. This narrowing ends when
its variable is assigned, and at a call that may write it.

> Why: If a write could change the element and leave it narrowed, a program that checks could read a
> value of the wrong type.

> Status: partial: only a literal index narrows: not a `const` that holds one, a constant expression, or the other indexes above.

### <a id="n1-2"></a>**N1.2** Narrowing changes what you read, not what you can write

A narrowed place still accepts every value of its declared type. Only reads see the narrower type. See
[N4.1](#n4-1) for what a write does.

**Records, lists and maps narrowed by `is`.** When `is` narrows a record, list or map to a type narrower
than its declared type, you can read it at the narrower type, but you cannot hand it on as that type.
You cannot assign, pass, push or return it, or put it in a literal, where the narrower type is
expected.

```vl
type A = { x: i32 }
type B = { x: 1 | 2 }
const keep: B[] = []
function stash(a: A) {
  if a is B { keep.push(a) }
} // refused: 'a' is narrowed by `is` only for reading its fields; it is still declared A and a later write may widen it, so it cannot be delivered as B
```

Make a copy, and hand on the copy. The error shows the copy to write.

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

The same holds for a list:

```vl
type K = 1 | 2
function f(xs: i32[]): K[] {
  if xs is K[] { return xs } // refused: 'xs' is narrowed by `is` only for reading its elements
  return []
}
```

This does not depend on how the two types are stored ([records.md §T4.5a](records.md#t4-5a)). A new
variable with no annotation, such as `const b = a`, gets the declared type.

> Why: A record, list or map is shared, not copied. Code that knows it by its declared type may later
> write a value that the narrower type does not allow. A correct program without such a write is refused
> too, and needs the copy.

## <a id="n2"></a>N2. Tests that narrow

### <a id="n2-1"></a>**N2.1** Testing for `null`

Where `x != null` holds, `x` has its type without `null`. Where it fails, `x` is `null`. `x == null`
is the same test the other way round.

```vl
function len(s: string | null): i32 {
  if s == null { return 0 }
  return s.length
}
print(len("abc")) // prints 3
```

### <a id="n2-2"></a>**N2.2** Testing a type with `is`

Where `x is T` holds, `x` has the members of its type that fit `T`. Where it fails, `x` has the members
that are left. `x !is T` is the same test the other way round.

```vl
function f(x: i32 | string): i32 {
  return if x is i32 { x + 1 } else { x.length }
}
print(f("abc")) // prints 3
```

`x is T` is true exactly when the value fits `T`, not when its declared type is `T`. [N2.2a](#n2-2a)
covers records, and [N2.2b](#n2-2b) lists and maps.

**Types that only a name keeps apart.** A value does not hold the name of its `new` type ([functions.md
§T10.2](functions.md#t10-2)). So `x is T` is refused if only such a name keeps a member of `x`'s type, or a
part of one, from fitting `T`. Test for the type that `x` declares, and convert the value after that. If a
value could belong to two members of a union but for such a name, as with `{ v: UserId | string }` and
`{ v: i32 | boolean }`, give each a field that tells them apart, such as `kind`.

```vl
type UserId = new i32
function f(x: UserId | string): i32 {
  return if x is i32 { x } else { 0 } // refused: `is i32` can't be decided
}
```

```vl
type UserId = new i32
function f(x: UserId | string): i32 {
  return if x is UserId { x as i32 } else { 0 }
}
print(f(7)) // prints 7
```

The same goes for a pattern of a `match`. A `new` type over several types, such as `new (i32 | string)`, can be
tested for one of them by that member's own type, because the value itself shows which one it is. You can always
test for a literal or a union of literals ([N2.3](#n2-3)), for the same reason. A function keeps the types that it
is written with, so they answer the test: a `() => UserId` is no `() => i32`.

**The types alone answer** in two cases, and nothing is asked when the program runs:
- `x` has one type, and there is no `new` type inside a list, map, set, record or function type in `x` or
  `T`, nor inside a `new` type over several types. `x`, `T` and the members of `T` can themselves be `new`
  types: for an `x: UserId`, `x is i32` is `false`, and for an `x: i32`, so is `x is UserId | string`.
- `T` is a `new` type made of exactly the type of `x`. The answer is then `false`.

This is mainly for generic functions, where `x is T` may have any two types:

```vl
type UserId = new i32
function isOne<T>(x): boolean { return x is T }
print(isOne<UserId>(7 as UserId)) // prints true
print(isOne<UserId>(7)) // prints false
```

With a `new` type inside a list, map, set or record, the first case does not apply. The test is then refused if only
the name keeps the two types apart:

```vl
type UserId = new i32
function isIt<T>(x): boolean { return x is T }
const ids: UserId[] = [7]
print(isIt<i32[]>(ids)) // refused: `is i32[]` can't be decided
```

### <a id="n2-2a"></a>**N2.2a** `is` with a record type

A record fits a record type when it has all of the type's fields and the value in each one fits that
field's type. Extra fields do not matter ([types.md §T3.4](types.md#t3-4)). Below, `a` was declared
as an `A`, and it is also a `B`.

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

**Which types you can test for.** One record type in `x`'s declared type, or in its narrowed type,
must have every field of the tested type. The tested type can be narrower than that record type, and
does not have to be a member of the union:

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

If no such record type has all the fields, the test is refused:

```vl
type A = { v: i32 }
type C = { v: i32, s: string }
function f(a: A): boolean {
  return a is C // refused: `is C` over A: C is within no arm of A
}
```

Casts ([expressions.md §E8.6](expressions.md#e8-6)) and `match` patterns follow the same rule. For a
type parameter or an unannotated parameter, it is applied at each call, and the error names the
call.

> Why: Records with the same fields are one type in VL, so `is` cannot ask which type a record was
> declared with. If no possible type declares a field, VL knows of no value that has it, so the test would
> promise a field that `x`'s type does not.

> Status: partial: in a function that has a type parameter or an unannotated parameter, a test that this
> rule refuses is false instead where no type is written for the variable. A field that the type of `x` does not
> show is not refused where only the name of a `new` type decides it: for `x: { b: i32 } | { v: UserId, c: string }` and a
> record with a `b` and a `v` that is an `i32`, `x is { v: UserId }` is false. A cast to a type that shares a
> member's field names but no value with it is refused as not a member.

### <a id="n2-2b"></a>**N2.2b** `is` with a list or map type

`xs is K[]` is true when every element fits `K`, including the elements of lists inside it. How the list
stores its elements does not matter.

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

A list of small integers is the exception, as in [T6.2](records.md#t6-2): a `u8[]` is never an `i32[]`, and an
`i32[]` is never a `u8[]`, whatever they hold. A map or a set follows the rule above.

```vl
const n: i32[] = [1]
print(n is u8[]) // refused: can never match a value of type i32[]
```

**An empty list** has no elements to look at, so the element type that it was made with decides, not the
type of the variable. It fits `K[]` in either of these cases:
- Some value could belong to both that type and `K`. So an empty `i32[]` is a `K[]` above, and an
  empty `string[]` is not.
- No use and no earlier test has decided its element type. This test then does ([records.md
  §T6.1a](records.md#t6-1a)).

**A map** typed `Map<K, V1>` fits `Map<K, V2>`, where `V2` is narrower than `V1`, when every value in it
is a `V2`. An empty map fits. How the map stores its values does not matter, and this also holds for a
union of map types.

```vl
const w: Map<string, string | null> = Map()
w["a"] = "x"
print(w is Map<string, string>) // prints true
```

**How long it lasts.** Where the test holds, elements and values have the narrower type until something
may store a value that does not fit:
- a write to the list or map, or to another one that may be the same, such as a second parameter;
- a call that may write it ([N5.1](#n5-1)).

A write of a value that fits does not end it.

```vl
type K = 1 | 2
function f(xs: i32[]): i32 {
  if xs is K[] {
    xs.push(5)
    const j: K = xs[0] // refused: `j`: expected K (1 | 2), got i32
    return j
  }
  return 0
}
```

Reading a map by key still gives `V2 | null`, since the key may be missing.

> Why: A list or map fits a type when its contents do, as a record does. An empty list has only its
> element type to go by. If VL cannot tell whether a write reaches the list or map, the narrowing ends.

> Status: partial: a test for `i32[]` of an `i32[] | readonly f64[]` is refused.

### <a id="n2-3"></a>**N2.3** Testing for a literal

Where `x is "a"` holds, `x` is `"a"`. Where it fails, `"a"` is no longer one of its types. This
works for a literal or a union of literals. `x == "a"` with a single literal, or a constant that
holds one ([types.md §T2.4](types.md#t2-4)), narrows in the same way, and `x != "a"` is the same test
the other way round.

```vl
type K = "a" | "b" | "c"
function f(k: K): string {
  if k is "a" { return "A" }
  const j: "b" | "c" = k
  return j
}
print(f("c")) // prints c
```

- `x` can have any type that the literal can be compared with. Where it fails, a type that also holds
  other values, such as `i32` or `string`, stays.
- A float such as `2.5` is not a type ([types.md §T3.3](types.md#t3-3)), so you can test for it only with
  `==`. Where `x == 2.5` holds, `x` has the float type that was compared: `f64`, or `f32` if its type has
  no `f64`. Where `x == true` holds, `x` is a `boolean`. Where either fails, `x` keeps its type.
- The literal can be on either side: `2 == x` is the same test.
- `==` and `!=` narrow everywhere `is` does: in both branches, after a branch that exits
  ([N3.2](#n3-2)), and with `&&`, `||` and `!` ([N2.5](#n2-5)).
- A later comparison or `match` arm for a literal that is already ruled out gets the `dead-test` warning
  ([expressions.md §E3.1a](expressions.md#e3-1a)).
- For numbers, [types.md §T3.3](types.md#t3-3) says what `x is L` tests and what it narrows `x` to.

Any type that can hold the literal can be narrowed, such as an `i32 | string`:

```vl
function f(x: i32 | string): i32 {
  if x is 2 { return x + 1 }
  return 0
}
print(f(2)) // prints 3
```

**What you make from `x` is not limited to the literal.** This is about a new variable, a list, a record
or a type argument that gets its type from `x`. If `x` was an `i32` before the test, so is `acc` here,
though `n` itself is `0`. From an `i32 | string` that was compared with `2` you get an `i32` too:

```vl
function f(n: i32): i32 {
  if n == 0 {
    let acc = n
    acc += 3
    return acc
  }
  return n
}
print(f(0)) // prints 3
```

It is different if `x`'s type already named the literal, as `"a" | "b"` names `"a"`. Then a list `[x]` is
an `"a"[]`:

```vl
type K = "a" | "b"
function f(k: K) {
  if k == "a" {
    const xs = [k]
    xs.push("b") // refused: push: expected "a", got "b"
  }
}
```

> Why: `x is L` and `x == L` read the same, so it would be a trap if only one of them narrowed.

> Status: partial: a test for a float, such as `x == 2.5`, does not narrow a type that also holds something else,
> such as `f64 | null`. After a failed test for a literal that goes to a `new` type of several types, such as `v == 5` for a `v: string | B` with `type B = new (i32 | f64)`, `v is B` is false. For a `v: f64 | 4294967295` that holds the `f64` 4294967295.0, `v == 4294967295` is false, and true if it is asked again in the `else`.

### <a id="n2-4"></a>**N2.4** Testing a field that tells records apart

When the records in a union have a field with a literal type, such as `kind`, comparing that field
with a literal narrows the whole record.

```vl
type M = { kind: "m", x: i32 }
type Q = { kind: "q" }
function f(c: M | Q): i32 {
  if c.kind == "m" { return c.x }
  return 0
}
print(f({ kind: "m", x: 6 })) // prints 6
```

Where `c.kind == "m"` holds, `c` has the members whose `kind` can be `"m"`. Where it fails, `c` has the
members whose `kind` can be something else. Records written without a type can be told apart so too
([records.md §T4.10](records.md#t4-10)).

### <a id="n2-5"></a>**N2.5** Combining tests with `!`, `&&` and `||`

- `!a` narrows like `a` the other way round.
- `a && b`: `b` can rely on `a` having held. Where the whole test holds, both held.

```vl
type P = { y: i32 | null }
function f(x: P | null): i32 {
  if x != null && x.y != null && x.y > 0 { return x.y }
  return 0
}
print(f({ y: 4 })) // prints 4
```

- `a || b`: `b` can rely on `a` having failed. Where the whole test fails, both failed.

```vl
function f(a: i32 | null, b: i32 | null): i32 {
  if a == null || b == null { return 0 }
  return a + b
}
print(f(2, 3)) // prints 5
```

### <a id="n2-6"></a>**N2.6** Testing through `?.`

`x?.y is T` narrows two places where it holds: `x` is not `null`, and `x.y` is a `T`.

```vl
type I = { y: i32 | string }
function f(x: I | null): i32 {
  if x?.y is i32 { return x.y + 1 }
  return 0
}
print(f({ y: 4 })) // prints 5
```

Where `x?.y != null` holds, `x` is not `null` and neither is `x.y`.

```vl
type I = { y: i32 | null }
function f(x: I | null): i32 {
  if x?.y != null { return x.y + 1 }
  return 0
}
print(f({ y: 4 })) // prints 5
```

### <a id="n2-7"></a>**N2.7** `is` with a type parameter

Inside a generic function, `y is T` tests against the type that `T` has in that call.

```vl
function pick<T>(x: T, y: T | null): T {
  if y is T { return y }
  return x
}
print(pick(1, null)) // prints 1
print(pick(1, 5)) // prints 5
```

If `T` is a `new` type there, a `y` of another type does not fit
([functions.md §T9.11](functions.md#t9-11), [T10.2](functions.md#t10-2)). If only the name keeps it from
fitting, [N2.2](#n2-2) says when the call is refused instead.

## <a id="n3"></a>N3. Where narrowing holds

### <a id="n3-1"></a>**N3.1** In the branches of an `if`

What a test showed holds in the branch that runs when the test held, and the opposite holds in the
`else`. The test of an `else if` can rely on every test before it having failed. The same is true when
the `if` is used as a value.

### <a id="n3-2"></a>**N3.2** After a branch that exits

If a branch always leaves, the code after the `if` can rely on the other branch having been taken. The
narrowing holds to the end of the block around the `if`, and several such tests add up.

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

A branch leaves with `return`, `break`, `continue`, or a call that never returns
([statements.md §S8.2](statements.md#s8-2)).

```vl
const xs: (i32 | null)[] = [1, null, 3]
let t = 0
for x in xs {
  if x == null { continue }
  t += x
}
print(t) // prints 4
```

**Every construct with several paths works this way.** The paths that leave are ignored, and the
place has the types that the other paths give it ([N4.2](#n4-2)). Each path starts from what its
test or its `match` pattern showed. This includes a `match`:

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

If an arm only sometimes leaves, its other path goes on, and the types from that path stay:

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

It also includes `||` and `??`:

```vl
import { panic } from "std:panic"

function k(x: i32 | null, y: string | null): i32 {
  x != null || panic("no")
  y ?? panic("no")
  return x + y.length
}
print(k(1, "ab")) // prints 3
```

The tests can rule out every type, so that nothing reaches the last line:

```vl
function f(x: string | i32): i32 {
  if x is string { return 1 }
  if x is i32 { return 2 }
  return x.length
}
print(f(2)) // prints 2
```

> Why: A `match` is a chain of `if`s over its arms, so it narrows as the chain would.

### <a id="n3-3"></a>**N3.3** In a `while` loop

What the condition showed holds in the body. It is tested again before each round.

```vl
let y: i64 | boolean = 3
while y is i64 {
  print(y + 1)
  y = true
}
print(y)
// prints 4, true
```

### <a id="n3-4"></a>**N3.4** An `if` chain that covers every type

When the tests of an `if` and `else if` chain cover every type a place can have, no path skips the
chain. A function can end with such a chain and needs no `else` or final value.

```vl
type A = { kind: "a", n: i32 }
type B = { kind: "b" }
function f(u: A | B): i32 { return if u is A { u.n } else if u is B { 0 } }
print(f({ kind: "a", n: 3 })) // prints 3
```

**Prefer this to a final `else`.** If you later add a type to the union, a chain that names every
type stops compiling when its value has a declared type, or when it is a statement at the end of a
function. An `else` would silently take the new type. Anywhere else, if the type of the chain's
value is inferred, as in `const r = if …`, there is no error, and that type silently gains `| null`.

No warning is given for writing the last test, and it costs nothing when the program runs
(**[planned]**).

> Status: planned.

### <a id="n3-5"></a>**N3.5** Lists known not to be empty

`k.pop()` normally gives `T | null`, because the list may be empty. When VL knows that the list is not
empty, the first `k.pop()` gives a `T`. Here `k` is any place that holds a list ([N1.1](#n1-1)).

```vl
function f(k: i32[]): i32 {
  if k.length > 0 { return k.pop() + 1 }
  return 0
}
print(f([4])) // prints 5
```

**What shows that a list is not empty:**
- A test of `k.length` against a whole number, or a constant that holds one, where an empty list would give
  the other answer. `k.length > 0` shows it where the test holds. `k.length == 0`, `k.length < 2` and
  `k.length != 1` show it where the test fails. `k.length >= 0` shows nothing, since an empty list passes it
  too. It works like every other test ([N2.5](#n2-5), [N3](#n3)).

```vl
function last(k: i32[]): i32 {
  if k.length == 0 { return 0 }
  return k.pop() + 1
}
print(last([4])) // prints 5
```

- The statement `k.push(…)`. At least one argument must not be a spread, since a spread list may be empty.

```vl
function g(k: i32[], v: i32): i32 {
  k.push(v)
  return k.pop() + 1
}
print(g([], 4)) // prints 5
```

**What ends it:**
- the first `pop`, since it may empty the list. VL does not count, so two pushes still allow only one;
- a write to `k`, or a call that may change `k`.

What a loop body ends this way does not hold in the loop, even if it was known before it ([N5.2](#n5-2)).

Where paths meet, this is known only if every path shows it ([N4.2](#n4-2)). So a `push` in
an `if` without an `else`, or in a loop body, shows nothing after it:

```vl
function h(k: i32[], v: i32): i32 {
  if v > 0 { k.push(v) }
  return k.pop() + 1 // refused: operator '+' is not defined for i32 | null and i32
}
```

This applies only to the built-in `push`, `add` and `pop`. A function of your own with a `self`
parameter and one of those names has its own result type ([expressions.md
§E11.6](expressions.md#e11-6)).

A set is known not to be empty in the same way, after the same tests or after `k.add(…)`
([records.md §T7.2](records.md#t7-2)). This changes no type today, since no operation on a set gives
`T | null`. Any that is added will follow this rule.

> Why: Without this rule you would have to handle a `null` that can never happen.

> Status: partial: a call may end it although it cannot change `k`, and so may an earlier arm of a `match` that gives a
> value. A constant that is made with `as`, or that is a float by its written type, shows nothing.

## <a id="n4"></a>N4. Assigning to a narrowed place

### <a id="n4-1"></a>**N4.1** An assignment narrows to the new value

You can assign any value of the declared type to a narrowed place. Later reads then see the type of the
value you assigned.

```vl
let x: i64 | boolean = 3
if x is i64 {
  print(x + 1)
  x = true
  print(x)
}
// prints 4, true
```

A value that the declared type does not allow is refused, and the error names the declared type:

```vl
let x: i64 | boolean = 3
if x is i64 {
  x = "s" // refused: `x`: expected i64 | boolean, got "s"
}
```

**Calls are different.** When the place holds a function and no function type is written, a call through
it is typed by every function assigned to it, not by the latest one
([functions.md §T9.14](functions.md#t9-14)).

> Why: An annotation limits what you may assign. It does not hide what VL knows about the value you
> just assigned.

### <a id="n4-2"></a>**N4.2** After several possible paths

After an `if`, a place may have been changed on one path and not on another. It then has all the types
that the paths leave it with.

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
    return x // refused: return: expected boolean
  }
  return false
}
```

**A path that always leaves** adds no types ([N3.2](#n3-2)).

**A path that skips the code** adds the types that the place had before, together with what the test
showed on that path. In the first example, `t` is a `string` on the path that skips the `if`. In the
second, `x` is still an `i64` if `c` is false.

**These have several paths**, as a statement or inside an expression:
- an `if`, including the path that skips it when it has no `else`;
- a `match`, with one path for each arm;
- the right side of `&&`, `||` and `??`, and the rest of a `?.` chain, which may not run;
- a labelled block that a `break` may leave early;
- a loop body, which may not run at all.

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

If the narrowing has ended on any path ([N5](#n5)), it is ended after the construct too.

**Numbers stay as they are.** If one path leaves an `i32` and another an `f64`, the place is an
`i32 | f64`. The value is not converted, unlike where the values of two branches meet
([types.md §T3.6](types.md#t3-6)).

> Why: One rule for every construct means that a write in a `match` arm or after `&&` is never treated as
> if it always ran, or never did.

### <a id="n4-3"></a>**N4.3** A write that may reach the place another way

A write through another variable, or at an index that VL does not know, may or may not change the place. The
place then has two types: the one it had, and the type of the value written.

```vl
type H = { v: i32 | string | null }
function f(a: H, b: H): i32 {
  if a.v is i32 {
    b.v = 7
    return a.v + 1
  }
  return 0
}
const h: H = { v: 1 }
print(f(h, h)) // prints 8
```

`a` and `b` may be the same record, so after `b.v = "s"` in place of `b.v = 7`, `a.v` is an `i32 | string`. It
still cannot be `null`:

```vl
type H = { v: i32 | string | null }
function f(a: H, b: H): i32 {
  if a.v is i32 {
    b.v = "s"
    return a.v + 1 // refused: operator '+' is not defined for
  }
  return 0
}
```

This is for a write to the tested field or element itself. The place has its declared type after:
- a write that replaces the record, list or map that holds it, such as `b.i = z` after a test of `a.i.v`;
- a write in a loop that may undo a test made before the loop ([N5.2](#n5-2)), inside the loop and after it;
- a write of a value that does not fit, when `is` narrowed the whole record, list, map or set
  ([N2.2a](#n2-2a), [N2.2b](#n2-2b));
- a `pop`, or another call that may remove the element or write the place ([N5.1](#n5-1)).

> Why: VL does not track which variables hold the same record. Keeping only the tested type could read a
> value of the wrong type, and going back to the declared type would forget what both values rule out.

> Status: partial: a write of a value that fits may end what `is` showed of a whole record or list.

## <a id="n5"></a>N5. What ends narrowing

### <a id="n5-1"></a>**N5.1** Calls that may change the place

A call ends the narrowing of a place when the call may run a function that writes the place. So does an
`await`, if other code may write it ([expressions.md §E18.3](expressions.md#e18-3)).

```vl
let v: f64 | boolean = 1.5
const k = () => {
  return v = true
}
if v is f64 {
  k()
  print(v * 2.0) // refused: operator '*' is not defined for f64 | boolean and f64 — `v` is no longer known to be `f64` here
}
```

Test again after the call:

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

**Which functions write a place:**
- a closure that assigns the place;
- for a variable of the module or a field, any function that writes it;
- a function that calls one of these.

```vl
type O = { v: i32 | null }
function clr(o: O) { o.v = null }
function f(o: O): i32 {
  if o.v != null {
    clr(o)
    return o.v + 1 // refused: operator '+' is not defined for i32 | null and i32 — `o.v` may be `null` again here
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
    return v + 1 // refused: operator '+' is not defined for i32 | null and i32 — `v` may be `null` again here
  }
  return 0
}
```

A call that cannot run such a function keeps the narrowing. So `xs.map((x) => x + 1)` keeps it.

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

If a call ends the narrowing, reading the place later in the same statement is refused. In later
statements the place has its declared type, until you test it again or assign to it ([N4.1](#n4-1)).

> Why: If the place kept its narrower type after such a call, a program that checks could read a value of
> the wrong type.

### <a id="n5-1a"></a>**N5.1a** Calls to a function from outside the module

A module can be handed a function that another module wrote: as an argument, inside a list or record
that both use, or as a method of a type it does not know. Calling one ends what a test showed about
anything that other modules could change. For calls of the module's own functions, see [N5.1](#n5-1).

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

**Other modules could change:**
- a `let` of the module that is exported;
- a `let` of the module, if other modules can call a function that writes it, either itself or through
  another function that it calls;
- a parameter or a local `let` that a closure writes, once that closure has been handed on;
- what a record, list or map holds, unless no other module can reach it. Another module can reach one
  that it passed in, for example. So a call ends what a field test such as `o.v != null`, an `is` test or
  a test of its length showed.

**What keeps holding:**
- a test of a parameter, a `const` or a local `let` itself, such as `p != null`, but not an `is` or length
  test of a record, list or map;
- `c.kind == "m"`, if that record's `kind` can hold nothing else.

**Calling it through another function.** It is the same if the module calls its own function, and that
one calls the function handed in. A function that the module imports by name is different: its own module
says what it changes and whether it runs functions it was handed.

> Why: A module checks the same whoever imports it, and an error is in the module that has to change
> ([modules.md §M7.1](modules.md#m7-1)).

> Status: partial: what the function handed in does in the program decides whether a test still holds, if a
> function of the module calls it, or for an `is` test of a record. A `let` that only a function no other module
> can call writes loses its test too.

### <a id="n5-2"></a>**N5.2** Writes inside a loop

If a write in a loop may undo what a test before the loop showed, the test does not hold inside the
loop. A read near the start of the body runs again after the write, so it is refused.

```vl
function f(x: i32 | null): i32 {
  let v = x
  if v != null {
    let t = 0
    for i in 0 until 2 {
      t += v // refused: operator '+' is not defined for i32 and i32 | null — `v` may be `null` again here
      v = null
    }
    return t
  }
  return 0
}
```

A test inside the loop narrows in each round.

### <a id="n5-3"></a>**N5.3** Inside a closure

A function inside another one, or in a block, can use what a test showed about the variables around it.
The test must hold at every call of the function. A function at the top level of a module cannot use such a test.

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

If the test may no longer hold at one of the calls, the function is refused:

```vl
type O = { v: i32 | null }
function f(o: O): i32 {
  if o.v != null {
    const g = () => o.v + 1 // refused: operator '+' is not defined for null and i32
    o.v = null
    return g()
  }
  return 0
}
```

The function can also be written above the test, as long as each call comes after it:

```vl
type O = { v: i32 | null }
function f(o: O): i32 {
  const g = () => o.v + 1
  if o.v == null { return 0 }
  return g()
}
print(f({ v: 1 })) // prints 2
```

If the function gets out, because it is returned, stored, also under a second name, or passed to another
function, its calls are not all known. The same goes for a function that is never called. It can then not rely
on what was known about:
- a field, an element or a map value;
- a variable that is assigned anywhere;
- a record, list or map narrowed by `is` ([N1.2](#n1-2)), however the two types are stored.

```vl
type O = { v: i32 | null }
function f(o: O): () => i32 {
  if o.v != null {
    return (): i32 => o.v + 1 // refused: operator '+' is not defined for i32 | null and i32 — `o.v` may be `null` again when this function runs
  }
  return (): i32 => 0
}
```

A record narrowed by `is`, in a function that stays and in one that gets out:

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
    return (): string => u.n // refused: expected string, got string | i32
  }
  return (): string => "no"
}
```

> Why: A function that gets out may run after others have written the field. `u is B` says something about
> what `u`'s fields hold, so it is lost just as a test of `u.n` is.
