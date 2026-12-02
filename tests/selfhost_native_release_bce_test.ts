// `-O`/`-O3` LIST BOUNDS-CHECK ELIMINATION (compiler/ir_bce.vl): a list guard whose index the IR
// proves in bounds is not written, and every other guard still traps.
//
// `proven` is the positive case: a `while i < xs.length` loop and a repeated read of one pair.
// Its optimised builds carry no guard, and print what the plain build prints. Each other fixture
// is a case the pass must refuse: an off-by-one head, a pop between the head and the read, a loop
// variable set to a value the head cannot bound below, and a repeated read with a write between.
// They read into the backing's spare capacity, which the engine's own array check does not catch,
// so only the guard can trap there: each must print the plain build's lines and then trap, at
// every rung. `index-written`'s first bad read is negative, which the engine catches anyway, so it
// is also pinned by shape: its optimised builds keep a guard.
//
// A guard is an `i32.ge_u` / `i32.le_u` compare in the disassembly; these fixtures have no other.
//
// @test-timing opt
import { ENABLED, ROOT, vl, WASM_DIS } from "./support/nativeRelease.ts";

const DIR = `${ROOT}/tests/fixtures/opt-bce`;
const RUNGS = ["", "-O", "-O3"];

type Case = {
  fx: string;
  out: string[];
  traps: boolean;
  guardsAtO?: "none" | "some";
  // The exact guard count at `-O`/`-O3`: the store's read is proven, the control's kept.
  dropsAtO?: number;
  // Checked at every rung, plain included: `irBce` runs at all of them.
  guardsAll?: "none" | "some";
  // Two functions whose loops, element reads and guards must match in the plain `--names` build.
  sameShape?: [string, string];
  // Functions left rolled (one loop each in the plain `--names` build): no copy could be proven.
  rolled?: string[];
};

const CASES: Case[] = [
  { fx: "proven", out: ["2000000"], traps: false, guardsAtO: "none" },
  { fx: "off-by-one", out: ["1"], traps: true },
  { fx: "length-written", out: ["1"], traps: true },
  { fx: "index-written", out: ["499500"], traps: true, guardsAtO: "some" },
  { fx: "dup-written", out: ["21"], traps: true },
  { fx: "bound-proven", out: ["1000000"], traps: false, guardsAtO: "none" },
  { fx: "bound-resized", out: ["1"], traps: true, guardsAtO: "some" },
  { fx: "range-proven", out: ["1250000"], traps: false, guardsAtO: "none" },
  { fx: "range-resized", out: ["1"], traps: true, guardsAtO: "some" },
  { fx: "range-call", out: ["1"], traps: true, guardsAtO: "some" },
  {
    fx: "kill-element-store",
    out: ["14"],
    traps: true,
    guardsAtO: "some",
    dropsAtO: 4,
  },
  {
    fx: "kill-field-store",
    out: ["14"],
    traps: true,
    guardsAtO: "some",
    dropsAtO: 3,
  },
  {
    fx: "kill-global-store",
    out: ["14"],
    traps: true,
    guardsAtO: "some",
    dropsAtO: 3,
  },
  {
    fx: "kill-memory-write",
    out: ["14"],
    traps: true,
    guardsAtO: "some",
    dropsAtO: 3,
  },
  { fx: "kill-cell-store", out: ["14"], traps: true, guardsAtO: "some" },
  {
    fx: "while-unrolled",
    out: ["1507509", "1507509"],
    traps: false,
    guardsAll: "none",
    sameShape: ["rng", "wh"],
  },
  { fx: "slack-hand", out: ["500500"], traps: false, guardsAll: "none" },
  {
    fx: "unroll-refused",
    out: ["499500", "4950", "4950", "4950", "990"],
    traps: false,
    rolled: ["wide", "bytes", "unrelated", "twoLists"],
  },
  { fx: "slack-over", out: ["1"], traps: true, guardsAll: "some" },
  { fx: "fill-proven", out: ["1498500", "0"], traps: false, guardsAll: "none" },
  { fx: "fill-break", out: ["1"], traps: true, guardsAll: "some" },
  { fx: "fill-continue", out: ["1"], traps: true, guardsAll: "some" },
  { fx: "fill-step", out: ["1"], traps: true, guardsAll: "some" },
  { fx: "fill-start", out: ["1"], traps: true, guardsAll: "some" },
  { fx: "fill-pop", out: ["1"], traps: true, guardsAll: "some" },
  { fx: "fill-bound-written", out: ["1"], traps: true, guardsAll: "some" },
  {
    fx: "pair-proven",
    out: ["166167000", "72", "true", "false"],
    traps: false,
    guardsAll: "none",
  },
  { fx: "pair-start", out: ["1"], traps: true, guardsAll: "some" },
  { fx: "pair-rise", out: ["1"], traps: true, guardsAll: "some" },
  { fx: "pair-pop", out: ["1"], traps: true, guardsAll: "some" },
  { fx: "pair-reassign", out: ["1"], traps: true, guardsAll: "some" },
  { fx: "pair-alias", out: ["1"], traps: true, guardsAll: "some" },
  { fx: "pair-call", out: ["1"], traps: true, guardsAll: "some" },
  { fx: "pair-lo", out: ["1"], traps: true, guardsAll: "some" },
];

const watOf = async (wasm: string): Promise<string> => {
  const r = await new Deno.Command(WASM_DIS, {
    args: [wasm],
    stdout: "piped",
    stderr: "piped",
  })
    .output();
  if (!r.success) {
    throw new Error(`wasm-dis ${wasm}: want exit 0, got ${r.code}`);
  }
  return new TextDecoder().decode(r.stdout);
};

const guardsOf = async (wasm: string): Promise<number> =>
  ((await watOf(wasm)).match(/\(i32\.(?:ge_u|le_u)$/gm) ?? []).length;

// Function `name`'s loops, element reads and guards in a `--names` build's text.
const shapeOf = (wat: string, name: string): string => {
  const at = wat.search(new RegExp(`^ \\(func \\$${name}@`, "m"));
  if (at < 0) {
    throw new Error(`want function ${name} in the --names build, got none`);
  }
  const rest = wat.slice(at + 1);
  const end = rest.search(/^ \(func /m);
  const body = end < 0 ? rest : rest.slice(0, end);
  const n = (re: RegExp) => (body.match(re) ?? []).length;
  return `loops ${n(/\(loop/g)} reads ${n(/array\.get/g)} guards ${
    n(/\(i32\.(?:ge_u|le_u)$/gm)
  }`;
};

for (const c of CASES) {
  for (const rung of RUNGS) {
    Deno.test({
      name: `list bounds-check elimination: ${c.fx} ${rung || "plain"}`,
      ignore: !ENABLED,
      fn: async () => {
        const tmp = await Deno.makeTempDir();
        try {
          const out = `${tmp}/m.wasm`;
          const b = await vl([
            "build",
            `${DIR}/${c.fx}.vl`,
            ...(rung ? [rung] : []),
            "-o",
            out,
          ]);
          if (b.code !== 0) {
            throw new Error(
              `${c.fx} ${rung}: vl build failed: ${b.err.trim()}`,
            );
          }
          const r = await vl(["run", out]);
          const got = r.out.split("\n").filter((l) => l.length > 0);
          if (JSON.stringify(got) !== JSON.stringify(c.out)) {
            throw new Error(
              `${c.fx} ${rung}: stdout\n  want ${
                JSON.stringify(c.out)
              }\n  got  ${JSON.stringify(got)}`,
            );
          }
          if (c.traps) {
            if (r.code === 0) {
              throw new Error(`${c.fx} ${rung}: want a trap, got exit 0`);
            }
            if (!r.err.includes("wasm trap: out of bounds array access")) {
              throw new Error(
                `${c.fx} ${rung}: want the bounds trap, got ${
                  JSON.stringify(r.err)
                }`,
              );
            }
          } else if (r.code !== 0) {
            throw new Error(
              `${c.fx} ${rung}: want exit 0, got ${r.code}: ${r.err.trim()}`,
            );
          }
          if (c.guardsAll !== undefined) {
            const g = await guardsOf(out);
            if (c.guardsAll === "none" && g !== 0) {
              throw new Error(
                `${c.fx} ${rung || "plain"}: want no list guard, got ${g}`,
              );
            }
            if (c.guardsAll === "some" && g === 0) {
              throw new Error(
                `${c.fx} ${rung || "plain"}: want its guard kept, got none`,
              );
            }
          }
          if (rung === "" && (c.sameShape !== undefined || c.rolled !== undefined)) {
            const named = `${tmp}/n.wasm`;
            const nb = await vl([
              "build",
              `${DIR}/${c.fx}.vl`,
              "--names",
              "-o",
              named,
            ]);
            if (nb.code !== 0) {
              throw new Error(
                `${c.fx}: --names build failed: ${nb.err.trim()}`,
              );
            }
            const wat = await watOf(named);
            for (const f of c.rolled ?? []) {
              const sh = shapeOf(wat, f);
              if (!sh.startsWith("loops 1 ")) {
                throw new Error(`${c.fx}: want ${f} rolled (loops 1), got ${sh}`);
              }
            }
            const [a, b] = c.sameShape?.map((f) => shapeOf(wat, f)) ?? ["", ""];
            if (a !== b) {
              throw new Error(
                `${c.fx}: want ${c.sameShape?.[0]} and ${
                  c.sameShape?.[1]
                } alike\n  ${a}\n  ${b}`,
              );
            }
          }
          if (rung !== "" && c.guardsAtO !== undefined) {
            const g = await guardsOf(out);
            if (c.guardsAtO === "none" && g !== 0) {
              throw new Error(`${c.fx} ${rung}: want no list guard, got ${g}`);
            }
            if (c.guardsAtO === "some" && g === 0) {
              throw new Error(`${c.fx} ${rung}: want its guard kept, got none`);
            }
            if (c.dropsAtO !== undefined && g !== c.dropsAtO) {
              throw new Error(
                `${c.fx} ${rung}: want ${c.dropsAtO} list guards, got ${g}`,
              );
            }
          }
        } finally {
          await Deno.remove(tmp, { recursive: true });
        }
      },
    });
  }
}
