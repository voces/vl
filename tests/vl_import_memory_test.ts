// `vl build --import-memory` and the `std:buffer` heap window — what the build writes.
//
// The flag exists so separately compiled units can share ONE linear memory: each unit imports
// `env.memory` instead of defining (and exporting) its own, a linker merges them, and one host
// supplies the memory. This file pins the module shape, the window flags' refusals and warnings,
// and `vl run`'s refusal of the link flags. A host-owned memory, the heap window at run time and
// two merged units sharing one memory are `tests/node/import_memory.ts`, under `node --test`.
// DECISIONS.md §"Linear memory is a layout contract" carries the rationale.
//
// Gated like the other native suites (binary + seed). The `vl_` prefix puts it in the ci-native
// glob.
//
// @test-timing native

import { COMPILER, exists, nativeEnv, VL } from "./support/tree.ts";
import { sections } from "./support/wasmMemory.ts";
import { exportEntries, importEntries } from "./support/wasmSections.ts";

const ENABLED = exists(VL) && exists(COMPILER);
const MEMORY = 2;
if (!ENABLED) {
  console.warn(
    "[import-memory] skipped — missing vl binary or seed wasm. Build:\n" +
      "  (cd scripts/vl-host && cargo build --release)\n" +
      "  scripts/refresh-compiler.sh",
  );
}

const dec = new TextDecoder();

/** Run the native `vl` with `args`; answers exit code and both streams. */
const vl = async (args: string[]) => {
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args,
    stdout: "piped",
    stderr: "piped",
    env: nativeEnv(),
  }).output();
  return { code, out: dec.decode(stdout), err: dec.decode(stderr) };
};

/** Build `src` with `flags`, answering the module bytes. Throws on a failed build. */
const build = async (
  src: string,
  flags: string[] = [],
): Promise<Uint8Array> => {
  const tmp = await Deno.makeTempDir();
  try {
    await Deno.writeTextFile(`${tmp}/t.vl`, src);
    const r = await vl([
      "build",
      `${tmp}/t.vl`,
      "-o",
      `${tmp}/t.wasm`,
      "--compiler",
      COMPILER,
      ...flags,
    ]);
    if (r.code !== 0) {
      throw new Error(`vl build ${flags.join(" ")} failed: ${r.err.trim()}`);
    }
    return await Deno.readFile(`${tmp}/t.wasm`);
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
};

const eq = (got: unknown, want: unknown, what: string) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) throw new Error(`${what}\n  want ${w}\n  got  ${g}`);
};

const memoryShape = (bytes: Uint8Array) => ({
  imports: importEntries(bytes).filter((i) => i.kind === MEMORY).map((i) => `${i.module}.${i.name}`),
  exports: exportEntries(bytes).filter((e) => e.kind === MEMORY).map((e) => e.name),
});

/** The ids of the module's sections, in order — enough to see a global (6) or data (11) section. */
const sectionIds = (bytes: Uint8Array): number[] => sections(bytes).map((s) => s.id);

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

// ── 1. the module shape ──────────────────────────────────────────────────────

Deno.test({
  name:
    "import-memory: a memory-using module imports env.memory and neither defines nor exports one",
  ignore: !ENABLED,
  fn: async () => {
    const plain = await build(WRITER);
    eq(
      memoryShape(plain),
      { imports: [], exports: ["memory"] },
      "default build",
    );
    const imported = await build(WRITER, ["--import-memory"]);
    eq(
      memoryShape(imported),
      { imports: ["env.memory"], exports: [] },
      "--import-memory build",
    );
  },
});

Deno.test({
  name:
    "import-memory: a module that touches no linear memory is byte-identical with or without the flag",
  ignore: !ENABLED,
  fn: async () => {
    const src = `export function add(a: i32, b: i32): i32 { return a + b }\n`;
    const a = await build(src);
    const b = await build(src, ["--import-memory"]);
    if (a.length !== b.length || a.some((x, i) => x !== b[i])) {
      throw new Error(
        `the flag changed a memory-free module (${a.length} vs ${b.length} bytes)`,
      );
    }
  },
});

Deno.test({
  name:
    "import-memory: a code-only unit is pure code over the imported memory — no globals, no data",
  ignore: !ENABLED,
  fn: async () => {
    const bytes = await build(CODE_ONLY, ["--import-memory"]);
    eq(
      memoryShape(bytes),
      { imports: ["env.memory"], exports: [] },
      "memory shape",
    );
    const ids = sectionIds(bytes);
    for (
      const [id, what] of [[5, "memory"], [6, "global"], [11, "data"]] as const
    ) {
      if (ids.includes(id)) {
        throw new Error(`a code-only unit carries a ${what} section: ${ids}`);
      }
    }
    // The window globals ride only on a unit that reads them.
    if (!sectionIds(await build(WRITER, ["--import-memory"])).includes(6)) {
      throw new Error(
        "an allocating unit has no global section to carry its heap window",
      );
    }
  },
});

Deno.test({
  name: "import-memory: `vl run` refuses the link flags with exit 2",
  ignore: !ENABLED,
  fn: async () => {
    for (const flag of ["--import-memory", "--heap-base=0x1000"]) {
      const r = await vl(["run", flag, "-e", "print(1)"]);
      eq(r.code, 2, `vl run ${flag} exit code`);
      if (!r.err.includes(flag.split("=")[0])) {
        throw new Error(
          `vl run ${flag}: the refusal does not name the flag:\n${r.err}`,
        );
      }
    }
  },
});

// ── 2. the heap window ───────────────────────────────────────────────────────



Deno.test({
  name: "heap window: malformed or inconsistent windows are usage errors",
  ignore: !ENABLED,
  fn: async () => {
    const tmp = await Deno.makeTempDir();
    try {
      await Deno.writeTextFile(`${tmp}/t.vl`, WRITER);
      for (
        const bad of [
          ["--heap-base=0"],
          ["--heap-base=12"],
          ["--heap-base=0x2000", "--heap-limit=0x1000"],
          ["--heap-base=0x1000", "--heap-limit=0x1004"],
          ["--heap-base=lots"],
          ["--heap-limt=0x100"],
          ["--heap-base", "0x10000"],
          ["--import-memory=foo"],
          ["--import-memory", "--import-memory"],
          ["--heap-base=0x1000", "--heap-base=0x2000"],
        ]
      ) {
        const r = await vl([
          "build",
          `${tmp}/t.vl`,
          "-o",
          `${tmp}/t.wasm`,
          "--compiler",
          COMPILER,
          ...bad,
        ]);
        eq(r.code, 2, `vl build ${bad.join(" ")} exit code`);
      }
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
});

Deno.test({
  name:
    "heap window: an allocating unit under --import-memory with no --heap-base is warned about",
  ignore: !ENABLED,
  fn: async () => {
    const tmp = await Deno.makeTempDir();
    try {
      const warned = async (src: string, flags: string[]) => {
        await Deno.writeTextFile(`${tmp}/t.vl`, src);
        const r = await vl([
          "build",
          `${tmp}/t.vl`,
          "-o",
          `${tmp}/t.wasm`,
          "--compiler",
          COMPILER,
          ...flags,
        ]);
        eq(r.code, 0, `vl build ${flags.join(" ")} exit code`);
        return r.err.includes("warning");
      };
      eq(
        await warned(WRITER, ["--import-memory"]),
        true,
        "allocating, no window",
      );
      eq(
        await warned(WRITER, ["--import-memory", "--heap-base=0x10000"]),
        false,
        "allocating, with a window",
      );
      eq(await warned(CODE_ONLY, ["--import-memory"]), false, "code-only unit");
      eq(await warned(WRITER, []), false, "no --import-memory");
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
});
