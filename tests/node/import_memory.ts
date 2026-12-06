// `vl build --import-memory` and the `std:buffer` heap window against a host-owned memory — the
// half of `tests/vl_import_memory_test.ts` only a JS embedder can state. Each module here imports
// `env.memory` from the host, which creates it, reads it, and links units to it.
//
// The window (`--heap-base=` / `--heap-limit=`) is the other half: every unit that allocates
// `Buf`s starts its bump pointer at the SAME address by default, so two allocating units merged
// over one memory overwrite each other. This pins that hazard and the fix.
// docs/internals/cli-design.md carries the rationale. The merge tests need binaryen's
// `wasm-merge` (`node_modules/.bin`) and skip without it.
//
// Run: node --test tests/node/
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { sections } from "../support/wasmMemory.ts";
import { assertEq as eq, binaryen, build, mustExec, SKIP, withDir } from "./support/vl.ts";

const WASM_MERGE = binaryen("wasm-merge");
const sectionIds = (bytes: Uint8Array): number[] => sections(bytes).map((s) => s.id);
const SKIP_MERGE = SKIP || (WASM_MERGE ? false : "no wasm-merge: run `npm ci`");

const noop = () => {};
/** The imports a VL module may ask for, over the memory the host owns. */
const hostImports = (memory: WebAssembly.Memory) => ({
  env: { memory },
  host: { memory }, // the provider recipe's one import, after linking
  imports: {
    __print_i32__: noop,
    __print_bool__: noop,
    __print_char__: noop,
    __print_str_flush__: noop,
    __print_i64__: noop,
    __print_f64__: noop,
    __print_f32__: noop,
    __print_err_flush__: noop,
  },
});

type Fns = Record<string, (...a: number[]) => number>;
const instantiate = async (bytes: Uint8Array, memory: WebAssembly.Memory) => {
  const { instance } = await WebAssembly.instantiate(
    bytes as BufferSource,
    hostImports(memory),
  );
  return instance.exports as unknown as Fns & WebAssembly.Exports;
};

// A transliterated unit: pure code over guest addresses, no strings, no allocator.
const CODE_ONLY = `export function add32(p: i32, q: i32, dst: i32) {
  __store_i32__(dst, __load_i32__(p) + __load_i32__(q))
}
`;
const WRITER = `import { Buffer, storeI32 } from "std:buffer"
export function put(v: i32): i32 {
  const b = Buffer(16)
  b.storeI32(0, v)
  return b.base
}
`;
const READER = `import { Buf, Buffer, loadI32, storeI32 } from "std:buffer"
export function peek(addr: i32): i32 {
  const b: Buf = { base: addr, length: 16 }
  return b.loadI32(0)
}
export function own(v: i32): i32 {
  const b = Buffer(16)
  b.storeI32(0, v)
  return b.base
}
`;

test("import-memory: guest stores land in the memory the host created", { skip: SKIP }, async () => {
  const memory = new WebAssembly.Memory({ initial: 1 });
  const ex = await instantiate(build(WRITER, ["--import-memory"]), memory);
  const at = ex.put(0x5eed);
  eq(new DataView(memory.buffer).getInt32(at, true), 0x5eed, "host reads the guest's store");
});

test("heap window: the default base is still 1024", { skip: SKIP }, async () => {
  const ex = await instantiate(
    build(WRITER, ["--import-memory"]),
    new WebAssembly.Memory({ initial: 1 }),
  );
  eq(ex.put(1), 1024, "first Buf's base");
  eq(ex.put(2), 1040, "second Buf's base");
});

test("heap window: Bufs start at --heap-base and an allocation past --heap-limit traps without growing the memory", { skip: SKIP }, async () => {
  const bytes = build(WRITER, [
    "--import-memory",
    "--heap-base=0x20000",
    "--heap-limit=0x20030",
  ]);
  const memory = new WebAssembly.Memory({ initial: 4 });
  const ex = await instantiate(bytes, memory);
  eq(
    [ex.put(1), ex.put(2), ex.put(3)],
    [0x20000, 0x20010, 0x20020],
    "three Bufs fill the window",
  );
  let trapped = false;
  try {
    ex.put(4);
  } catch (e) {
    trapped = e instanceof WebAssembly.RuntimeError;
  }
  if (!trapped) {
    throw new Error("a fourth Buf past --heap-limit did not trap");
  }
  eq(memory.buffer.byteLength, 4 * 65536, "the memory did not grow");
});

test("heap window: bufferRelease traps on an unaligned mark", { skip: SKIP }, async () => {
  const ex = await instantiate(
    build(
      `import { Buffer, bufferRelease } from "std:buffer"
export function go(off: i32): i32 {
const b = Buffer(16)
bufferRelease(b.base + off)
return b.base
}
`,
      ["--import-memory", "--heap-base=0x10000", "--heap-limit=0x10100"],
    ),
    new WebAssembly.Memory({ initial: 2 }),
  );
  eq(ex.go(8), 0x10000, "an aligned mark is accepted");
  let trapped = false;
  try {
    ex.go(4);
  } catch (e) {
    trapped = e instanceof WebAssembly.RuntimeError;
  }
  if (!trapped) {
    throw new Error(
      "an unaligned mark was accepted — the next Buf could pass the limit",
    );
  }
});

// ── two units, one memory ───────────────────────────────────────────────────

/** The provider module the recipe links first, under the name `env`:
 * `(module (import "host" "memory" (memory 1)) (export "memory" (memory 0)))`. wasm-merge
 * binds each unit's `env.memory` import to THIS export, so the units share its one memory. */
const PROVIDER = new Uint8Array([
  0x00,
  0x61,
  0x73,
  0x6d,
  0x01,
  0x00,
  0x00,
  0x00, // magic, version
  0x02,
  0x10,
  0x01,
  0x04,
  0x68,
  0x6f,
  0x73,
  0x74, // import section: 1, "host"
  0x06,
  0x6d,
  0x65,
  0x6d,
  0x6f,
  0x72,
  0x79,
  0x02, //   "memory", kind memory
  0x00,
  0x01, //   limits: min 1
  0x07,
  0x0a,
  0x01,
  0x06,
  0x6d,
  0x65,
  0x6d,
  0x6f, // export section: 1, "memory"
  0x72,
  0x79,
  0x02,
  0x00, //   kind memory, index 0
]);

/** Features a VL module needs, and NOT multi-memory: the recipe must not depend on it. */
const MERGE_FEATURES = [
  "--enable-gc",
  "--enable-reference-types",
  "--enable-bulk-memory",
  "--enable-tail-call",
];

/** Link `units` with wasm-merge through the provider recipe, then check the result has
 * exactly ONE memory: imported as `host.memory`, with no memory section beside it, so no
 * instruction can name a memory index other than 0. */
const merge = (units: Uint8Array[]): Promise<Uint8Array> =>
  withDir("vl-node-import-memory-", (tmp) => {
    writeFileSync(join(tmp, "env.wasm"), PROVIDER);
    const args: string[] = [join(tmp, "env.wasm"), "env"];
    units.forEach((u, i) => {
      writeFileSync(join(tmp, `u${i}.wasm`), u);
      args.push(join(tmp, `u${i}.wasm`), `unit${i}`);
    });
    mustExec(WASM_MERGE!, [...args, ...MERGE_FEATURES, "-o", join(tmp, "merged.wasm")]);
    const merged = new Uint8Array(readFileSync(join(tmp, "merged.wasm")));
    eq(
      WebAssembly.Module.imports(new WebAssembly.Module(merged as BufferSource))
        .filter((i) => i.kind === "memory").map((i) => `${i.module}.${i.name}`),
      ["host.memory"],
      "the linked module's memory imports",
    );
    if (sectionIds(merged).includes(5)) {
      throw new Error("the linked module defines a memory beside the imported one");
    }
    return merged;
  });

test("import-memory: two merged units share one memory — and collide without windows", { skip: SKIP_MERGE }, async () => {
  const merged = await merge([
    build(WRITER, ["--import-memory"]),
    build(READER, ["--import-memory"]),
  ]);
  const ex = await instantiate(
    merged,
    new WebAssembly.Memory({ initial: 1 }),
  );
  const a = ex.put(0x1111);
  eq(ex.peek(a), 0x1111, "unit 1 reads the Buf unit 0 wrote");
  // The hazard: both allocators start at the default base, so unit 1's first Buf
  // is unit 0's first Buf.
  const b = ex.own(0x2222);
  eq(b, a, "without windows both units hand out the same address");
  eq(ex.peek(a), 0x2222, "unit 0's Buf was overwritten");
});

test("import-memory: disjoint windows keep two merged units' Bufs apart beside a code-only unit", { skip: SKIP_MERGE }, async () => {
  const merged = await merge([
    build(WRITER, [
      "--import-memory",
      "--heap-base=0x10000",
      "--heap-limit=0x18000",
    ]),
    build(READER, [
      "--import-memory",
      "--heap-base=0x18000",
      "--heap-limit=0x20000",
    ]),
    build(CODE_ONLY, ["--import-memory"]),
  ]);
  const memory = new WebAssembly.Memory({ initial: 3 });
  const ex = await instantiate(merged, memory);
  const a = ex.put(0x1111);
  const b = ex.own(0x2222);
  eq([a, b], [0x10000, 0x18000], "each unit allocates inside its own window");
  eq(
    [ex.peek(a), ex.peek(b)],
    [0x1111, 0x2222],
    "neither Buf was overwritten",
  );
  // The code-only unit works on guest memory OUTSIDE both windows.
  const dv = new DataView(memory.buffer);
  dv.setInt32(0x20000, 40, true);
  dv.setInt32(0x20004, 2, true);
  ex.add32(0x20000, 0x20004, 0x20008);
  eq(dv.getInt32(0x20008, true), 42, "the code-only unit's store");
  eq(
    [ex.peek(a), ex.peek(b)],
    [0x1111, 0x2222],
    "the windows are untouched by it",
  );
  // Below the lower window, VL wrote nothing at all.
  const stray = new Uint8Array(memory.buffer, 0, 0x10000).findIndex((x) =>
    x !== 0
  );
  eq(stray, -1, "first nonzero byte below the windows");
});
