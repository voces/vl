// `std:str`'s offset search and ASCII classes, and `std:bytes`' `encodeHexI32`, each against
// the JavaScript spelling of the same question: `indexOf(n, from)`, `startsWith(p, at)`,
// character tests over every code point 0 to 255 plus a few above, and `(x >>> 0).toString(16)`.
//
// GATING: env-gated (`SELFHOST_NATIVE_ALIGN=1`) AND requires the built binary + seed
// wasm, so it self-ignores on a fresh clone; `npm run test:node` runs it with both.
//
// @test-timing native

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { COMPILER, command, exists, ROOT, VL } from "./support/tree.ts";

const STD = `${ROOT}/std`;

const GATED = process.env.SELFHOST_NATIVE_ALIGN === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-std-str-helpers] skipped — missing vl binary or seed wasm.");
}

const run = (src: string): string[] => {
  const dir = mkdtempSync(`${tmpdir()}/vl_strh_`);
  try {
    const entry = `${dir}/probe.vl`;
    writeFileSync(entry, src);
    const { code, stdout, stderr } = command(VL, {
      args: ["run", entry, "--compiler", COMPILER],
      env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: STD },
    });
    const dec = new TextDecoder();
    const out = dec.decode(stdout);
    if (code !== 0) {
      throw new Error(`\`vl run\` exited ${code}\nstdout:\n${out}\nstderr:\n${dec.decode(stderr)}`);
    }
    return out.split("\n").slice(0, -1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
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

test("std:str: indexOfFrom and startsWith from an index agree with indexOf(n, from) and startsWith(p, at)", { skip: !ENABLED }, () => {
    const hay = "abcabcab";
    const needles = ["", "a", "b", "ab", "cab", "abcabcab", "abcabcabc", "x"];
    const froms = [-3, 0, 1, 2, 3, 6, 7, 8, 9];
    const rows: string[] = [];
    const want: string[] = [];
    for (const n of needles) {
      for (const f of froms) {
        rows.push(`print(toString(${lit(hay)}.indexOfFrom(${lit(n)}, ${f})))`);
        rows.push(`print(toString(${lit(hay)}.startsWith(${lit(n)}, at: ${f})))`);
        const js = hay.indexOf(n, Math.max(f, 0));
        // JS answers the length for an empty needle past the end; the VL search is -1 there.
        want.push(String(f > hay.length ? -1 : js));
        want.push(String(f >= 0 && f + n.length <= hay.length && hay.startsWith(n, f)));
      }
    }
    const got = run(
      `import { indexOfFrom, startsWith } from "std:str"\nimport { toString } from "std:fmt"\n${rows.join("\n")}\n`,
    );
    expectAll("search", got, want);
});

test("std:str: the isAscii* classes over 0..255 and a few code points above", { skip: !ENABLED }, () => {
    const cps: number[] = [];
    for (let c = 0; c < 256; c++) cps.push(c);
    cps.push(0x2028, 0x3000, 0xff10, 0x1d7ce);
    const got = run(`import { isAsciiAlnum, isAsciiAlpha, isAsciiDigit, isAsciiHexDigit, isAsciiSpace } from "std:str"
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
});

test("std:bytes: encodeHexI32 writes the 32-bit pattern, 8 digits", { skip: !ENABLED }, () => {
    const xs = [0, 1, 15, 255, -1, -2147483648, 2147483647, 0x0123abcd];
    const got = run(
      `import { encodeHexI32 } from "std:bytes"\n${xs.map((x) => `print(encodeHexI32(${x < 0 ? `(${x})` : x}))`).join("\n")}\n`,
    );
    expectAll("hex32", got, xs.map((x) => (x >>> 0).toString(16).padStart(8, "0")));
});
