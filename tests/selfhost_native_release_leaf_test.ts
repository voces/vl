// `-O` INLINES LEAF HELPERS (plumb PL-027; DECISIONS.md, "`-O` inlines leaf helpers").
//
// Binaryen's `-O` inlines a multi-caller function only at size 2 or less, so a helper like
// `rg(i) = __load_i64__(CTX + i * 8)` stayed a call at every use — thousands per plumb unit,
// and 13.6% of its V8 profile — while `-O3` inlined it. The host now raises the size for `-O`
// alone. What is pinned here is that SHAPE: no call to any of the fixture's three helpers
// survives `-O` (or `-O3`), and the program's output is unchanged. A timing cannot be gated.
//
// The CONTROL runs a bare binaryen `-O` and must find the calls kept: otherwise a fixture
// binaryen would inline anyway passes whether or not the host passes the size.
//
// The second test is plumb PL-053's shape (DECISIONS.md, "`-O` inlines a fast path"): a
// NaN-exact float helper, an operation plus a branch to an out-of-line `nan32`, is inlined at
// `-O`, and every result keeps the exact NaN bits the unoptimized module prints.
//
// @test-timing opt
import {
  ENABLED,
  logsOf,
  ROOT,
  rustList,
  vl,
  vlList,
  WASM_DIS,
  WASM_OPT,
} from "./support/nativeRelease.ts";

const SRC = `${ROOT}/tests/fixtures/opt-leaf/leaf-helpers.vl`;
const HELPERS = ["st8", "rg", "sr"];

// The named functions still called in a `--names` disassembly. A `--names` function is
// `$<name>@<line>`.
const callsTo = (wat: string, names: string[]): string[] =>
  [...wat.matchAll(/\((?:return_)?call \$([A-Za-z0-9_]+)[@$\s)]/g)]
    .map((m) => m[1])
    .filter((n) => names.includes(n));
const helperCalls = (wat: string): string[] => callsTo(wat, HELPERS);

const run = async (bin: string, args: string[]) => {
  const p = await new Deno.Command(bin, {
    args,
    stdout: "piped",
    stderr: "piped",
  }).output();
  const dec = new TextDecoder();
  return { code: p.code, out: dec.decode(p.stdout), err: dec.decode(p.stderr) };
};

Deno.test({
  name:
    "native-release: -O inlines a five-to-seven-instruction leaf helper at every call site",
  ignore: !ENABLED,
  fn: async () => {
    const want = logsOf(Deno.readTextFileSync(SRC));
    const tmp = await Deno.makeTempDir();
    try {
      for (const rung of ["-O", "-O3"]) {
        const out = `${tmp}/m${rung}.wasm`;
        const b = await vl(["build", SRC, rung, "--names", "--wat", "-o", out]);
        if (b.code !== 0) {
          throw new Error(`${rung}: vl build failed: ${b.err.trim()}`);
        }
        const left = helperCalls(Deno.readTextFileSync(`${tmp}/m${rung}.wat`));
        if (left.length !== 0) {
          throw new Error(
            `${rung}: leaf helpers are still called\n` +
              `  want: no call to ${
                HELPERS.join(", ")
              }\n  got:  ${left.length} (${left.join(", ")})`,
          );
        }
        const r = await vl(["run", out]);
        const got = r.out.replace(/\n$/, "").split("\n");
        if (r.code !== 0 || JSON.stringify(got) !== JSON.stringify(want)) {
          throw new Error(
            `${rung}: want ${JSON.stringify(want)}, got ${
              JSON.stringify(got)
            } rc=${r.code}`,
          );
        }
      }

      // CONTROL: binaryen's own `-O`, without the host's size, keeps every helper a call.
      const mainRs = Deno.readTextFileSync(
        `${ROOT}/scripts/vl-host/src/main.rs`,
      );
      const features = rustList(mainRs, "BINARYEN_FEATURES");
      if (
        !vlList("OPT_PASSES").includes(
          "--always-inline-max-function-size",
        )
      ) {
        throw new Error(
          "OPT_PASSES no longer raises --always-inline-max-function-size",
        );
      }
      // The control's input is the module the `-O` path hands binaryen, captured by a stand-in
      // `wasm-opt` that copies its first input through: a plain build is a different module,
      // since the IR inliner copies leaves where no `-O` follows (D18342).
      const plain = `${tmp}/plain.wasm`;
      const shim = `${tmp}/capture-wasm-opt.sh`;
      Deno.writeTextFileSync(
        shim,
        `#!/usr/bin/env bash\nin=""; out=""; prev=""\n` +
          `for a in "$@"; do\n` +
          `  if [ "$prev" = "-o" ]; then out="$a"; elif [ -z "$in" ] && [ -f "$a" ]; then in="$a"; fi\n` +
          `  prev="$a"\ndone\n` +
          `[ -f "${plain}" ] || cp "$in" "${plain}"\n[ -n "$out" ] && cp "$in" "$out"\nexit 0\n`,
      );
      Deno.chmodSync(shim, 0o755);
      const b = await vl([
        "build",
        SRC,
        "-O",
        "--names",
        "-o",
        `${tmp}/captured.wasm`,
      ], {
        VL_WASM_OPT: shim,
        VL_COMPILE_CACHE: "0",
      });
      if (b.code !== 0 || !Deno.statSync(plain).isFile) {
        throw new Error(`control capture build failed: ${b.err.trim()}`);
      }
      const opt = await run(WASM_OPT, [
        plain,
        "-g",
        "-O",
        ...features,
        "-o",
        `${tmp}/c.wasm`,
      ]);
      if (opt.code !== 0) {
        throw new Error(`control wasm-opt failed: ${opt.err.trim()}`);
      }
      const dis = await run(WASM_DIS, [`${tmp}/c.wasm`, ...features]);
      const kept = new Set(helperCalls(dis.out));
      const missing = HELPERS.filter((h) => !kept.has(h));
      if (missing.length !== 0) {
        throw new Error(
          `CONTROL — a bare -O already inlines ${
            missing.join(", ")
          }, so this fixture no longer\n` +
            "  exercises the host's inline size; give the helper a shape binaryen keeps as a call",
        );
      }
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
});

const NAN_SRC = `${ROOT}/tests/fixtures/opt-leaf/nan-exact.vl`;
const FAST = ["fadd32", "fsub32", "fmul32", "fdiv32", "fadd64", "fmul64"];
const SLOW = ["nan32", "nan64"];

Deno.test({
  name:
    "native-release: -O inlines a NaN-exact float helper and keeps every NaN payload",
  ignore: !ENABLED,
  fn: async () => {
    const want = logsOf(Deno.readTextFileSync(NAN_SRC));
    const tmp = await Deno.makeTempDir();
    try {
      // The unoptimized module is the reference the @log lines were taken from.
      const plain = `${tmp}/plain.wasm`;
      const b0 = await vl(["build", NAN_SRC, "--names", "-o", plain]);
      if (b0.code !== 0) {
        throw new Error(`plain vl build failed: ${b0.err.trim()}`);
      }
      const opt1 = `${tmp}/o.wasm`;
      const b1 = await vl([
        "build",
        NAN_SRC,
        "-O",
        "--names",
        "--wat",
        "-o",
        opt1,
      ]);
      if (b1.code !== 0) {
        throw new Error(`-O: vl build failed: ${b1.err.trim()}`);
      }
      const wat = Deno.readTextFileSync(`${tmp}/o.wat`);
      const left = callsTo(wat, FAST);
      if (left.length !== 0) {
        throw new Error(
          `-O: NaN-exact helpers are still called\n  want: no call to ${
            FAST.join(", ")
          }\n  got:  ${left.length} (${[...new Set(left)].join(", ")})`,
        );
      }
      const slow = new Set(callsTo(wat, SLOW));
      if (slow.size !== SLOW.length) {
        throw new Error(
          `-O: the slow path should stay out of line\n  want: calls to ${
            SLOW.join(", ")
          }\n  got:  ${[...slow].join(", ") || "none"}`,
        );
      }
      for (const [label, mod] of [["unoptimized", plain], ["-O", opt1]]) {
        const r = await vl(["run", mod]);
        const got = r.out.replace(/\n$/, "").split("\n");
        if (r.code !== 0 || JSON.stringify(got) !== JSON.stringify(want)) {
          throw new Error(
            `${label}: want ${JSON.stringify(want)}, got ${
              JSON.stringify(got)
            } rc=${r.code}`,
          );
        }
      }

      // CONTROL: PL-027's size of 8 keeps the helpers a call, so this fixture needs the raise.
      const features = rustList(
        Deno.readTextFileSync(`${ROOT}/scripts/vl-host/src/main.rs`),
        "BINARYEN_FEATURES",
      );
      const opt = await run(WASM_OPT, [
        plain,
        "-g",
        "--always-inline-max-function-size",
        "8",
        "-O",
        ...features,
        "-o",
        `${tmp}/c.wasm`,
      ]);
      if (opt.code !== 0) {
        throw new Error(`control wasm-opt failed: ${opt.err.trim()}`);
      }
      const dis = await run(WASM_DIS, [`${tmp}/c.wasm`, ...features]);
      const kept = new Set(callsTo(dis.out, FAST));
      const missing = FAST.filter((h) => !kept.has(h));
      if (missing.length !== 0) {
        throw new Error(
          `CONTROL — size 8 already inlines ${
            missing.join(", ")
          }, so this fixture no longer\n` +
            "  exercises the raised size; give the helper a shape size 8 keeps as a call",
        );
      }
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
});
