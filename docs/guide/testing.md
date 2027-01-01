# Writing tests

Tests live in files named `*.test.vl` and are run by `vl test`. The module
[`std:test`](../../std/test.vl) has what they are written with.

## A first test

`it` gives a test a name and a body, and `describe` groups tests under a name. Take this file,
`stats.test.vl`:

```vl
import { describe, expect, it } from "std:test"

function mean(xs: f64[]): f64 | null {
  if xs.length == 0 { return null }
  let sum = 0.0
  for x in xs { sum += x }
  return sum / xs.length
}

describe("mean", () => {
  it("averages a list", () => {
    expect(mean([1.0, 2.0, 6.0])).toEqual(3.0)
  })
  it("has no answer for an empty list", () => {
    expect(mean([]) == null).toBeTrue()
  })
})
```

`vl test` finds every test file under the current directory and runs it:

```text
./stats.test.vl
  ok   mean > averages a list
  ok   mean > has no answer for an empty list
1 file · 2 passed · 0 failed
```

`vl test stats.test.vl` runs one file, and `vl test -t averages` the tests whose name contains
`averages`. The command exits with 1 when a test fails. `vl test --help` lists the other flags.

Code worth testing mostly has a module of its own. The tests go beside it, `stats.test.vl` next to
`stats.vl`, and import what it exports: `import { mean } from "./stats"`. `vl run` on a test file
runs no test.

## Matchers

`expect(value)` is followed by one of these. A failed one ends its test, and the report says where:

| Matcher | Passes when |
| --- | --- |
| `.toEqual(y)` | the value has the same content as `y`, to any depth ([E3.1](../spec/expressions.md#e3-1)) |
| `.toBeTrue()`, `.toBeFalse()` | the value is that boolean |
| `.toBeCloseTo(y)` | it is `y` to two decimal places; `.toBeCloseTo(y, 5)` asks for five |
| `.toBeNear(y, t)` | it differs from `y` by at most `t` |
| `.not().toEqual(y)` | the matcher after `.not()` would fail |

```vl
import { expect, it } from "std:test"

it("adds", () => {
  expect(0.1 + 0.2).toBeCloseTo(0.3)
  expect([1, 2]).toEqual([1, 2])
  expect("a").not().toEqual("b")
})
```

A failure prints numbers, strings and booleans. A record or a list prints as `<value>`, so compare
the field or the element you care about when you want to see it.

For anything else, `fail(message)` ends the test with your own words. Its type is `never`, so a
test narrows a union with it and reads the value after:

```vl
import { expect, fail, it } from "std:test"

function parse(s: string): i32 | { error: string } {
  return if s == "1" { 1 } else { { error: "not a number: " + s } }
}

it("parses a digit", () => {
  const n = parse("1")
  if !(n is i32) { fail(n.error) }
  expect(n + 1).toEqual(2)
})
```

A test whose code traps, such as a read past the end of a list, fails with the trap's message and
its source lines, and the tests after it still run.

## Setting up

The tests of a file run in order and share its variables. `beforeEach` and `afterEach` run around
every test of the `describe` they stand in, or of the whole file:

```vl
import { beforeEach, describe, expect, it } from "std:test"

let log: string[] = []

describe("log", () => {
  beforeEach(() => { log = [] })
  it("starts empty", () => { expect(log.length).toEqual(0) })
  it("keeps what is pushed", () => {
    log.push("a")
    expect(log).toEqual(["a"])
  })
})
```

Do the work inside `it` and `beforeEach`. A `describe` body only registers tests, so code directly
in it runs once, before any test.

`itSkip` in place of `it` keeps a test in the report without running it.

## Your own checks

A function that wraps a matcher reports the matcher's line unless it hands on where it was called.
Give it a last parameter `caller: CallerLoc = __callsite__` and pass that to the matcher:

```vl
import { CallerLoc, expect, it } from "std:test"

function expectEven(n: i32, caller: CallerLoc = __callsite__) {
  expect(n % 2).toEqual(0, caller)
}

it("doubles", () => {
  expectEven(3 * 2)
  expectEven(4)
})
```
