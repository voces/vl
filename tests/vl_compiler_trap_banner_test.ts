// A COMPILER CRASH MUST NOT WEAR THE PROGRAM'S ERROR.
//
// D1500: the first external VL consumer hit a seed bug on the first compile of a
// DEFLATE decoder and lost a session to the message. The host printed the SEED's
// own trap —
//
//   Error: error while executing at wasm backtrace:
//       0:  0xea9a4 - <unknown>!<wasm function 2141>   … eight anonymous frames …
//   Caused by:
//       wasm trap: out of bounds array access
//   note: an index outside the bounds of an array.
//
// — which is byte-for-byte what a program indexing past the end of its own array
// gets, so the reporter went looking inside their decoder. The host knows which of
// the two modules trapped (one it loaded as the seed, one it instantiated from the
// compile result); it just never said. It does now: a banner plus exit 70, keyed on
// WHICH INSTANCE the failing call went into and never on the message text.
//
// THE PIN IS BOTH DIRECTIONS. A test that only proves the banner fires would pass a
// host that printed it for every trap, which is the same defect with the blame
// reversed — so the user-trap controls below assert the OLD output, unchanged.
//
// FIXTURES ARE BUILT, NOT CHECKED IN, AND THEY ARE NOT D1500. Pointing this at the
// D1500 witness would make the pin evaporate the day the compiler bug is fixed
// (#2479), and a checked-in .wasm is an opaque artifact nobody can re-derive. So
// each fixture is a tiny VL program compiled by the real seed and then handed BACK
// to `vl` as `--compiler`: a module that satisfies enough of the host↔seed ABI to
// be loaded as the compiler, and then traps. Two of them, because the two rungs
// fail in different places:
//
//   compileSrc-trap  — traps inside the `compileSrc` call, the D1500 rung exactly
//                      (`vl run`, `vl build`, `vl check --codegen`)
//   start-trap       — traps in the seed's own start function, before any ABI
//                      handshake, which is the rung `vl check`/`fmt`/`test` reach
//                      through the command pump
//
// GATING: env-gated (`SELFHOST_NATIVE_ALIGN=1`) + needs the built binary + seed.
//
// @test-timing native

import { COMPILER, exists, ROOT, VL } from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn(
    "[vl-compiler-trap-banner] skipped — missing vl binary or seed wasm.",
  );
}

/** The exit code `report` uses for a crash inside the compiler (sysexits EX_SOFTWARE). */
const EXIT_COMPILER_BUG = 70;
const BANNER = "the compiler itself trapped";

// A seed the host can LOAD (`hostAbi` answers the ABI generation, the staging and
// read-back accessors exist) whose `compileSrc` then dies on an out-of-bounds
// index — the same trap, from the same opcode, as D1500's. `rbyteLen()` rather
// than a literal `0` so the index is not a constant the emitter could fold away.
const SEED_TRAPS_IN_COMPILE = `const empty: i32[] = []

export function hostAbi(): i32 { return 2 }
export function srcReset(): i32 { return 0 }
export function srcPush(c: i32): i32 { return c }
export function rbyteLen(): i32 { return 0 }
export function rbyteAt(i: i32): i32 { return i }

export function compileSrc(): i32 {
  return empty[rbyteLen()]
}
`;

// A seed whose TOP LEVEL traps, so instantiation fails before the ABI handshake.
// No `print` — the compiler linker defines none of the program imports, and an
// unknown-import failure is a link error rather than the trap under test.
const SEED_TRAPS_AT_START = `const empty: i32[] = []
export function hostAbi(): i32 { return 2 }
const boom: i32 = empty[hostAbi() - 2]
`;

// The controls that must NOT banner: a program whose own index is out of range,
// and one that does not parse.
const USER_TRAPS = `const xs: i32[] = []\nprint(xs[3])\n`;
const USER_PARSE_ERROR = `let x = = 3\n`;
const USER_FINE = `print(1)\n`;

type Res = { code: number; out: string; err: string };

const vl = async (
  args: string[],
  env: Record<string, string> = {},
): Promise<Res> => {
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args,
    stdout: "piped",
    stderr: "piped",
    env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: `${ROOT}/std`, ...env },
  }).output();
  return {
    code,
    out: new TextDecoder().decode(stdout),
    err: new TextDecoder().decode(stderr),
  };
};

/** A temp dir with `probe.vl` written, plus a place to build fixtures. */
const withDir = async (fn: (dir: string) => Promise<void>): Promise<void> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_compiler_trap_" });
  try {
    await fn(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

/** Compile `src` with the REAL seed and return the path to the module. */
const buildFixture = async (
  dir: string,
  name: string,
  src: string,
): Promise<string> => {
  const srcPath = `${dir}/${name}.vl`;
  const outPath = `${dir}/${name}.wasm`;
  await Deno.writeTextFile(srcPath, src);
  const built = await vl([
    "build",
    srcPath,
    "-o",
    outPath,
    "--compiler",
    COMPILER,
  ]);
  if (built.code !== 0 || !exists(outPath)) {
    throw new Error(
      `could not build the ${name} fixture with the real seed (rc ${built.code}) — the ` +
        `fixture source has drifted from what the compiler accepts, so this pin is inert. ` +
        `Fix the fixture; do NOT delete the pin.\n${built.err.trim()}`,
    );
  }
  return outPath;
};

const banner = (r: Res): string[] =>
  r.err.split("\n").filter((l) => l.includes(BANNER));

Deno.test({
  name:
    "vl-compiler-trap-banner: a trap INSIDE compileSrc banners, names the file, and exits 70",
  ignore: !ENABLED,
  fn: async () => {
    await withDir(async (dir) => {
      const seed = await buildFixture(
        dir,
        "seed_compile_trap",
        SEED_TRAPS_IN_COMPILE,
      );
      const prog = `${dir}/probe.vl`;
      await Deno.writeTextFile(prog, USER_FINE);

      for (
        const cmd of [["run", prog], ["build", prog, "-o", `${dir}/probe.wasm`]]
      ) {
        const r = await vl([...cmd, "--compiler", seed]);
        if (r.code !== EXIT_COMPILER_BUG) {
          throw new Error(
            `vl ${
              cmd[0]
            }: want exit ${EXIT_COMPILER_BUG} when the compiler traps, got ${r.code}\n${r.err}`,
          );
        }
        const lines = banner(r);
        if (lines.length !== 1) {
          throw new Error(
            `vl ${
              cmd[0]
            }: want exactly one banner line, got ${lines.length}\n${r.err}`,
          );
        }
        // The banner has to be readable as "not your fault" AND name the file, or
        // it does not do the one job it exists for.
        if (!lines[0].includes(prog)) {
          throw new Error(
            `vl ${cmd[0]}: the banner does not name the source file\n${
              lines[0]
            }`,
          );
        }
        if (!/bug in vl, not in your program/.test(r.err)) {
          throw new Error(
            `vl ${cmd[0]}: the banner does not say whose bug it is\n${r.err}`,
          );
        }
        // The seed's size is what identifies WHICH compiler crashed in a report
        // from a checkout we cannot see, so it must be the real number.
        const size = Deno.statSync(seed).size;
        if (!r.err.includes(`seed ${size} bytes`)) {
          throw new Error(
            `vl ${
              cmd[0]
            }: the banner should carry the resolved seed's size (${size})\n${r.err}`,
          );
        }
        // …and the underlying failure must still be printed, unchanged, below it.
        if (!/wasm trap: out of bounds array access/.test(r.err)) {
          throw new Error(
            `vl ${cmd[0]}: the original error was swallowed\n${r.err}`,
          );
        }
        // A seed with no `trapSiteBuild` names no declaration rather than failing the report.
        if (/^ +while compiling /m.test(r.err)) {
          throw new Error(
            `vl ${cmd[0]}: a seed with no trap site named one\n${r.err}`,
          );
        }
      }
    });
  },
});

Deno.test({
  name:
    "vl-compiler-trap-banner: the command pump (check / fmt / test) banners on a seed that traps at start",
  ignore: !ENABLED,
  fn: async () => {
    await withDir(async (dir) => {
      const seed = await buildFixture(
        dir,
        "seed_start_trap",
        SEED_TRAPS_AT_START,
      );
      const prog = `${dir}/probe.vl`;
      await Deno.writeTextFile(prog, USER_FINE);

      for (const cmd of [["check", prog], ["fmt", prog], ["test", dir]]) {
        const r = await vl([...cmd, "--compiler", seed]);
        if (r.code !== EXIT_COMPILER_BUG) {
          throw new Error(
            `vl ${
              cmd[0]
            }: want exit ${EXIT_COMPILER_BUG} when the seed traps, got ${r.code}\n${r.err}`,
          );
        }
        if (banner(r).length !== 1) {
          throw new Error(
            `vl ${cmd[0]}: want exactly one banner line\n${r.err}`,
          );
        }
      }
    });
  },
});

Deno.test({
  name:
    "vl-compiler-trap-banner: a USER program's trap keeps the old output and exit 1 — no banner",
  ignore: !ENABLED,
  fn: async () => {
    await withDir(async (dir) => {
      const prog = `${dir}/probe.vl`;
      await Deno.writeTextFile(prog, USER_TRAPS);
      const r = await vl(["run", prog, "--compiler", COMPILER]);
      if (r.code !== 1) {
        throw new Error(
          `want exit 1 for a program's own trap, got ${r.code}\n${r.err}`,
        );
      }
      if (banner(r).length !== 0) {
        throw new Error(
          `a program's own out-of-bounds index must NOT be blamed on the compiler\n${r.err}`,
        );
      }
      // The exact bytes a failing `vl run` printed before this change: anyhow's
      // rendering, then the VL-level note. Both suites and users match on these.
      if (!/^Error: error while executing at wasm backtrace:/.test(r.err)) {
        throw new Error(`the trap rendering changed\n${r.err}`);
      }
      if (!/wasm trap: out of bounds array access/.test(r.err)) {
        throw new Error(`the trap cause changed\n${r.err}`);
      }
      if (
        !/\nnote: an index outside the bounds of an array\.\n?$/.test(r.err)
      ) {
        throw new Error(
          `the trailing VL-level note changed\n${JSON.stringify(r.err)}`,
        );
      }
    });
  },
});

// EVERY FRAME OF A USER TRAP CARRIES A NAME (ROADMAP B-debug, row 22).
//
// `vl run` already opts into the wasm `name` custom section, and the emitter already
// names imports, user functions and the runtime helpers — but NOT the synthetic start
// function a module's top-level statements compile into. So the plainest trapping
// program there is, `print(a[7])` at top level, reported the one frame that mattered as
// `vl!<wasm function 4>`: a name section that named everything except the code the
// author wrote.
//
// Both directions are pinned. A top-level trap must name `__start__`, and a trap inside
// a declared function must still name the function — a change that named the start
// frame by renumbering the others would pass the first assertion alone.
Deno.test({
  name:
    "vl-compiler-trap-banner: a frame carries @file:line, each module naming ITS own file",
  ignore: !ENABLED,
  fn: async () => {
    await withDir(async (dir) => {
      await Deno.writeTextFile(
        `${dir}/lib.vl`,
        "export function boom(xs: i32[]): i32 {\n  return xs[7]\n}\n",
      );
      const main = `${dir}/main.vl`;
      await Deno.writeTextFile(
        main,
        'import { boom } from "./lib"\nconst a: i32[] = [1, 2, 3]\nprint(boom(a))\n',
      );
      const r = await vl(["run", main]);
      // The imported function names ITS file, not the entry's — the whole point of resolving
      // the module through the same table find-references uses.
      if (!/vl!boom[^@ ]*@lib\.vl:1/.test(r.err)) {
        throw new Error(`want the imported frame at lib.vl:1\n${r.err}`);
      }
      // ...and the start frame names the ENTRY, which is NOT the module owning token 0:
      // modules load dependency-first, so that token belongs to the import.
      if (!/vl!__start__@main\.vl:1/.test(r.err)) {
        throw new Error(`want the start frame at main.vl:1\n${r.err}`);
      }
    });
  },
});

Deno.test({
  name:
    "vl-compiler-trap-banner: a TOP-LEVEL trap names __start__, not a wasm index",
  ignore: !ENABLED,
  fn: async () => {
    await withDir(async (dir) => {
      const prog = `${dir}/probe.vl`;
      await Deno.writeTextFile(
        prog,
        "const a: i32[] = [1, 2, 3]\nprint(a[7])\n",
      );
      const r = await vl(["run", prog]);
      if (/<wasm function \d+>/.test(r.err)) {
        throw new Error(`a frame is still an anonymous index\n${r.err}`);
      }
      if (!/vl!__start__/.test(r.err)) {
        throw new Error(`want the start frame named __start__\n${r.err}`);
      }
    });
  },
});

Deno.test({
  name:
    "vl-compiler-trap-banner: a trap inside a declared function still names the function",
  ignore: !ENABLED,
  fn: async () => {
    await withDir(async (dir) => {
      const prog = `${dir}/probe.vl`;
      await Deno.writeTextFile(
        prog,
        "function boom(xs: i32[]): i32 {\n  return xs[7]\n}\n" +
          "const a: i32[] = [1, 2, 3]\nprint(boom(a))\n",
      );
      const r = await vl(["run", prog]);
      if (/<wasm function \d+>/.test(r.err)) {
        throw new Error(`a frame is still an anonymous index\n${r.err}`);
      }
      if (!/vl!boom/.test(r.err) || !/vl!__start__/.test(r.err)) {
        throw new Error(
          `want both frames named (boom, then __start__)\n${r.err}`,
        );
      }
    });
  },
});

Deno.test({
  name:
    "vl-compiler-trap-banner: a compile DIAGNOSTIC is not a compiler crash — exit 1, no banner",
  ignore: !ENABLED,
  fn: async () => {
    await withDir(async (dir) => {
      const prog = `${dir}/probe.vl`;
      await Deno.writeTextFile(prog, USER_PARSE_ERROR);
      // A non-zero rc out of `compileSrc` is the compiler REPORTING on the program.
      // It reaches `report` through the same function as the trap, so it is the
      // control that proves attribution is not "anything that came back unhappy".
      const r = await vl(["run", prog, "--compiler", COMPILER]);
      if (r.code !== 1) {
        throw new Error(
          `want exit 1 for a parse error, got ${r.code}\n${r.err}`,
        );
      }
      if (banner(r).length !== 0) {
        throw new Error(
          `a parse error must not print the compiler-bug banner\n${r.err}`,
        );
      }
      if (!/parse error/.test(r.err)) {
        throw new Error(`the diagnostic rendering changed\n${r.err}`);
      }
    });
  },
});

Deno.test({
  name:
    "vl-compiler-trap-banner: a trapping TEST is the program's failure, not the compiler's",
  ignore: !ENABLED,
  fn: async () => {
    // `vl test` runs user modules inside the same process that drives the
    // compiler, so it is the one command where the two instances interleave.
    const r = await vl([
      "test",
      `${ROOT}/tests/fixtures/vl-test/trap.test.vl`,
      "--compiler",
      COMPILER,
    ]);
    if (r.code !== 1) {
      throw new Error(
        `want exit 1 from a file with failing tests, got ${r.code}\n${r.err}`,
      );
    }
    if (banner(r).length !== 0) {
      throw new Error(
        `a trapping test must not be blamed on the compiler\n${r.err}${r.out}`,
      );
    }
    // The runner's report is a stderr stream (CMD_PRINT_ERR), so the failing
    // test's own trap text has to arrive there, beside where a banner would be.
    if (!/FAIL traps on an out-of-bounds index/.test(r.err)) {
      throw new Error(`the runner report changed\n${r.err}`);
    }
  },
});

// A COMPILER TRAP NAMES THE DECLARATION IT WAS ON (#11282). Frames from a seed built without
// names are `<wasm function N>`, so on a large program the banner's `file:line (name)` line is the
// only way to a repro. The program is #11280's, whose real trap (fixed by #11306) was in `collectS`
// on `Node`; `$VL_TEST_COMPILER_TRAP=1` plants a trap at that same place, so the pin outlives the fix.
const ISSUE_11280 =
  'type State = "a" | "b"\ntype Node = { state: State, kids: Node[] }\n';
const TRAP_ON = { VL_TEST_COMPILER_TRAP: "1" };

Deno.test({
  name:
    "vl-compiler-trap-banner: a compiler trap names the declaration being compiled",
  ignore: !ENABLED,
  fn: async () => {
    await withDir(async (dir) => {
      const prog = `${dir}/probe.vl`;
      await Deno.writeTextFile(prog, ISSUE_11280);
      const want = `while compiling ${prog}:2 (Node)`;
      for (
        const cmd of [
          ["build", prog, "-o", `${dir}/probe.wasm`],
          ["run", prog],
          ["check", "--codegen", prog],
        ]
      ) {
        const r = await vl([...cmd, "--compiler", COMPILER], TRAP_ON);
        if (r.code !== EXIT_COMPILER_BUG || banner(r).length !== 1) {
          throw new Error(
            `vl ${cmd[0]}: want the compiler-bug banner and exit 70\n${r.err}`,
          );
        }
        if (!r.err.includes(want)) {
          throw new Error(`vl ${cmd[0]}: want \`${want}\`\n${r.err}`);
        }
      }
      // The control: unarmed, the same program builds.
      const ok = await vl([
        "build",
        prog,
        "-o",
        `${dir}/probe.wasm`,
        "--compiler",
        COMPILER,
      ]);
      if (ok.code !== 0 || /^ +while compiling /m.test(ok.err)) {
        throw new Error(`unarmed, #11280's program should build\n${ok.err}`);
      }
    });
  },
});

Deno.test({
  name:
    "vl-compiler-trap-banner: a trap in an imported module names that module's file",
  ignore: !ENABLED,
  fn: async () => {
    await withDir(async (dir) => {
      await Deno.writeTextFile(
        `${dir}/shapes.vl`,
        "export " + ISSUE_11280.replace("\ntype", "\nexport type"),
      );
      const main = `${dir}/main.vl`;
      await Deno.writeTextFile(
        main,
        'import { Node } from "./shapes"\nconst n: Node[] = []\nprint(n.length)\n',
      );
      const r = await vl([
        "build",
        main,
        "-o",
        `${dir}/main.wasm`,
        "--compiler",
        COMPILER,
      ], TRAP_ON);
      if (
        r.code !== EXIT_COMPILER_BUG ||
        !r.err.includes("while compiling shapes.vl:2 (Node)")
      ) {
        throw new Error(`want the trap placed at shapes.vl:2 (Node)\n${r.err}`);
      }
    });
  },
});
