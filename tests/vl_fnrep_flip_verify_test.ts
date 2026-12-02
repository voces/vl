// FNREP R2a's flipped dispatch and verifier rule 11. `$VL_TEST_FNREP_FAULT=1` turns the override
// on and `6` off, whatever the build's default: the classes below (three members and two) are called through the IR's own dispatch (a valued call and a
// statement call) and the program prints what it prints with the override off. Faults 2 (an arm
// dropped) and 3 (an arm built at another member's unit) must be refused by rule 11 as an internal
// compiler error, fault 4 (a unit left out of the rebuild) by the call-type assert, and fault 5 (a
// dispatch the builder fails) as an internal compiler error under rule 11. No assertion
// library, per CLAUDE.md.
//
// GATING: env-gated (`SELFHOST_NATIVE_ALIGN=1`) + needs the built binary + seed.
//
// @test-timing native

import { COMPILER, exists, nativeEnv, VL } from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn(
    "[vl-fnrep-flip-verify] skipped: missing vl binary or seed wasm.",
  );
}

const SRC = `let seen = 0
function note(x: i32): i32 {
  seen = seen + x
  return x
}
function inc(x: i32): i32 { return x + 1 }
function dbl(x: i32): i32 { return x * 2 }
function both(g: (i32) => i32, x: i32) {
  const r = g(x)
  print(r)
}
function each(h: (i32) => i32, x: i32) { h(x) }
function main() {
  both(note, 4)
  both(inc, 4)
  both(dbl, 4)
  each(note, 2)
  each(inc, 2)
  print(seen)
}
main()
`;
const WANT = "4\n5\n8\n6";

type Res = { code: number; out: string; err: string };

const run = async (
  fault: string,
  extra: Record<string, string> = {},
): Promise<Res> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_fnrep_flip_verify_" });
  try {
    const p = `${dir}/t.vl`;
    await Deno.writeTextFile(p, SRC);
    const { code, stdout, stderr } = await new Deno.Command(VL, {
      args: ["run", p, "--compiler", COMPILER],
      stdout: "piped",
      stderr: "piped",
      env: nativeEnv({
        NO_COLOR: "1",
        VL_NO_CACHE: "1",
        VL_TEST_FNREP_FAULT: fault,
        ...extra,
      }),
    }).output();
    return {
      code,
      out: new TextDecoder().decode(stdout),
      err: new TextDecoder().decode(stderr),
    };
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

// Whether the host passes the knob on: a host built before it ignores it, and the override never
// runs. The decide row then re-types nothing.
let knob: boolean | null = null;
const knobHeld = async (): Promise<boolean> => {
  if (knob === null) {
    const r = await run("1", { VL_FNREP_SHADOW: "1", VL_IR_SHADOW: "1" });
    knob = /fnrep decide .* retyped=2 /.test(r.err);
    if (!knob) {
      console.warn(
        "[vl-fnrep-flip-verify] skipped: the vl host predates VL_TEST_FNREP_FAULT.",
      );
    }
  }
  return knob;
};

Deno.test({
  name:
    "fnrep flip: the override's dispatch runs as the program does without it",
  ignore: !ENABLED,
  fn: async () => {
    if (!(await knobHeld())) return;
    for (const fault of ["", "1", "6"]) {
      const r = await run(fault);
      if (r.code !== 0 || r.out.trim() !== WANT) {
        throw new Error(
          `fault="${fault}": want rc 0 printing ${
            JSON.stringify(WANT)
          }, got rc ${r.code}: ${r.out}${r.err}`,
        );
      }
    }
  },
});

Deno.test({
  name:
    "fnrep flip: the call-type assert refuses a unit left out of the rebuild",
  ignore: !ENABLED,
  fn: async () => {
    if (!(await knobHeld())) return;
    const r = await run("4");
    const msg = "after R2a's rebuild, function";
    if (r.code === 0 || !r.err.includes(msg)) {
      throw new Error(
        `fault=4: want the assert (${msg}), got rc ${r.code}: ${r.out}${r.err}`,
      );
    }
  },
});

Deno.test({
  name:
    "fnrep flip: a flipped dispatch the builder cannot build is an internal compiler error",
  ignore: !ENABLED,
  fn: async () => {
    if (!(await knobHeld())) return;
    const r = await run("5");
    const msg =
      "breaks verifier rule 11 (a flipped dispatch the builder cannot build)";
    if (
      r.code === 0 || !r.err.includes("internal compiler error") ||
      !r.err.includes(msg)
    ) {
      throw new Error(
        `fault=5: want the ICE (${msg}), got rc ${r.code}: ${r.out}${r.err}`,
      );
    }
  },
});

Deno.test({
  name:
    "fnrep flip: rule 11 refuses a dispatch missing an arm or calling the wrong unit",
  ignore: !ENABLED,
  fn: async () => {
    if (!(await knobHeld())) return;
    const want: Record<string, string> = {
      "2": "members before its last",
      "3": "calls unit",
    };
    for (const [fault, msg] of Object.entries(want)) {
      const r = await run(fault);
      if (r.code === 0) {
        throw new Error(`fault=${fault}: want a refusal, got rc 0: ${r.out}`);
      }
      if (!r.err.includes("breaks verifier rule 11") || !r.err.includes(msg)) {
        throw new Error(
          `fault=${fault}: want rule 11 (${msg}), got: ${r.err}`,
        );
      }
    }
  },
});
