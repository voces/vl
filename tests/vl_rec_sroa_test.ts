// A record that never leaves its function is not built (D17967): each field is held in a local.
// The corpus cannot see this, since a split and an unsplit record print the same, so this counts
// the `struct.new` sites a plain build emits for each program and runs it for its output.
// The escaping control must still build its record, so a counter that sees nothing reds.
//
// @test-timing native

import {
  binaryen,
  COMPILER,
  exists,
  hostWasmDis,
  nativeEnv,
  ROOT,
  VL,
} from "./support/tree.ts";

const ENABLED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1" && exists(VL) &&
  exists(COMPILER);

type Case = { name: string; src: string; sites: number; out: string };

const CASES: Case[] = [
  {
    name: "a record read in a called function",
    src: `function step(i: i32): i32 {
  const p = { a: i, b: i + 1 }
  return p.a + p.b
}
let s = 0
let i = 0
while i < 1000 {
  s = (s + step(i)) % 1_000_003
  i = i + 1
}
print(s)
`,
    sites: 0,
    out: "1000000",
  },
  {
    name:
      "a record built in a loop, read where an assignment's right side opens",
    src: `type Cell = { a: i32, b: i32, c: i32 }
function main() {
  let s = 0
  let i = 0
  while i < 10 {
    const t: Cell = { a: i, b: i & 7, c: 1 }
    s = s + t.a + t.b + t.c
    i = i + 1
  }
  print(s)
}
main()
`,
    sites: 0,
    out: "84",
  },
  {
    name: "a record stored to in a loop and read after it",
    src: `type V3 = { x: i32, y: i32, z: i32 }
function main() {
  const p: V3 = { x: 1, y: 2, z: 3 }
  let i = 0
  while i < 10 {
    p.x = (p.x + 3) & 1023
    p.y = p.y + p.x
    i = i + 1
  }
  print(p.x + p.y + p.z)
}
main()
`,
    sites: 0,
    out: "211",
  },
  {
    name:
      "a record holding record literals, read and stored through its nested fields",
    src: `type V3 = { x: i32, y: i32, z: i32 }
type Body = { pos: V3, vel: V3, mass: i32 }
function main() {
  const b: Body = { pos: { x: 1, y: 2, z: 3 }, vel: { x: 5, y: 7, z: 11 }, mass: 1 }
  let acc = 0
  let i = 0
  while i < 10 {
    b.pos.x = (b.pos.x + b.vel.x) & 1023
    b.vel.x = (b.vel.x + 1) & 63
    acc = acc + b.pos.x + b.pos.y + b.mass
    i = i + 1
  }
  print(acc)
}
main()
`,
    sites: 0,
    out: "480",
  },
  {
    name: "control: a returned record is built",
    src: `type P = { x: i32, y: i32 }
function make(i: i32): P {
  const p: P = { x: i, y: 2 }
  return p
}
const q = make(5)
print(q.x + q.y)
`,
    sites: 1,
    out: "7",
  },
];

const dec = new TextDecoder();

Deno.test({
  name: "rec sroa: a local record builds no struct, an escaping one still does",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_rec_sroa_" });
    try {
      const bad: string[] = [];
      let k = 0;
      for (const c of CASES) {
        const src = `${dir}/c${k}.vl`;
        const wasm = `${dir}/c${k}.wasm`;
        k = k + 1;
        await Deno.writeTextFile(src, c.src);
        const b = await new Deno.Command(VL, {
          args: ["build", src, "--compiler", COMPILER, "-o", wasm],
          env: nativeEnv(),
          stdout: "piped",
          stderr: "piped",
        }).output();
        if (b.code !== 0) {
          bad.push(`${c.name}: the build failed:\n${dec.decode(b.stderr)}`);
          continue;
        }
        const d = await new Deno.Command(hostWasmDis(), {
          args: [wasm],
          stdout: "piped",
          stderr: "piped",
        }).output();
        const sites =
          (dec.decode(d.stdout).match(/struct\.new\b/g) ?? []).length;
        const r = await new Deno.Command(VL, {
          args: ["run", wasm],
          env: nativeEnv(),
          stdout: "piped",
          stderr: "piped",
        }).output();
        const out = dec.decode(r.stdout).trim();
        if (sites !== c.sites || out !== c.out) {
          bad.push(
            `${c.name}: want ${c.sites} struct.new and output ${c.out}, got ${sites} and ${
              JSON.stringify(out)
            }`,
          );
        }
      }
      if (bad.length > 0) throw new Error(bad.join("\n"));
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// The record fixtures at `-O`, where binaryen runs over the split locals: each prints its `@log`.
const FIXTURES = [
  "local-record-stays-local",
  "local-record-escapes",
  "local-record-escape-shapes",
  "local-record-in-union",
  "local-record-nested",
];

Deno.test({
  name: "rec sroa: the record fixtures print their logs at -O",
  ignore: !ENABLED || !exists(binaryen("wasm-opt")),
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_rec_sroa_o_" });
    try {
      const bad: string[] = [];
      for (const name of FIXTURES) {
        const src = `${ROOT}/tests/cases/records/${name}.vl`;
        const want = (await Deno.readTextFile(src)).split("\n")
          .filter((l) => l.startsWith("// @log "))
          .map((l) => l.slice("// @log ".length)).join("\n");
        const wasm = `${dir}/${name}.wasm`;
        const b = await new Deno.Command(VL, {
          args: ["build", src, "-O", "--compiler", COMPILER, "-o", wasm],
          env: nativeEnv({ VL_WASM_OPT: binaryen("wasm-opt") }),
          stdout: "piped",
          stderr: "piped",
        }).output();
        if (b.code !== 0) {
          bad.push(`${name}: the -O build failed:\n${dec.decode(b.stderr)}`);
          continue;
        }
        const r = await new Deno.Command(VL, {
          args: ["run", wasm],
          env: nativeEnv(),
          stdout: "piped",
          stderr: "piped",
        }).output();
        const got = dec.decode(r.stdout).trim();
        if (got !== want) {
          bad.push(`${name} at -O: want\n${want}\ngot\n${got}`);
        }
      }
      if (bad.length > 0) throw new Error(bad.join("\n"));
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
