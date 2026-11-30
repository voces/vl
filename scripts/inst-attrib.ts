// INST I2-0's attribution instrument (docs/internals/refactor-notes/2026-11-30-inst-i2-design.md):
// for each candidate flip of the instance readers, alone or combined, builds a probe seed from a
// scratch copy of `compiler/` with that change, runs every program in
// `scripts/inst-attrib/cases.txt` under the base seed and the probe, and prints a table of
// outcomes per flip and program. The probe seeds live in a temporary directory removed on exit;
// `build/vl-compiler.wasm` is only read.
//
//   deno run -A scripts/inst-attrib.ts [--flips a,b] [--cases FILE] [--json OUT]
//
// Run it from the checkout root with a fresh seed (scripts/refresh-compiler.sh) and `$VL_STD` set
// to the checkout's `std`.

const ROOT = Deno.cwd();
const VL = `${ROOT}/scripts/vl-host/target/release/vl`;
const SEED = `${ROOT}/build/vl-compiler.wasm`;

// One exact replacement in one compiler file; its `from` text must occur exactly once.
type Edit = { file: string; from: string; to: string };
// A flip is a named set of edits; a combined flip applies several readers' edits together.
type Flip = { name: string; what: string; edits: Edit[] };

const TYAT_IN =
  "export function tyAtIn(ix: i32, _inst: i32, fx: i32): i32 {\n" +
  "  return nodeTyFrameRead(ix, fx)\n}";
const FRAME_CLOSED: Edit = {
  file: "compiler/inst_ty.vl",
  from: TYAT_IN,
  to: "export function tyAtIn(ix: i32, inst: i32, fx: i32): i32 {\n" +
    "  return tyAtWouldIn(ix, inst, fx)\n}",
};
const FRAME_INSTANCE: Edit = {
  file: "compiler/inst_ty.vl",
  from: TYAT_IN,
  to: "export function tyAtIn(ix: i32, inst: i32, fx: i32): i32 {\n" +
    "  if !tyAtDeclaredInst(inst) { return nodeTyFrameRead(ix, fx) }\n" +
    "  const e = tyAtElab(ix, inst)\n  if e >= 0 { return e }\n" +
    "  const s = tyAtSubst(ix, inst)\n" +
    "  return if s >= 0 { s } else { nodeTyFrameRead(ix, fx) }\n}",
};
const IS_ORDER: Edit = {
  file: "compiler/inst_ty.vl",
  from:
    "export function tyAtIsIn(_ix: i32, _inst: i32, _fx: i32, col: i32): i32 {\n" +
    "  return col\n}",
  to:
    "export function tyAtIsIn(ix: i32, inst: i32, _fx: i32, col: i32): i32 {\n" +
    "  return tyAtIsWould(ix, inst, col)\n}",
};
const ELAB_TYAT: Edit = {
  file: "compiler/inst_ty.vl",
  from: "export function tyAtElabIn(ix: i32, inst: i32): i32 {\n" +
    "  return elabNodeTy(ix, inst)\n}",
  to:
    "export function tyAtElabIn(ix: i32, inst: i32): i32 {\n  return tyAt(ix, inst)\n}",
};
const ELAB_CALLEE_KEY: Edit = {
  file: "compiler/emit_elab.vl",
  from: "  const k = if fk != -1 { fk } else { ak }",
  to: "  const k = if ak >= 0 { ak } else if fk != -1 { fk } else { ak }",
};

// `scopeTyAt` reads the node at the frame of the function that owns it, not the current frame.
const SCOPE_OWNER_FRAME: Edit[] = [
  {
    file: "compiler/emit_capture_frames.vl",
    from: 'import { nodeTyIxOf, tyCarrySrcOf } from "./check_node_tys"',
    to:
      'import { nodeTyInstEnter, nodeTyIxOf, tyCarrySrcOf } from "./check_node_tys"',
  },
  {
    file: "compiler/emit_capture_frames.vl",
    from:
      "  const raw = nodeTyIxOf(ix)\n  const gen = if raw >= 0 { raw } else { elabCheckedTyOf(ix) }",
    to:
      "  const was = nodeTyInstEnter(fnIx)\n  const raw = nodeTyIxOf(ix)\n  nodeTyInstEnter(was)\n" +
      "  const gen = if raw >= 0 { raw } else { elabCheckedTyOf(ix) }",
  },
];

const FLIPS: Flip[] = [
  {
    name: "frame-closed-stands",
    what:
      "frame reads: a closed frame read stands, else the elaboration's (I1b's draft)",
    edits: [FRAME_CLOSED],
  },
  {
    name: "frame-instance",
    what:
      "frame reads in a declared instance: the elaboration's closed record, else its derivation",
    edits: [FRAME_INSTANCE],
  },
  {
    name: "is-order",
    what: "is tests: I2's order (tyAtIsWould)",
    edits: [IS_ORDER],
  },
  {
    name: "elab-tyat",
    what:
      "the elaboration's per-frame read: tyAt's order (closed record, derivation, column)",
    edits: [ELAB_TYAT],
  },
  {
    name: "elab-callee-key",
    what:
      "the elaboration's per-frame read prefers the argument's callee instance",
    edits: [ELAB_CALLEE_KEY],
  },
  {
    name: "frame+elab",
    what: "frame-instance and elab-tyat together",
    edits: [FRAME_INSTANCE, ELAB_TYAT],
  },
  {
    name: "scope-owner",
    what:
      "scopeTyAt reads its node at its owner function's frame (identical-arm routing)",
    edits: SCOPE_OWNER_FRAME,
  },
  {
    name: "all+scope-owner",
    what: "every I1 family flipped, and scopeTyAt read at its owner's frame",
    edits: [FRAME_INSTANCE, ELAB_TYAT, IS_ORDER, ...SCOPE_OWNER_FRAME],
  },
  {
    name: "frame+elab+is",
    what: "frame-instance, elab-tyat and is-order together: every I1 family",
    edits: [FRAME_INSTANCE, ELAB_TYAT, IS_ORDER],
  },
];

function flag(name: string): string | null {
  const i = Deno.args.indexOf(name);
  return i >= 0 && i + 1 < Deno.args.length ? Deno.args[i + 1] : null;
}

async function sh(cmd: string[]): Promise<{ code: number; out: string }> {
  const r = await new Deno.Command(cmd[0], {
    args: cmd.slice(1),
    cwd: ROOT,
    stdout: "piped",
    stderr: "piped",
  }).output();
  const t = new TextDecoder();
  return { code: r.code, out: t.decode(r.stdout) + t.decode(r.stderr) };
}

// A run's outcome: `out:` and its output when it ran, else its class and the line that names it.
async function runOutcome(seed: string, prog: string): Promise<string> {
  const r = await sh(["timeout", "60", VL, "run", prog, "--compiler", seed]);
  const lines = r.out.split("\n").filter((l) =>
    !/^\s+at |^ +\d+:|backtrace/i.test(l)
  );
  if (r.code === 0) return "out:" + lines.join("\n").trim();
  const find = (re: RegExp) => lines.find((l) => re.test(l))?.trim() ?? "";
  if (/failed to validate/.test(r.out)) {
    return "INVALID " + find(/failed to validate/);
  }
  if (/runtime error|RuntimeError/.test(r.out)) {
    return "TRAP " + find(/runtime error|RuntimeError/);
  }
  if (/cannot yet lower|emit error|monomorphize/.test(r.out)) {
    return "REJECT " + find(/cannot yet lower|monomorphize/);
  }
  return "FAIL " + (lines[0] ?? "").trim();
}

function kind(base: string, got: string): string {
  if (got === base) return "same";
  if (got.startsWith("out:")) {
    return base.startsWith("out:") ? "runs-differs" : "now-runs";
  }
  return got.split(" ")[0].toLowerCase();
}

async function buildProbe(dir: string, flip: Flip): Promise<string> {
  const src = `${dir}/${flip.name}`;
  await sh(["cp", "-r", `${ROOT}/compiler`, src]);
  for (const e of flip.edits) {
    const f = `${src}/${e.file.replace(/^compiler\//, "")}`;
    const text = await Deno.readTextFile(f);
    const at = text.indexOf(e.from);
    if (at < 0 || text.indexOf(e.from, at + 1) >= 0) {
      throw new Error(
        `flip ${flip.name}: want its text once in ${e.file}, got ${
          at < 0 ? 0 : "2+"
        }`,
      );
    }
    await Deno.writeTextFile(f, text.replace(e.from, e.to));
  }
  const seed = `${dir}/${flip.name}.wasm`;
  const b = await sh([
    VL,
    "build",
    `${src}/entry.vl`,
    "--compiler",
    SEED,
    "-o",
    seed,
  ]);
  if (b.code !== 0) {
    throw new Error(
      `flip ${flip.name}: the probe seed does not build\n${b.out}`,
    );
  }
  return seed;
}

const only = (flag("--flips") ?? "").split(",").filter((x) => x);
const flips = only.length ? FLIPS.filter((f) => only.includes(f.name)) : FLIPS;
const casesFile = flag("--cases") ?? `${ROOT}/scripts/inst-attrib/cases.txt`;
const cases = (await Deno.readTextFile(casesFile)).split("\n")
  .filter((l) => l && !l.startsWith("#"))
  .map((l) => {
    const [group, prog] = l.split("\t");
    return { group, prog };
  });
const dir = await Deno.makeTempDir({ prefix: "inst-attrib-" });
try {
  const base: Record<string, string> = {};
  for (const c of cases) base[c.prog] = await runOutcome(SEED, c.prog);
  const rows: Record<string, Record<string, string>> = {};
  for (const flip of flips) {
    const seed = await buildProbe(dir, flip);
    for (const c of cases) {
      (rows[c.prog] ??= {})[flip.name] = await runOutcome(seed, c.prog);
    }
    console.error(`flip ${flip.name} done`);
  }
  console.log(
    `| group | program | base | ${flips.map((f) => f.name).join(" | ")} |`,
  );
  console.log(`| --- | --- | --- | ${flips.map(() => "---").join(" | ")} |`);
  for (const c of cases) {
    const b = base[c.prog].startsWith("out:")
      ? "runs"
      : base[c.prog].split(" ")[0].toLowerCase();
    const cells = flips.map((f) => kind(base[c.prog], rows[c.prog][f.name]));
    console.log(`| ${c.group} | \`${c.prog}\` | ${b} | ${cells.join(" | ")} |`);
  }
  const out = flag("--json");
  if (out) {
    await Deno.writeTextFile(
      out,
      JSON.stringify({ flips, base, rows }, null, 1) + "\n",
    );
  }
} finally {
  await Deno.remove(dir, { recursive: true });
}
