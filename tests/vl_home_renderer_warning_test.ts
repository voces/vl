// NATIVE `vl check --json` over the non-home `toString` warning (DECISIONS.md, "An
// interpolation hole over a user type calls the type's home renderer"). The corpus cannot pin
// it: the warning needs two modules, and a multi-file case skips the lint tier.
//
// The rows: a file that declares a `toString(self: P)` outside P's module AND interpolates a P
// is warned at the declaration; the same declaration in a file that interpolates no P is not.
//
// GATING: env-gated (`SELFHOST_NATIVE_ALIGN=1`) and requires the built binary and seed wasm.
//
// @test-timing native

import { COMPILER, exists, ROOT, VL } from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-home-renderer-warning] skipped — missing vl binary or seed wasm.");
}

type Diag = { severity: string; message: string };

const warningsOfFiles = async (files: Record<string, string>): Promise<string[]> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_home_renderer_" });
  try {
    for (const [name, src] of Object.entries(files)) {
      await Deno.writeTextFile(`${dir}/${name}`, src);
    }
    const { stdout } = await new Deno.Command(VL, {
      args: ["check", `${dir}/entry.vl`, "--json", "--compiler", COMPILER],
      stdout: "piped",
      stderr: "piped",
      env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: `${ROOT}/std` },
    }).output();
    const diags = JSON.parse(new TextDecoder().decode(stdout).trim()) as Diag[];
    return diags.filter((d) => d.severity === "warning").map((d) => d.message);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

const POINT = "export type P = { x: i32 }\n\n" +
  'function toString(self: P) { return if self.x > 0 { "home+" } else { "home" } }\n\n' +
  "export function mk(): P { return { x: 1 } }\n";

const WARNING = "this `toString(self: P)` is not `P`'s module's, so a hole over `P` in this " +
  "file calls that module's `toString`, not this one";

Deno.test({
  name: "home renderer: a non-home toString in a file that interpolates the type is warned",
  ignore: !ENABLED,
  fn: async () => {
    const got = await warningsOfFiles({
      "p.vl": POINT,
      "entry.vl": 'import { P, mk } from "./p"\n\n' +
        'function toString(self: P) { return if self.x > 0 { "mine+" } else { "mine" } }\n\n' +
        'const p = mk()\nprint(p.toString())\nprint("\\{p}")\n',
    });
    if (!got.includes(WARNING)) {
      throw new Error(`want the non-home warning\n  got ${JSON.stringify(got)}`);
    }
  },
});

Deno.test({
  name: "home renderer: a non-home toString in a file that interpolates no P is not warned",
  ignore: !ENABLED,
  fn: async () => {
    const got = await warningsOfFiles({
      "p.vl": POINT,
      "entry.vl": 'import { P, mk } from "./p"\n\n' +
        'function toString(self: P) { return if self.x > 0 { "mine+" } else { "mine" } }\n\n' +
        "const p = mk()\nprint(p.toString())\n",
    });
    if (got.includes(WARNING)) {
      throw new Error(`want no non-home warning\n  got ${JSON.stringify(got)}`);
    }
  },
});
