// Freshness gate for the CHECKED-IN copies of `std/*.vl`: each must equal, byte for byte,
// what `vl run scripts/gen-std.vl` writes from today's sources.
//
//   std/embedded.ts                      the LSP checkers (via `withStd`) and
//                                        the playground
//   scripts/vl-host/src/std_embedded.rs  the `vl` binary's own std, so a pinned
//                                        toolchain is ONE file
//   tools/vl/std_carried.vl              the same for the host in vl (tools/vl/driver.vl)
//   tools/vl/native_carried.vl           what it gives a program without a host, and a
//                                        wasm module on an engine
//   compiler/std_receivers.vl            std's receiver-style exports, which the
//                                        missing-import hint names
//
// One generator writes them all, so staleness is one failure and the editor and the CLI
// cannot end up disagreeing about std. It runs on the native `vl` and the seed, and skips
// with a build note when either is missing, except under SELFHOST_NATIVE_ALIGN=1. (Whether
// a BUILT `vl` carries the current copy is a different question — `tests/vl/std_cmd.test.vl`
// and ci-embed-seed ask that one.)
//
// Run: node --test tests/node/std_embedded.ts
// Fix: vl run scripts/gen-std.vl

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { STD_SOURCES } from "../../std/embedded.ts";
import { COMPILER, command, exists, nativeEnv, ROOT, VL } from "./support/tree.ts";

const ENABLED = exists(VL) && exists(COMPILER);
if (!ENABLED && process.env.SELFHOST_NATIVE_ALIGN === "1") {
  throw new Error(`SELFHOST_NATIVE_ALIGN=1 but the vl binary or the seed is missing: ${VL}, ${COMPILER}`);
}

/** `vl run scripts/gen-std.vl -- <args>` from the checkout root: its exit code and output. */
const genStd = (args: string[]): { code: number; out: string } => {
  const r = command(VL, {
    args: ["run", "scripts/gen-std.vl", "--compiler", COMPILER, "--", ...args],
    cwd: ROOT,
    // The generator runs `vl check --std-exports=` itself, on this same binary.
    env: nativeEnv({ NO_COLOR: "1", VL_BIN: VL }),
  });
  const dec = new TextDecoder();
  return { code: r.code, out: dec.decode(r.stdout) + dec.decode(r.stderr) };
};

/** The std hash `scripts/gen-std.vl` computes over the tree at `dir`. */
const genStdHash = (dir: string): string => {
  const r = genStd(["--hash", dir]);
  if (r.code !== 0) throw new Error(`gen-std --hash ${dir} exited ${r.code}:\n${r.out}`);
  return r.out.trim();
};

test("std's generated copies are fresh (regenerate with `vl run scripts/gen-std.vl`)", { skip: !ENABLED }, () => {
  const r = genStd(["--check"]);
  if (r.code !== 0) {
    throw new Error(
      `scripts/gen-std.vl --check exited ${r.code}: std/*.vl changed without regenerating ` +
        `(then scripts/refresh-compiler.sh, for compiler/std_receivers.vl):\n${r.out}`,
    );
  }
});

test("STD_SOURCES keys are well-formed std module keys", () => {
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
const hashOf = (modules: [string, string][]): string => {
  const dir = mkdtempSync(`${tmpdir()}/vl_std_hash_`);
  try {
    for (const [name, src] of modules) writeFileSync(`${dir}/${name}.vl`, src);
    return genStdHash(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test("the std hash is stable, and separates trees that differ by one byte", { skip: !ENABLED }, () => {
  const a: [string, string][] = [["array", "x"], ["fmt", "y"]];
  const first = hashOf(a);
  if (!/^[0-9a-f]{16}$/.test(first)) {
    throw new Error(`want 16 hex digits, got ${JSON.stringify(first)}`);
  }
  if (hashOf(a) !== first) throw new Error("the std hash is not deterministic");
  const others: [string, string][][] = [
    [["array", "x"], ["fmt", "z"]], // one byte of source
    [["array", "y"], ["fmt", "x"]], // the same bytes, differently placed
    [["arrays", "x"], ["fmt", "y"]], // one byte of NAME
    [["array", "x"]], // a module removed
  ];
  for (const other of others) {
    if (hashOf(other) === first) {
      throw new Error(`the std hash collided: ${JSON.stringify(other)} hashes as the control`);
    }
  }
});
