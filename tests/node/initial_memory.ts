// `vl build --initial-memory=<size>` against a JS host's typed-array view — the half of
// `tests/vl_initial_memory_test.ts` only a JS embedder can state. Growing a wasm memory detaches
// every view of its old buffer, so a host that keeps views across calls breaks the first time a
// `Buffer()` grows the memory (sunpa SP-011). Starting the memory large enough means
// `std:buffer` never grows it (D3560; DECISIONS.md §"A memory's size is a build flag").
//
// Run: node --test tests/node/
import { test } from "node:test";
import { assertEq as eq, build, SKIP } from "./support/vl.ts";

// A frame's shape: the host holds a view of memory across a call that allocates.
const ALLOC = `import { Buffer, storeI32 } from "std:buffer"
export function alloc(n: i32): i32 {
  const b = Buffer(n)
  storeI32(b, n - 4, 7)
  return b.base + n - 4
}
export function pages(): i32 { return __memory_size__() }
`;

// The SP-011 frame: a view taken before an allocating call stays attached when the memory
// starts large enough, and detaches (byteLength 0) when the allocation grows it.
test("initial-memory: an allocation under the initial size never grows memory or detaches a view", { skip: SKIP }, async () => {
  const frame = async (flags: string[]) => {
    const wasm = build(ALLOC, flags);
    // The trap/print imports a std:buffer unit names; nothing here calls them.
    const imports = new Proxy({}, { get: () => () => {} });
    const { instance } = await WebAssembly.instantiate(wasm as BufferSource, { imports });
    const ex = instance.exports as {
      alloc: (n: number) => number;
      pages: () => number;
      memory: WebAssembly.Memory;
    };
    const view = new Int32Array(ex.memory.buffer);
    const before = ex.pages();
    const at = ex.alloc(4 << 20);
    return {
      before,
      after: ex.pages(),
      attached: view.byteLength > 0,
      read: new Int32Array(ex.memory.buffer)[at >> 2],
    };
  };
  eq(
    await frame(["--initial-memory=8MiB"]),
    { before: 128, after: 128, attached: true, read: 7 },
    "8 MiB initial",
  );
  // The control: the default one-page memory grows, and the view taken before is detached.
  eq(await frame([]), { before: 1, after: 65, attached: false, read: 7 }, "default memory");
});
