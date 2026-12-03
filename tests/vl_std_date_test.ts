// `std:date` against the platform's own calendar. JavaScript's `Date` is proleptic Gregorian
// UTC with 86,400-second days, the same model, and its `toISOString` writes the same text,
// expanded `±YYYYYY` years included. So over a deterministic spread of instants across its
// whole range (±8.64e15 ms), `toIsoUtc` must equal `toISOString`, `utcDate` must equal
// the `getUTC*` fields, and `parseIsoUtc` must invert both. Refusals are checked by kind and
// offset.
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

// One line per case: `F <ms>` prints toIsoUtc, then the utcDate fields, then whether
// parseIsoUtc and utcMillis invert it; `P <text>` prints parseIsoUtc's result.
const PROBE_SRC = (dir: string) => `import { utcDate, utcMillis, toIsoUtc, parseIsoUtc, DateError } from "std:date"
import { IoError, readTextFile } from "std:fs"
import { parseI64, toString } from "std:fmt"
import { split } from "std:str"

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
    if line[0] == 70 {
      const ms = parseI64(arg)
      if ms is i64 {
        const s = toIsoUtc(ms)
        const d = utcDate(ms)
        const back = parseIsoUtc(s)
        const inv = utcMillis(d)
        let ok = "inverse"
        if back is DateError { ok = "parse " + back.msg } else if back != ms { ok = "parse differs" }
        if inv is DateError { ok = "millis " + inv.msg } else if inv != ms { ok = "millis differs" }
        print(s + " " + toString(d.year) + " " + toString(d.month) + " " + toString(d.day) + " "
          + toString(d.hour) + " " + toString(d.minute) + " " + toString(d.second) + " "
          + toString(d.millis) + " " + ok)
      } else {
        print("BAD " + arg)
      }
    } else {
      const r = parseIsoUtc(arg)
      if r is DateError {
        print(r.kind + " " + toString(r.at))
      } else {
        print(toString(r))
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

const instants = (): number[] => {
  const out = [
    0, -1, 1, 86399999, 86400000, -86400000, 951782400000, 951868800000, 4107542400000,
    -62135596800000, -62135596800001, -62167219200000, -62167219200001,
    253402300799999, 253402300800000, 8.64e15, -8.64e15,
  ];
  // xorshift32 pairs scaled across Date's range: exact in a Number, the same everywhere.
  let s = 0x2545f491;
  const next = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s;
  };
  for (let k = 0; k < 600; k++) {
    const span = [1e10, 1e13, 1e15, 8.64e15][k % 4];
    const f = (next() * 4294967296 + next()) / 18446744073709551616;
    out.push(Math.round((f * 2 - 1) * span));
  }
  return out;
};

Deno.test({
  name: "std:date: toIsoUtc and utcDate match JavaScript's Date, and invert exactly",
  ignore: !ENABLED,
  fn: async () => {
    const xs = instants();
    const got = await run(xs.map((ms) => `F ${ms}`));
    const want = xs.map((ms) => {
      const d = new Date(ms);
      return [
        d.toISOString(),
        d.getUTCFullYear(),
        d.getUTCMonth() + 1,
        d.getUTCDate(),
        d.getUTCHours(),
        d.getUTCMinutes(),
        d.getUTCSeconds(),
        d.getUTCMilliseconds(),
        "inverse",
      ].join(" ");
    });
    expectAll("format", got, want);
  },
});

Deno.test({
  name: "std:date: parseIsoUtc reads the RFC 3339 profile as Date.parse does",
  ignore: !ENABLED,
  fn: async () => {
    const texts = [
      "1970-01-01T00:00:00Z",
      "2026-12-03T00:40:12.345Z",
      "2026-12-03t00:40:12.345z",
      "2026-12-03 00:40:12Z",
      "2026-12-03T05:30:00+05:30",
      "2026-12-02T19:00:00-04:30",
      "2026-12-03T00:00:00-00:00",
      "2024-02-29T23:59:59.9Z",
      "2024-02-29T23:59:59.98Z",
      "0000-01-01T00:00:00Z",
      "+010000-01-01T00:00:00.000Z",
      "-000001-12-31T23:59:59.999Z",
    ];
    const got = await run(texts.map((t) => `P ${t}`));
    const want = texts.map((t) => String(Date.parse(t.replace(" ", "T").toUpperCase())));
    expectAll("parse", got, want);
    // Digits past milliseconds are dropped, not rounded.
    const [cut] = await run(["P 2026-12-03T00:00:00.123999Z"]);
    if (cut !== String(Date.parse("2026-12-03T00:00:00.123Z"))) throw new Error(`truncation: got ${cut}`);
  },
});

Deno.test({
  name: "std:date: refusals carry their kind and offset",
  ignore: !ENABLED,
  fn: async () => {
    const rows: [string, string][] = [
      ["2026-02-30T00:00:00Z", "range 8"],
      ["2025-02-29T00:00:00Z", "range 8"],
      ["2026-13-01T00:00:00Z", "range 5"],
      ["2026-12-03T24:00:00Z", "range 11"],
      ["2026-12-03T00:60:00Z", "range 14"],
      ["2026-12-03T00:00:60Z", "range 17"],
      ["2026-12-03T00:00:00+24:00", "range 20"],
      ["2026-12-03T01:02:03", "syntax 19"],
      ["26-12-03T00:00:00Z", "syntax 0"],
      ["2026-12-03X00:00:00Z", "syntax 10"],
      ["2026-12-03T00:00:00.Z", "syntax 20"],
      ["2026-12-03T00:00:00Zjunk", "syntax 20"],
      ["+12026-01-01T00:00:00Z", "syntax 1"],
      ["", "syntax 0"],
      ["-000000-01-01T00:00:00Z", "syntax 0"],
      ["+292278994-08-17T07:12:55.808Z", "range 0"],
      ["-292275055-05-16T16:47:04.191Z", "range 0"],
      ["+292278994-08-17T07:12:55.807-00:01", "range 0"],
    ];
    const got = await run(rows.map(([t]) => `P ${t}`));
    expectAll("refuse", got, rows.map(([, w]) => w));
  },
});

Deno.test({
  // Past JavaScript's range: the two ends of i64 milliseconds format, split and invert exactly.
  name: "std:date: every i64 round-trips, the two extremes included",
  ignore: !ENABLED,
  fn: async () => {
    const got = await run(["F 9223372036854775807", "F -9223372036854775808", "F 6311390400000000000"]);
    expectAll("extremes", got, [
      "+292278994-08-17T07:12:55.807Z 292278994 8 17 7 12 55 807 inverse",
      "-292275055-05-16T16:47:04.192Z -292275055 5 16 16 47 4 192 inverse",
      "+200001970-01-01T00:00:00.000Z 200001970 1 1 0 0 0 0 inverse",
    ]);
  },
});
