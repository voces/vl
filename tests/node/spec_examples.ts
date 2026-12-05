// The spec is executed against the real compiler. Every ```vl (or ```vl layout) example in docs/spec/*.md
// (OPEN-QUESTIONS.md aside: its examples are questions, not rules) that says what it does is
// run through the native `vl`:
//
//   `// prints X`      the program checks clean and its whole output is X (one value per comment;
//                      `// prints a, b (one per line)` is several lines);
//   `// refused: M`    `vl check` refuses it with an error whose message contains M (`…` in M
//                      stands for any text);
//   `// traps`         it checks clean and traps when run, after printing any `// prints` lines;
//   `// warns: M`      `vl check` reports a warning whose message contains M.
//
// A `// file: <path>` line starts a file of a multi-file example; the last file is the entry.
// An example the compiler does not yet agree with carries a `// diverges: <row or ruling>` line,
// beside a `Status:` line on its rule. A marked example that now agrees fails until its mark is
// removed, and the number of marks may not rise over the change's base (markCap). The independent oracle runs the
// same examples in tests/node/oracle_smoke.ts. No assertion library, per CLAUDE.md.
//
// A second test holds the spec's anchors and links: every rule has a unique anchor, every link
// resolves, and no rule reference is left unlinked (scripts/spec-links.ts writes them).
//
// Run: node --test tests/node/spec_examples.ts

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { COMPILER, exec, ROOT, SKIP, VL } from "./support/vl.ts";
import { problems } from "../../scripts/spec-links.ts";

// The most `// diverges:` marks docs/spec may hold: its count at the change's base (the
// merge-base with origin/master, scripts/ci-merge-base.sh), plus the rise a ledger entry this
// change adds names. A mark may be added only for a rule that has a Status line and a filed row,
// and says so in `scripts/ratchet-ledger.d/<branch>.txt`, one tab-separated line
// `spec-diverges<TAB>+N<TAB>why`. There is no committed count, so no two changes edit one number.
// Returns null, and a note, when the tree has no base to measure from.
function markCap(): number | null {
  const git = (...a: string[]) => spawnSync("git", a, { cwd: ROOT, encoding: "utf8" });
  const base = spawnSync("bash", ["scripts/ci-merge-base.sh"], { cwd: ROOT, encoding: "utf8" }).stdout.trim();
  if (!base) {
    console.log("spec: no merge-base with origin/master; the divergence-mark cap is not measured");
    return null;
  }
  const at = git("grep", "-hE", "^\\s*//\\s*diverges:", base, "--", "docs/spec").stdout;
  let cap = at.split("\n").filter((l) => l.trim()).length;
  const ledger = join(ROOT, "scripts/ratchet-ledger.d");
  if (existsSync(ledger)) {
    for (const f of readdirSync(ledger).filter((n) => n.endsWith(".txt"))) {
      if (git("cat-file", "-e", `${base}:scripts/ratchet-ledger.d/${f}`).status === 0) continue;
      for (const l of readFileSync(join(ledger, f), "utf8").split("\n")) {
        const [row, delta] = l.split("\t");
        if (row === "spec-diverges" && /^\+\d+$/.test(delta ?? "")) cap += Number(delta);
      }
    }
  }
  return cap;
}

type Example = {
  where: string;
  files: [string, string][];
  prints: string[];
  refused: string[];
  warns: string[];
  traps: boolean;
  diverges: boolean;
  layout: boolean;
};

function examples(): Example[] {
  const dir = join(ROOT, "docs/spec");
  const out: Example[] = [];
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".md") && n !== "OPEN-QUESTIONS.md").sort()) {
    const text = readFileSync(join(dir, f), "utf8");
    for (const m of text.matchAll(/```vl( layout)?\n([\s\S]*?)```/g)) {
      const src = m[2];
      const layout = m[1] !== undefined;
      const line = text.slice(0, m.index).split("\n").length + 1;
      const prints: string[] = [];
      const refused: string[] = [];
      const warns: string[] = [];
      let traps = false;
      let diverges = false;
      for (const l of src.split("\n")) {
        const p = /\/\/\s*prints\s+(.*)$/.exec(l);
        if (p) {
          const v = p[1].trim();
          const many = /^(.*) \(one per line\)$/.exec(v);
          if (many) prints.push(...many[1].split(/, (?:then )?/));
          else prints.push(...v.replace(/, then /g, "\n").split("\n"));
        }
        const r = /\/\/\s*refused:?\s*(.*)$/.exec(l);
        if (r) refused.push(r[1].trim());
        const w = /\/\/\s*warns:\s*(.*)$/.exec(l);
        if (w) warns.push(w[1].trim());
        if (/\/\/.*\btraps\b/.test(l)) traps = true;
        if (/^\s*\/\/\s*diverges:/.test(l)) diverges = true;
      }
      if (!prints.length && !refused.length && !traps) continue;
      const parts = src.split(/^\/\/ file: (\S+)\n/m);
      const files: [string, string][] = [];
      if (parts.length > 1) {
        for (let i = 1; i < parts.length; i += 2) files.push([parts[i], parts[i + 1]]);
      } else {
        files.push([`${f.slice(0, -3)}_${line}.vl`, src]);
      }
      out.push({ where: `${f}:${line}`, files, prints, refused, warns, traps, diverges, layout });
    }
  }
  return out;
}

// Whether `got` contains each `…`-separated piece of `want`, in order.
function says(want: string, got: string): boolean {
  let at = 0;
  for (const piece of want.replace(/\.$/, "").split("…").map((s) => s.trim())) {
    if (!piece) continue;
    const k = got.indexOf(piece, at);
    if (k < 0) return false;
    at = k + piece.length;
  }
  return true;
}

type Check = { exit: number; errors: string[]; warnings: string[] };
type Run = { out: string; trapped: boolean };

test("spec: every docs/spec example does what it says on the native vl", { skip: SKIP }, () => {
  const exs = examples();
  const tmp = mkdtempSync(join(tmpdir(), "vl-spec-"));
  try {
    const entries: string[] = [];
    exs.forEach((ex, i) => {
      const base = join(tmp, `e${i}`);
      for (const [name, body] of ex.files) {
        mkdirSync(dirname(join(base, name)), { recursive: true });
        writeFileSync(join(base, name), body);
      }
      entries.push(join(base, ex.files[ex.files.length - 1][0]));
    });
    // One batch check for every entry.
    const checks = new Map<string, Check>();
    const c = exec(VL, ["check", "--batch", "--json", "--codegen", ...entries, "--compiler", COMPILER]);
    for (const l of c.out.split("\n")) {
      if (!l.startsWith("{")) continue;
      const j = JSON.parse(l);
      const errors = (j.diagnostics ?? []).filter((d: { severity: string }) => d.severity === "error")
        .map((d: { message: string }) => d.message);
      const warnings = (j.diagnostics ?? []).filter((d: { severity: string }) => d.severity === "warning")
        .map((d: { message: string }) => d.message);
      checks.set(j.file, { exit: j.exit, errors, warnings });
    }
    // One batch run of the clean single-file entries (unique basenames); a program that calls
    // `exit` ends the batch, so whatever it left unrun, and every multi-file entry, runs alone.
    const runs = new Map<string, Run>();
    const clean = entries.filter((e) => checks.get(e)?.exit === 0);
    const single = clean.filter((_, i) => exs[entries.indexOf(clean[i])].files.length === 1);
    const outDir = join(tmp, "out");
    mkdirSync(outDir);
    exec(VL, ["run", "--batch", "--out-dir", outDir, ...single, "--compiler", COMPILER]);
    for (const e of clean) {
      const base = e.split("/").pop()!;
      const o = join(outDir, `${base}.out`);
      if (single.includes(e) && existsSync(o)) {
        const err = existsSync(join(outDir, `${base}.err`)) ? readFileSync(join(outDir, `${base}.err`), "utf8") : "";
        runs.set(e, { out: readFileSync(o, "utf8"), trapped: /trap/i.test(err) });
      } else {
        const r = exec(VL, ["run", e, "--compiler", COMPILER]);
        runs.set(e, { out: r.out, trapped: /trap/i.test(r.err) });
      }
    }
    const bad: string[] = [];
    let marks = 0;
    exs.forEach((ex, i) => {
      const e = entries[i];
      const ck = checks.get(e);
      const run = runs.get(e);
      let why = "";
      const unwarned = ck ? ex.warns.filter((w) => w && !ck.warnings.some((m) => says(w, m))) : [];
      if (!ck) why = "vl check gave no answer";
      else if (unwarned.length) why = `want a warning with ${JSON.stringify(unwarned[0])}, got ${JSON.stringify(ck.warnings)}`;
      else if (ex.refused.length) {
        const missing = ex.refused.filter((r) => r && !ck.errors.some((m) => says(r, m)));
        if (ck.exit === 0) why = `want refused (${JSON.stringify(ex.refused[0])}), got a clean check`;
        else if (missing.length) why = `want refused with ${JSON.stringify(missing[0])}, got ${JSON.stringify(ck.errors)}`;
      } else if (ck.exit !== 0) why = `want a clean check, got ${JSON.stringify(ck.errors)}`;
      else if (!run) why = "the program did not run";
      else {
        const lines = run.out === "" ? [] : run.out.replace(/\n$/, "").split("\n");
        const want = ex.prints;
        const printed = lines.join("\n") === want.join("\n") || lines.join(", ") === want.join(", ");
        if (ex.traps) {
          if (!run.trapped) why = `want a trap, got output ${JSON.stringify(run.out)}`;
          else if (want.length && lines.slice(0, want.length).join("\n") !== want.join("\n")) {
            why = `want ${JSON.stringify(want)} before the trap, got ${JSON.stringify(lines)}`;
          }
        } else if (run.trapped) why = `want ${JSON.stringify(want)}, got a trap`;
        else if (!printed) why = `want ${JSON.stringify(want)}, got ${JSON.stringify(lines)}`;
      }
      if (ex.diverges) {
        marks++;
        if (!why) bad.push(`${ex.where}: agrees with the compiler now; remove its \`// diverges:\` mark and its Status line`);
      } else if (why) bad.push(`${ex.where}: ${why}`);
    });
    const cap = markCap();
    if (cap !== null && marks > cap) {
      bad.push(`want at most ${cap} \`// diverges:\` marks in docs/spec (its count at the base, plus a spec-diverges ledger entry), got ${marks}`);
    }
    if (exs.length < 300) bad.push(`want at least 300 spec examples graded, got ${exs.length}`);
    if (bad.length) throw new Error(`${bad.length} of ${exs.length} spec examples:\n` + bad.join("\n"));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("spec: every rule has one anchor and every cross-reference is a link that resolves", () => {
  const p = problems();
  if (p.length) throw new Error(`want no anchor or link problems in docs/spec, got ${p.length}:\n` + p.join("\n"));
});

// A `Cost:` line names the test that holds it as a code span (coordinator ruling, 2026-12-05);
// every path-shaped span in one must exist in the tree.
test("spec: every path a Cost line names exists", () => {
  const bad: string[] = [];
  const dir = join(ROOT, "docs/spec");
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".md"))) {
    const text = readFileSync(join(dir, f), "utf8").replace(/```[\s\S]*?```/g, "");
    for (const line of text.split("\n").filter((l) => /^Cost:/.test(l))) {
      for (const m of line.matchAll(/`([\w./-]+\/[\w.-]+\.\w+)`/g)) {
        if (!existsSync(join(ROOT, m[1]))) bad.push(`${f}: Cost line names ${m[1]}, which does not exist`);
      }
    }
  }
  if (bad.length) throw new Error(`want every Cost-line path to exist, got:\n` + bad.join("\n"));
});

// Every runnable single-file example is in `vl fmt`'s canonical form (coordinator ruling,
// 2026-12-05). Refused examples are exempt, and so is a diverging example `vl fmt` cannot parse yet.
// So is a ```vl layout example, whose line breaks, spacing or comments are what it shows; its
// `// prints` claims still run above.
test("spec: every runnable example is fmt-stable", { skip: SKIP }, () => {
  const tmp = mkdtempSync(join(tmpdir(), "vl-spec-fmt-"));
  try {
    const exs = examples().filter((ex) => ex.files.length === 1 && ex.refused.length === 0 && !ex.layout);
    const names: string[] = [];
    exs.forEach((ex, i) => {
      const name = join(tmp, `f${i}.vl`);
      writeFileSync(name, ex.files[0][1]);
      names.push(name);
    });
    const r = exec(VL, ["fmt", "-w", ...names, "--compiler", COMPILER]);
    const unparsed = new Set(
      [...(r.out + r.err).matchAll(/fmt: (\S+\.vl): parse error/g)].map((m) => m[1]),
    );
    const bad: string[] = [];
    exs.forEach((ex, i) => {
      if (unparsed.has(names[i])) {
        if (!ex.diverges) bad.push(`${ex.where}: vl fmt cannot parse it, and it carries no \`// diverges:\` mark`);
        return;
      }
      if (readFileSync(names[i], "utf8") !== ex.files[0][1]) {
        bad.push(`${ex.where}: not in vl fmt's form; run the example through \`vl fmt\``);
      }
    });
    if (bad.length) throw new Error(`want every runnable spec example fmt-stable, got ${bad.length}:\n` + bad.join("\n"));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// modules.md M5.3's ambient-function table matches the compiler. The candidates are every
// identifier the compiler compares a name against (`== "name"`); one is ambient when calling it
// with no import is not "undeclared identifier". Types and `__name__` intrinsics are not compared.
test("spec: M5.3's ambient functions are the compiler's", { skip: SKIP }, () => {
  const KEYWORDS = new Set(("await break const continue else export extern false for function if import is let match " +
    "null return true type while as in to until step from new flat readonly").split(" "));
  const cands = new Set<string>();
  const cdir = join(ROOT, "compiler");
  for (const f of readdirSync(cdir).filter((n) => n.endsWith(".vl"))) {
    for (const m of readFileSync(join(cdir, f), "utf8").matchAll(/== "([a-zA-Z][a-zA-Z0-9_]*)"/g)) {
      if (!KEYWORDS.has(m[1])) cands.add(m[1]);
    }
  }
  const tmp = mkdtempSync(join(tmpdir(), "vl-spec-amb-"));
  try {
    const files = [...cands].map((n) => {
      const p = join(tmp, `p_${n}.vl`);
      writeFileSync(p, `${n}()\n`);
      return p;
    });
    const c = exec(VL, ["check", "--batch", "--json", ...files, "--compiler", COMPILER]);
    const ambient = new Set<string>();
    for (const l of c.out.split("\n")) {
      if (!l.startsWith("{")) continue;
      const j = JSON.parse(l);
      const name = j.file.split("/").pop().slice(2, -3);
      const errs: string[] = (j.diagnostics ?? []).filter((d: { severity: string }) => d.severity === "error")
        .map((d: { message: string }) => d.message);
      if (errs.some((m) => m.includes(`undeclared identifier '${name}'`))) continue;
      if (errs.some((m) => /expected|found|keyword|unknown type|is a type/.test(m))) continue;
      ambient.add(name);
    }
    const spec = readFileSync(join(ROOT, "docs/spec/modules.md"), "utf8");
    const table = spec.slice(spec.indexOf('<a id="m5-3">'), spec.indexOf('<a id="m5-4">'));
    const listed = new Set<string>();
    for (const row of table.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| types") && !l.startsWith("| kind"))) {
      for (const m of row.matchAll(/`([a-zA-Z][a-zA-Z0-9_]*)`/g)) listed.add(m[1]);
    }
    const missing = [...ambient].filter((n) => !listed.has(n)).sort();
    const extra = [...listed].filter((n) => !ambient.has(n)).sort();
    if (missing.length || extra.length) {
      throw new Error(`want M5.3's ambient functions to match the compiler, got missing ${JSON.stringify(missing)}, not ambient ${JSON.stringify(extra)}`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
