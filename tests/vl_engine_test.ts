// `vl run --engine=node|bun|deno` (docs/internals/js-engine-executor-design.md): the program runs
// on a JavaScript engine with the host imports wasmtime gives it. Pins the two refusals (a missing
// engine, a permission Deno withholds), the launch-time refusals, a floor program's stdout and exit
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
    "vl run --engine: --batch, --shared-memory and an unknown engine are refused at launch",
  ignore: !ENABLED,
  async fn() {
    await withDir(async (dir) => {
      await Deno.writeTextFile(`${dir}/p.vl`, "print(1)\n");
      const cases: [string[], string][] = [
        [
          ["--engine=node", "--shared-memory=2"],
          "`--shared-memory` builds a module that runs on wasmtime only",
        ],
        [
          ["--engine=node", "--batch", "--out-dir", dir],
          "`vl run --batch` runs on wasmtime only",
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
          console.warn(
            `[vl-engine] ${engine} is not installed — its parity row is skipped, not passed`,
          );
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
