// The SENTENCE a module global read or written before its initializer ran prints before it
// aborts (D2652, D2654), and the one a closure-shared local with no initializer prints when a
// closure reads it before its first write (D2340, D16023).
//
// The corpus `@trap` directive sees only the abort, and before the guard a non-null reference
// global already aborted (an anonymous `null reference`), so its fixture reads the same either
// way. This file pins WHAT each one says: the global, where it is declared, and the function
// that read it. The witnesses are the corpus files themselves, run rather than retyped.
//
// GATING: env-gated (`SELFHOST_NATIVE_ALIGN=1`) and needs the built binary plus the seed;
// absent either, every case registers as ignored.
//
// @test-timing native

import { holdoutCheck } from "./support/holdouts.ts";
import { COMPILER, ROOT, VL, exists, seedEnv } from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn(
    "[global-read-before-init-message] skipped — missing vl binary or seed wasm.",
  );
}

const runCase = async (
  name: string,
): Promise<{ code: number; out: string; err: string }> => {
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args: ["run", `${ROOT}/tests/cases/${name}`, "--compiler", COMPILER],
    stdout: "piped",
    stderr: "piped",
    cwd: ROOT,
    env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: `${ROOT}/std`, ...seedEnv() },
    clearEnv: true,
  }).output();
  return { code, out: new TextDecoder().decode(stdout), err: new TextDecoder().decode(stderr) };
};

// Each file's whole stdout: the guard fires before the first `print` completes, so nothing
// the program would have printed from the zero default reaches the output.
const CASES: [string, string][] = [
  [
    "closures/shared-let-read-early-traps-record.vl",
    "`p` read before it is assigned\n",
  ],
  [
    "closures/shared-let-read-early-traps-function.vl",
    "`f` read before it is assigned\n",
  ],
  [
    "closures/shared-let-read-early-traps-union.vl",
    "`u` read before it is assigned\n",
  ],
  [
    "closures/shared-let-read-early-traps-value-union.vl",
    "`u` read before it is assigned\n",
  ],
  [
    "closures/shared-let-read-early-traps-list.vl",
    "`u` read before it is assigned\n",
  ],
  [
    "closures/shared-let-read-early-traps-map.vl",
    "`u` read before it is assigned\n",
  ],
  [
    "closures/shared-let-read-early-traps-nullable.vl",
    "`u` read before it is assigned\n",
  ],
  [
    "closures/shared-let-read-early-traps-i32.vl",
    "`u` read before it is assigned\n",
  ],
  [
    "closures/shared-let-read-early-traps-string.vl",
    "`u` read before it is assigned\n",
  ],
  [
    "globals/read-before-init-scalar-traps.vl",
    "`n` read before its initializer ran (line 7), via rn\n",
  ],
  [
    "globals/read-before-init-string-traps.vl",
    "`ls` read before its initializer ran (line 7), via rs\n",
  ],
  [
    "globals/read-before-init-nullable-traps.vl",
    "`g` read before its initializer ran (line 7), via r\n",
  ],
  [
    "globals/read-before-init-via-closure-traps.vl",
    "`g` read before its initializer ran (line 7), via a closure\n",
  ],
  [
    "globals/read-before-init-in-loop-traps.vl",
    "`g` read before its initializer ran (line 8), via r1\n",
  ],
  [
    "globals/read-before-init-from-initializer-traps.vl",
    "`g` read before its initializer ran (line 7), via r\n",
  ],
  // A write the initializer would overwrite says so too (D2654).
  [
    "globals/write-before-init-traps.vl",
    "`n` written before its initializer ran (line 7), via setN\n",
  ],
  [
    "globals/write-before-init-via-closure-traps.vl",
    "`s` written before its initializer ran (line 8), via a closure\n",
  ],
  // A folded `let` has no start-time store, so only its writes are guarded.
  [
    "globals/write-before-folded-let-traps.vl",
    "`g` written before its initializer ran (line 7), via setG\n",
  ],
  // A folded record is built at instantiation; mutating it early goes through a guarded read.
  [
    "globals/mutate-folded-let-record-field-traps.vl",
    "`g` read before its initializer ran (line 11), via w\n",
  ],
  // A `let` with no initializer holds its value after the first statement that assigns it on
  // every path (D14360).
  [
    "globals/read-before-assign-scalar-traps.vl",
    "`i` read before its initializer ran (line 6), via readI\n",
  ],
  [
    "globals/read-before-assign-string-traps.vl",
    "`s` read before its initializer ran (line 6), via readS\n",
  ],
  [
    "globals/read-before-assign-from-initializer-traps.vl",
    "`n` read before its initializer ran (line 5), via rd\n",
  ],
  [
    "globals/read-before-assign-past-guarded-global-traps.vl",
    "`n` read before its initializer ran (line 10), via rd\n",
  ],
  [
    "globals/read-unassigned-at-top-level-traps.vl",
    "`n` read before its initializer ran (line 5), via rd\n",
  ],
  // D30's recursion witness: it must still compile, and running it now writes early.
  [
    "maps/inferred-map-return-recursion-write-before-init.vl",
    "`gc` written before its initializer ran (line 15), via fc\n",
  ],
];

for (const [name, want] of CASES) {
  Deno.test({
    name: `a global read before its initializer names itself: ${name}`,
    ignore: !ENABLED,
    fn: async () => {
      const { code, out, err } = await runCase(name);
      const held = holdoutCheck(`tests/cases/${name}`, code !== 0, err);
      if (held !== null) {
        if (held !== "") throw new Error(held);
        return;
      }
      if (code === 0) {
        throw new Error(
          `${name} exited 0 — the early read was not refused.\n` +
            `  stdout: ${JSON.stringify(out)}`,
        );
      }
      // The reason is the trap's, so it heads stderr and stdout holds nothing (D6.1).
      if (out !== "" || !err.startsWith(want)) {
        throw new Error(
          `${name} trapped without its exact message on stderr.\n` +
            `  want stdout: "" and stderr starting ${JSON.stringify(want)}\n` +
            `  got stdout:  ${JSON.stringify(out)}\n` +
            `  got stderr:  ${JSON.stringify(err.slice(0, 200))}`,
        );
      }
    },
  });
}
