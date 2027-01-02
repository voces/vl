# VL

VL is a fully typed language that reads like a scripting language: you rarely write a type,
because the compiler infers structural types from how values are used. Programs compile to lean
WebAssembly (WasmGC), and the compiler is written in VL itself.

## A taste of VL

Types are inferred. A function with no annotations works for every argument type its body accepts.

```vl
function area(w, h) { return w * h }

const sizes = [3, 4, 5]
let total = 0
for s in sizes { total += area(s, s) }
print(total) // prints 50
print(area(1.5, 2.0)) // prints 3
```

Unions hold one of several types, and `is` narrows them. String interpolation is `"\{x}"`.

```vl
type Shape = { kind: "circle", r: f64 } | { kind: "rect", w: f64, h: f64 }

function area(s: Shape): f64 {
  if s.kind == "circle" { return 3.0 * s.r * s.r }
  return s.w * s.h
}

function describe(v: i32 | string | null): string {
  if v is null { return "nothing" }
  if v is i32 { return "the number \{v + 1}" }
  return "the text \{v}"
}

print(area({ kind: "rect", w: 2.0, h: 3.0 })) // prints 6
print(describe(41)) // prints the number 42
print(describe(null)) // prints nothing
```

Records are structural: any value with the right fields fits. A function whose first parameter is
`self` can be called as a method. `new` makes a distinct type with no run-time cost.

```vl
import { sqrt } from "std:math"

type Point = { x: f64, y: f64 }

function len(self: { x: f64, y: f64 }): f64 {
  return sqrt(self.x * self.x + self.y * self.y)
}

const p: Point = { x: 3.0, y: 4.0 }
const q = { x: 6.0, y: 8.0, label: "far" }
print(p.len()) // prints 5
print(q.len()) // prints 10

type UserId = new i32
function lookup(id: UserId): string { return "user \{id as i32}" }
const u: UserId = 7
print(lookup(u)) // prints user 7
```

Lists and maps work with lambdas. A method call on a list, a string or a number finds the function
in the standard library with no import.

```vl
const words = ["apple", "fig", "banana", "kiwi", "avocado"]
const long = words.filter((w) => w.length > 3).map((w) => w.toUpperAscii())
print(long.join(", ")) // prints APPLE, BANANA, KIWI, AVOCADO

const byLetter = Map<string, i32>()
for w in words {
  const first = w.slice(0, 1)
  byLetter[first] = (byLetter[first] ?? 0) + 1
}
print(byLetter["a"]) // prints 2
```

Errors are values: return a union and let the caller narrow it. `as?` gives `null` when a
conversion fails, and `as!` traps.

```vl
import { parseF64 } from "std:fmt"

type ParseError = { error: string }

function count(text: string): i32 | ParseError {
  const d = text.parseF64()
  if d is null { return { error: "not a number: \{text}" } }
  const n = d as? i32
  if n is null { return { error: "not a whole number: \{text}" } }
  return n
}

for t in ["12", "twelve", "1.5"] {
  const r = count(t)
  if r is ParseError { print(r.error) } else { print(r * 2) }
}
// prints 24
// prints not a number: twelve
// prints not a whole number: 1.5
print(2.0 as! i32) // prints 2
```

## Quick start

`vl` is one file with the compiler and the standard library inside. Download the one for your
machine from the [`vl-latest` release](https://github.com/voces/vl/releases/tag/vl-latest); on
Linux:

```sh
curl -fsSL -o vl https://github.com/voces/vl/releases/download/vl-latest/vl-x86_64-unknown-linux-gnu
chmod +x vl

echo 'print("hello, \{6 * 7}")' > hello.vl
./vl run hello.vl
```

On an ARM machine take `vl-aarch64-unknown-linux-gnu`. Each Linux file has a second one with `-rust` at the end of its name, which
runs programs in a WebAssembly engine; `vl run --profile=lines` needs that one.

To build it from source you need Rust 1.98 or newer:

```sh
cargo build --release --manifest-path scripts/vl-host/Cargo.toml
scripts/fetch-seed.sh
export PATH="$PWD/scripts/vl-host/target/release:$PATH"
```

The first command builds the `vl` tool, and the second fetches the compiler it runs. [`docs/building.md`](docs/building.md) has the details.

## The `vl` tool

| Command | What it does |
|---|---|
| `vl run <file.vl>` | Compile and run a program. |
| `vl build <file.vl> -o out.wasm` | Compile to a WebAssembly module. `-O3` optimizes for release. |
| `vl build <file.vl> --target=linux-x64 -o out` | Compile to a native program for Linux on x86-64, or with `--target=linux-arm64` on 64-bit ARM, or `--target=macos-arm64` for Macs with Apple silicon. |
| `vl build <file.vl> --target=browser` | The same module as without it; calls that a web page can't serve are errors. Also `--target=node`. |
| `vl check [path]` | Type-check and lint a file or directory. |
| `vl fmt <path>` | Format source. `-w` writes in place, `--check` fails on drift. |
| `vl test [path]` | Run the `*.test.vl` files under a path. |
| `vl help <command>` | Show one command's options. |

Every flag, exit code, cache and environment variable is in [`docs/cli.md`](docs/cli.md).

## Where next

- [`docs/guide/`](docs/guide) explains the language feature by feature.
- [`docs/spec/`](docs/spec) is the language specification.
- [`ROADMAP.md`](ROADMAP.md) is the plan.
- [`playground/`](playground/README.md) runs VL in the browser.
- [`lsp/`](lsp/README.md) is the VS Code extension and language server.
- [`docs/building.md`](docs/building.md) covers building from source, self-contained binaries and
  the developer setup. Contributor rules are in [`AGENTS.md`](AGENTS.md) and [`docs/`](docs/README.md).

## License

VL is released under the [0BSD license](LICENSE).
