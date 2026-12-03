// THE TYPE CENSUS READS A MONO FRAME WHERE EMISSION DOES — the control for `inst_ty_census.vl`'s
// frame reads. In `run<T>` of the fixture, the lambda's alias `g` is a node the three instances
// share, and each instance's frame records it at its own signature. A census that reads a frame
// at the wrong id answers the column at all three, so this asserts three distinct `frameown` rows.

// GATING: the census is the TOOLING compiler's (`compiler/entry_tooling.vl`): gate.sh builds it once
// and passes `$VL_TOOLING_COMPILER` when the diff touches INST's surface
// (`scripts/tooling-surface.sh inst-census`); the Sweep workflow's nightly runs it always. By hand:
// `vl build compiler/entry_tooling.vl -o /tmp/t.wasm`, then
// `VL_TOOLING_COMPILER=/tmp/t.wasm deno test -A tests/vl_inst_ty_census_frame_test.ts`.

import { exists, ROOT, seedPresent } from "./support/tree.ts";

const VL = `${ROOT}/scripts/vl-host/target/release/vl`;
const TOOLING = Deno.env.get("VL_TOOLING_COMPILER") ?? "";
const ENABLED = exists(VL) && TOOLING !== "" && exists(TOOLING);
if (!ENABLED) {
  console.warn(
    "[ty-census] skipped — needs the tooling compiler ($VL_TOOLING_COMPILER)",
  );
}
const FIXTURE =
  "tests/cases/closures/hole-fn-list-alias-in-generic-at-instance-type.vl";

// The default seed carries no census: the knob is refused out loud, never answered with nothing.
Deno.test({
  name:
    "type census: the default seed refuses $VL_TY_CENSUS, naming the tooling compiler",
  ignore: !(exists(VL) && seedPresent(`${ROOT}/build/vl-compiler.wasm`)),
}, async () => {
  const { code, stderr } = await new Deno.Command(VL, {
    args: [
      "build",
      FIXTURE,
      "--compiler",
      "build/vl-compiler.wasm",
      "-o",
      "/dev/null",
    ],
    cwd: ROOT,
    env: { VL_TY_CENSUS: "1", VL_STD: `${ROOT}/std` },
    stdout: "null",
    stderr: "piped",
  }).output();
  const err = new TextDecoder().decode(stderr);
  if (code === 0 || !err.includes("needs the tooling compiler")) {
    throw new Error(
      `want a non-zero exit naming the tooling compiler, got ${code}\n${err}`,
    );
  }
});

Deno.test({
  name: "type census: a shared node's frame read differs per instance",
  ignore: !ENABLED,
}, async () => {
  const { code, stderr } = await new Deno.Command(VL, {
    args: [
      "build",
      FIXTURE,
      "--compiler",
      TOOLING,
      "-o",
      "/dev/null",
    ],
    cwd: ROOT,
    env: { VL_TY_CENSUS: "1", VL_STD: `${ROOT}/std` },
    stdout: "null",
    stderr: "piped",
  }).output();
  const err = new TextDecoder().decode(stderr);
  if (code !== 0) throw new Error(`want exit 0, got ${code}\n${err}`);
  // `frameown	n<node>	k<key>	live=<type>	column=<type>`: a shared node its frame records apart
  // from the template's column.
  const byNode = new Map<string, Set<string>>();
  for (const line of err.split("\n")) {
    const f = line.split(": ").slice(1).join(": ").split("\t");
    if (f[0] !== "frameown") continue;
    const s = byNode.get(f[1]) ?? new Set<string>();
    s.add(f[3]);
    s.add(f[4].replace(/^column=/, "live="));
    byNode.set(f[1], s);
  }
  const want = [
    "live=(boolean) => boolean",
    "live=(i32) => i32",
    "live=(string) => string",
  ].join(" | ");
  const got = [...byNode.values()].map((s) => [...s].sort().join(" | "));
  if (!got.includes(want)) {
    throw new Error(
      `want a shared node read as ${want}\n  got:\n${got.join("\n")}`,
    );
  }
});
