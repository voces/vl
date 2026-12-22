// The report over one gen_typed.ts run (typed-check.sh): every cell the oracle does not AGREE
// with, by verdict and the compiler's first message.
// Kind: report
//
//   node scripts/oracle/typed_report.ts <out> <verdicts.jsonl> [--classes FILE]
// `--classes` writes `CLASS<TAB>cell` per failing cell `known.txt` does not list, sorted, in
// rep-fuzz-check.vl's classes: REJECT (an emit refusal, or the IR verifier's), INVALID-WASM, TRAP,
// MISMATCH (a wrong value), CHECK (a check refusal of a program the oracle runs), PARSE (a cell
// that does not parse) and GENERATOR (a cell both sides refuse): the last two are generator faults.

import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { KNOWN, listLines } from "./lists.ts";

const [out, verdicts] = process.argv.slice(2);
const flag = (n: string) => { const a = process.argv.slice(2), i = a.indexOf(n); return i >= 0 ? a[i + 1] : ""; };

// A compiler message without its path and position, so two cells failing alike read alike.
function messageOf(cell: string): string {
  let err = "";
  try { err = readFileSync(`${out}/${cell}.vl.err`, "utf8"); } catch { return ""; }
  const lines = err.split("\n").map((l) => l.trim());
  // A refusal is `vl check`'s report, whose first `[ERROR]: ` line carries the message.
  const line = lines.find((l) => l.startsWith("[ERROR]: ")) ?? lines.find((l) => /\.vl:\d+:\d+: /.test(l)) ??
    lines.find((l) => /^(emitProgram:|wasm trap:)/.test(l)) ?? lines[0];
  return line.replace(/^\[ERROR\]: /, "").replace(/^.*?\.vl:\d+:\d+: /, "").replace(/inside `[^`]+`/, "inside _").slice(0, 160);
}

// Whether the compiled side refused the cell at `stage` ("parse", "emit"), which its report's summary names.
function refusedAt(cell: string, stage: string): boolean {
  try { return readFileSync(`${out}/${cell}.vl.err`, "utf8").includes(`(${stage} error)`); } catch { return false; }
}

// The gate's class of a failing cell, from its verdict and the compiler's first message.
function classOf(verdict: string, cell: string, msg: string): string {
  if (verdict === "PARSE") return "PARSE";
  if (verdict === "GEN-FAULT") return "GENERATOR";
  if (verdict === "DISAGREE" || verdict === "UNSOUND") return "MISMATCH";
  if (verdict === "REFUSED" || verdict === "ORACLE-RUNS-REJECTED") return "CHECK";
  if (verdict === "REFUSED-FILED") return "REJECT";
  if (/^wasm trap:|error while executing/.test(msg)) return "TRAP";
  if (/failed to compile|failed to validate|invalid module/.test(msg)) return "INVALID-WASM";
  // The IR verifier's refusal (`internal compiler error: … breaks verifier rule`) is loud, as an emit
  // refusal is; a module that is built and then fails is INVALID-WASM above.
  if (refusedAt(cell, "emit") || /^internal compiler error/.test(msg)) return "REJECT";
  return "TRAP";
}

const rows: { verdict: string; cell: string; msg: string }[] = [];
let total = 0;
for (const l of readFileSync(verdicts, "utf8").split("\n").filter((l) => l.trim())) {
  const r = JSON.parse(l);
  const cell = String(r.cell);
  if (!cell.startsWith("gt_")) continue;
  total++;
  // A generated program parses and is well-typed by construction, so a cell that does not parse, or
  // one both sides refuse, tests nothing and fails as PARSE or GENERATOR.
  const parse = refusedAt(cell, "parse");
  const genFault = r.verdict === "AGREE" && String(r.why ?? "").startsWith("checker refused; oracle faulted");
  if (r.verdict === "AGREE" && !genFault && !parse) continue;
  rows.push({ verdict: parse ? "PARSE" : genFault ? "GEN-FAULT" : String(r.verdict), cell, msg: messageOf(cell) });
}
rows.sort((a, b) => (a.verdict + a.cell).localeCompare(b.verdict + b.cell));
const by = new Map<string, number>();
for (const r of rows) by.set(r.verdict, (by.get(r.verdict) ?? 0) + 1);
console.log(`typed: ${total} cells, ${total - rows.length} AGREE` + [...by].map(([v, n]) => `, ${v} ${n}`).join(""));
for (const r of rows) console.log(`  ${r.verdict.padEnd(13)} ${r.cell}\n    ${r.msg}`);

const classes = flag("--classes");
if (classes) {
  // The cells `known.txt` files: tracked by their rows, not baselined.
  const known = new Set(listLines(KNOWN).map((l) => l.split("#")[0].trim()).filter((l) => l.startsWith("gt_")));
  const lines = rows.filter((r) => !known.has(r.cell)).map((r) => `${classOf(r.verdict, r.cell, r.msg)}\t${r.cell}`);
  console.log(`typed: ${rows.length - lines.length} failing cell(s) known.txt tracks`);
  writeFileSync(classes, lines.sort().join("\n") + (lines.length ? "\n" : ""));
}
