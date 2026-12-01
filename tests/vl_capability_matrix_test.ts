// THE POSITION-MATRIX HARNESS, GRADED AGAINST ITS OWN CONTROLS.
//
// `scripts/capability-matrix.vl` generates one program per delivery POSITION x FACE
// from a single template. An instrument nobody validates measures nothing (CLAUDE.md: never
// trust a probe until a control you KNOW should trigger it does), so this suite runs it on
// four templates whose answers are already known: D1042's generic-pinned union, where every
// position runs, the INFERRED return too since D1194 closed; D1197's narrowed nullable ref, all nine
// delivery positions running since that row closed; and D1244's module-scope block at two
// reps, where the STRUCT capture is a loud refusal and the `i32[]` one is silent.
//
// D1244's `i32[]` cell is the load-bearing one — the SILENT control that proves the harness
// can still SEE check-clean invalid wasm. It took that role from D1197's `.push`, which is
// now the opposite control: the row it was filed against is closed, so an `array_push` cell
// that stops grading RUNS is a regression rather than a blinded instrument.
//
// @test-timing instrument

import { builtScript } from "./support/builtScript.ts";
import { COMPILER, ROOT, VL, exists, nativeEnv } from "./support/tree.ts";

const MATRIX = `${ROOT}/scripts/capability-matrix.vl`;
const TEMPLATES = `${ROOT}/scripts/capability-probes/matrix`;
const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER) && exists(MATRIX);
if (GATED && !ENABLED) {
  console.warn("[vl-capability-matrix] skipped — missing vl binary, seed wasm or capability-matrix.vl.");
}

// The vocabulary `scripts/lib/probe-grade.vl` grades on. A verdict outside it means the two scripts have drifted.
const VERDICTS = [
  "RUNS",
  "WRONG",
  "skipped",
  "check refuses",
  "emit refuses",
  "SILENT",
  "COMPILER TRAP",
  "COMPILER FAULT",
  "TRAP (program)",
  "TIMEOUT",
];

type Cell = { position: string; face: string; grade: string };

const verdictOf = (grade: string): string => {
  const hit = VERDICTS.find((v) => grade === v || grade.startsWith(v + ":") || grade.startsWith(v + " "));
  if (!hit) throw new Error(`grade ${JSON.stringify(grade)} is outside the probe-grade vocabulary`);
  return hit;
};

// Memoised: three assertions over two templates would otherwise be five full matrix runs,
// and the harness is the thing under test, not the seed's throughput.
const CACHE = new Map<string, Promise<{ code: number; cells: Cell[]; out: string }>>();
// `only` narrows the run to a comma-separated position list. The D1244 templates are graded
// that way: their whole point is the six `block_*` cells, and a full 52-cell sweep of three
// more templates would put this suite over the gate's time budget for nothing.
const runMatrix = (template: string, only = "", extra: string[] = []) => {
  const key = [template, only, ...extra].join("#");
  let p = CACHE.get(key);
  if (!p) {
    p = runMatrixOnce(template, only, extra);
    CACHE.set(key, p);
  }
  return p;
};

const runMatrixOnce = async (
  template: string,
  only: string,
  extra: string[],
): Promise<{ code: number; cells: Cell[]; out: string }> => {
  const args = [
    "run",
    await builtScript(MATRIX, { cwd: ROOT }),
    "--",
    template.startsWith("/") ? template : `${TEMPLATES}/${template}`,
    "--compiler",
    COMPILER,
    "--vl",
    VL,
  ];
  if (only) args.push("--only", only);
  args.push(...extra);
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args,
    cwd: ROOT,
    stdout: "piped",
    stderr: "piped",
    env: nativeEnv({ NO_COLOR: "1" }),
  }).output();
  const out = new TextDecoder().decode(stdout) + new TextDecoder().decode(stderr);
  const cells: Cell[] = [];
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(/^\| `([a-z_0-9]+)` \| ([a-z-]+) \| (.*?) \|$/);
    if (m) cells.push({ position: m[1], face: m[2], grade: m[3].trim() });
  }
  if (cells.length === 0) throw new Error(`${template}: no table rows parsed from:\n${out}`);
  return { code, cells, out };
};

const gradeOf = (cells: Cell[], position: string, face: string): string => {
  const c = cells.find((x) => x.position === position && x.face === face);
  if (!c) throw new Error(`no cell for ${position}/${face}`);
  return c.grade;
};

const wantVerdict = (
  cells: Cell[],
  position: string,
  face: string,
  want: string,
  why: string,
) => {
  const grade = gradeOf(cells, position, face);
  const got = verdictOf(grade);
  if (got !== want) {
    throw new Error(
      `${position}/${face}: want ${want} (${why}), got ${got} — full grade: ${grade}`,
    );
  }
};

Deno.test({
  name: "matrix: every grade is in the probe-grade vocabulary, and both faces are generated",
  ignore: !ENABLED,
  fn: async () => {
    const { cells } = await runMatrix("orerr-generic-pin.matrix.vl");
    for (const c of cells) verdictOf(c.grade);
    const positions = new Set(cells.map((c) => c.position));
    // The standard list. A position dropped from the matrix is a position no brief will
    // grade again, which is exactly how D965 lost global assignment in the first place.
    for (
      const p of [
        "binding",
        "return_inferred",
        "return_annotated",
        "argument",
        "struct_field_init",
        "struct_field_assign",
        "array_element",
        "array_element_assign",
        "array_push",
        "local_assign",
        "global_init",
        "global_assign",
        "map_value",
        "closure_capture",
        "is_in_if",
        "is_in_while",
        "is_in_and",
        "is_in_not",
        "else_if",
        "early_return_guard",
        "two_instances",
        // The `block_*` six, added for D1244: a module-scope BLOCK is a scope none of the
        // twenty above opens, so `closure_capture` graded that capability green.
        "block_if",
        "block_if_capture",
        "block_while",
        "block_while_capture",
        "block_bare",
        "block_bare_capture",
        // The `*_place` three, added for D1729: every position above binds the delivery to
        // `v` and proves over that name, so the receiver each proof presents is an Ident.
        // D1719 and D1729 are both narrowed reads at a non-Ident receiver, and the whole
        // grid above graded them green on both seeds while they were live.
        "array_element_place",
        "map_value_place",
        "struct_field_place",
      ]
    ) {
      if (!positions.has(p)) {
        throw new Error(`capability-matrix.vl no longer generates the ${p} position`);
      }
    }
    const faces = new Set(cells.map((c) => c.face));
    if (!faces.has("annotated") || !faces.has("un-annotated")) {
      throw new Error(`want both faces, got ${[...faces].join(", ")}`);
    }
    if (cells.length !== positions.size * 2) {
      throw new Error(`want 2 cells per position, got ${cells.length} for ${positions.size}`);
    }
  },
});

Deno.test({
  name: "matrix: D1042's template runs everywhere, the INFERRED return too (D1194)",
  ignore: !ENABLED,
  fn: async () => {
    const { code, cells } = await runMatrix("orerr-generic-pin.matrix.vl");
    for (const face of ["annotated", "un-annotated"]) {
      wantVerdict(cells, "binding", face, "RUNS", "D1042 closed 2026-09-02");
      wantVerdict(cells, "array_push", face, "RUNS", "D1042 closed 2026-09-02");
      wantVerdict(cells, "global_assign", face, "RUNS", "D965's missed position");
      wantVerdict(cells, "two_instances", face, "RUNS", "two pins of one generic in a module");
      wantVerdict(cells, "return_inferred", face, "RUNS", "D1194 closed 2026-10-03");
      // THE BLOCK FAMILY REACHES THIS TEMPLATE TOO, and that is the point of adding it: the
      // generic-pinned box is check-clean invalid wasm when captured out of a module-scope
      // block, which nothing graded before the positions existed. D1244's mechanism, this
      // template's value.
      wantVerdict(cells, "block_if", face, "RUNS", "the plain read inside the block is fine");
      wantVerdict(cells, "block_if_capture", face, "RUNS", "D1244 closed: the module block is a frame");
    }
    // Back to `exit 0`, and the third value this assertion has held. It wanted 0 before the
    // `block_*` positions existed, non-zero while D1244's captured box was SILENT, and 0
    // again now the frame landed. The cells above are pinned by name so the number cannot
    // move a fourth time without someone saying which cell moved.
    if (code !== 0) {
      throw new Error(`want exit 0 once D1244's block cells run, got ${code}`);
    }
  },
});

Deno.test({
  name: "matrix: D1197's `.push` cell runs, and D1370's four annotated captures run too",
  ignore: !ENABLED,
  fn: async () => {
    const { code, cells } = await runMatrix("narrowed-nullable-ref-push.matrix.vl");
    for (const face of ["annotated", "un-annotated"]) {
      wantVerdict(
        cells,
        "array_push",
        face,
        "RUNS",
        "D1197 closed: `.push` asks `nulNicheRecoverOwed` like its siblings",
      );
      wantVerdict(cells, "binding", face, "RUNS", "D1197's matrix: eight positions run");
      wantVerdict(cells, "argument", face, "RUNS", "D1197's matrix: eight positions run");
      wantVerdict(cells, "return_annotated", face, "RUNS", "D1197's matrix: eight positions run");
      // A GUARDed template cannot nest a module global's initialiser, and the harness says
      // so rather than reporting a refusal it manufactured itself.
      wantVerdict(cells, "global_init", face, "skipped", "a global init cannot nest in a guard");
    }
    // D1370 — CLOSED (D1632). Making a module-scope block a real frame let four captured
    // cells reach the emitter, and the ANNOTATED rebind then arrived with a rep nothing
    // converted: `const c: Item = e` under `if e != null`. `captureValKind` now types the env
    // field from the LOCAL rather than re-deriving it from the annotation, so all four run.
    // The face stays part of the pin: the un-annotated one ran throughout, and a fix that
    // moved only one face would show here rather than in a count.
    for (const p of ["closure_capture", "block_if_capture", "block_while_capture", "block_bare_capture"]) {
      wantVerdict(cells, p, "annotated", "RUNS", "D1370 closed: the env field matches the local");
      wantVerdict(cells, p, "un-annotated", "RUNS", "D1370's un-annotated face always ran");
    }
    // No silent cell survives, and the count is asserted so a new one cannot appear unnamed.
    const silent = cells.filter((c) => verdictOf(c.grade) === "SILENT");
    if (silent.length !== 0) {
      throw new Error(
        `want 0 SILENT cells once D1370 closes, got ${silent.length}: ` +
          silent.map((c) => `${c.position}/${c.face}`).join(", "),
      );
    }
    if (code !== 0) {
      throw new Error(`want exit 0 once D1370's four cells run, got ${code}`);
    }
  },
});

// THE `block_*` FAMILY, GRADED AGAINST D1244 — the row the harness could not see.
//
// D1244 is a closure capturing a ref local declared in a MODULE-SCOPE block. Every one of the
// original twenty positions delivered at module scope or inside a function and none opened a
// block, so `closure_capture` graded that capability GREEN while the row was live. These two
// tests are the controls that prove the six new positions can speak: the struct rep is D1244's
// own LOUD cell, the `i32[]` rep is one of the two the row names as check-clean invalid wasm,
// and `block_bare` is the plain bare block D1253 closed. Only the six block positions are run —
// `--only` — because three more 52-cell sweeps would cost the gate more than they say.

const BLOCKS =
  "block_if,block_if_capture,block_while,block_while_capture,block_bare,block_bare_capture";

Deno.test({
  name: "matrix: D1244 CLOSED — a captured struct in a module-scope block, three block kinds",
  ignore: !ENABLED,
  fn: async () => {
    const { code, cells } = await runMatrix("module-block-capture-struct.matrix.vl", BLOCKS);
    for (const face of ["annotated", "un-annotated"]) {
      // The controls: a PLAIN read of the same local in the same block runs. Without these
      // the loud cells below would be satisfied by a block that never worked at all.
      wantVerdict(cells, "block_if", face, "RUNS", "D1244: the capture is the ingredient");
      wantVerdict(cells, "block_while", face, "RUNS", "D1244: the capture is the ingredient");
      for (const p of ["block_if_capture", "block_while_capture", "block_bare_capture"]) {
        // Was D1244's `field access receiver is not a struct`; the close removes the message
        // along with the refusal, so the verdict IS the assertion now.
        wantVerdict(cells, p, face, "RUNS", "D1244 closed 2026-09-03: the module block is a frame");
      }
      // D1253 CLOSED the floor that used to sit under all three: a bare block now lowers like
      // any other scope, so the plain-read bare cell runs with its `if` and `while` siblings
      // and `block_bare_capture` above reaches D1244's own message instead of the floor's.
      wantVerdict(cells, "block_bare", face, "RUNS", "D1253 closed");
    }
    // No SILENT cell and no runs lost: a loud refusal is not a failure of the harness, and
    // this is the exit-0 control the orerr template used to be.
    if (code !== 0) throw new Error(`want exit 0 with no silent cell, got ${code}`);
  },
});

Deno.test({
  name: "matrix: D1244 CLOSED at the `i32[]` rep too — the two silent cells and D1253's price",
  ignore: !ENABLED,
  fn: async () => {
    const { code, cells } = await runMatrix("module-block-capture-list.matrix.vl", BLOCKS);
    for (const face of ["annotated", "un-annotated"]) {
      wantVerdict(cells, "block_if", face, "RUNS", "the plain read of the list is fine");
      wantVerdict(cells, "block_if_capture", face, "RUNS", "D1244 closed 2026-09-03");
      wantVerdict(cells, "block_while_capture", face, "RUNS", "D1244 closed 2026-09-03");
      // D1253's PRICE, NOW REPAID. Closing the bare-block floor made this cell reachable and
      // it moved emit-refuses -> SILENT; D1244's frame moves it the rest of the way. A price
      // pinned by name is what let this be read as repayment rather than noticed as a number.
      wantVerdict(cells, "block_bare_capture", face, "RUNS", "D1253's price, repaid by D1244");
      wantVerdict(cells, "block_bare", face, "RUNS", "D1253 closed");
    }
    if (code !== 0) throw new Error(`want exit 0 once the ref reps run, got ${code}`);
  },
});

// D1500 — THE `local_assign` POSITION, GRADED AGAINST THE ROW THAT NAMED IT.
//
// `emitAssign` has two arms and the matrix had a cell for one: `global_assign` covers the
// `global.set` arm (D965's missed position), and the `local.set` arm — the plainest
// reassignment in the language — had none. D1500 is a compiler TRAP that lives at exactly
// that position: `let len = 0; len = xs[0]` over an `i32[]` crashed the compiler while the
// same value graded RUNS at all twenty-six other cells, in both faces. Only the one position
// is run: this is the control for the POSITION, not a second sweep of the value.
Deno.test({
  name: "matrix: D1500's `local_assign` position exists and its own template runs there",
  ignore: !ENABLED,
  fn: async () => {
    const { cells } = await runMatrix("index-read-into-local-assign.matrix.vl", "local_assign");
    for (const face of ["annotated", "un-annotated"]) {
      wantVerdict(cells, "local_assign", face, "RUNS", "D1500 closed 2026-09-03");
    }
    if (cells.length !== 2) {
      throw new Error(`want the 2 local_assign cells, got ${cells.length}`);
    }
  },
});

// STAGING ASSERTS STAY UNREACHED. The staging-plan builder and lowering sites and the lead-guard
// sites are internal-compiler-error asserts; a check-clean spelling that reaches one grades
// COMPILER FAULT and fails the matrix. The gate runs the lead-guard positions a fused read and a
// valued `if` reach (the map store #11229 converted among them); the Sweep's `staging-matrix` job
// runs all fourteen templates at every position.
const STAGING_SUBSET: [string, string][] = [
  ["lead-guard-fused-get.matrix.vl", "map_set,map_value,array_push,struct_field_assign,field_after"],
  ["lead-guard-valued-if.matrix.vl", "map_set,array_push,arg_after,record_compare"],
];
Deno.test({
  name: "matrix: staging asserts — the lead-guard positions run, and none is a COMPILER FAULT",
  ignore: !ENABLED,
  fn: async () => {
    for (const [t, only] of STAGING_SUBSET) {
      const { code, cells, out } = await runMatrix(t, only);
      const faults = cells.filter((c) => verdictOf(c.grade) === "COMPILER FAULT");
      if (faults.length > 0) {
        throw new Error(`${t}: want 0 COMPILER FAULT cells, got ${faults.map((c) => `${c.position}/${c.face}`).join(", ")}`);
      }
      const notRuns = cells.filter((c) => verdictOf(c.grade) !== "RUNS");
      if (notRuns.length > 0 || code !== 0) {
        throw new Error(`${t}: want every cell RUNS and exit 0, got exit ${code}: ${notRuns.map((c) => `${c.position}/${c.face} ${c.grade}`).join("; ")}\n${out.slice(-400)}`);
      }
      if (cells.length !== only.split(",").length * 2) {
        throw new Error(`${t}: want ${only.split(",").length * 2} cells, got ${cells.length}`);
      }
    }
  },
});

// A PROGRAM'S TRAP IS NOT THE COMPILER'S. A check-clean cell whose built program trapped was
// graded COMPILER TRAP, from the backtrace alone, and the matrix exited 0 over it. The host
// says which module trapped (exit 70 and its banner for the compiler), so the cell is now
// TRAP (program), clause 1, and the matrix exits 1. The control is a proof that reads past a
// list's end: `vl check` rc 0, `vl run` `wasm trap: out of bounds array access`. The
// compiler-trap half is in vl_capability_matrix_port_test.ts, on a stub, since no master seed
// traps the compiler on demand.
const PROGRAM_TRAP_TEMPLATE = `// An out-of-bounds read as the proof.
// @@PRELUDE@@
function __show(x) { const l = [x]; print(l[3]) }
const __v0: string | null = null
// @@VALUE@@
__v0
// @@TYPE@@
string | null
// @@PROOF@@
__show(v)
// @@WANT@@
null
`;

// An emit refusal's reason is the refusal's own text. `vl check` prints a parenthesised note
// when a program imports std (`(std: modules not linted …)`), and the reason column once quoted
// that note for every emit refusal, since it is the first line the check phase leaves. The
// control imports std through interpolation and is refused at emit by the test hook.
const EMIT_REASON_TEMPLATE = `// An emit refusal past a clean check, with std imported: the harness's own hook, which
// \`--test-emit-refusal\` refuses at emit, so no capability fix moves it.
// @@PRELUDE@@
function __vl_test_emit_refusal__() {}
__vl_test_emit_refusal__()
print("\\{1}")
// @@VALUE@@
1
// @@TYPE@@
i32
// @@PROOF@@
print("\\{v}")
// @@WANT@@
1
`;

Deno.test({
  name: "matrix: an emit refusal's reason is the refusal text, not a check note",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_capability_matrix_reason_" });
    try {
      const t = `${dir}/emit-reason.matrix.vl`;
      await Deno.writeTextFile(t, EMIT_REASON_TEMPLATE);
      const { cells } = await runMatrix(t, "binding,argument", ["--test-emit-refusal"]);
      for (const face of ["annotated", "un-annotated"]) {
        for (const p of ["binding", "argument"]) {
          const grade = gradeOf(cells, p, face);
          if (verdictOf(grade) !== "emit refuses") {
            throw new Error(
              `${p}/${face}: the control no longer reaches an emit refusal, so this guard measures ` +
                `nothing: \`--test-emit-refusal\` no longer refuses the hook call. Got: ${grade}`,
            );
          }
          if (!grade.includes("test-only refusal") || grade.includes("not linted")) {
            throw new Error(`${p}/${face}: want the refusal's own text as the reason, got ${grade}`);
          }
        }
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "matrix: a check-clean program that traps is TRAP (program) and exits 1",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_capability_matrix_trap_" });
    try {
      const t = `${dir}/program-trap.matrix.vl`;
      await Deno.writeTextFile(t, PROGRAM_TRAP_TEMPLATE);
      const { code, cells, out } = await runMatrix(t, "binding,argument");
      for (const face of ["annotated", "un-annotated"]) {
        for (const p of ["binding", "argument"]) {
          wantVerdict(cells, p, face, "TRAP (program)", "check rc 0, then the program traps");
          const grade = gradeOf(cells, p, face);
          if (!grade.includes("wasm trap: out of bounds array access")) {
            throw new Error(`${p}/${face}: want the trap named, got ${grade}`);
          }
        }
      }
      if (!out.includes("-> program trap   4")) {
        throw new Error(`want the summary to count 4 program traps, got:\n${out}`);
      }
      if (code !== 1) throw new Error(`want exit 1 on a program trap (clause 1), got ${code}`);
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// The control for the output contract: a want that is only a substring of what ran, a `twice`
// that printed once, and a line beside the wanted one are each WRONG, never RUNS.
Deno.test({
  name: "matrix: a cell's want is its whole output, each line compared exactly",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir();
    try {
      const path = `${dir}/want-exact.matrix.vl`;
      await Deno.writeTextFile(
        path,
        [
          "// @@VALUE@@",
          "1",
          "// @@TYPE@@",
          "i32",
          "// @@WANT@@",
          "1",
          "// @@PROOF@@",
          "print(v)",
          "// @@CELL_substring@@",
          "// want: 2147483648",
          "print(-2147483648)",
          "// @@CELL_twice_once@@",
          "// want: 7 twice",
          "print(7)",
          "// @@CELL_extra_line@@",
          "// want: true",
          'print("noise")',
          "print(true)",
          "// @@CELL_exact@@",
          "// want: 5",
          "print(5)",
          "// @@CELL_twice@@",
          "// want: 7 twice",
          "print(7)",
          "print(7)",
          "// @@CELL_lines@@",
          "// want: noise then true",
          'print("noise")',
          "print(true)",
          "",
        ].join("\n"),
      );
      const { code, cells, out } = await runMatrix(
        path,
        "substring,twice_once,extra_line,exact,twice,lines",
      );
      for (const face of ["annotated", "un-annotated"]) {
        for (const p of ["substring", "twice_once", "extra_line"]) {
          wantVerdict(cells, p, face, "WRONG", "the output is not exactly the want");
        }
        for (const p of ["exact", "twice", "lines"]) {
          wantVerdict(cells, p, face, "RUNS", "the output is exactly the want");
        }
      }
      // A WRONG cell ran check-clean and printed another value: clause 1, so the matrix exits 1.
      if (!out.includes("-> wrong value    6")) {
        throw new Error(`want the summary to count 6 wrong cells, got:\n${out}`);
      }
      if (code !== 1) throw new Error(`want exit 1 on a WRONG cell (clause 1), got ${code}`);
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// A template every graded cell of which refuses at check measures nothing, so it is red (a BLIND
// TEMPLATE) unless it declares the refusal owed. Every built-in position but `binding` is skipped,
// which keeps the full grade the guard needs to two cells.
const blindTemplate = async (dir: string, owed: boolean): Promise<string> => {
  const list = await new Deno.Command(VL, {
    args: ["run", await builtScript(MATRIX, { cwd: ROOT }), "--", "--list-positions"],
    cwd: ROOT,
    stdout: "piped",
    env: nativeEnv({ NO_COLOR: "1" }),
  }).output();
  const positions = new TextDecoder().decode(list.stdout).split(/\r?\n/)
    .map((l) => l.split(/\s+/)[0]).filter((p) => p !== "" && p !== "binding");
  const lines = [
    "// @@VALUE@@",
    "__never_declared",
    "// @@TYPE@@",
    "i32",
    "// @@WANT@@",
    "1",
    "// @@PROOF@@",
    "print(v)",
    "// @@SKIP@@",
    ...positions.map((p) => `${p}: the guard's test grades only \`binding\``),
  ];
  if (owed) lines.push("// @@OWED@@", "undeclared identifier");
  const path = `${dir}/${owed ? "owed" : "blind"}.matrix.vl`;
  await Deno.writeTextFile(path, lines.join("\n") + "\n");
  return path;
};

Deno.test({
  name: "matrix: a template every cell of which refuses at check is BLIND and exits 1, unless owed",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_capability_matrix_blind_" });
    try {
      const blind = await runMatrix(await blindTemplate(dir, false));
      if (!blind.out.includes("BLIND TEMPLATE blind.matrix.vl: every graded cell refuses at check")) {
        throw new Error(`want the blind template named, got:\n${blind.out}`);
      }
      if (blind.code !== 1) throw new Error(`want exit 1 on a blind template, got ${blind.code}`);
      const owed = await runMatrix(await blindTemplate(dir, true));
      if (owed.out.includes("BLIND TEMPLATE")) {
        throw new Error(`want an owed template not called blind, got:\n${owed.out}`);
      }
      if (!owed.out.includes("2 owed refusals")) {
        throw new Error(`want both binding cells graded owed, got:\n${owed.out}`);
      }
      if (owed.code !== 0) throw new Error(`want exit 0 on an all-owed template, got ${owed.code}`);
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// A `--vl` that names no host must stop the matrix before it grades a cell: run through
// `timeout`, a missing host refused every cell at check and read as a BLIND TEMPLATE.
Deno.test({
  name: "capability-matrix: a missing host fails loudly before any cell is graded",
  ignore: !ENABLED,
  fn: async () => {
    const missing = `${ROOT}/no-such-dir/vl`;
    const { code, stdout } = await new Deno.Command(VL, {
      args: [
        "run",
        await builtScript(MATRIX, { cwd: ROOT }),
        "--",
        `${TEMPLATES}/lk-null-first-join-f64.matrix.vl`,
        "--vl",
        missing,
      ],
      cwd: ROOT,
      stdout: "piped",
      stderr: "piped",
      env: nativeEnv({ NO_COLOR: "1" }),
    }).output();
    const out = new TextDecoder().decode(stdout);
    if (code !== 2 || !out.includes(`no host at ${missing}`) || out.includes("BLIND TEMPLATE")) {
      throw new Error(`want exit 2 naming the missing host, got ${code}:\n${out}`);
    }
  },
});
