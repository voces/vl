// Dead-function elimination (`dfeLiveSlots`, compiler/emit_sections.vl) keeps every function a
// program can call and drops the rest before any index is assigned. Each case reaches one
// function only by a root or an implicit call no identifier names, and keeps an unreferenced
// `unused*` beside it: the run must print the reached function's result, the reached function
// must be in the module, and `unused*` must not be.
//
// @test-timing native

import { COMPILER, exists, nativeEnv, VL } from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-dfe] skipped — missing vl binary or seed wasm.");
}

type Case = { name: string; src: string; out: string; kept: string };

const CASES: Case[] = [
  {
    name: "an operator function, reached only by `+`",
    src: `type V = { a: i32 }
function "+"(self: V, o: V): i32 { return self.a + o.a }
function unusedOp(x: i32): i32 { return x }
const p: V = { a: 2 }
const q: V = { a: 3 }
print(p + q)
`,
    out: "5",
    kept: "+",
  },
  {
    name: "an index operator, reached only by `v[i]`",
    src: `type V = { a: i32 }
function "[]"(self: V, i: i32): i32 { return self.a * 10 + i }
function unusedIdx(x: i32): i32 { return x }
const v: V = { a: 4 }
print(v[2])
`,
    out: "42",
    kept: "[]",
  },
  {
    name: "a getter, reached only by a member read",
    src: `type V = new { a: i32 }
get twice(self: V): i32 { return self.a * 2 }
function unusedGet(x: i32): i32 { return x }
const v: V = { a: 21 }
print(v.twice)
`,
    out: "42",
    kept: "twice",
  },
  {
    name: "a self-function, reached only by a method call",
    src: `type V = { a: i32 }
function bump(self: V): i32 { return self.a + 1 }
function unusedUfcs(x: i32): i32 { return x }
const v: V = { a: 6 }
print(v.bump())
`,
    out: "7",
    kept: "bump",
  },
  {
    name: "a function reached only as a value",
    src: `function sq(x: i32): i32 { return x * x }
function unusedClo(x: i32): i32 { return x }
function apply(f: (x: i32) => i32, x: i32): i32 { return f(x) }
print(apply(sq, 7))
`,
    out: "49",
    kept: "sq",
  },
  {
    name: "a function reached only through a const cell the start reads",
    src: `function inner(): i32 { return 11 }
function seed(): i32 { return inner() }
function unusedCell(x: i32): i32 { return x }
const base = seed() * 2
print(base)
`,
    out: "22",
    kept: "inner",
  },
  {
    name: "a recursive record's minted compare, reached only by `==`",
    src: `type Node = { v: i32, next: Node | null }
function unusedEq(x: i32): i32 { return x }
const a: Node = { v: 1, next: { v: 2, next: null } }
const b: Node = { v: 1, next: { v: 2, next: null } }
print(a == b)
`,
    out: "true",
    kept: "",
  },
];

const vl = async (args: string[], cwd: string) => {
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args,
    cwd,
    stdout: "piped",
    stderr: "piped",
    env: nativeEnv({ NO_COLOR: "1" }),
  }).output();
  const dec = new TextDecoder();
  return { code, out: dec.decode(stdout), err: dec.decode(stderr) };
};

// The function names a module's name section lists (custom section "name", subsection 1).
const fnNames = (b: Uint8Array): string[] => {
  let i = 8;
  const leb = () => {
    let r = 0, s = 0;
    for (;;) {
      const x = b[i++];
      r |= (x & 0x7f) << s;
      s += 7;
      if (x < 0x80) return r >>> 0;
    }
  };
  const dec = new TextDecoder();
  const names: string[] = [];
  while (i < b.length) {
    const id = b[i++];
    const size = leb();
    const end = i + size;
    if (id === 0) {
      const nl = leb();
      const sec = dec.decode(b.subarray(i, i + nl));
      i += nl;
      if (sec === "name") {
        while (i < end) {
          const sub = b[i++];
          const subSize = leb();
          const subEnd = i + subSize;
          if (sub === 1) {
            const count = leb();
            for (let k = 0; k < count; k++) {
              leb();
              const l = leb();
              names.push(dec.decode(b.subarray(i, i + l)));
              i += l;
            }
          }
          i = subEnd;
        }
      }
    }
    i = end;
  }
  return names;
};

for (const c of CASES) {
  Deno.test({
    name: `dfe: ${c.name}`,
    ignore: !ENABLED,
    fn: async () => {
      const dir = await Deno.makeTempDir({ prefix: "vl-dfe-" });
      try {
        await Deno.writeTextFile(`${dir}/p.vl`, c.src);
        const b = await vl(
          ["build", "--names", "--compiler", COMPILER, "p.vl", "-o", "p.wasm"],
          dir,
        );
        if (b.code !== 0) {
          throw new Error(`want the build to succeed, got exit ${b.code}:\n${b.err}`);
        }
        const r = await vl(["run", "p.wasm"], dir);
        if (r.code !== 0 || r.out.trim() !== c.out) {
          throw new Error(
            `want output ${c.out}, got exit ${r.code}: ${r.out.trim()}\n${r.err}`,
          );
        }
        const names = fnNames(await Deno.readFile(`${dir}/p.wasm`));
        const base = (n: string) => n.replace(/[@$].*$/, "");
        if (names.some((n) => base(n).startsWith("unused"))) {
          throw new Error(`want no unused* function, got: ${names.join(", ")}`);
        }
        if (c.kept !== "" && !names.some((n) => base(n).endsWith(c.kept))) {
          throw new Error(`want ${c.kept} kept, got: ${names.join(", ")}`);
        }
      } finally {
        await Deno.remove(dir, { recursive: true });
      }
    },
  });
}
