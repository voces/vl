// Which open F1/F2 rows' witnesses gen_typed reaches unaided: a row is reached when a generated cell
// fails with its witness's failure key (the gate's class and the compiler's message, names and
// numbers erased). A key is necessary, not sufficient: one shared by several rows, or one with no
// message (a wrong value, a bare `emit error`), is coarse and counted apart from the specific ones.
// Kind: report
// Siblings: scripts/oracle/typed_report.ts (one run's cells) and scripts/oracle/typed_coverage.ts (its axes); neither reads the open rows
// Run by hand: after typed-check.sh --keep runs, to measure a generator change's reach over the open F1/F2 rows (proposal gen-erase).
//
//   node scripts/oracle/typed_reach.ts <keep-dir>... [--rows FILE]
// Each <keep-dir> is a `typed-check.sh --keep` directory. The witnesses are the `Repro:` blocks of
// the rows whose `Family:` is F1* or F2 and whose status is neither closed nor a `runs today` pin;
// they run through the same `vl run --batch` and oracle as the cells. `--rows` writes one line a row.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import process from "node:process";

const args = process.argv.slice(2);
const flag = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : ""; };
const dirs = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--rows");
if (!dirs.length) { console.error("usage: typed_reach.ts <keep-dir>... [--rows FILE]"); process.exit(2); }
const VL = process.env.VL ?? "scripts/vl-host/target/release/vl";
const SEED = process.env.SEED_WASM ?? "build/vl-compiler.wasm";

// The failure key of a cell whose verdict is not AGREE: CHECK for a check refusal, else the compiler's
// first message (the validator's detail for an invalid module), names, quotes and numbers erased.
function keyOf(dir: string, cell: string, verdict: string): string | null {
  if (verdict === "AGREE" || verdict === "SKIP") return null;
  if (verdict === "DISAGREE" || verdict === "UNSOUND") return "MISMATCH";
  let e = "";
  try { e = readFileSync(`${dir}/out/${cell}.vl.err`, "utf8"); } catch { /* no stderr */ }
  const ls = e.split("\n").map((l) => l.trim());
  // A refusal is `vl check`'s report, whose first `[ERROR]: ` line carries the message.
  let m = ls.find((l) => l.startsWith("[ERROR]: ")) ?? ls.find((l) => /^(wasm trap:|failed to compile)/.test(l)) ?? ls[0] ?? "";
  m = m.replace(/^\[ERROR\]: /, "");
  if (m.startsWith("failed to compile")) m = "invalid module: " + (e.match(/Invalid input WebAssembly code at offset \d+: (.*)/)?.[1] ?? "");
  const pre = verdict === "REFUSED" || verdict === "ORACLE-RUNS-REJECTED" ? "CHECK " : "";
  return pre + m.replace(/`[^`]*`|'[^']*'/g, "_").replace(/\((in )?the call of [^)]*\)|\(written into [^)]*\)/g, "")
    .replace(/\d+/g, "N").replace(/\$type/g, "T").replace(/\s+/g, " ").slice(0, 120).trim();
}

function keysOf(dir: string, only?: (cell: string) => boolean): Map<string, string> {
  const out = new Map<string, string>();
  for (const l of readFileSync(`${dir}/verdicts.jsonl`, "utf8").split("\n").filter((l) => l.trim())) {
    const r = JSON.parse(l), cell = String(r.cell);
    if (only && !only(cell)) continue;
    const k = keyOf(dir, cell, String(r.verdict));
    if (k) out.set(cell, k);
  }
  return out;
}

// The open F1/F2 rows and their witnesses.
const rows: { id: string; fam: string; src: string }[] = [];
for (const inv of ["docs/internals/inventory", "docs/internals/inventory-2"]) {
  for (const f of readdirSync(inv).filter((f) => /^D\d+\.md$/.test(f))) {
    const t = readFileSync(`${inv}/${f}`, "utf8"), ls = t.split("\n");
    const fam = t.match(/^Family: (\S+)/m)?.[1] ?? "";
    if (!/^F[12]/.test(fam) || /^\*\*(closed|runs today)/i.test(ls[2] ?? "")) continue;
    const at = ls.findIndex((l) => l.startsWith("Repro:"));
    if (at < 0) continue;
    const body: string[] = [];
    for (const l of ls.slice(at + 1)) { if (l && !l.startsWith("    ")) break; body.push(l.slice(4)); }
    rows.push({ id: f.slice(0, -3), fam, src: body.join("\n").trim() + "\n" });
  }
}

const work = mkdtempSync(`${tmpdir()}/typed-reach-`);
try {
  mkdirSync(`${work}/cases`);
  mkdirSync(`${work}/out`);
  for (const r of rows) writeFileSync(`${work}/cases/${r.id}.vl`, r.src);
  try {
    execFileSync(VL, ["run", "--batch", "--case-timeout", "20", "--out-dir", `${work}/out`, "--compiler", SEED, ...rows.map((r) => `${work}/cases/${r.id}.vl`)], { stdio: "ignore" });
  } catch { /* a failing case exits non-zero; its output is what is read */ }
  try {
    execFileSync("node", ["scripts/oracle/oracle.ts", "diff", `${work}/cases`, `${work}/out`, "--json", `${work}/verdicts.jsonl`], { stdio: "ignore" });
  } catch { /* it exits 1 on a disagreement, which a failing witness is */ }
  const wit = keysOf(work);

  const gen = new Map<string, string[]>();
  for (const d of dirs) for (const [c, k] of keysOf(d, (c) => c.startsWith("gt_"))) gen.set(k, [...(gen.get(k) ?? []), c]);
  const share = new Map<string, number>();
  for (const k of wit.values()) share.set(k, (share.get(k) ?? 0) + 1);
  const coarse = (k: string) => (share.get(k) ?? 0) > 1 || k === "MISMATCH" || /^emit error$/.test(k);

  const lines: string[] = [];
  let specific = 0, specificHit = 0, coarseHit = 0, quiet = 0;
  for (const r of rows) {
    const k = wit.get(r.id);
    if (!k) { quiet++; lines.push(`${r.id}\t${r.fam}\tno failure\t-`); continue; }
    const hits = gen.get(k) ?? [];
    if (coarse(k)) { if (hits.length) coarseHit++; } else { specific++; if (hits.length) specificHit++; }
    lines.push(`${r.id}\t${r.fam}\t${hits.length ? `reached ${hits.length} (${hits[0]})` : "not reached"}${coarse(k) ? " coarse" : ""}\t${k}`);
  }
  const cells = [...gen.values()].reduce((n, cs) => n + cs.length, 0);
  console.log(`typed reach: ${rows.length} open F1/F2 rows; ${quiet} witness(es) no longer fail`);
  console.log(`typed reach: ${specificHit} of ${specific} rows with a specific key reached; ${coarseHit} of ${rows.length - quiet - specific} with a coarse key (${dirs.length} run(s), ${cells} failing cells)`);
  const rf = flag("--rows");
  if (rf) writeFileSync(rf, lines.sort().join("\n") + "\n");
} finally {
  rmSync(work, { recursive: true, force: true });
}
