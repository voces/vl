// Freshness gate for the CHECKED-IN copies of `std/*.vl`: each must equal, byte for byte,
// what `vl run scripts/gen-std.vl` writes from today's sources.
//
//   std/embedded.ts                      the LSP checkers (via `withStd`) and
//                                        the playground (docs/std-design.md D3)
//   scripts/vl-host/src/std_embedded.rs  the `vl` binary's own std, so a pinned
//                                        toolchain is ONE file (D1573)
//   compiler/std_receivers.vl            std's receiver-style exports, which the
//                                        missing-import hint names (D3122)
//
// One generator writes all three, so staleness is one failure and the editor and the CLI
// cannot end up disagreeing about std. It runs on the native `vl` and the seed, and skips
// with a build note when either is missing, except under SELFHOST_NATIVE_ALIGN=1. (Whether
// a BUILT `vl` carries the current copy is a different question — `tests/vl_std_cmd_test.ts`
// and ci-embed-seed ask that one.)
//
// Run: deno test -A --no-check tests/vl_std_embedded_test.ts
// Fix: vl run scripts/gen-std.vl

import { STD_SOURCES } from "../std/embedded.ts";
import { genStd, genStdHash } from "./support/genStd.ts";
import { COMPILER, exists, seedPresent, VL } from "./support/tree.ts";

const ENABLED = exists(VL) && seedPresent(COMPILER);
if (!ENABLED) {
  console.warn(
    "[vl-std-embedded] skipped — missing vl binary or seed. Build:\n" +
      "  (cd scripts/vl-host && cargo build --release)\n  scripts/refresh-compiler.sh",
  );
}

Deno.test({
  name: "std's generated copies are fresh (regenerate with `vl run scripts/gen-std.vl`)",
  ignore: !ENABLED,
  fn: async () => {
    const r = await genStd(["--check"]);
    if (r.code !== 0) {
      throw new Error(
        `scripts/gen-std.vl --check exited ${r.code}: std/*.vl changed without regenerating ` +
          `(then scripts/refresh-compiler.sh, for compiler/std_receivers.vl):\n${r.out}`,
      );
    }
  },
});

Deno.test("STD_SOURCES keys are well-formed std module keys", () => {
  const keys = Object.keys(STD_SOURCES);
  if (keys.length === 0) throw new Error("embedded std map is empty");
  const SHAPE = /^std:[a-z0-9_]+(\/[a-z0-9_]+)*$/;
  for (const key of keys) {
    if (!SHAPE.test(key)) {
      throw new Error(`embedded key ${JSON.stringify(key)} is not a valid std module key`);
    }
  }
});

/** The std hash of a tree holding `modules` (name → source), written to a temp dir. */
const hashOf = async (modules: [string, string][]): Promise<string> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_std_hash_" });
  try {
    for (const [name, src] of modules) await Deno.writeTextFile(`${dir}/${name}.vl`, src);
    return await genStdHash(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

Deno.test({
  name: "the std hash is stable, and separates trees that differ by one byte",
  ignore: !ENABLED,
  fn: async () => {
    const a: [string, string][] = [["array", "x"], ["fmt", "y"]];
    const first = await hashOf(a);
    if (!/^[0-9a-f]{16}$/.test(first)) {
      throw new Error(`want 16 hex digits, got ${JSON.stringify(first)}`);
    }
    if (await hashOf(a) !== first) throw new Error("the std hash is not deterministic");
    const others: [string, string][][] = [
      [["array", "x"], ["fmt", "z"]], // one byte of source
      [["array", "y"], ["fmt", "x"]], // the same bytes, differently placed
      [["arrays", "x"], ["fmt", "y"]], // one byte of NAME
      [["array", "x"]], // a module removed
    ];
    for (const other of others) {
      if (await hashOf(other) === first) {
        throw new Error(`the std hash collided: ${JSON.stringify(other)} hashes as the control`);
      }
    }
  },
});
