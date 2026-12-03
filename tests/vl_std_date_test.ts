// `std:date` against the platform's own calendar. JavaScript's `Date` is proleptic Gregorian
// UTC with 86,400-second days, the same model, so over a deterministic spread of nanosecond
// instants across an `Instant`'s whole range (1677 to 2262), the date-time part of
// `toIsoUtc` must equal `toISOString`'s, the fields must equal `getUTC*`, and the nanoseconds
// below a millisecond are checked in BigInt. `parseInstant` and `toInstantUtc` must invert
// both exactly, both ends of the range included; one past either end is a `"range"` error.
// Refusals are checked by kind and offset, and the `Instant`/`Duration` arithmetic by value
// and by its traps.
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
  console.warn("[vl-std-date] skipped — missing vl binary or seed wasm.");
}

// One line per case:
//   F <ns>    toIsoUtc, the toPlainDateTimeUtc fields, epochMillis, and whether parseInstant
//             and toInstantUtc invert it
//   P <text>  parseInstant: the nanoseconds, or `<kind> <at>`
//   D <text>  parsePlainDate: toIso of it, or `<kind> <at>`
//   M <ms>    instantFromEpochMillis: the nanoseconds, or `<kind> <at>`
//   A <ns> <ms>  plus, minus and since with durationFromMillis(ms), read back with totalMillis
const PROBE_SRC = (dir: string) => `import {
  DateError, Duration, Instant, durationFromMillis, epochMillis, instantFromEpochMillis, minus,
  parseInstant, parsePlainDate, plus, since, toInstantUtc, toIso, toIsoUtc, toPlainDateTimeUtc,
  totalMillis,
} from "std:date"
import { IoError, readTextFile } from "std:fs"
import { parseI64, toString } from "std:fmt"
import { split } from "std:str"

function errText(e: DateError): string { return e.kind + " " + toString(e.at) }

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
    const op = line[0]
    if op == 70 {
      const n = parseI64(arg)
      if n is i64 {
        const t = n as Instant
        const s = toIsoUtc(t)
        const dt = toPlainDateTimeUtc(t)
        let ok = "inverse"
        const back = parseInstant(s)
        if back is DateError { ok = "parse " + back.msg } else if (back as i64) != n { ok = "parse differs" }
        const inv = toInstantUtc(dt)
        if inv is DateError { ok = "civil " + inv.msg } else if (inv as i64) != n { ok = "civil differs" }
        print(s + " " + toString(dt.date.year) + " " + toString(dt.date.month) + " "
          + toString(dt.date.day) + " " + toString(dt.time.hour) + " " + toString(dt.time.minute)
          + " " + toString(dt.time.second) + " " + toString(dt.time.nanosecond) + " "
          + toString(epochMillis(t)) + " " + ok)
      } else {
        print("BAD " + arg)
      }
    } else if op == 80 {
      const r = parseInstant(arg)
      if r is DateError { print(errText(r)) } else { print(toString(r as i64)) }
    } else if op == 68 {
      const r = parsePlainDate(arg)
      if r is DateError { print(errText(r)) } else { print(toIso(r)) }
    } else if op == 77 {
      const ms = parseI64(arg)
      if ms is i64 {
        const r = instantFromEpochMillis(ms)
        if r is DateError { print(errText(r)) } else { print(toString(r as i64)) }
      }
    } else {
      const f = arg.split(" ")
      const a = parseI64(f[0])
      const b = parseI64(f[1])
      if a is i64 && b is i64 {
        const t = a as Instant
        const d = durationFromMillis(b)
        const p = t.plus(d)
        const m = t.minus(d)
        print(toString(p as i64) + " " + toString(m as i64) + " " + toString(totalMillis(p.since(t)))
          + " " + toString(totalMillis(m.since(t))))
      }
    }
  }
}
`;

const run = async (cases: string[]): Promise<string[]> => {
  const dir = await makeTempDir({ prefix: "vl_date_" });
  try {
    const entry = `${dir}/probe.vl`;
    await Deno.writeTextFile(entry, PROBE_SRC(dir));
    await Deno.writeTextFile(`${dir}/cases.txt`, cases.join("\n") + "\n");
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
    const lines = out.split("\n").slice(0, -1);
    if (lines.length !== cases.length) {
      throw new Error(`want ${cases.length} lines, got ${lines.length}: ${lines[0]}`);
    }
    return lines;
  } finally {
    await Deno.remove(dir, { recursive: true });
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

const I64_MIN = -(1n << 63n);
const I64_MAX = (1n << 63n) - 1n;
const floorDiv = (a: bigint, b: bigint) => (a / b) - ((a % b !== 0n && (a < 0n) !== (b < 0n)) ? 1n : 0n);
const mod = (a: bigint, b: bigint) => ((a % b) + b) % b;

// The expected `F` line, from Date for the calendar and BigInt for the nanoseconds.
const expectF = (ns: bigint): string => {
  const ms = floorDiv(ns, 1000000n);
  const sub = mod(ns, 1000000000n);
  const d = new Date(Number(ms));
  const frac = sub % 1000000n === 0n
    ? String(sub / 1000000n).padStart(3, "0")
    : sub % 1000n === 0n
    ? String(sub / 1000n).padStart(6, "0")
    : String(sub).padStart(9, "0");
  const iso = d.toISOString().slice(0, 19) + "." + frac + "Z";
  return [
    iso,
    d.getUTCFullYear(),
    d.getUTCMonth() + 1,
    d.getUTCDate(),
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds(),
    sub,
    ms,
    "inverse",
  ].join(" ");
};

const instants = (): bigint[] => {
  const out = [0n, -1n, 1n, 999999n, 1000000n, -1000000n, 86400000000000n, -86400000000000n,
    951782400000000000n, 951868800000000000n, I64_MIN, I64_MIN + 1n, I64_MAX, I64_MAX - 1n];
  // xorshift32 words assembled into i64s: exact, and the same on every platform.
  let s = 0x2545f491;
  const next = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return BigInt(s);
  };
  for (let k = 0; k < 600; k++) {
    let v = BigInt.asIntN(64, (next() << 32n) | next());
    // Every fourth one keeps only whole milliseconds, every fourth whole microseconds.
    if (k % 4 === 1) v = v - mod(v, 1000000n);
    if (k % 4 === 2) v = v - mod(v, 1000n);
    out.push(v);
  }
  return out;
};

Deno.test({
  name: "std:date: toIsoUtc and toPlainDateTimeUtc match Date and BigInt over every Instant, and invert",
  ignore: !ENABLED,
  fn: async () => {
    const xs = instants();
    const got = await run(xs.map((ns) => `F ${ns}`));
    expectAll("format", got, xs.map(expectF));
  },
});

Deno.test({
  name: "std:date: parseInstant reads the RFC 3339 profile, to the nanosecond",
  ignore: !ENABLED,
  fn: async () => {
    const msTexts = [
      "1970-01-01T00:00:00Z",
      "2026-12-03T00:40:12.345Z",
      "2026-12-03t00:40:12.345z",
      "2026-12-03 00:40:12Z",
      "2026-12-03T05:30:00+05:30",
      "2026-12-02T19:00:00-04:30",
      "2026-12-03T00:00:00-00:00",
      "2024-02-29T23:59:59.9Z",
    ];
    const ns: [string, bigint][] = [
      ["2026-12-03T00:00:00.123456789Z", 1796256000123456789n],
      ["2026-12-03T00:00:00.123456789999Z", 1796256000123456789n],
      ["1969-12-31T23:59:59.999999999Z", -1n],
      ["2262-04-11T23:47:16.854775807Z", I64_MAX],
      ["1677-09-21T00:12:43.145224192Z", I64_MIN],
    ];
    const got = await run([...msTexts.map((t) => `P ${t}`), ...ns.map(([t]) => `P ${t}`)]);
    const want = [
      ...msTexts.map((t) => String(BigInt(Date.parse(t.replace(" ", "T").toUpperCase())) * 1000000n)),
      ...ns.map(([, v]) => String(v)),
    ];
    expectAll("parse", got, want);
  },
});

Deno.test({
  name: "std:date: refusals carry their kind and offset; one past either end of Instant is range",
  ignore: !ENABLED,
  fn: async () => {
    const rows: [string, string][] = [
      ["P 2026-02-30T00:00:00Z", "range 8"],
      ["P 2025-02-29T00:00:00Z", "range 8"],
      ["P 2026-13-01T00:00:00Z", "range 5"],
      ["P 2026-12-03T24:00:00Z", "range 11"],
      ["P 2026-12-03T00:60:00Z", "range 14"],
      ["P 2026-12-03T00:00:60Z", "range 17"],
      ["P 2026-12-03T00:00:00+24:00", "range 20"],
      ["P 2026-12-03T01:02:03", "syntax 19"],
      ["P 26-12-03T00:00:00Z", "syntax 0"],
      ["P 2026-12-03X00:00:00Z", "syntax 10"],
      ["P 2026-12-03T00:00:00.Z", "syntax 20"],
      ["P 2026-12-03T00:00:00Zjunk", "syntax 20"],
      ["P 2262-04-11T23:47:16.854775808Z", "range 0"],
      ["P 1677-09-21T00:12:43.145224191Z", "range 0"],
      ["P 2262-04-11T23:47:16.854775807-00:01", "range 0"],
      ["P +012026-01-01T00:00:00Z", "range 0"],
      ["P -000000-01-01T00:00:00Z", "syntax 0"],
      ["D 2026-12-03", "2026-12-03"],
      ["D +012026-02-28", "+012026-02-28"],
      ["D -000001-12-31", "-000001-12-31"],
      ["D 2026-02-29", "range 8"],
      ["D 2026-12-03T00:00:00Z", "syntax 10"],
      ["D +12026-01-01", "syntax 1"],
      ["M 0", "0"],
      ["M 9223372036854", "9223372036854000000"],
      ["M 9223372036855", "range 0"],
      ["M -9223372036854", "-9223372036854000000"],
      ["M -9223372036855", "range 0"],
    ];
    const got = await run(rows.map(([c]) => c));
    expectAll("refuse", got, rows.map(([, w]) => w));
  },
});

Deno.test({
  name: "std:date: plus, minus and since step and measure exactly",
  ignore: !ENABLED,
  fn: async () => {
    const rows: [bigint, bigint][] = [[0n, 1500n], [1764720000123456789n, -86400000n], [-5n, 1n]];
    const got = await run(rows.map(([t, ms]) => `A ${t} ${ms}`));
    expectAll("arith", got, rows.map(([t, ms]) =>
      `${t + ms * 1000000n} ${t - ms * 1000000n} ${ms} ${-ms}`
    ));
  },
});

// A program that must trap, and the message it must trap with.
const TRAPS: [string, string][] = [
  ["(9223372036854775807 as Instant).plus(durationFromMillis(1))", "std:date.plus"],
  ["((-9223372036854775807 - 1) as Instant).minus(durationFromMillis(1))", "std:date.minus"],
  ["(9223372036854775807 as Instant).since((-1) as Instant)", "std:date.since"],
  ["durationFromMillis(9223372036855)", "std:date.durationFromMillis"],
];

Deno.test({
  name: "std:date: arithmetic past either end of Instant traps rather than wraps",
  ignore: !ENABLED,
  fn: async () => {
    for (const [expr, msg] of TRAPS) {
      const dir = await makeTempDir({ prefix: "vl_date_trap_" });
      try {
        const entry = `${dir}/probe.vl`;
        await Deno.writeTextFile(
          entry,
          `import { Instant, durationFromMillis, minus, plus, since } from "std:date"\nprint(((${expr}) as i64))\n`,
        );
        const { code, stdout, stderr } = await new Deno.Command(VL, {
          args: ["run", entry, "--compiler", COMPILER],
          stdout: "piped",
          stderr: "piped",
          env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: STD },
        }).output();
        const all = new TextDecoder().decode(stdout) + new TextDecoder().decode(stderr);
        if (code === 0 || !all.includes(msg)) {
          throw new Error(`${expr}: want a trap naming ${msg}, got exit ${code}:\n${all}`);
        }
      } finally {
        await Deno.remove(dir, { recursive: true });
      }
    }
  },
});

Deno.test({
  name: "std:date: toIso traps on a hand-built date parsePlainDate would refuse",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_date_trap_" });
    try {
      const entry = `${dir}/probe.vl`;
      await Deno.writeTextFile(
        entry,
        `import { PlainDate, toIso } from "std:date"\nconst d: PlainDate = { year: 2024, month: -1, day: 5 }\nprint(toIso(d))\n`,
      );
      const { code, stdout, stderr } = await new Deno.Command(VL, {
        args: ["run", entry, "--compiler", COMPILER],
        stdout: "piped",
        stderr: "piped",
        env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: STD },
      }).output();
      const all = new TextDecoder().decode(stdout) + new TextDecoder().decode(stderr);
      if (code === 0 || !all.includes("std:date.toIso")) {
        throw new Error(`want a trap naming std:date.toIso, got exit ${code}:\n${all}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
