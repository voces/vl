# `typeof` in a type (`core-typeof`)

[Architecture](../README.md) › [`core`](README.md) › `core-typeof`

**Status:** implemented for what the [walk](walk.md) compiles.

**Invariant.** `typeof x` is the type that the nearest `x` is declared with
([T11.2](../../spec/functions.md#t11-2)), said once by the walk of the function that declares it, and the same wherever in
that function or those inside it the `typeof` is written.

**Class prevented.** A type that depends on where a `typeof` stands: the module's `x` for the one around the function,
one instance for two types of `x`, what a test showed for what was declared, or
which round of the module's walk, or which build, read it first.
Also one type for a place whose functions have none of their own, at any depth.

## Interface

| Asks | Of | Read by |
|---|---|---|
| the type of a variable | `compiler/core/tops.vl:askedOf` | `functions.vl:askedBy`, which hands it on to the functions inside, and `tops.vl:typeOfValue` |
| what a `typeof` in a type gives | `compiler/core/tops.vl:typeofAt` | `annotations.vl:typeofValue` |
| the operands of each `typeof` that a node spells | `compiler/core/typeofs.vl:typeofsAt` | `free_names.vl`, `record.vl:holdNames` |
| whether a type rests on itself ([T11.4](../../spec/functions.md#t11-4)) | `compiler/core/rings.vl:ringOf`, `compiler/core/result_rings.vl:refuseRings` | `tops.vl:typeofAt`, `module.vl` |

## Whose type it is

- A variable of the function being walked: `tops.vl:askedOf` reads it from its binding. For a `const` with no written
  type that begins with a string, a whole number or a boolean it is that literal's type (`tops.vl:literalNamed`). One
  that begins with a `const` whose type is written is no constant (`Value.annotated`).
- `f.name` and `f.index` of a field walk's `f`: the literal type of the turn's name or position (`tops.vl:partType`).
- One around the function: `free_names.vl:typeofNames` finds the names, those of the functions inside included.
  `functions.vl:askedBy` puts their types into `Within.types`, as those of type parameters are, so the walks of the
  head and of the body have them. In a function inside another the binding of such a variable may hold what a test
  showed, so `askedOf` takes the type from there and not from the binding.
- They stand in `Within.args` too, with those of each function that it reaches (`functions.vl:calledLocal`): a
  function whose text alone asks for the type of a variable doesn't take the variable.
- One of a module: the type of its cell. A type declared as one `typeof` is read anew at each name of it
  (`annotations.vl:typeofIn`), since only a walk types values.
- A variable that only the top level reads has no cell, unless a type rests on it: the written type of one that has a cell, or a
  type declared as one `typeof` (`module.vl:holdValues`).
- The types that a declaration of a module is written with are read once for all who name it (`tops.vl:answerOf`), but
  the variable they name may get another type while the module's walk goes in rounds. So each round begins without the
  answers that rest on a variable of the module or on what a function of it gives (`tops.vl:forgetTyped`), and they are
  read anew at the types that the round before found. The last round changes no type, so they fit what it says. A module
  taken from the build before fills its variables before anything reads such a type (`reuse.vl:take`), and where it can't
  be taken, what was read goes again (`module.vl:keptOf`).

It reads no value: `tops.vl:topValue` logs no read for it, so a start may use it before the value is there. `typeof` of a
function whose result is not written asks for its instance (`tops.vl:typeOfFunction`).

A variable or a field that holds a generic function has no one type, also with the function in a record or list inside it
(`tops.vl:genericIn`). Where a place holds several functions, one that isn't generic gives the place its type.

## Rings

- `rings.vl:ringOf` reads off the declarations whether a `typeof` closes a ring, whatever is asked first.
- `tops.vl:typeOfValue` refuses one that the solver shows, where a variable gets no type.
- One through what is put in a list, such as `function add(x: typeof r) { all().push(x) }` where `all` gives `r`, wraps the type of
  `r` once more in each round of the module's walk. `growth.vl:holdsItself` ends those, and `module.vl:refuseRing`
  reports it at a `typeof` of the variable (`Run.copied`). Any other round without an end stops at the limits of
  `settleModule`.
- One through what a function gives, such as `let a = (n: i32) => { return (m: typeof a) => 1 }`, is known once all is
  walked. Each instance keeps what `typeof` gave in it (`Instance.askings`), saved with it, and
  `result_rings.vl:refuseRings` judges the type: whether it has in it the function that the `typeof` is written at, or
  whether the instance gives a value of it while a function in it gives one too. Functions are told apart by the types
  around them, so a function that takes one of its own making is no ring.

## Gaps

- Refused as not built: `typeof` inside another declared type, in a type of a block or in one of another module;
  that of a function inside another; `typeof f` in the body of `f`, where `f` has no written result; that of a
  parameter with no written type in the same signature. A ring of a function inside another is one of these.
- A ring is accepted where it goes through a function that nothing calls, and where a function gives only a part of what
  the `typeof` types, as `let a = () => { let z: typeof b = b` / `return z.l }` with `let b = { l: [a] }`.
- A ring through null is refused as a value that doesn't fit: `let head = null` with
  `function push(x: typeof head) { head = { next: x } }` and `push(null)` says `field next: expected null`, where T11.4 names the
  `typeof`. The place has the type null, and no round makes that grow.
- `names.vl:written` and `redundant.vl` find the operands in an annotation by themselves (`ast.vl:tsTypeofOps`).

## How it is checked

`tests/vl/core/linked/functions.vl` runs a `typeof` in each place that spells a type, at several types of one variable and
behind tests. `refusals.vl` there has the rings, and the programs that look like one. `reuse.vl` there has a ring in a
module that another build walked.
