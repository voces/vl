# @voces/vl-runtime

Run programs written in [VL](https://github.com/voces/vl) from JavaScript. VL is a typed language that compiles to
WebAssembly. This package loads the `.wasm` file that `vl build` writes, connects `print` and the functions your program
takes from JavaScript, and converts the values that cross, so you call an exported VL function like any other.

It works in browsers with WebAssembly GC, Node 22 and later, Deno and Bun. It has no dependencies.

```sh
npm install @voces/vl-runtime
```

You also need the `vl` compiler, which is [one file to download](https://github.com/voces/vl#quick-start).

## Example

`cart.vl` exports two functions and takes one from JavaScript:

```vl
type Item = { name: string, price: f64 }

extern function discount(name: string): f64

const items: Item[] = []

export function add(name: string, price: f64) {
  items.push({ name, price: price * (1.0 - discount(name)) })
  print("added \{name}")
}

export function cart(): Item[] { return items }
```

Build it:

```sh
vl build cart.vl -o cart.wasm
```

**In Node**, save this as `main.mjs` and run `node main.mjs`:

```js
import { readFile } from "node:fs/promises";
import { load } from "@voces/vl-runtime";

const vl = await load(await readFile("cart.wasm"), {
  externs: { discount: (name) => (name === "tea" ? 0.5 : 0) },
});

vl.exports.add("tea", 4); // prints: added tea
vl.exports.add("cake", 3); // prints: added cake
for (const item of vl.exports.cart()) console.log(item.name, item.price); // tea 2, then cake 3
```

**In a page**, save this as `index.html`, serve the folder (for example with `npx serve`) and open it:

```html
<!doctype html>
<ul id="cart"></ul>
<script type="importmap">
  { "imports": { "@voces/vl-runtime": "./node_modules/@voces/vl-runtime/loader.js" } }
</script>
<script type="module">
  import { load } from "@voces/vl-runtime";

  const response = await fetch("cart.wasm");
  const vl = await load(await response.arrayBuffer(), {
    externs: { discount: (name) => (name === "tea" ? 0.5 : 0) },
  });

  vl.exports.add("tea", 4);
  vl.exports.add("cake", 3);
  for (const item of vl.exports.cart()) {
    const row = document.createElement("li");
    row.textContent = `${item.name}: ${item.price}`;
    document.querySelector("#cart").append(row);
  }
</script>
```

With a bundler you don't need the import map.

## Options

`load(bytes, options)` takes these, all optional:

| Option | What it does | Default |
| --- | --- | --- |
| `externs` | The functions the program declares with `extern function`, by name | The clock and random numbers that `std:time` and `std:random` use |
| `print` | Receives each line the program prints | `console.log` |
| `trap` | Receives the reason when a run-time check fails, just before the call throws | `console.error` |
| `helpers` | How many threads may help with `parallel`, `parallelInto` and `background` of `std:thread`, and 0 for none, or `{ count, always }` | One less than the computer has cores, at most 4 |
| `makeWorker` | Makes the worker of such a thread, for a page that forbids `blob:` scripts | A worker from a `blob:` address |
| `stdin`, `stderr` | Input and error output of `std:io` | Empty, `console.error` |

## Values

| In VL | In JavaScript | Can JavaScript pass one in? |
| --- | --- | --- |
| `i64`, `u64` | `bigint` | yes |
| Other numbers | `number` | yes |
| `boolean` | `boolean` | yes |
| `string` | `string` | yes |
| `u8[]` | `Uint8Array`, a copy | yes |
| `"on" \| "off"`, `1 \| 2` | That string or number | yes |
| `null` | `null`, never `undefined` | yes |
| Records, other lists | An object that reads the program's own data | Only one that the program gave you |
| Maps, sets, functions, other unions, `new` and `flat type` types | An object without fields | Only one that the program gave you |

An `extern function` can't take or return the last two rows, and the compiler says so. Pass a record or a list as text, with
`toJson` from `std:json`.

A record or a list is not a copy: `vl.exports.cart()[0].price` is the value at that moment. JavaScript can't write to it,
so export a function that makes the change. To keep a copy of a list, use `structuredClone([...list])`.

## Timers, WebSockets and requests

A program can use `after` and `every` from `std:timer`. They run on the page's or Node's own event loop, the first one
after `load` has returned, and Node stays alive while one is left. A program with a timer that repeats for ever should
export a function that cancels it.

`connect` from `std:websocket` opens a WebSocket with the page's or Node's own `WebSocket`, which Node has from version 22.
Its functions are called as those of timers are. A page that came over `https:` can only open `wss:` addresses.

`fetch` from `std:http` asks a server with the page's or Node's own `fetch`, by the rules of the page: another site's server has to
allow the page to read its answer.

`await vl.ended` waits until no timer, WebSocket or request is left. Read `vl.ended` again after a call that makes one.

If a function of a timer, a WebSocket or a request fails, `vl.ended` rejects with the error, and no timer of the program is called again, also none that
an export makes later, and its WebSockets and requests are closed: load the program anew. An error that nobody handles is an unhandled rejection, which ends Node. So
attach to `vl.ended` right after `load`, and after each call of an export that makes timers, as it is a new promise each
time the program gets a timer while it has none:

```js
vl.exports.start();
vl.ended.catch(showError);
```

An export can be called once the program's top level has ended, or from an extern that the top level calls. Earlier, and after a
top level that failed, the call throws a `VlLoadError`.

An error in an export that you call goes to you, and the timers go on. Text that the program writes without a line end
waits for the end of its line, or until no timer is left.

## Threads

`parallel` and `parallelInto` from `std:thread` use several threads in Node and Bun, and in a page that is served with these two
headers:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

There is nothing else to set up. `background` needs no headers: it gives a whole job to a worker, in any page. Without the headers the results of the loops are the same, on one thread. So they are where one thread is
faster: the loader times both, and short loops stay on the page's thread.

- The threads are workers that the loader makes at the first loop that is long enough, or the first `background`, from a `blob:` address. If your page has
  a Content-Security-Policy without `worker-src blob:`, pass `makeWorker: () => new Worker(url, { type: "module" })`, for a
  script of yours that holds `import { runThreadHelper } from "@voces/vl-runtime"` and `runThreadHelper()`.
- A loop may make the program's memory larger, and then a `Uint8Array` that you made over `vl.memory` is empty. Call
  `vl.memory.u8()` again after each call.
- `helpers` is how many threads help the page's own, for loops and as many again for `background`. Without it there is one less than
  the computer has cores, and at most 4. `helpers: 0` has everything run on the page's thread.
- A `background` that no worker can run stops the page while it runs. `vl.ended` waits for the jobs in the background, too.
- For a test that should always use them, pass `helpers: { count: 3, always: true }`. `load` then waits until they are ready, and
  fails with a `VlLoadError` if they can't be had.
- Some functions always run on the page's thread: those that compare objects with `===` or look them up by identity, clone a value with a list, map or set of objects in it, read a
  constant whose making did more than calculate from other constants, or take or give a type that holds itself. In the background, so do
  those whose result may have parts of an input that has one object in two places. In a loop, so do those that
  give a record with another one inside. And so does everything in a program that
  gets a memory or a variable from the page, or that is loaded with `deferStart: false`.

## TypeScript

`vl build` can write the types of your program:

```sh
vl build cart.vl -o cart.wasm --dts cart.d.ts
```

Then, in `main.mts`:

```ts
import { readFile } from "node:fs/promises";
import { load, type Loaded } from "@voces/vl-runtime";
import type { VlApi, VlExterns } from "./cart.js";

const externs: VlExterns = { discount: (name) => (name === "tea" ? 0.5 : 0) };
const vl = (await load(await readFile("cart.wasm"), { externs })) as Loaded & { exports: VlApi };

vl.exports.add("tea", 4);
const first: string = vl.exports.cart()[0].name;
```

## Errors

The loader throws a `VlLoadError` for these:

| Message | What to do |
| --- | --- |
| ``the module needs extern `discount`; pass it in `externs` `` | Add the function to `externs` |
| ``export `add` argument 1: "4" is not a f64`` | Pass a value of the type in the table above |
| ``extern `discount` result: undefined is not a f64`` | Return a value. An extern can't be `async` |
| ``the module imports `std:fs`, which this host does not provide`` | Files, processes, environment variables and arguments need `vl run`. `std:net` and `serve` need `vl build --target=linux-x64` |
| ``the module was built by a newer vl than this loader reads`` | Update this package |

A failed check in the program itself, such as a list index out of range, throws a `WebAssembly.RuntimeError`. The reason
goes to `trap`.

## Versions

Use the newest version of this package: it also loads modules from older compilers. Version 0.1 refuses modules whose exports
return records or lists, or whose externs take strings, among others. Its error is `built by a vl whose vl-abi generation
is 2; this loader reads generation 1`. Update to 0.2.

Programs with timers, WebSockets or `std:thread` need version 0.3. Version 0.2.1 says ``the module imports `std:timer`, which this host does
not provide``, and earlier ones ``the module imports `__timer_next__`, which this loader does not know``. Update the
package: you don't need the native build that 0.2.1 names.

More on calling VL from JavaScript: [the extern guide](https://github.com/voces/vl/blob/master/docs/guide/extern.md).
