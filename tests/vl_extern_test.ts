// `extern function` AGAINST THE NATIVE HOST — the facts the corpus fixtures cannot assert,
// because a `tests/cases/` fixture is graded on its `@log` lines alone.
//
//   1. THE IMPORT SECTION IS THE MANIFEST. Declarations fold to one import per NAME, in the
//      `extern` namespace and not `imports` — the split a host uses to tell a user extern
//      from a std intrinsic. Read through `WebAssembly.Module.imports` (see `sections`).
//   2. AN `export extern` PUBLISHES A VL NAME, NEVER A WASM ONE — the export section of a
//      module whose only export is an extern is empty.
//   3. A MODULE-PRIVATE EXTERN is unreachable from another module, by either route.
//   4. AN UNPROVIDED EXTERN IS A LOAD ERROR, exit 1, naming the function. That is the
//      enforcement half of the design; a fixture that ran it would just fail.
//   5. `vl check` NEEDS NO PROVIDER. The same program checks clean, because checking a
//      program never instantiates it.
//   6. A `: void` EXTERN IS A RESULT-LESS IMPORT (D1997). Its fixture builds, runs every
//      call position in order against a host that provides it, and links to another
//      unit's `export function f(a: i32): void` — the engine compares the two functypes.
//
// The `vl_` prefix is load-bearing: it is one of the globs `ci-native` auto-discovers
// (tests/ci_seed_coverage_test.ts). GATING is the usual one — `SELFHOST_NATIVE_ALIGN=1`
// plus a built binary and seed, so a fresh clone self-ignores.
//
// @test-timing native

import { COMPILER, ROOT, VL, exists } from "./support/tree.ts";
import { vlHostImports } from "../compiler/vlHostImports.ts";

const STD = `${ROOT}/std`;
const CASES = `${ROOT}/tests/cases/extern`;

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-extern] skipped — missing vl binary or seed wasm.");
}

type Ran = { code: number; out: string; err: string };

/** Run `vl <args>` with `VL_STD` pinned to THIS tree (a worktree's binary is shared). */
const vl = async (args: string[]): Promise<Ran> => {
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args: [...args, "--compiler", COMPILER],
    stdout: "piped",
    stderr: "piped",
    env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: STD },
  }).output();
  const dec = new TextDecoder();
  return { code, out: dec.decode(stdout), err: dec.decode(stderr) };
};

const tmp = async (name: string, src: string): Promise<string> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_extern_" });
  const p = `${dir}/${name}`;
  await Deno.writeTextFile(p, src);
  return p;
};

type Sections = {
  externs: WebAssembly.ModuleImportDescriptor[];
  imports: WebAssembly.ModuleImportDescriptor[];
  exports: WebAssembly.ModuleExportDescriptor[];
};

/**
 * Build `entry` and read its import/export sections through `WebAssembly.Module`.
 *
 * The engine is the reader, deliberately: `ci-native` installs no npm packages, so
 * `node_modules/.bin/wasm-dis` exists on a developer box and nowhere else — a suite that
 * shells out to it is green here and red in CI. `WebAssembly.Module.imports` /
 * `.exports` need no toolchain, and V8 parses this module's WasmGC types already (the
 * corpus oracle instantiates them), so compiling it is also a validity check.
 */
const sections = async (entry: string): Promise<Sections> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_extern_sect_" });
  const out = `${dir}/entry.wasm`;
  try {
    const built = await vl(["build", entry, "-o", out]);
    if (built.code !== 0) {
      throw new Error(`\`vl build ${entry}\` exited ${built.code}\n${built.err}`);
    }
    const mod = new WebAssembly.Module(await Deno.readFile(out));
    const imports = WebAssembly.Module.imports(mod);
    return {
      imports,
      externs: imports.filter((i) => i.module === "extern"),
      exports: WebAssembly.Module.exports(mod),
    };
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

/** `module.name (kind)` per entry, for a failure message that names what it found. */
const show = (xs: WebAssembly.ModuleImportDescriptor[]): string =>
  xs.map((i) => `${i.module}.${i.name} (${i.kind})`).join(", ");

Deno.test({
  name: "extern: two modules declaring one extern emit ONE import, in the `extern` namespace",
  ignore: !ENABLED,
  fn: async () => {
    const s = await sections(`${CASES}/two-modules/entry.vl`);
    if (s.externs.length !== 1) {
      throw new Error(
        `want exactly 1 \`extern\` import, got ${s.externs.length}: ${show(s.externs)}`,
      );
    }
    if (s.externs[0].name !== "nowMillis" || s.externs[0].kind !== "function") {
      throw new Error(
        `want \`extern.nowMillis (function)\`, got ${show(s.externs)}`,
      );
    }
    // The std intrinsics keep their own namespace, which is the point of the split. The
    // fs floor and the print family are `imports`, and nothing dunder is an `extern`.
    const leaked = s.externs.filter((i) => i.name.startsWith("__"));
    if (leaked.length > 0) {
      throw new Error(`a std intrinsic leaked into \`extern\`: ${show(leaked)}`);
    }
    if (!s.imports.some((i) => i.module === "imports" && i.name === "__print_i64__")) {
      throw new Error(
        `\`__print_i64__\` is missing, so the extern's i64 result was not seen by the ` +
          `print-import scan: ${show(s.imports)}`,
      );
    }
  },
});

Deno.test({
  name: "extern: `export extern` in one module gives every importer ONE import, and no wasm export",
  ignore: !ENABLED,
  fn: async () => {
    const s = await sections(`${CASES}/exported-from-host-module/entry.vl`);
    // Three declarations across four modules — two exported and taken by an importer each,
    // one module-private — so three imports, and not one more per importing module.
    const want = ["nowMillis", "hostEcho", "hostPrivate"];
    if (s.externs.length !== want.length) {
      throw new Error(
        `want ${want.length} \`extern\` imports, got ${s.externs.length}: ${show(s.externs)}`,
      );
    }
    for (const name of want) {
      if (!s.externs.some((i) => i.name === name && i.kind === "function")) {
        throw new Error(`no \`extern.${name} (function)\` entry: ${show(s.externs)}`);
      }
    }
    // An `export extern` publishes a VL name, never a wasm one: an alias row would name a
    // local function the merge never defines, so the export section stays empty.
    if (s.exports.length !== 0) {
      throw new Error(
        `an exported extern leaked into the wasm export section: ${
          s.exports.map((e) => `${e.name} (${e.kind})`).join(", ")
        }`,
      );
    }
  },
});

Deno.test({
  name: "extern: a module-private extern is unreachable from another module",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_extern_priv_" });
    try {
      await Deno.writeTextFile(
        `${dir}/host.vl`,
        "extern function hostPrivate(x: i32): i32\n" +
          "export function twice(x: i32) { return hostPrivate(x) }\n",
      );
      // Spelling it directly: the merge mangled the declaration, so the name is not in scope.
      await Deno.writeTextFile(
        `${dir}/spell.vl`,
        'import { twice } from "./host"\nprint(twice(1) + hostPrivate(2))\n',
      );
      const spelled = await vl(["check", `${dir}/spell.vl`]);
      if (spelled.code === 0 || !spelled.err.includes("undeclared identifier 'hostPrivate'")) {
        throw new Error(
          `want \`undeclared identifier 'hostPrivate'\`, got rc ${spelled.code}\n` +
            `${spelled.out}${spelled.err}`,
        );
      }
      // Importing it: the module does not export the name, so the import resolution says so.
      await Deno.writeTextFile(
        `${dir}/imp.vl`,
        'import { hostPrivate } from "./host"\nprint(hostPrivate(2))\n',
      );
      const imported = await vl(["check", `${dir}/imp.vl`]);
      if (
        imported.code === 0 ||
        !imported.err.includes('"hostPrivate" is not exported by "./host"')
      ) {
        throw new Error(
          `want \`"hostPrivate" is not exported by "./host"\`, got rc ${imported.code}\n` +
            `${imported.out}${imported.err}`,
        );
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "extern: an unprovided extern is a load error naming the function, exit 1",
  ignore: !ENABLED,
  fn: async () => {
    const p = await tmp(
      "unprovided.vl",
      "extern function frobnicate(x: i32): i32\nprint(frobnicate(1))\n",
    );
    try {
      const ran = await vl(["run", p]);
      if (ran.code !== 1) {
        throw new Error(
          `want exit 1 (the program failed to load), got ${ran.code}\n${ran.err}`,
        );
      }
      const want = "extern function `frobnicate` is declared but this host does not provide it";
      if (!ran.err.includes(want)) {
        throw new Error(`want stderr to contain:\n  ${want}\ngot:\n${ran.err}`);
      }
    } finally {
      await Deno.remove(p.replace(/\/[^/]+$/, ""), { recursive: true });
    }
  },
});

Deno.test({
  name: "extern: `vl test` stubs an unprovided extern, failing only the test that calls it",
  ignore: !ENABLED,
  fn: async () => {
    const host = await tmp(
      "host.vl",
      "extern function send(who: i32, n: i32): void\n" +
        "export function double(n: i32): i32 { return n * 2 }\n" +
        "export function tell(n: i32) { send(1, n) }\n",
    );
    const dir = host.replace(/\/[^/]+$/, "");
    const t = `${dir}/host.test.vl`;
    await Deno.writeTextFile(
      t,
      'import { describe, it, expect, toEqual } from "std:test"\n' +
        'import { double, tell } from "./host"\n' +
        'describe("host", () => {\n' +
        '  it("doubles", () => { expect(double(2)).toEqual(4) })\n' +
        '  it("tells", () => { tell(3) })\n' +
        "})\n",
    );
    try {
      const ran = await vl(["test", t]);
      const all = ran.out + ran.err;
      const want = [
        "1 passed",
        "1 failed",
        "extern function `send` was called, but `vl test` does not provide it",
      ];
      for (const w of want) {
        if (!all.includes(w)) {
          throw new Error(`want output to contain:\n  ${w}\ngot (rc ${ran.code}):\n${all}`);
        }
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "extern: `vl check` needs no provider — the same program checks clean",
  ignore: !ENABLED,
  fn: async () => {
    const p = await tmp(
      "unprovided.vl",
      "extern function frobnicate(x: i32): i32\nprint(frobnicate(1))\n",
    );
    try {
      const ran = await vl(["check", p]);
      if (ran.code !== 0) {
        throw new Error(
          `want exit 0 — checking a program never instantiates it — got ${ran.code}\n` +
            `${ran.out}${ran.err}`,
        );
      }
    } finally {
      await Deno.remove(p.replace(/\/[^/]+$/, ""), { recursive: true });
    }
  },
});

Deno.test({
  name: "extern: a declared signature the host does not implement is refused by name",
  ignore: !ENABLED,
  fn: async () => {
    // The registry entry exists; the DECLARATION disagrees with it. wasmtime would refuse
    // this too, with a message naming neither the function nor the two signatures.
    const p = await tmp(
      "wrongsig.vl",
      "extern function nowMillis(): i32\nprint(nowMillis())\n",
    );
    try {
      const ran = await vl(["run", p]);
      if (ran.code !== 1) {
        throw new Error(`want exit 1, got ${ran.code}\n${ran.err}`);
      }
      if (!ran.err.includes("extern function `nowMillis` is declared")) {
        throw new Error(`want a signature refusal naming nowMillis, got:\n${ran.err}`);
      }
    } finally {
      await Deno.remove(p.replace(/\/[^/]+$/, ""), { recursive: true });
    }
  },
});

/** Build `entry` to a module, throwing the compiler's stderr on a non-zero exit. */
const buildModule = async (entry: string): Promise<WebAssembly.Module> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_extern_void_" });
  const out = `${dir}/out.wasm`;
  try {
    const built = await vl(["build", entry, "-o", out]);
    if (built.code !== 0) {
      throw new Error(`\`vl build ${entry}\` exited ${built.code}\n${built.err}`);
    }
    return new WebAssembly.Module(await Deno.readFile(out));
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

Deno.test({
  name: "extern: a `: void` extern is called in every statement position, in order",
  ignore: !ENABLED,
  fn: async () => {
    const mod = await buildModule(`${CASES}/void-result.vl`);
    const calls: number[] = [];
    const { imports } = vlHostImports([]);
    // The top level runs as the start function, so instantiating IS running it.
    new WebAssembly.Instance(mod, {
      imports,
      extern: {
        sink: (a: number) => {
          calls.push(a);
        },
      },
    });
    const want = [1, 2, 3, 4, 5, 6, 7, 8, 90, 11, -1];
    if (calls.join(",") !== want.join(",")) {
      throw new Error(`want sink calls ${want.join(",")}, got ${calls.join(",")}`);
    }
  },
});

Deno.test({
  name: "extern: a `: void` extern links to another unit's `: void` export",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_extern_link_" });
    try {
      // Unit A holds TWO functions, so the link also covers D1999: each functype is its own
      // rectype, the same type the import declares, which is what lets the engine match them.
      await Deno.writeTextFile(
        `${dir}/a.vl`,
        "export function f(a: i32): void {\n  print(a * 2)\n}\n" +
          "export function other(a: i32): i32 { return a + 1 }\n",
      );
      await Deno.writeTextFile(`${dir}/b.vl`, "extern function f(a: i32): void\nf(21)\nf(5)\n");
      const logs: string[] = [];
      const { imports } = vlHostImports(logs);
      const a = new WebAssembly.Instance(await buildModule(`${dir}/a.vl`), { imports });
      // A result list that disagreed with the export's would be a LinkError here.
      new WebAssembly.Instance(await buildModule(`${dir}/b.vl`), {
        imports,
        extern: { f: a.exports.f },
      });
      if (logs.join(",") !== "42,10") {
        throw new Error(`want logs 42,10, got ${logs.join(",")}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "extern: a `: never` extern is a result-less import, and a call that returns traps (D2027)",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_extern_never_" });
    try {
      await Deno.writeTextFile(
        `${dir}/a.vl`,
        "export function exit(code: i32): void {\n  print(code * 10)\n}\n",
      );
      const logs: string[] = [];
      const { imports } = vlHostImports(logs);
      const a = new WebAssembly.Instance(await buildModule(`${dir}/a.vl`), { imports });
      const mod = await buildModule(`${CASES}/never-result.vl`);
      // A result list on the import would make linking the `: void` export a LinkError.
      let trapped = "";
      try {
        new WebAssembly.Instance(mod, { imports, extern: { exit: a.exports.exit } });
      } catch (e) {
        trapped = e instanceof WebAssembly.RuntimeError ? "trap" : `other: ${e}`;
      }
      if (trapped !== "trap" || logs.join(",") !== "2,yes!,20") {
        throw new Error(`want logs 2,yes!,20 then a trap, got ${logs.join(",")} / ${trapped}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "extern: a module-scope loop variable spelled like an extern is the variable, not the import",
  ignore: !ENABLED,
  fn: async () => {
    const mod = await buildModule(`${CASES}/loop-var-shadows-extern.vl`);
    const logs: string[] = [];
    const { imports } = vlHostImports(logs);
    new WebAssembly.Instance(mod, { imports, extern: { g: () => 999 } });
    const want = "11,21,12,22,999";
    if (logs.join(",") !== want) {
      throw new Error(`want logs ${want}, got ${logs.join(",")}`);
    }
  },
});
