// `vl run --engine=node|bun|deno` (docs/internals/js-engine-executor-design.md): the program runs
// on a JavaScript engine with the host imports wasmtime gives it. Pins the two refusals (a missing
// engine, a permission Deno withholds), the launch-time refusals, `--batch` on an engine, a floor
// program's stdout and exit
// code against wasmtime's on every engine installed, and a trap's source line on V8. An engine
// that is not installed is a printed skip, never a pass. The corpus-wide parity gate is
// `ci-engine` in ci.yml.
//
// @test-timing native

import { COMPILER, exists, ROOT, VL } from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-engine] skipped — missing vl binary or seed wasm.");
}

type Ran = { code: number; out: string; err: string };

const run = async (
  args: string[],
  env: Record<string, string> = {},
): Promise<Ran> => {
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args,
    stdout: "piped",
    stderr: "piped",
    env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: `${ROOT}/std`, ...env },
  }).output();
  const dec = new TextDecoder();
  return { code, out: dec.decode(stdout), err: dec.decode(stderr) };
};

const onPath = (name: string): string | null => {
  const dirs = (Deno.env.get("PATH") ?? "").split(":");
  const home = Deno.env.get("HOME");
  if (name === "bun" && home) dirs.push(`${home}/.bun/bin`);
  for (const d of dirs) {
    if (d !== "" && exists(`${d}/${name}`)) return `${d}/${name}`;
  }
  return null;
};

/** Each engine's binary, or null; the test runner's own Deno is always one. */
const ENGINES: Record<string, string | null> = {
  node: onPath("node"),
  bun: onPath("bun"),
  deno: Deno.execPath(),
};
// Engines a job installs and must not skip, comma-separated (ci-engine's bun leg sets `bun`).
const REQUIRED = (Deno.env.get("VL_ENGINE_REQUIRE") ?? "").split(",").filter((
  e,
) => e);
const skipOrFail = (engine: string, row: string): void => {
  if (REQUIRED.includes(engine)) {
    throw new Error(
      `${engine} is required ($VL_ENGINE_REQUIRE) and is not installed`,
    );
  }
  console.warn(
    `[vl-engine] ${engine} is not installed — its ${row} row is skipped, not passed`,
  );
};
const ENGINE_VAR: Record<string, string> = {
  node: "VL_NODE",
  bun: "VL_BUN",
  deno: "VL_DENO",
};

const withDir = async (f: (dir: string) => Promise<void>): Promise<void> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_engine_" });
  try {
    await f(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

const expect = (what: string, got: unknown, want: unknown) => {
  if (got !== want) {
    throw new Error(
      `${what}: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`,
    );
  }
};
const expectHas = (what: string, text: string, part: string) => {
  if (!text.includes(part)) {
    throw new Error(
      `${what}: want text containing ${JSON.stringify(part)}, got:\n${text}`,
    );
  }
};

// Every floor row family once: a write, an append, a read into a `u8[]` and into memory, a listing,
// a size, a failed stat's errno, a child process, the environment, two extern globals, an exit code.
const FLOOR_PROGRAM = `
import { readFileInto, writeTextFile, readTextFile, listDir, pathKind, fileSize, appendTextFile, IoError } from "std:fs"
import { Buffer, loadU8 } from "std:buffer"
import { runProgram, exit } from "std:process"
import { getEnv } from "std:env"
import { programArgs } from "std:args"
extern const seed: i32
extern let ratio: f64
const dir = programArgs()
if dir is string[] {
  const d = dir[0]
  print(writeTextFile(d + "/a.txt", "hello\\n") is IoError)
  print(appendTextFile(d + "/a.txt", "more\\n") is IoError)
  const t = readTextFile(d + "/a.txt")
  if t is string { print(t.length) }
  const b = Buffer(64)
  const n = readFileInto(d + "/a.txt", b, 0)
  if n is i32 { print(n); print(loadU8(b, 0)) }
  const ls = listDir(d)
  if ls is string[] { print(ls.length) }
  const sz = fileSize(d + "/a.txt")
  if sz is i64 { print(sz) }
  const k = pathKind(d + "/nope")
  if k is IoError { print(k.code) }
  const r = runProgram("echo", ["hi", "there"])
  if r is IoError { print("ioerr") } else { print(r.code); print(r.stdout.length) }
  const e = getEnv("VL_ENGINE_TEST")
  if e is string { print(e) }
  print(getEnv("VL_ENGINE_UNSET_XYZ") == null)
}
print(seed)
print(ratio)
exit(3)
`;

// The directory rows and a spawn in a directory: each prints a code or a fact, never a path, so
// every engine's stdout is wasmtime's byte for byte. The link test is removeTree's contract: a
// link inside the tree, or at its root, never reaches the directory it points to.
// No row names `/` or any path outside the scratch dir: a regressed guard would remove it.
const DIRS_PROGRAM = `
import { ensureDir, removeTree, writeTextFile, pathExists, IoError } from "std:fs"
import { runProgram, runProgramWith, ProcessOutput } from "std:process"
import { decodeUtf8Lossy } from "std:utf8"
import { programArgs } from "std:args"
function code(r: IoError | null): i32 {
  if r is IoError { return r.code }
  return 0
}
const a = programArgs()
if a is string[] {
  const d = a[0]
  print(code(ensureDir(d + "/t/x/y")))
  print(code(ensureDir(d + "/t/x/y")))
  writeTextFile(d + "/f.txt", "f")
  print(code(ensureDir(d + "/f.txt")))
  print(code(ensureDir(d + "/f.txt/z")))
  ensureDir(d + "/out")
  writeTextFile(d + "/out/keep.txt", "keep")
  runProgram("ln", ["-s", d + "/out", d + "/t/x/link"])
  runProgram("ln", ["-s", d + "/out", d + "/rootlink"])
  print(code(removeTree(d + "/rootlink")))
  print(code(removeTree(d + "/rootlink/")))
  print(code(removeTree(d + "/f.txt")))
  print(code(removeTree(d + "/nope")))
  print(code(removeTree(d + "/t/.")))
  print(code(removeTree(d + "/t")))
  print(pathExists(d + "/t") == false)
  print(pathExists(d + "/out/keep.txt") == true)
  print(pathExists(d + "/rootlink") == true)
  writeTextFile(d + "/out/x.sh", "#!/bin/sh\\necho in-out\\n")
  runProgram("chmod", ["+x", d + "/out/x.sh"])
  const r = runProgramWith("./x.sh", [], { cwd: d + "/out" })
  if r is ProcessOutput { print(decodeUtf8Lossy(r.stdout)) }
  const w = runProgramWith("pwd", [], { cwd: d + "/out" })
  if w is ProcessOutput { print(decodeUtf8Lossy(w.stdout) == d + "/out\\n") }
  for cwd in [d + "/missing", d + "/out/keep.txt"] {
    const m = runProgramWith("ls", [], { cwd: cwd })
    if m is IoError { print(m.code); print(m.msg.indexOf("working directory") >= 0) }
  }
  const n = runProgramWith("no-such-prog-x", [], { cwd: d })
  if n is IoError { print(n.code); print(n.msg.indexOf("working directory") >= 0) }
  const z = runProgramWith("true", [], { cwd: null })
  if z is ProcessOutput { print(z.code) }
}
`;

const DIRS_WANT = "0\n0\n20\n54\n54\n54\n54\n44\n28\n0\ntrue\ntrue\ntrue\nin-out\n\ntrue\n" +
  "44\ntrue\n54\ntrue\n44\nfalse\n0\n";

Deno.test({
  name:
    "vl run --engine: ensureDir, removeTree and runProgramWith answer as on wasmtime, on each engine",
  ignore: !ENABLED,
  async fn() {
    await withDir(async (dir) => {
      const src = `${dir}/dirs.vl`;
      await Deno.writeTextFile(src, DIRS_PROGRAM);
      const go = async (engine: string, env: Record<string, string>) => {
        const work = `${dir}/work-${engine}`;
        await Deno.mkdir(work);
        return await run(
          ["run", `--engine=${engine}`, src, "--compiler", COMPILER, "--", work],
          env,
        );
      };
      const want = await go("wasmtime", {});
      expect(`wasmtime stdout (stderr: ${want.err})`, want.out, DIRS_WANT);
      for (const [engine, bin] of Object.entries(ENGINES)) {
        if (bin === null) {
          skipOrFail(engine, "dirs");
          continue;
        }
        const got = await go(engine, { [ENGINE_VAR[engine]]: bin });
        expect(`${engine} stdout (stderr: ${got.err})`, got.out, want.out);
        expect(`${engine} exit code`, got.code, want.code);
      }
    });
  },
});

Deno.test("vl run --engine: the shim implements exactly the floor rows FS_FLOOR lists", async () => {
  const table = await Deno.readTextFile(`${ROOT}/compiler/check_intrinsics.vl`);
  const block = table.slice(
    table.indexOf("const FS_FLOOR"),
    table.indexOf("\n]", table.indexOf("const FS_FLOOR")),
  );
  const want = [...block.matchAll(/^\s*"(__\w+__)",/gm)].map((m) => m[1])
    .sort();
  const shim = await Deno.readTextFile(
    `${ROOT}/scripts/vl-host/src/engine_shim.mjs`,
  );
  const floor = shim.slice(
    shim.indexOf("const floor = {"),
    shim.indexOf("\n};", shim.indexOf("const floor = {")),
  );
  const got = [...floor.matchAll(/^ {2}(__\w+__): /gm)].map((m) => m[1]).sort();
  if (want.length < 10) {
    throw new Error(`parsed too few FS_FLOOR rows: ${want.length}`);
  }
  expect("the shim's floor rows", got.join(" "), want.join(" "));
});

// The shim's `__fs_rmtree__` refuses a filesystem root, the home directory and a strict ancestor of
// the cwd on its own, whatever std checked. Only the check runs, taken from the shim's text with a
// scratch home and cwd: nothing here removes a directory that is not empty, so a regressed check
// reds without deleting anything.
Deno.test("vl run --engine: the shim's rmtree check refuses a root, home and a cwd ancestor", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const shim = await Deno.readTextFile(
    `${ROOT}/scripts/vl-host/src/engine_shim.mjs`,
  );
  const at = shim.indexOf("function rmtreeRoot(");
  if (at < 0) throw new Error("engine_shim.mjs: no `function rmtreeRoot(`");
  const src = shim.slice(at, at + shim.slice(at).indexOf("\n}\n") + 2);
  const WASI = { EINVAL: 28, ENOTDIR: 54 };
  const d = await Deno.makeTempDir({ prefix: "vl-rmtree-root-" });
  const os = { homedir: () => `${d}/home` };
  const proc = { cwd: () => `${d}/sub/deep` };
  const make = new Function(
    "fs",
    "path",
    "WASI",
    "os",
    "process",
    `${src}\nreturn rmtreeRoot;`,
  );
  const rmtreeRoot = make(fs, path, WASI, os, proc) as (
    p: string,
  ) => string | number;
  try {
    for (const sub of ["home", "sub", "sub/deep", "sub/de"]) {
      await Deno.mkdir(`${d}/${sub}`);
    }
    await Deno.writeTextFile(`${d}/f`, "f");
    await Deno.symlink("/", `${d}/toroot`);
    await Deno.symlink(`${d}/home`, `${d}/tohome`);
    const up = Array(Deno.cwd().split("/").length + 1).fill("..").join("/");
    const rows: [string, string | number][] = [
      ["/", WASI.EINVAL],
      ["//", WASI.EINVAL],
      ["/.", WASI.EINVAL],
      ["/./", WASI.EINVAL],
      ["/..", WASI.EINVAL],
      ["/../..", WASI.EINVAL],
      [`${d}/../../../../../../../../..`, WASI.EINVAL],
      [up, WASI.EINVAL],
      [`${d}/toroot/.`, WASI.EINVAL],
      [`${d}/toroot/./`, WASI.EINVAL],
      [`${d}/home`, WASI.EINVAL],
      [`${d}/home/`, WASI.EINVAL],
      [`${d}/sub/../home`, WASI.EINVAL],
      [`${d}/tohome/.`, WASI.EINVAL],
      [`${d}/sub`, WASI.EINVAL],
      [`${d}/sub/deep/..`, WASI.EINVAL],
      [d, WASI.EINVAL],
      [`${d}/toroot`, WASI.ENOTDIR],
      [`${d}/toroot/`, WASI.ENOTDIR],
      [`${d}/tohome`, WASI.ENOTDIR],
      [`${d}/f`, WASI.ENOTDIR],
      [`${d}/sub/deep`, `${d}/sub/deep`],
      [`${d}/sub/deep//`, `${d}/sub/deep`],
      [`${d}/sub/de`, `${d}/sub/de`],
    ];
    const bad = rows.map(([p, want]) => [p, want, rmtreeRoot(p)])
      .filter(([, want, got]) => want !== got);
    if (bad.length > 0) {
      throw new Error(
        `rmtreeRoot rows (path, want, got): ${JSON.stringify(bad)}`,
      );
    }
  } finally {
    // One entry at a time: never a recursive remove beside a link to `/`.
    for (const e of [
      "toroot",
      "tohome",
      "f",
      "home",
      "sub/deep",
      "sub/de",
      "sub",
      "",
    ]) {
      await Deno.remove(`${d}/${e}`).catch(() => {});
    }
  }
});

Deno.test({
  name:
    "vl run --engine: a missing engine is refused, naming the binary and its override",
  ignore: !ENABLED,
  async fn() {
    await withDir(async (dir) => {
      await Deno.writeTextFile(`${dir}/p.vl`, "print(1)\n");
      const r = await run([
        "run",
        "--engine=bun",
        `${dir}/p.vl`,
        "--compiler",
        COMPILER,
      ], {
        PATH: dir,
        HOME: dir,
      });
      expect("exit code", r.code, 2);
      expectHas(
        "stderr",
        r.err,
        "vl run --engine=bun: no `bun` on PATH (install Bun, or set $VL_BUN to its path)",
      );
      const v = await run([
        "run",
        "--engine=node",
        `${dir}/p.vl`,
        "--compiler",
        COMPILER,
      ], {
        VL_NODE: `${dir}/no-such-node`,
      });
      expect("exit code", v.code, 2);
      expectHas(
        "stderr",
        v.err,
        "$VL_NODE is `" + dir +
          "/no-such-node`, which is not an executable file",
      );
    });
  },
});

Deno.test({
  name:
    "vl run --engine=deno: a withheld permission is refused by name, never stubbed",
  ignore: !ENABLED,
  async fn() {
    await withDir(async (dir) => {
      await Deno.writeTextFile(
        `${dir}/p.vl`,
        'import { readTextFile } from "std:fs"\nprint(readTextFile("/etc/hostname") is string)\n',
      );
      const r = await run([
        "run",
        "--engine=deno",
        `${dir}/p.vl`,
        "--compiler",
        COMPILER,
      ], {
        VL_DENO: Deno.execPath(),
        VL_DENO_FLAGS: "",
      });
      expect("exit code", r.code, 1);
      expect("stdout", r.out, "");
      expectHas(
        "stderr",
        r.err,
        "`__fs_read__` needs --allow-read, which $VL_DENO_FLAGS withholds",
      );
    });
  },
});

Deno.test({
  name:
    "vl run --engine: --shared-memory and an unknown engine are refused at launch",
  ignore: !ENABLED,
  async fn() {
    await withDir(async (dir) => {
      await Deno.writeTextFile(`${dir}/p.vl`, "print(1)\n");
      const cases: [string[], string][] = [
        [
          ["--engine=node", "--shared-memory=2"],
          "`--shared-memory` builds a module that runs on wasmtime only",
        ],
        [["--engine=rhino"], "--engine takes wasmtime, node, bun, deno or js"],
      ];
      for (const [flags, want] of cases) {
        const r = await run([
          "run",
          ...flags,
          `${dir}/p.vl`,
          "--compiler",
          COMPILER,
        ]);
        expect(`exit code of ${flags.join(" ")}`, r.code, 2);
        expectHas(`stderr of ${flags.join(" ")}`, r.err, want);
      }
    });
  },
});

Deno.test({
  name:
    "vl run --engine: a floor program prints and exits as it does on wasmtime, on each engine",
  ignore: !ENABLED,
  async fn() {
    await withDir(async (dir) => {
      const src = `${dir}/floor.vl`;
      await Deno.writeTextFile(src, FLOOR_PROGRAM);
      const go = async (engine: string, env: Record<string, string>) => {
        const work = `${dir}/work-${engine}`;
        await Deno.mkdir(work);
        return await run(
          [
            "run",
            `--engine=${engine}`,
            "--extern",
            "seed=42",
            "--extern",
            "ratio=0.25",
            src,
            "--compiler",
            COMPILER,
            "--",
            work,
          ],
          { VL_ENGINE_TEST: "yes", ...env },
        );
      };
      const want = await go("wasmtime", {});
      expect("wasmtime exit code", want.code, 3);
      for (const [engine, bin] of Object.entries(ENGINES)) {
        if (bin === null) {
          skipOrFail(engine, "parity");
          continue;
        }
        const got = await go(engine, { [ENGINE_VAR[engine]]: bin });
        expect(`${engine} stdout (stderr: ${got.err})`, got.out, want.out);
        expect(`${engine} exit code`, got.code, want.code);
      }
    });
  },
});

Deno.test({
  name:
    "vl run --engine=deno: a trap prints wasmtime's cause and the source line that trapped",
  ignore: !ENABLED,
  async fn() {
    await withDir(async (dir) => {
      await Deno.writeTextFile(
        `${dir}/trap.vl`,
        "function boom(xs: i32[], i: i32): i32 {\n  return xs[i]\n}\nprint(1)\nprint(boom([1, 2], 5))\n",
      );
      const r = await run([
        "run",
        "--engine=deno",
        `${dir}/trap.vl`,
        "--compiler",
        COMPILER,
      ], {
        VL_DENO: Deno.execPath(),
      });
      expect("exit code", r.code, 1);
      expect("stdout", r.out, "1\n");
      expectHas("stderr", r.err, "wasm trap: out of bounds array access");
      expectHas("stderr", r.err, "trap.vl:2:10  in `boom`");
    });
  },
});

// The companion's `u8[]` is the program's only because WasmGC types are canonical across modules.
// A self-recursive record, a mutually recursive pair and a list of records put several rec groups
// and back-references in the type section the companion copies.
const RECURSIVE_PROGRAM = `
import { readTextFile, writeTextFile, IoError } from "std:fs"
import { programArgs } from "std:args"
import { toString } from "std:fmt"
type Node = { v: i32, next: Node | null }
type Tree = { label: string, kids: Tree[] }
function sum(n: Node | null): i32 {
  if n == null { return 0 }
  return n.v + sum(n.next)
}
function count(t: Tree): i32 {
  let c = 1
  for k in t.kids { c = c + count(k) }
  return c
}
const a = programArgs()
if a is string[] {
  const list: Node = { v: 1, next: { v: 2, next: { v: 3, next: null } } }
  const t: Tree = { label: "r", kids: [{ label: "a", kids: [] }, { label: "b", kids: [] }] }
  print(writeTextFile(a[0], "rec " + toString(sum(list)) + " " + toString(count(t))) is IoError)
  const back = readTextFile(a[0])
  if back is string { print(back) }
}
`;

Deno.test({
  name:
    "vl run --engine: a program with recursive types takes the companion's u8[] on each engine",
  ignore: !ENABLED,
  async fn() {
    await withDir(async (dir) => {
      await Deno.writeTextFile(`${dir}/rec.vl`, RECURSIVE_PROGRAM);
      for (const [engine, bin] of Object.entries(ENGINES)) {
        if (bin === null) {
          skipOrFail(engine, "recursive-types");
          continue;
        }
        const r = await run(
          [
            "run",
            `--engine=${engine}`,
            `${dir}/rec.vl`,
            "--compiler",
            COMPILER,
            "--",
            `${dir}/${engine}.txt`,
          ],
          { [ENGINE_VAR[engine]]: bin },
        );
        expect(
          `${engine} stdout (stderr: ${r.err})`,
          r.out,
          "false\nrec 6 3\n",
        );
        expect(`${engine} exit code`, r.code, 0);
      }
    });
  },
});

Deno.test({
  name:
    "vl run --engine: a companion whose types are not the program's is refused by name",
  ignore: !ENABLED,
  async fn() {
    await withDir(async (dir) => {
      await Deno.writeTextFile(`${dir}/rec.vl`, RECURSIVE_PROGRAM);
      await Deno.writeTextFile(
        `${dir}/other.vl`,
        'import { programArgs } from "std:args"\nconst a = programArgs()\nif a is string[] { print(a.length) }\n',
      );
      // Each run keeps its files; then the recursive program is handed the other one's companion.
      for (const name of ["rec", "other"]) {
        const r = await run(
          [
            "run",
            "--engine=deno",
            `${dir}/${name}.vl`,
            "--compiler",
            COMPILER,
            "--",
            `${dir}/out.txt`,
          ],
          { VL_DENO: Deno.execPath(), VL_ENGINE_DIR: `${dir}/kept-${name}` },
        );
        expect(`${name} exit code (stderr: ${r.err})`, r.code, 0);
      }
      await Deno.copyFile(
        `${dir}/kept-other/u8.wasm`,
        `${dir}/kept-rec/u8.wasm`,
      );
      const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
        args: [
          "run",
          "-A",
          "--quiet",
          `${dir}/kept-rec/shim.mjs`,
          `${dir}/kept-rec`,
        ],
        stdout: "piped",
        stderr: "piped",
      }).output();
      const dec = new TextDecoder();
      expect("exit code", code, 70);
      expect("stdout", dec.decode(stdout), "");
      expectHas(
        "stderr",
        dec.decode(stderr),
        "did not accept the u8[] companion's type as the program's own",
      );
    });
  },
});

Deno.test({
  name:
    "vl run --batch --engine=deno: each case's .out and .err agree with wasmtime's batch",
  ignore: !ENABLED,
  async fn() {
    await withDir(async (dir) => {
      await Deno.writeTextFile(`${dir}/a.vl`, 'print(1)\nprint("two")\n');
      await Deno.writeTextFile(
        `${dir}/b.vl`,
        "const xs: i32[] = [1]\nprint(0)\nprint(xs[3])\n",
      );
      for (const face of ["wasmtime", "deno"]) {
        const r = await run(
          [
            "run",
            "--batch",
            `--engine=${face}`,
            "--out-dir",
            `${dir}/${face}`,
            `${dir}/a.vl`,
            `${dir}/b.vl`,
            "--compiler",
            COMPILER,
          ],
          { VL_DENO: Deno.execPath() },
        );
        expect(`${face} batch exit code (stderr: ${r.err})`, r.code, 0);
      }
      for (const name of ["a.vl", "b.vl"]) {
        const w = await Deno.readTextFile(`${dir}/wasmtime/${name}.out`);
        const d = await Deno.readTextFile(`${dir}/deno/${name}.out`);
        expect(`${name}.out`, d, w);
        expect(
          `${name}.err exists`,
          exists(`${dir}/deno/${name}.err`),
          exists(`${dir}/wasmtime/${name}.err`),
        );
      }
      expect("b.vl traps", exists(`${dir}/deno/b.vl.err`), true);
      expectHas(
        "b.vl.err",
        await Deno.readTextFile(`${dir}/deno/b.vl.err`),
        "wasm trap: out of bounds array access",
      );
    });
  },
});
