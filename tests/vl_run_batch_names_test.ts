// `vl run --batch` names each case's `.out`/`.err` in its DIR. Two inputs with one file name (two
// modules' `entry.vl`) used to write the same pair, the later case silently replacing the earlier;
// the batch now refuses them, and `--key-by-path` names each case by its path. `--case-timeout`
// stops one case that does not finish, which then gets a `.err` while the rest of the batch runs.
//
// GATING: env-gated (`SELFHOST_NATIVE_ALIGN=1`) and needs the built binary and seed wasm.
//
// @test-timing native

import { COMPILER, VL, exists, nativeEnv } from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-run-batch-names] skipped — missing vl binary or seed wasm.");
}

const batch = async (
  args: string[],
  cwd: string,
): Promise<{ code: number; err: string }> => {
  const { code, stderr } = await new Deno.Command(VL, {
    args: ["run", "--batch", ...args],
    cwd,
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
    env: nativeEnv({ NO_COLOR: "1" }),
  }).output();
  return { code, err: new TextDecoder().decode(stderr) };
};

const read = (p: string): string | null => {
  try {
    return Deno.readTextFileSync(p);
  } catch {
    return null;
  }
};

const withDir = async (fn: (dir: string) => Promise<void>): Promise<void> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_run_batch_names_" });
  try {
    await Deno.mkdir(`${dir}/a`);
    await Deno.mkdir(`${dir}/b`);
    await Deno.writeTextFile(`${dir}/a/entry.vl`, "print(1)\n");
    await Deno.writeTextFile(`${dir}/b/entry.vl`, "print(2)\n");
    await fn(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

Deno.test({
  name: "run --batch: two inputs with one file name are refused, naming both",
  ignore: !ENABLED,
  fn: async () => {
    await withDir(async (dir) => {
      const r = await batch(["--out-dir", "out", "a/entry.vl", "b/entry.vl"], dir);
      if (r.code === 0) throw new Error("want a non-zero exit, got 0");
      for (const want of ["a/entry.vl", "b/entry.vl", "--key-by-path"]) {
        if (!r.err.includes(want)) {
          throw new Error(`want stderr naming ${want}, got: ${r.err.trim()}`);
        }
      }
      if (read(`${dir}/out/entry.vl.out`) !== null) {
        throw new Error("want no case run, got out/entry.vl.out");
      }
    });
  },
});

Deno.test({
  name: "run --batch --key-by-path: two entry.vl files in one batch give two outputs",
  ignore: !ENABLED,
  fn: async () => {
    await withDir(async (dir) => {
      const r = await batch(
        ["--key-by-path", "--out-dir", "out", "a/entry.vl", "./b/entry.vl"],
        dir,
      );
      if (r.code !== 0) throw new Error(`want exit 0, got ${r.code}: ${r.err.trim()}`);
      for (const [name, want] of [["a__entry.vl", "1\n"], ["b__entry.vl", "2\n"]]) {
        const got = read(`${dir}/out/${name}.out`);
        if (got !== want) {
          throw new Error(`${name}.out: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
        }
        if (read(`${dir}/out/${name}.err`) !== null) throw new Error(`${name}: want no .err`);
      }
    });
  },
});

Deno.test({
  name: "run --batch --case-timeout: a case that does not finish gets a .err and the next case runs",
  ignore: !ENABLED,
  fn: async () => {
    await withDir(async (dir) => {
      await Deno.writeTextFile(
        `${dir}/spin.vl`,
        "let n = 0\nwhile n >= 0 { n = (n + 1) % 7 }\nprint(n)\n",
      );
      const r = await batch(
        ["--case-timeout", "1", "--out-dir", "out", "spin.vl", "a/entry.vl"],
        dir,
      );
      if (r.code !== 0) throw new Error(`want exit 0, got ${r.code}: ${r.err.trim()}`);
      const err = read(`${dir}/out/spin.vl.err`) ?? "";
      if (!err.includes("--case-timeout")) {
        throw new Error(`spin.vl.err: want the timeout named, got ${JSON.stringify(err)}`);
      }
      const got = read(`${dir}/out/entry.vl.out`);
      if (got !== "1\n") {
        throw new Error(`entry.vl.out: want "1\\n", got ${JSON.stringify(got)}`);
      }
    });
  },
});

Deno.test({
  name: "run --batch --case-timeout: a value that is not a whole number of seconds is refused",
  ignore: !ENABLED,
  fn: async () => {
    await withDir(async (dir) => {
      for (const v of ["0", "1.5", "x"]) {
        const r = await batch(["--case-timeout", v, "--out-dir", "out", "a/entry.vl"], dir);
        if (r.code === 0 || !r.err.includes("--case-timeout")) {
          throw new Error(`--case-timeout ${v}: want a refusal naming the flag, got ${r.code}: ${r.err.trim()}`);
        }
      }
    });
  },
});
