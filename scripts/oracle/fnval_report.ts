// The report over one gen_fnval.ts or gen_inst.ts run: every cell the oracle does not AGREE with,
// by verdict, its axis tuple and the compiler's first message, then how often each axis value is in
// a failing cell.
//
//   deno run -A scripts/oracle/fnval_report.ts <cases> <out> <verdicts.jsonl> [--tsv FILE]
//                                             [--classes FILE] [--gen fnval|inst]
// `--tsv` writes `verdict<TAB>tuple<TAB>message` per failing cell, sorted. `--classes` writes
// `CLASS<TAB>tuple` per failing cell `known.txt` does not list, sorted, in rep-fuzz-check.sh's
// classes: REJECT (an emit refusal), INVALID-WASM, TRAP, MISMATCH (a wrong value), CHECK (a
// check refusal of a program the oracle runs, which no baseline holds), PARSE (a cell that does not
// parse) and GENERATOR (a cell both sides refuse): the last two are template faults.

import * as fnval from "./gen_fnval.ts";
import * as inst from "./gen_inst.ts";

const [cases, out, verdicts] = Deno.args;
const flag = (n: string) => { const i = Deno.args.indexOf(n); return i >= 0 ? Deno.args[i + 1] : ""; };
// `--gen inst` reads gen_inst.ts's cells (`gi_`), else gen_fnval.ts's (`fv_` and composed `fc_`).
const GEN = flag("--gen") || "fnval";
const AXES: Record<string, readonly string[]> = GEN === "inst" ? inst.AXES : fnval.AXES;
const PRODUCT = GEN === "inst" ? "gi_" : "fv_";
const CELL = GEN === "inst" ? /^gi_/ : /^f[vc]_/;
const names = Object.keys(AXES);

// A compiler message without its path and position, so two cells failing alike read alike.
function messageOf(cell: string): string {
  let err = "";
  try { err = Deno.readTextFileSync(`${out}/${cell}.vl.err`); } catch { return ""; }
  const lines = err.split("\n").map((l) => l.trim());
  const line = lines.find((l) => /\.vl:\d+:\d+: /.test(l)) ?? lines.find((l) => /^(emitProgram:|wasm trap:)/.test(l)) ?? lines[0];
  return line.replace(/^.*?\.vl:\d+:\d+: /, "").replace(/inside `[^`]+`/, "inside _").slice(0, 160);
}

// Whether the compiled side refused the cell at parse (its `.vl.err` opens with `parse error`).
function parsesNot(cell: string): boolean {
  try { return Deno.readTextFileSync(`${out}/${cell}.vl.err`).startsWith("parse error"); } catch { return false; }
}

// The cells `known.txt` files: tracked by their rows, not baselined (D18057's ruling).
function knownCells(): Set<string> {
  const lines = Deno.readTextFileSync(new URL("./known.txt", import.meta.url)).split("\n");
  return new Set(lines.map((l) => l.split("#")[0].trim()).filter((l) => CELL.test(l)));
}

// The filed shapes known.txt states as `fnval <row> <CLASS> <n> <cell-regex> [<message-regex>]`:
// a composed cell (`fc_`) is named by its seed, so its row is found by its shape, not its name; `n`
// is the rule's last reading.
function knownRules(): { row: string; cls: string; last: number; cell: RegExp; msg: RegExp }[] {
  const lines = Deno.readTextFileSync(new URL("./known.txt", import.meta.url)).split("\n");
  return lines.map((l) => l.split("#")[0].trim()).filter((l) => l.startsWith("fnval ")).map((l) => {
    const [, row, cls, last, cell, msg] = l.split(/\s+/);
    return { row, cls, last: Number(last), cell: new RegExp(cell), msg: new RegExp(msg ?? "") };
  });
}

// The gate's class of a failing cell, from its verdict and the compiler's first message.
function classOf(verdict: string, msg: string): string {
  if (verdict === "PARSE") return "PARSE";
  if (verdict === "GEN-FAULT") return "GENERATOR";
  if (verdict === "DISAGREE" || verdict === "UNSOUND" || verdict === "FILED-WRONG") return "MISMATCH";
  if (verdict === "REFUSED" || verdict === "ORACLE-RUNS-REJECTED") return "CHECK";
  if (verdict === "REFUSED-FILED") return "REJECT";
  if (/^wasm trap:|error while executing/.test(msg)) return "TRAP";
  if (/failed to compile|failed to validate|invalid module/.test(msg)) return "INVALID-WASM";
  if (/^emitProgram:|^emit error/.test(msg)) return "REJECT";
  return "TRAP";
}

// `fv_` cells are the product's tuples, `fc_` the composed programs (`--compose`).
const rows: { verdict: string; cell: string; tuple: string; msg: string }[] = [];
let total = 0;
for (const l of Deno.readTextFileSync(verdicts).split("\n").filter((l) => l.trim())) {
  const r = JSON.parse(l);
  const cell = String(r.cell);
  if (!CELL.test(cell)) continue;
  total++;
  // A generated program parses and is well-typed by construction, so a cell that does not parse, or
  // one both sides refuse, is a template the generator wrote wrong: it tests nothing, whatever the
  // oracle's verdict, and fails as PARSE or GENERATOR.
  const parse = parsesNot(cell);
  const genFault = r.verdict === "AGREE" && String(r.why ?? "").startsWith("checker refused; oracle faulted");
  if (r.verdict === "AGREE" && !genFault && !parse) continue;
  const verdict = parse ? "PARSE" : genFault ? "GEN-FAULT" : String(r.verdict);
  rows.push({ verdict, cell, tuple: cell.slice(3), msg: messageOf(cell) });
}
rows.sort((a, b) => (a.verdict + a.tuple).localeCompare(b.verdict + b.tuple));

const by = new Map<string, number>();
for (const r of rows) by.set(r.verdict, (by.get(r.verdict) ?? 0) + 1);
console.log(`fnval: ${total} cells, ${total - rows.length} AGREE, PARSE ${by.get("PARSE") ?? 0}` + [...by].filter(([v]) => v !== "PARSE").map(([v, n]) => `, ${v} ${n}`).join(""));
for (const r of rows) console.log(`  ${r.verdict.padEnd(13)} ${r.tuple}\n    ${r.msg}`);

// Each axis value's share of the failing cells, against its share of all cells.
if (rows.length > 0) {
  const all = new Map<string, number>(), bad = new Map<string, number>();
  for (const e of Deno.readDirSync(cases)) {
    if (!e.name.startsWith(PRODUCT)) continue;
    e.name.slice(3, -3).split("-").forEach((v, i) => { const k = `${names[i]}=${v}`; all.set(k, (all.get(k) ?? 0) + 1); });
  }
  for (const r of rows.filter((x) => x.cell.startsWith(PRODUCT))) r.tuple.split("-").forEach((v, i) => { const k = `${names[i]}=${v}`; bad.set(k, (bad.get(k) ?? 0) + 1); });
  console.log("fnval: failing cells per axis value (failing / cells)");
  for (const a of names) {
    const vs = AXES[a].map((v) => `${v} ${bad.get(`${a}=${v}`) ?? 0}/${all.get(`${a}=${v}`) ?? 0}`);
    console.log(`  ${a.padEnd(9)} ${vs.join("  ")}`);
  }
}
const classes = flag("--classes");
if (classes) {
  const known = knownCells();
  const rules = knownRules();
  const hits = rules.map(() => 0);
  const ruleOf = (r: { cell: string; verdict: string; msg: string }) =>
    rules.findIndex((u) => u.cls === classOf(r.verdict, r.msg) && u.cell.test(r.cell) && u.msg.test(r.msg));
  for (const r of rows) {
    const i = known.has(r.cell) ? -1 : ruleOf(r);
    if (i >= 0) hits[i]++;
  }
  const filed = (r: { cell: string; verdict: string; msg: string }) => known.has(r.cell) || ruleOf(r) >= 0;
  // A rule matching past max(2n, n + 4) of its last reading `n` may be absorbing a new mechanism.
  rules.forEach((u, i) => {
    const grew = hits[i] > Math.max(2 * u.last, u.last + 4);
    console.log(`fnval rule ${u.row} ${u.cls} matched ${hits[i]} (last ${u.last})${grew ? " GREW" : ""}`);
  });
  const lines = rows.filter((r) => !filed(r)).map((r) => `${classOf(r.verdict, r.msg)}\t${r.cell.startsWith("fc_") ? r.cell : r.tuple}`);
  const tracked = rows.filter(filed).length;
  console.log(`fnval: ${tracked} failing cell(s) known.txt tracks`);
  Deno.writeTextFileSync(classes, lines.sort().join("\n") + (lines.length ? "\n" : ""));
}
const tsv = flag("--tsv");
if (tsv) Deno.writeTextFileSync(tsv, rows.map((r) => `${r.verdict}\t${r.tuple}\t${r.msg}`).join("\n") + (rows.length ? "\n" : ""));
