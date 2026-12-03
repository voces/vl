// `std:str`'s offset search, whitespace helpers and ASCII classes, and `std:bytes`'
// `encodeHexI32`, each against the JavaScript spelling of the same question: `indexOf(n, from)`,
// `startsWith(p, at)`, `replace(/[ \t\n\v\f\r]+/g, " ")`, character tests over every code
// point 0 to 255 plus a few above, and `(x >>> 0).toString(16)`.
//
// GATING: env-gated (`SELFHOST_NATIVE_ALIGN=1`) AND requires the built binary + seed
// wasm, so it self-ignores on a fresh clone and runs in `ci-native` (the `vl_` prefix).
//
// @test-timing native

import { makeTempDir } from "./support/filePath.ts";
import { COMPILER, ROOT, VL, exists } from "./support/tree.ts";

const STD = `${ROOT}/std`;

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-std-str-helpers] skipped — missing vl binary or seed wasm.");
}

const run = async (src: string): Promise<string[]> => {
  const dir = await makeTempDir({ prefix: "vl_strh_" });
  try {
    const entry = `${dir}/probe.vl`;
    await Deno.writeTextFile(entry, src);
    const { code, stdout, stderr } = await new Deno.Command(VL, {
      args: ["run", entry, "--compiler", COMPILER],
      stdout: "piped",
      stderr: "piped",
      env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: STD },
    }).output();
    const dec = new TextDecoder();
    const out = dec.decode(stdout);
    if (code !== 0) {
      throw new Error(`\`vl run\` exited ${code}\nstdout:\n${out}\nstderr:\n${dec.decode(stderr)}`);
    }
    return out.split("\n").slice(0, -1);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

const expectAll = (what: string, got: string[], want: string[]) => {
  if (got.length !== want.length) {
    throw new Error(`${what}: want ${want.length} lines, got ${got.length}: ${got.slice(0, 3)}`);
  }
  const bad: string[] = [];
  for (let i = 0; i < want.length; i++) {
    if (got[i] !== want[i]) bad.push(`${what}[${i}] want=${JSON.stringify(want[i])} got=${JSON.stringify(got[i])}`);
  }
  if (bad.length > 0) throw new Error(bad.slice(0, 10).join("\n"));
};

// A VL string literal for `s`, which holds only printable ASCII and the escapes below.
const lit = (s: string) =>
  '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t")
    .replace(/\r/g, "\\r").replace(/\v/g, "\\u{b}").replace(/\f/g, "\\u{c}") + '"';

Deno.test({
  name: "std:str: indexOfFrom and startsWithAt agree with indexOf(n, from) and startsWith(p, at)",
  ignore: !ENABLED,
  fn: async () => {
    const hay = "abcabcab";
    const needles = ["", "a", "b", "ab", "cab", "abcabcab", "abcabcabc", "x"];
    const froms = [-3, 0, 1, 2, 3, 6, 7, 8, 9];
    const rows: string[] = [];
    const want: string[] = [];
    for (const n of needles) {
      for (const f of froms) {
        rows.push(`print(toString(${lit(hay)}.indexOfFrom(${lit(n)}, ${f})))`);
        rows.push(`print(toString(${lit(hay)}.startsWithAt(${lit(n)}, ${f})))`);
        const js = hay.indexOf(n, Math.max(f, 0));
        // JS answers the length for an empty needle past the end; the VL search is -1 there.
        want.push(String(f > hay.length ? -1 : js));
        want.push(String(f >= 0 && f + n.length <= hay.length && hay.startsWith(n, f)));
      }
    }
    const got = await run(
      `import { indexOfFrom, startsWithAt } from "std:str"\nimport { toString } from "std:fmt"\n${rows.join("\n")}\n`,
    );
    expectAll("search", got, want);
  },
});

Deno.test({
  name: "std:str: collapseSpace agrees with the JS regex spelling",
  ignore: !ENABLED,
  fn: async () => {
    const texts = ["", " ", "a", " a  b ", "a\t\tb\nc", "\n\n", "x\v\fy\r\nz", "  lead", "trail  ", "one"];
    const rows: string[] = [];
    const want: string[] = [];
    const ws = /[ \t\n\v\f\r]+/g;
    for (const t of texts) {
      rows.push(`print("[" + ${lit(t)}.collapseSpace() + "]")`);
      want.push(`[${t.replace(ws, " ")}]`);
    }
    const got = await run(
      `import { collapseSpace } from "std:str"\n${rows.join("\n")}\n`,
    );
    expectAll("space", got, want);
  },
});

Deno.test({
  name: "std:str: the isAscii* classes over 0..255 and a few code points above",
  ignore: !ENABLED,
  fn: async () => {
    const cps: number[] = [];
    for (let c = 0; c < 256; c++) cps.push(c);
    cps.push(0x2028, 0x3000, 0xff10, 0x1d7ce);
    const got = await run(`import { isAsciiAlnum, isAsciiAlpha, isAsciiDigit, isAsciiHexDigit, isAsciiSpace } from "std:str"
const cps: i32[] = [${cps.join(", ")}]
for c in cps {
  let line = ""
  if c.isAsciiSpace() { line = line + "s" } else { line = line + "-" }
  if c.isAsciiDigit() { line = line + "d" } else { line = line + "-" }
  if c.isAsciiAlpha() { line = line + "a" } else { line = line + "-" }
  if c.isAsciiAlnum() { line = line + "n" } else { line = line + "-" }
  if c.isAsciiHexDigit() { line = line + "x" } else { line = line + "-" }
  print(line)
}
`);
    const want = cps.map((c) => {
      const ch = c < 0x80 ? String.fromCharCode(c) : "";
      return [
        /^[ \t\n\v\f\r]$/.test(ch) ? "s" : "-",
        /^[0-9]$/.test(ch) ? "d" : "-",
        /^[a-zA-Z]$/.test(ch) ? "a" : "-",
        /^[a-zA-Z0-9]$/.test(ch) ? "n" : "-",
        /^[0-9a-fA-F]$/.test(ch) ? "x" : "-",
      ].join("");
    });
    expectAll("class", got, want);
  },
});

Deno.test({
  name: "std:bytes: encodeHexI32 writes the 32-bit pattern, 8 digits",
  ignore: !ENABLED,
  fn: async () => {
    const xs = [0, 1, 15, 255, -1, -2147483648, 2147483647, 0x0123abcd];
    const got = await run(
      `import { encodeHexI32 } from "std:bytes"\n${xs.map((x) => `print(encodeHexI32(${x < 0 ? `(${x})` : x}))`).join("\n")}\n`,
    );
    expectAll("hex32", got, xs.map((x) => (x >>> 0).toString(16).padStart(8, "0")));
  },
});
