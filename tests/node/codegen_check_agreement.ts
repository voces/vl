// `vl check --codegen` and `vl check --batch` agree with what `vl build`/`vl run` do on the same
// program alone, graded through the seed's `compile` surface (the path `--codegen` takes).
//
//   * An emitter mark naming the right-hand side of the last assignment lowered must not
//     survive into the next program on the same instance, where the same node index names an
//     unrelated atom; otherwise a batch's verdict on a program depends on what came before.
//   * Emit passes re-enter the checker, and a diagnostic raised there, which never fails a
//     build, must not be reported by `--codegen` (or the editor's compile) as a type error.
//
// Run with:  node --test tests/node/codegen_check_agreement.ts

import { statSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { nativeRun } from "./support/nativeRun.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";

const SEED = fileURLToPath(new URL("../../build/vl-compiler.wasm", import.meta.url));
const ignore = (() => {
  try {
    statSync(SEED);
    return false;
  } catch {
    return true;
  }
})();
const noSiblings = () => undefined;

// Each lowers an assignment before `VICTIM` is compiled.
const BEFORE: Record<string, string> = {
  "union-with-record": `type Rec = { x: i32 }
let v: Rec | string | null = null
v = "s"
if v is Rec { print(v.x) } else { print(v) }
`,
  "nullable-list-slot": `const g: (i32 | null)[] = [null]
g[0] = 7
const h = () => g[0] ?? 0
print(h())
`,
  "litunion-in-generic": `type K = "a" | "b"
function g<T>(x: T) {
  let s: K | null = null
  s = x
  print(s ?? "n")
}
const v: K | null = null
g(v)
`,
};

const VICTIM = `type K = "a" | "b"
type L = "c" | "d"
function F<A, B>(a: A, b: B): A | B { return a }
function g(kl: K | L | null) {
  const u = F(kl, "q")
  print(u == null)
}
g("c")
g(null)
`;

const errors = (ds: { severity: string; message: string }[]) =>
  ds.filter((d) => d.severity === "error").map((d) => d.message).join(" | ");

test("codegen agreement: a program compiles the same after an earlier program's assignment", { skip: ignore }, async () => {
    const fresh = loadWasmChecker(SEED, () => {})!;
    const want = await fresh.compile(VICTIM, "/tmp/victim.vl", noSiblings);
    if (want.bytes === undefined || errors(want.diagnostics) !== "") {
      throw new Error(
        `VICTIM alone: want a module and no error, got ${
          errors(want.diagnostics)
        }`,
      );
    }
    for (const [row, src] of Object.entries(BEFORE)) {
      const shared = loadWasmChecker(SEED, () => {})!;
      await shared.compile(src, "/tmp/before.vl", noSiblings);
      const got = await shared.compile(VICTIM, "/tmp/victim.vl", noSiblings);
      const same = got.bytes !== undefined &&
        got.bytes.length === want.bytes.length &&
        got.bytes.every((b, i) => b === want.bytes![i]);
      if (!same || errors(got.diagnostics) !== "") {
        throw new Error(
          `VICTIM after ${row} on one instance: want the module it emits alone ` +
            `(${want.bytes.length} bytes, no error), got ` +
            `${
              got.bytes === undefined
                ? "no module"
                : got.bytes.length + " bytes"
            } and ` +
            `"${errors(got.diagnostics)}"`,
        );
      }
    }
  });

// Programs `vl check` accepts and `vl run` runs, whose emit re-enters the checker.
const RUNS: { row: string; src: string; want: string[] }[] = [
  {
    row: "generic-method-on-record",
    src: `type Circle = { r: f64 }
type Showable = { toString(): string }
function toString(self: Circle) {
  if self.r > 0.0 { return "C" }
  return "c"
}
function describe<T: Showable>(x: T) { return "<" + x.toString() + ">" }
print(describe({ r: 1.0 }))
`,
    want: ["<C>"],
  },
  {
    row: "nullable-closure-result-in-generic",
    src: `function len<T>(f: () => T | null) {
  const t = f()
  return if t == null { 0 } else { 1 }
}
function outer<T>(x: T) {
  print(len(() => x))
}
outer(null)
`,
    want: ["0"],
  },
];

test("codegen agreement: an emit pass's checker re-entry reports nothing a build ignores", { skip: ignore }, async () => {
    for (const { row, src, want } of RUNS) {
      const c = loadWasmChecker(SEED, () => {})!;
      const checked = errors(await c.check(src, "/tmp/p.vl", noSiblings));
      if (checked !== "") {
        throw new Error(
          `${row}: precondition, want vl check clean, got ${checked}`,
        );
      }
      const r = await c.compile(src, "/tmp/p.vl", noSiblings);
      if (r.bytes === undefined || errors(r.diagnostics) !== "") {
        throw new Error(
          `${row}: want the codegen check clean, as the build is, got ` +
            `${r.bytes === undefined ? "no module" : "a module"} and "${
              errors(r.diagnostics)
            }"`,
        );
      }
      const ran = await nativeRun(r.bytes);
      if (ran.kind !== "ran") {
        throw new Error(`${row}: want the module to run, it ${ran.kind}: ${ran.message}`);
      }
      const logs = ran.logs;
      if (JSON.stringify(logs) !== JSON.stringify(want)) {
        throw new Error(
          `${row}: want output ${JSON.stringify(want)}, got ${
            JSON.stringify(logs)
          }`,
        );
      }
    }
  });
