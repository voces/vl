// An `if` on a module `const` bound to a literal boolean writes only the arm it selects, so a
// function only the dead arm calls ships as its `unreachable` stub (D18253, ir_build.vl
// `constBoolOf`). A module `let` and a `const` with a non-literal initialiser are not folded; an
// imported `const` is folded where its literal is seen. Each case reads the callee's body out of
// a `--names` build's `wasm-dis` dump and runs the program for its output.
import { ENABLED, vl, WASM_DIS } from "./support/nativeRelease.ts";

const HEAVY = `function heavy(n: i32): i32 {
  let s = 0
  for i in 0 until n { s = s + i * i }
  return s
}`;

// The body lines of function `name` in a `wasm-dis` dump, or null when the module has none.
const bodyOf = (wat: string, name: string): string[] | null => {
  const lines = wat.split("\n");
  const at = lines.findIndex((l) =>
    l.startsWith(` (func $${name}@`) || l.startsWith(` (func $${name}$`)
  );
  if (at < 0) return null;
  const end = lines.findIndex((l, i) => i > at && l === " )");
  return lines.slice(at + 1, end < 0 ? lines.length : end);
};

const dis = async (wasm: string): Promise<string> => {
  const p = await new Deno.Command(WASM_DIS, {
    args: [wasm],
    stdout: "piped",
    stderr: "piped",
  }).output();
  return new TextDecoder().decode(p.stdout);
};

// Builds `files` (the last is the entry) with names, and returns the heavy body and the output.
const build = async (files: Record<string, string>) => {
  const dir = await Deno.makeTempDir();
  try {
    const names = Object.keys(files);
    for (const n of names) Deno.writeTextFileSync(`${dir}/${n}`, files[n]);
    const entry = `${dir}/${names[names.length - 1]}`;
    const b = await vl(["build", entry, "--names", "-o", `${dir}/m.wasm`]);
    if (b.code !== 0) throw new Error(`build: want 0, got ${b.code}: ${b.err}`);
    const r = await vl(["run", entry]);
    if (r.code !== 0) throw new Error(`run: want 0, got ${r.code}: ${r.err}`);
    return {
      heavy: bodyOf(await dis(`${dir}/m.wasm`), "heavy"),
      out: r.out.trim(),
    };
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

const stubbed = (body: string[] | null) =>
  body !== null && body.length === 1 && body[0].trim() === "(unreachable)";

const cases: [string, Record<string, string>, boolean, string][] = [
  [
    "a const false guard drops the callee",
    {
      "m.vl":
        `const DEBUG = false\n${HEAVY}\nfunction f(x: i32): i32 {\n  if DEBUG { print(heavy(x)) }\n  return x + 1\n}\nprint(f(2))\n`,
    },
    true,
    "3",
  ],
  [
    "a negated const false guard keeps the callee",
    {
      "m.vl":
        `const DEBUG = false\n${HEAVY}\nfunction f(x: i32): i32 {\n  if !DEBUG { print(heavy(x)) }\n  return x + 1\n}\nprint(f(2))\n`,
    },
    false,
    "1\n3",
  ],
  [
    "a module let is not folded",
    {
      "m.vl":
        `let DEBUG = false\n${HEAVY}\nfunction f(x: i32): i32 {\n  if DEBUG { print(heavy(x)) }\n  return x + 1\n}\nDEBUG = [1].length > 5\nprint(f(2))\n`,
    },
    false,
    "3",
  ],
  [
    "a const with a non-literal initialiser is not folded",
    {
      "m.vl":
        `const DEBUG = [1].length > 5\n${HEAVY}\nfunction f(x: i32): i32 {\n  if DEBUG { print(heavy(x)) }\n  return x + 1\n}\nprint(f(2))\n`,
    },
    false,
    "3",
  ],
  [
    "an imported const false guard drops the callee",
    {
      "flags.vl": `export const DEBUG = false\n`,
      "m.vl":
        `import { DEBUG } from "./flags"\n${HEAVY}\nfunction f(x: i32): i32 {\n  if DEBUG { print(heavy(x)) }\n  return x + 1\n}\nprint(f(2))\n`,
    },
    true,
    "3",
  ],
];

for (const [name, files, dead, want] of cases) {
  Deno.test({
    name: `const-bool if fold: ${name}`,
    ignore: !ENABLED,
    fn: async () => {
      const { heavy, out } = await build(files);
      if (out !== want) {
        throw new Error(
          `output: want ${JSON.stringify(want)}, got ${JSON.stringify(out)}`,
        );
      }
      if (heavy === null) {
        throw new Error("want `heavy` in the module, got no such function");
      }
      if (stubbed(heavy) !== dead) {
        throw new Error(
          `heavy stubbed: want ${dead}, got ${
            stubbed(heavy)
          } (${heavy.length} body lines)`,
        );
      }
    },
  });
}
