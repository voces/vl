// THE TRAP FRAME NAMES THE LINE THE INSTRUCTION CAME FROM — IN BOTH HOSTS (ROADMAP row 22).
//
// A trap frame is an offset plus a name-section string — `0x118 - vl!boom@3` — and a
// name-section string can only be per FUNCTION, so the `@3` is where `boom` was DECLARED.
// The emitter's `vl-src` custom section carries one row per body, per statement and per
// element read over the same module bytes, and a host joins the frame's byte offset against
// it. The narrowest row wins, so an out-of-bounds read names its own column, and every frame
// names its file, a single-file program's included (sunpa's diagnostics D).
//
// ONE EXPECTED BLOCK GRADES BOTH HOSTS, which is the point of this file's shape. The native
// host reads the section in Rust and the playground in TypeScript (run on Node), and two readers of one
// format drift silently — so every case asserts the SAME array against both. That is sound
// because the join key is the same number in each engine: wasmtime's
// `FrameInfo::module_offset()` and V8's `wasm-function[N]:0xNNN` print the same offsets for
// the same trap, measured on these very controls.
//
// The assertions are the LINES, at three depths and across two files, because that is the
// whole claim. Each control's trapping statement is on a line that differs from its
// declaration's, so a regression to the old behaviour cannot pass: `boom` is declared on 3
// and traps on 7, the lambda is anchored at 9 and traps on 7, `outer` is declared on 4 and
// traps on 10.
//
// @test-timing instrument

import { COMPILER, ROOT, STD, VL, exists } from "./support/tree.ts";

/** The frames the playground's trap path prints for `wasm` (`support/jsHostTrapFrames.ts`, on
 * Node), or `null` when the module ran clean. */
const jsHostFrames = async (wasm: string): Promise<string[] | null> => {
  const out = await new Deno.Command("node", {
    args: ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", `${ROOT}/tests/support/jsHostTrapFrames.ts`, wasm],
    stdout: "piped",
    stderr: "piped",
  }).output();
  if (out.code === 3) return null;
  if (out.code !== 0) throw new Error(`jsHostTrapFrames: exit ${out.code}\n${new TextDecoder().decode(out.stderr)}`);
  return JSON.parse(new TextDecoder().decode(out.stdout));
};

const ENABLED = exists(VL) && exists(COMPILER);
if (!ENABLED) {
  console.warn("[vl-trap-source-frames] skipped — missing vl binary or seed wasm.");
}

/** Write `files` into a fresh directory and hand back its path. */
const materialise = async (files: Record<string, string>): Promise<string> => {
  const dir = await Deno.makeTempDir({ prefix: "vl-trap-frames-" });
  for (const [name, body] of Object.entries(files)) {
    await Deno.writeTextFile(`${dir}/${name}`, body);
  }
  return dir;
};

/** The `at …` lines the NATIVE host prints under a trap, in order. */
const nativeFrames = async (dir: string, entry: string): Promise<string[]> => {
  const p = new Deno.Command(VL, {
    args: ["run", `${dir}/${entry}`, "--compiler", COMPILER],
    env: { VL_STD: STD },
    stdout: "piped",
    stderr: "piped",
  });
  const out = await p.output();
  const text = new TextDecoder().decode(out.stderr);
  if (out.code === 0) throw new Error(`native: want a trap, got exit 0\n${text}`);
  return text.split("\n").filter((l) => l.startsWith("    at ")).map((l) => l.trim());
};

/** The same lines the JS host (the playground's runtime and reader, on Node) prints.
 *
 * The module is built by the native `vl build --names` — this grades the READER, not a
 * second compile path, and `--names` is what the section rides. `vl run` enables names for
 * itself, which is why the native arm above needs no flag. */
const jsFrames = async (dir: string, entry: string): Promise<string[]> => {
  const out = `${dir}/__m.wasm`;
  const p = new Deno.Command(VL, {
    args: ["build", `${dir}/${entry}`, "--compiler", COMPILER, "-o", out, "--names"],
    env: { VL_STD: STD },
    stdout: "piped",
    stderr: "piped",
  });
  const built = await p.output();
  if (built.code !== 0) {
    throw new Error(`js host: build failed\n${new TextDecoder().decode(built.stderr)}`);
  }
  const frames = await jsHostFrames(out);
  if (frames === null) throw new Error("js host: want a trap, got a clean run");
  return frames;
};

/** Grade BOTH hosts against one expected block. */
const bothHosts = async (
  files: Record<string, string>,
  entry: string,
  expect: string[],
  what: string,
) => {
  const dir = await materialise(files);
  try {
    // A merged name carries its module's stable id, a hash of its key: both hosts must agree on
    // it, and the expectation spells it `$m<id>`.
    const rawNative = await nativeFrames(dir, entry);
    const rawJs = await jsFrames(dir, entry);
    if (JSON.stringify(rawNative) !== JSON.stringify(rawJs)) {
      throw new Error(
        `${what}: the hosts disagree\n  native ${JSON.stringify(rawNative)}\n  js     ${JSON.stringify(rawJs)}`,
      );
    }
    const ids = (fs: string[]) => fs.map((f) => f.replace(/\$m\d+/g, () => "$m<id>"));
    const native = ids(rawNative);
    const js = ids(rawJs);
    const e = JSON.stringify(expect);
    if (JSON.stringify(native) !== e) {
      throw new Error(`${what} (native)\n  want ${e}\n  got  ${JSON.stringify(native)}`);
    }
    if (JSON.stringify(js) !== e) {
      throw new Error(`${what} (js host)\n  want ${e}\n  got  ${JSON.stringify(js)}`);
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

Deno.test({
  name: "a module-scope trap names its own line, in both hosts",
  ignore: !ENABLED,
  fn: () =>
    bothHosts({
      "m.vl": [
        "// depth 1 — the trap is at MODULE SCOPE.",
        "// line 2",
        "const xs = [1, 2]",
        "// line 4",
        "print(xs[9])",
        "",
      ].join("\n"),
    }, "m.vl", ["at m.vl:5:7  in `__start__`"], "module scope"),
});

Deno.test({
  name: "an out-of-bounds read names its own column, the inner one of a nested read, in both hosts",
  ignore: !ENABLED,
  fn: async () => {
    // `a[b[i]]` at columns 38 (`a`) and 40 (`b`): with `i = 2` the inner read is in range and
    // the outer one (`a[9]`) traps; with `i = 5` the inner one does. The statement starts at 27.
    const src = (i: number) =>
      [
        "const a = [10, 20, 30]",
        "const b = [0, 1, 9]",
        "function f(i: i32): i32 { return 1 + a[b[i]] }",
        `print(f(${i}))`,
        "",
      ].join("\n");
    await bothHosts({ "n.vl": src(2) }, "n.vl", [
      "at n.vl:3:38  in `f`",
      "at n.vl:4:1  in `__start__`",
    ], "outer read");
    await bothHosts({ "n.vl": src(5) }, "n.vl", [
      "at n.vl:3:40  in `f`",
      "at n.vl:4:1  in `__start__`",
    ], "inner read");
  },
});

Deno.test({
  name: "a trap inside a function names the statement, not the declaration, in both hosts",
  ignore: !ENABLED,
  fn: () =>
    // `boom` is DECLARED on line 3 — the name section's own suffix says `@3`.
    bothHosts({
      "m.vl": [
        "// line 1",
        "// line 2",
        "function boom(n: i32): i32 {",
        "  // line 4",
        "  const xs = [1, 2]",
        "  // line 6",
        "  return xs[n]",
        "}",
        "// line 9",
        "print(boom(0))",
        "print(boom(9))",
        "",
      ].join("\n"),
    }, "m.vl", [
      "at m.vl:7:10  in `boom`",
      "at m.vl:11:1  in `__start__`",
    ], "inside a function"),
});

Deno.test({
  name: "a trap inside a lifted lambda names the statement in the lambda, in both hosts",
  ignore: !ENABLED,
  fn: () =>
    bothHosts({
      "m.vl": [
        "// depth 3 — the trap is inside a NESTED (lambda-lifted) function.",
        "const xs = [1, 2]",
        "",
        "function outer(): i32 {",
        "  const f = (k: i32) => {",
        "    // line 6",
        "    const y = xs[k]",
        "    return y",
        "  }",
        // Not a tail call: `f` is lambda-lifted (D3663), and a direct call in tail position
        // is a `return_call`, which leaves `outer` off the backtrace as for any function.
        "  return f(9) + 0",
        "}",
        "",
        "print(outer())",
        "",
      ].join("\n"),
    }, "m.vl", [
      "at m.vl:7:15  in `f`",
      "at m.vl:10:3  in `outer`",
      "at m.vl:13:1  in `__start__`",
    ], "inside a lifted lambda"),
});

Deno.test({
  name: "a two-file trap spells each file entry-relative, in both hosts",
  ignore: !ENABLED,
  fn: () =>
    // open-rulings.md §trap-frame-path-spelling: entry-relative, one speller
    // (`srcmapPathOf`) shared with the name section's own `@lib.vl:3` suffix.
    bothHosts({
      "lib.vl": [
        "// lib.vl",
        "// line 2",
        "export function boom(n: i32): i32 {",
        "  const xs = [1, 2]",
        "  // line 5",
        "  return xs[n]",
        "}",
        "",
      ].join("\n"),
      "entry.vl": [
        'import { boom } from "./lib"',
        "",
        "// line 3",
        "print(boom(0))",
        "print(boom(9))",
        "",
      ].join("\n"),
    }, "entry.vl", [
      "at lib.vl:6:10  in `boom$m<id>`",
      "at entry.vl:5:1  in `__start__`",
    ], "two files"),
});

Deno.test({
  name: "a module with no `vl-src` section resolves no frames, and says so by being empty",
  ignore: !ENABLED,
  fn: async () => {
    // The control that proves the reader is reading the SECTION and not inventing lines: the
    // same program built WITHOUT `--names` carries none, and the block is empty rather than
    // wrong. Without this a reader that always answered would grade identically above.
    const dir = await materialise({
      "m.vl": ["const xs = [1, 2]", "print(xs[9])", ""].join("\n"),
    });
    try {
      const out = `${dir}/__m.wasm`;
      const p = new Deno.Command(VL, {
        args: ["build", `${dir}/m.vl`, "--compiler", COMPILER, "-o", out],
        env: { VL_STD: STD },
        stdout: "piped",
        stderr: "piped",
      });
      const built = await p.output();
      if (built.code !== 0) throw new Error("build failed");
      const frames = await jsHostFrames(out);
      if (frames === null) throw new Error("want a trap, got a clean run");
      if (frames.length !== 0) {
        throw new Error(`want no frames without the section, got ${JSON.stringify(frames)}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// The native host reads the rows through the compiler seed (`compiler/src_rows.vl`). A seed
// that does not load costs the frames block and nothing else: the trap's own report, its
// exit code and its note print as they would with no `vl-src` section at all.
Deno.test({
  name: "native: a seed that does not load leaves the trap report without frames",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await materialise({ "m.vl": "const xs = [1, 2]\n// line 2\nprint(xs[9])\n" });
    try {
      const built = await new Deno.Command(VL, {
        args: ["build", `${dir}/m.vl`, "--compiler", COMPILER, "-o", `${dir}/m.wasm`, "--names"],
        env: { VL_STD: STD },
        stdout: "piped",
        stderr: "piped",
      }).output();
      if (built.code !== 0) {
        throw new Error(`build failed\n${new TextDecoder().decode(built.stderr)}`);
      }
      const run = async (seed: string) => {
        const out = await new Deno.Command(VL, {
          args: ["run", `${dir}/m.wasm`],
          env: { VL_STD: STD, VL_COMPILER_WASM: seed },
          stdout: "piped",
          stderr: "piped",
        }).output();
        return { code: out.code, err: new TextDecoder().decode(out.stderr) };
      };
      const withSeed = await run(COMPILER);
      const without = await run(`${dir}/no-such-seed.wasm`);
      const frame = "    at m.vl:3:7  in `__start__`";
      if (!withSeed.err.includes(frame)) {
        throw new Error(`with the seed: want \`${frame}\`, got\n${withSeed.err}`);
      }
      for (const want of ["wasm trap: out of bounds array access", "note: an index outside"]) {
        if (!without.err.includes(want)) {
          throw new Error(`without the seed: want \`${want}\`, got\n${without.err}`);
        }
      }
      if (without.err.includes("vl source frames")) {
        throw new Error(`without the seed: want no frames block, got\n${without.err}`);
      }
      if (withSeed.code !== 1 || without.code !== 1) {
        throw new Error(`want exit 1 both ways, got ${withSeed.code} and ${without.code}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
