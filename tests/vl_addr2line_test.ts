// `vl build --source-map` + `vl addr2line`: a trap's byte offset maps to the LINE that
// trapped, through -O/-O3 (D3561, sunpa SP-010). This file holds the cases that need no trap:
// without the flag no map or section is written, and an offset in no function has no answer.
// The cases that trap a module in a JS engine and map the offset it printed are
// `tests/node/addr2line.ts`, under `node --test`.
//
// GATING: as the `selfhost_native_release*` suites (`SELFHOST_NATIVE_ALIGN=1`, the binary,
// the seed and binaryen).
import {
  COMPILER,
  ENABLED,
  nativeEnv,
  ROOT,
  VL,
  WASM_OPT,
} from "./support/nativeRelease.ts";
import { slashed as slash } from "./support/filePath.ts";

// Real paths: the map names its sources relative to itself, which addr2line resolves.
const DIR = ENABLED
  ? slash(Deno.realPathSync(`${ROOT}/tests/fixtures/source-map`))
  : "";

const run = async (args: string[], stdin?: string) => {
  const p = new Deno.Command(VL, {
    args,
    stdin: stdin === undefined ? "null" : "piped",
    stdout: "piped",
    stderr: "piped",
    env: nativeEnv({ VL_WASM_OPT: WASM_OPT }),
  }).spawn();
  if (stdin !== undefined) {
    const w = p.stdin.getWriter();
    await w.write(new TextEncoder().encode(stdin));
    await w.close();
  }
  const { code, stdout, stderr } = await p.output();
  const dec = new TextDecoder();
  return { code, out: dec.decode(stdout), err: dec.decode(stderr) };
};

const build = async (src: string, out: string, flags: string[]) => {
  const r = await run([
    "build",
    src,
    "--compiler",
    COMPILER,
    "-o",
    out,
    ...flags,
  ]);
  if (r.code !== 0) {
    throw new Error(
      `vl build ${src} ${
        flags.join(" ")
      } failed (rc ${r.code}): ${r.err.trim()}`,
    );
  }
};

const customSections = (wasm: string): string[] =>
  sectionNames(Deno.readFileSync(wasm));

/** `b` without its custom section `name`. */
function withoutSection(b: Uint8Array, name: string): Uint8Array {
  const keep: number[] = [...b.subarray(0, 8)];
  let i = 8;
  const uleb = () => {
    let v = 0, s = 0;
    for (;;) {
      const x = b[i++];
      v |= (x & 0x7f) << s;
      s += 7;
      if (x < 0x80) return v >>> 0;
    }
  };
  while (i < b.length) {
    const start = i;
    const id = b[i++];
    const n = uleb();
    const end = i + n;
    let drop = false;
    if (id === 0) {
      const l = uleb();
      drop = new TextDecoder().decode(b.subarray(i, i + l)) === name;
    }
    if (!drop) keep.push(...b.subarray(start, end));
    i = end;
  }
  return new Uint8Array(keep);
}

function sectionNames(b: Uint8Array): string[] {
  const names: string[] = [];
  let i = 8;
  const uleb = () => {
    let v = 0, s = 0;
    for (;;) {
      const x = b[i++];
      v |= (x & 0x7f) << s;
      s += 7;
      if (x < 0x80) return v >>> 0;
    }
  };
  while (i < b.length) {
    const id = b[i++];
    const n = uleb();
    const end = i + n;
    if (id === 0) {
      const l = uleb();
      names.push(new TextDecoder().decode(b.subarray(i, i + l)));
    }
    i = end;
  }
  return names;
}

Deno.test({
  name:
    "vl build: without --source-map, no map is written and no section is added",
  ignore: !ENABLED,
  fn: async () => {
    const tmp = slash(await Deno.makeTempDir());
    try {
      for (const flags of [[], ["-O3"], ["-O3", "--names"]]) {
        const wasm = `${tmp}/pick.wasm`;
        await build(`${DIR}/pick.vl`, wasm, flags);
        const sections = customSections(wasm);
        let mapped = true;
        try {
          Deno.statSync(`${wasm}.map`);
        } catch {
          mapped = false;
        }
        if (mapped || sections.includes("sourceMappingURL")) {
          throw new Error(
            `[${flags.join(" ")}] wrote a map or a sourceMappingURL: ${
              sections.join(", ")
            }`,
          );
        }
      }
      // The map is a side channel: binaryen's code is the same with it, only the section added.
      const plain = Deno.readFileSync(`${tmp}/pick.wasm`);
      await build(`${DIR}/pick.vl`, `${tmp}/mapped.wasm`, [
        "-O3",
        "--names",
        "--source-map",
      ]);
      const mapped = withoutSection(
        Deno.readFileSync(`${tmp}/mapped.wasm`),
        "sourceMappingURL",
      );
      if (
        plain.length !== mapped.length || plain.some((b, i) => b !== mapped[i])
      ) {
        throw new Error(
          `-O3 --names with and without --source-map differ beyond the section`,
        );
      }
      const r = await run([
        "build",
        `${DIR}/pick.vl`,
        "--source-map",
        "-o",
        "-",
      ]);
      if (r.code !== 2 || !r.err.includes("--source-map")) {
        throw new Error(
          `\`--source-map -o -\` must refuse (rc 2), got rc ${r.code}: ${r.err}`,
        );
      }
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
});

Deno.test({
  name:
    "vl addr2line: an offset in no function body has no answer (rc 1), never the last line",
  ignore: !ENABLED,
  fn: async () => {
    const tmp = slash(await Deno.makeTempDir());
    try {
      const wasm = `${tmp}/pick.wasm`;
      await build(`${DIR}/pick.vl`, wasm, ["-O3", "--names", "--source-map"]);
      const size = Deno.statSync(wasm).size;
      // The type section, the module's last byte (inside a custom section), and past the end.
      for (const loc of ["0xa", `${size - 1}`, "999999999"]) {
        const r = await run(["addr2line", wasm, loc]);
        if (r.code !== 1 || !r.out.startsWith("??")) {
          throw new Error(
            `${loc}: want \`??\` and rc 1, got rc ${r.code}: ${r.out}${r.err}`,
          );
        }
      }
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
});
