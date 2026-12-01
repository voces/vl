// NATIVE `vl check <dir>`: AN IMPORTED MODULE'S DIAGNOSTIC IS REPORTED ONCE (#11289).
//
// A directory run checks every root, and each root resolves its whole module graph, so a module
// several roots import is checked from each of them. Its diagnostic is reported once per
// (canonical file, position, severity, message) and the summary counts what is listed: however the
// path is spelled (`./lib.vl` from `vl check .`, `lib.vl` from an importer), whether the roots ran
// in the host's pool or in one instance, and in the `--json` array as in the text.
//
// GATING: env-gated (`SELFHOST_NATIVE_ALIGN=1`) AND requires the built binary + seed wasm, like
// the other native `vl_check_*` suites.
//
// @test-timing native

import { COMPILER, exists, VL } from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn(
    "[vl-check-dir-import-once] skipped — missing vl binary or seed wasm.",
  );
}

const LIB = `export function f(): i32 { return "x" }\n`;
const ROOT = `import { f } from "./lib"\nprint(f())\n`;
const MSG = "return type mismatch: expected i32, got string";

type Run = { code: number; out: string };

const setup = async (): Promise<string> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_check_once_" });
  await Deno.mkdir(`${dir}/p`);
  await Deno.writeTextFile(`${dir}/p/lib.vl`, LIB);
  for (const r of ["r1", "r2", "r3"]) {
    await Deno.writeTextFile(`${dir}/p/${r}.vl`, ROOT);
  }
  return dir;
};

const check = async (
  cwd: string,
  target: string,
  extra: string[] = [],
  env: Record<string, string> = {},
): Promise<Run> => {
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args: ["check", target, "--compiler", COMPILER, ...extra],
    cwd,
    stdout: "piped",
    stderr: "piped",
    env: { RUST_BACKTRACE: "0", NO_COLOR: "1", ...env },
  }).output();
  const dec = new TextDecoder();
  return { code, out: dec.decode(stdout) + dec.decode(stderr) };
};

const count = (s: string, needle: string): number => s.split(needle).length - 1;

const once = (r: Run, what: string) => {
  const n = count(r.out, MSG);
  if (n !== 1) {
    throw new Error(
      `${what}: want the import's error once, got ${n}:\n${r.out}`,
    );
  }
  if (!/Found 1 error\./.test(r.out)) {
    throw new Error(`${what}: want "Found 1 error.", got:\n${r.out}`);
  }
  if (r.code === 0) throw new Error(`${what}: want a failing exit, got 0`);
};

Deno.test({
  name:
    "vl-check-dir-import-once: a module three roots import reports its error once",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await setup();
    try {
      once(await check(dir, "p"), "vl check p");
      once(await check(dir, "p", ["--concise"]), "vl check p --concise");
      once(await check(`${dir}/p`, "."), "vl check . (the ./lib.vl spelling)");
      once(
        await check(dir, "p", [], { VL_JOBS: "1" }),
        "vl check p, one instance",
      );
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name:
    "vl-check-dir-import-once: the --json array holds the import's error once",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await setup();
    try {
      const r = await check(dir, "p", ["--json"]);
      const items = JSON.parse(r.out.trim().split("\n")[0]) as {
        message: string;
      }[];
      const n = items.filter((d) => d.message === MSG).length;
      if (n !== 1) throw new Error(`want 1 JSON item, got ${n}:\n${r.out}`);
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name:
    "vl-check-dir-import-once: distinct diagnostics and each root's own stay, counted once each",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_check_once_mix_" });
    try {
      await Deno.writeTextFile(
        `${dir}/lib.vl`,
        `export function f(): i32 { return "x" }\nexport function g(): i32 { return true }\n`,
      );
      await Deno.writeTextFile(
        `${dir}/r1.vl`,
        `import { f, g } from "./lib"\nprint(f() + g())\nconst bad: i32 = "s"\nprint(bad)\n`,
      );
      await Deno.writeTextFile(
        `${dir}/r2.vl`,
        `import { f } from "./lib"\nprint(f())\nconst bad2: string = 1\nprint(bad2)\n`,
      );
      const r = await check(dir, ".", ["--concise"]);
      for (
        const want of [
          MSG,
          "got boolean",
          "cannot assign string to 'bad'",
          "cannot assign i32 to 'bad2'",
        ]
      ) {
        const n = count(r.out, want);
        if (n !== 1) {
          throw new Error(`want "${want}" once, got ${n}:\n${r.out}`);
        }
      }
      if (!/Found 4 errors\./.test(r.out)) {
        throw new Error(`want "Found 4 errors.", got:\n${r.out}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
