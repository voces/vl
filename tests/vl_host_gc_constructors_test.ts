// THE HOST BUILDS NO GC VALUE ITSELF (D18014). `-O3` runs binaryen under `--closed-world`, which
// assumes every GC value of the module's types is one the module allocated. A `u8[]` the host
// builds outside the module broke that: under `-O3` GUFA found no write to the list's fields and
// folded a read of an argument to `unreachable`. The module now exports `__vl_u8_new__`,
// `__vl_u8_set__` and the bulk `__vl_u8_from__` (unfiled: D18341), and every executor builds the `u8[]` it
// hands in through them.
//
// 1. THE GUARD, table-driven: every host floor intrinsic answers a scalar or a `u8[]` (a new GC
//    result type needs its own exported constructor first), and a module importing one that
//    answers a `u8[]` exports all three helpers.
// 2. THE WITNESS: a bare argument read runs under `-O3`, as plain and `-O` do.
// 3. EVERY FLOOR INTRINSIC once under `-O3`: one program imports all of them and prints what
//    its plain build prints.
//
// @test-timing native

import {
  binaryen,
  COMPILER,
  exists,
  nativeEnv,
  ROOT,
  VL,
} from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
const WASM_OPT = binaryen("wasm-opt");
const OPT = ENABLED && exists(WASM_OPT);
if (GATED && !ENABLED) {
  console.warn(
    "[host-gc-constructors] skipped — missing vl binary or seed wasm.",
  );
}
if (ENABLED && !OPT) {
  console.warn(
    "[host-gc-constructors] -O3 runs skipped — missing wasm-opt (run npm ci).",
  );
}

const SCALARS = new Set(["i32", "i64", "void"]);

// The floor table's (name, result) rows, read from the checker's own table.
const floorRows = (): { name: string; result: string }[] => {
  const src = Deno.readTextFileSync(`${ROOT}/compiler/check_intrinsics.vl`);
  const rows: { name: string; result: string }[] = [];
  for (
    const m of src.matchAll(
      /"(__(?:fs|args|env|proc)_[a-z_]*__)", "\([^"]*\) => ([^"]+)"/g,
    )
  ) {
    rows.push({ name: m[1], result: m[2].trim() });
  }
  return rows;
};

const vl = async (args: string[], extra: Record<string, string> = {}) => {
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args,
    stdout: "piped",
    stderr: "piped",
    env: nativeEnv({
      NO_COLOR: "1",
      ...(OPT ? { VL_WASM_OPT: WASM_OPT } : {}),
      ...extra,
    }),
  }).output();
  return {
    code,
    out: new TextDecoder().decode(stdout),
    err: new TextDecoder().decode(stderr),
  };
};

const build = async (src: string, rung: string, out: string) => {
  const b = await vl([
    "build",
    src,
    ...(rung ? [rung] : []),
    "-o",
    out,
    "--compiler",
    COMPILER,
  ]);
  if (b.code !== 0) {
    throw new Error(
      `vl build ${
        rung || "(plain)"
      }: want a module, got rc ${b.code}: ${b.err}`,
    );
  }
};

const FLOOR = `import { programArgs } from "std:args"
import { getEnv } from "std:env"
import { ProcessOutput, exit, runProgram } from "std:process"
import { decodeUtf8Lossy } from "std:utf8"
import { Buffer, loadU8 } from "std:buffer"
import {
  appendFile,
  fileSize,
  listDir,
  pathKind,
  readFileInto,
  readFileRange,
  readTextFile,
  writeFileRange,
  writeTextFile,
} from "std:fs"

const a = programArgs()
if a is string[] {
  print(a.length)
  const d = a[0]
  const p = d + "/f.txt"
  print(writeTextFile(p, "hello") == null)
  const t = readTextFile(p)
  if t is string { print(t) }
  const n = fileSize(p)
  if n is i64 { print(n) }
  const r = readFileRange(p, 1, 3)
  if r is u8[] { print(decodeUtf8Lossy(r)) }
  const ls = listDir(d)
  if ls is string[] { print(ls.length) }
  const k = pathKind(p)
  if k is string { print(k) }
  const b = Buffer(8)
  const got = readFileInto(p, b, 0)
  if got is i32 { print(got) }
  print(loadU8(b, 0))
  print(writeFileRange(p, 5, b) == null)
  print(appendFile(p, [33]) == null)
  const t2 = readTextFile(p)
  if t2 is string { print(t2.length) }
  const e = getEnv("VL_GUARD")
  if e is string { print(e) }
  const o = runProgram("echo", ["out"])
  if o is ProcessOutput {
    print(o.code)
    print(decodeUtf8Lossy(o.stdout).length)
    print(o.stderr.length)
  }
}
exit(3)
`;

Deno.test({
  name:
    "host gc constructors: every floor result is a scalar or a u8[], and a u8[] import comes with its constructor",
  ignore: !ENABLED,
  fn: async () => {
    const rows = floorRows();
    if (rows.length < 17) {
      throw new Error(`floor table: want at least 17 rows, got ${rows.length}`);
    }
    const gc = rows.filter((r) => !SCALARS.has(r.result));
    const other = gc.filter((r) => r.result !== "u8[]");
    if (other.length > 0) {
      throw new Error(
        `a floor intrinsic answers a GC type the module has no exported constructor for: ${
          other.map((r) => `${r.name} => ${r.result}`).join(", ")
        } — export one beside \`__vl_u8_new__\` and build the value through it in every executor`,
      );
    }
    const dir = await Deno.makeTempDir({ prefix: "vl-host-gc-" });
    try {
      await Deno.writeTextFile(`${dir}/floor.vl`, FLOOR);
      await build(`${dir}/floor.vl`, "", `${dir}/f.wasm`);
      const mod = new WebAssembly.Module(await Deno.readFile(`${dir}/f.wasm`));
      const imports = new Set(
        WebAssembly.Module.imports(mod).map((i) => i.name),
      );
      const exports = new Set(
        WebAssembly.Module.exports(mod).map((e) => e.name),
      );
      const missing = rows.filter((r) => !imports.has(r.name)).map((r) =>
        r.name
      );
      if (missing.length > 0) {
        throw new Error(
          `the floor program must import every intrinsic; it misses ${
            missing.join(", ")
          }`,
        );
      }
      for (const want of ["__vl_u8_new__", "__vl_u8_set__", "__vl_u8_from__"]) {
        if (!exports.has(want)) {
          throw new Error(
            `a module importing ${
              gc.map((r) => r.name).join(", ")
            } must export ${want}; exports: ${[...exports].join(", ")}`,
          );
        }
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name:
    "host gc constructors: an argument read runs under -O3, as plain and -O do (D18014)",
  ignore: !OPT,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl-host-gc-" });
    try {
      await Deno.writeTextFile(
        `${dir}/w.vl`,
        "if __args_count__() > 0 { print(__args_get__(0).length) } else { print(0) }\n",
      );
      for (const rung of ["", "-O", "-O3"]) {
        await build(`${dir}/w.vl`, rung, `${dir}/w.wasm`);
        const r = await vl(["run", `${dir}/w.wasm`, "abc"]);
        if (r.code !== 0 || r.out !== "3\n") {
          throw new Error(
            `vl build ${
              rung || "(plain)"
            } + run abc: want 3, got rc ${r.code}: ${
              JSON.stringify(r.out)
            } ${r.err}`,
          );
        }
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name:
    "host gc constructors: every floor intrinsic runs once under -O3 and prints what plain prints",
  ignore: !OPT,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl-host-gc-" });
    try {
      await Deno.writeTextFile(`${dir}/floor.vl`, FLOOR);
      const outs: { code: number; out: string }[] = [];
      for (const rung of ["", "-O3"]) {
        await Deno.remove(`${dir}/data`, { recursive: true }).catch(() => {});
        await Deno.mkdir(`${dir}/data`);
        await build(`${dir}/floor.vl`, rung, `${dir}/f.wasm`);
        const r = await vl(["run", `${dir}/f.wasm`, `${dir}/data`], {
          VL_GUARD: "yes",
        });
        outs.push({ code: r.code, out: r.out });
      }
      const want =
        "1\ntrue\nhello\n5\nell\n1\nfile\n5\n104\ntrue\ntrue\n14\nyes\n0\n4\n0\n";
      for (const [k, o] of outs.entries()) {
        if (o.code !== 3 || o.out !== want) {
          throw new Error(
            `${k === 0 ? "plain" : "-O3"} floor run: want exit 3 and ${
              JSON.stringify(want)
            }, got rc ${o.code}: ${JSON.stringify(o.out)}`,
          );
        }
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
