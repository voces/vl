// A UNION PARAMETER HANDED ONE KNOWN MEMBER IS INSTANCED AT IT in every build, and every program
// prints at `-O` and `-O3` what its plain build prints.
//
// `tests/fixtures/opt-union-inst/` holds the pins: a parameter written, captured, recursed through,
// stored back into a union list, called from mixed callers, with code dead only in the copy, and
// two failing controls whose union the copy could not decide by the rep alone (a record member, an
// integer literal member). Each is built plain, at `-O` and at `-O3` and must print the same.
// `named-set.txt` lists the programs an unrestricted version of the pass broke (a different output
// or a lost build); each is built plain and at `-O` and must print the same, so a later widening of
// eligibility has to keep them running.
//
// @test-timing opt
import { ENABLED, ROOT, vl } from "./support/nativeRelease.ts";

const DIR = `${ROOT}/tests/fixtures/opt-union-inst`;
const PINS = [...Deno.readDirSync(DIR)]
  .map((e) => e.name)
  .filter((n) => n.endsWith(".vl"))
  .sort();
const NAMED = Deno.readTextFileSync(`${DIR}/named-set.txt`)
  .split("\n")
  .map((l) => l.trim())
  .filter((l) => l.length > 0);

// The program's stdout and exit code at `rung` ("" for plain), or the build's failure.
const runAt = async (
  src: string,
  rung: string,
  tmp: string,
): Promise<string> => {
  const out = `${tmp}/m${rung}.wasm`;
  const b = await vl(["build", src, ...(rung === "" ? [] : [rung]), "-o", out]);
  if (b.code !== 0) {
    return `build failed: ${b.err.trim().split("\n")[0]}`;
  }
  const r = await vl(["run", out]);
  return `${r.out}rc=${r.code}`;
};

const sameAtRungs = (src: string, rungs: string[]) => async () => {
  const tmp = await Deno.makeTempDir();
  try {
    const want = await runAt(src, "", tmp);
    if (want.startsWith("build failed")) {
      throw new Error(
        `${src}: the plain build fails, so this pins nothing: ${want}`,
      );
    }
    for (const rung of rungs) {
      const got = await runAt(src, rung, tmp);
      if (got !== want) {
        throw new Error(
          `${src} ${rung}: prints other than its plain build\n  want ${
            JSON.stringify(want)
          }\n  got  ${JSON.stringify(got)}`,
        );
      }
    }
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
};

for (const pin of PINS) {
  Deno.test({
    name: `union-member instancing pin prints its plain output: ${pin}`,
    ignore: !ENABLED,
    fn: sameAtRungs(`${DIR}/${pin}`, ["-O", "-O3"]),
  });
}

for (const cell of NAMED) {
  Deno.test({
    name:
      `union-member instancing named set prints its plain output at -O: ${cell}`,
    ignore: !ENABLED,
    fn: sameAtRungs(`${ROOT}/${cell}`, ["-O"]),
  });
}
