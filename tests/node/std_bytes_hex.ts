// `std:bytes`' hex: `encodeHex` over every byte value and a spread of lengths, round-tripped
// through `decodeHex` (both cases), `encodeHexI64` over i64 bit patterns, and the refusals.
// The oracle is a TypeScript `padStart(2, "0")` rendering and BigInt, not a second decoder.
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
  console.warn("[vl-std-bytes-hex] skipped — missing vl binary or seed wasm.");
}

// One line per case:
//   E <hex>   decodeHex then encodeHex, and decodeHex of the upper-case spelling re-encoded
//   I <i64>   encodeHexI64
//   D <text>  decodeHex: the bytes re-encoded, or `<kind> <at>`
const PROBE_SRC = (dir: string) => `import { HexError, decodeHex, encodeHex, encodeHexI64 } from "std:bytes"
import { IoError, readTextFile } from "std:fs"
import { parseI64, toString } from "std:fmt"
import { split, toUpperAscii } from "std:str"

const txt = readTextFile("${dir}/cases.txt")
if txt is IoError {
  print("IOERR " + txt.msg)
} else {
  const lines = txt.split("\\n")
  let li = 0
  while li < lines.length {
    const line = lines[li]
    li = li + 1
    if line.length < 2 { continue }
    const arg = line.slice(2, line.length)
    if line[0] == 69 {
      const a = decodeHex(arg)
      const b = decodeHex(arg.toUpperAscii())
      if a is HexError { print("ERR " + a.kind) } else if b is HexError { print("ERR upper " + b.kind) } else {
        print(encodeHex(a) + " " + encodeHex(b) + " " + toString(a.length))
      }
    } else if line[0] == 73 {
      const n = parseI64(arg)
      if n is i64 { print(encodeHexI64(n)) }
    } else {
      const r = decodeHex(arg)
      if r is HexError { print(r.kind + " " + toString(r.at)) } else { print(encodeHex(r)) }
    }
  }
}
`;

const run = (cases: string[]): string[] => {
  const dir = mkdtempSync(`${tmpdir()}/vl_hex_`);
  try {
    const entry = `${dir}/probe.vl`;
    writeFileSync(entry, PROBE_SRC(dir));
    writeFileSync(`${dir}/cases.txt`, cases.join("\n") + "\n");
    const { code, stdout, stderr } = command(VL, {
      args: ["run", entry, "--compiler", COMPILER],
      env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: STD },
    });
    const dec = new TextDecoder();
    const out = dec.decode(stdout);
    if (code !== 0) {
      throw new Error(`\`vl run\` exited ${code}\nstdout:\n${out}\nstderr:\n${dec.decode(stderr)}`);
    }
    const lines = out.split("\n").slice(0, -1);
    if (lines.length !== cases.length) {
      throw new Error(`want ${cases.length} lines, got ${lines.length}: ${lines[0]}`);
    }
    return lines;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const expectAll = (what: string, got: string[], want: string[]) => {
  const bad: string[] = [];
  for (let i = 0; i < want.length; i++) {
    if (got[i] !== want[i]) bad.push(`${what}[${i}] want=${want[i]} got=${got[i]}`);
  }
  if (bad.length > 0) {
    throw new Error(`${bad.length} of ${want.length} disagreed:\n  ` + bad.slice(0, 10).join("\n  "));
  }
};

const hex = (b: number[]) => b.map((x) => x.toString(16).padStart(2, "0")).join("");

test("std:bytes: encodeHex and decodeHex round-trip every byte and a spread of lengths", { skip: !ENABLED }, () => {
    const cases: number[][] = [[]];
    for (let b = 0; b < 256; b++) cases.push([b]);
    let s = 0x2545f491;
    const next = () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      s >>>= 0;
      return s;
    };
    for (const n of [2, 3, 31, 32, 33, 100, 1000]) {
      const a: number[] = [];
      for (let i = 0; i < n; i++) a.push(next() & 255);
      cases.push(a);
    }
    const got = run(cases.map((c) => `E ${hex(c)}`));
    expectAll("roundtrip", got, cases.map((c) => `${hex(c)} ${hex(c)} ${c.length}`));
});

test("std:bytes: encodeHexI64 writes the 64-bit pattern, 16 digits", { skip: !ENABLED }, () => {
    const xs = [0n, 1n, 255n, -1n, -(1n << 63n), (1n << 63n) - 1n, 0x0123456789abcdefn, -2n];
    const got = run(xs.map((x) => `I ${x}`));
    expectAll("i64", got, xs.map((x) => BigInt.asUintN(64, x).toString(16).padStart(16, "0")));
});

test("std:bytes: decodeHex refuses an odd length and any non-digit, at its offset", { skip: !ENABLED }, () => {
    const rows: [string, string][] = [
      ["D 0x12", "character 1"],
      ["D abc", "length 3"],
      ["D zz", "character 0"],
      ["D a", "length 1"],
      ["D ag", "character 1"],
      ["D 01 2", "character 2"],
      ["D 0g1", "character 1"],
      ["D DEADbeef", "deadbeef"],
    ];
    const got = run(rows.map(([c]) => c));
    expectAll("refuse", got, rows.map(([, w]) => w));
});
