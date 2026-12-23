// The independent oracle's command line.
// Kind: oracle
//
//   node scripts/oracle/oracle.ts run <file.vl>
//   node scripts/oracle/oracle.ts instances <file.vl>   (the per-instance built-at table)
//   node scripts/oracle/oracle.ts diff <cases-dir> <vl-batch-out-dir> [--json OUT]
//   node scripts/oracle/oracle.ts recording <head.jsonl> [--base <base.jsonl>] [--population P] [--budget-ms N]
//   node scripts/oracle/oracle.ts cases [--write-baseline] [--json OUT]   (cases.ts)
//
// `run` exits 0 on a clean run, 3 on a trap, 4 on a type fault and 5 outside the subset.
// `diff` exits 1 when any DISAGREE or UNSOUND verdict is not in
// scripts/oracle/known.txt, 2 on a usage or budget failure, else 0. known.txt lists cells one per line,
// and filed refusals as `refused <row> <message fragment>`, one block per row.

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import process from "node:process";
import { instanceLog, Interp, KV, Moved, show, Trap, TypeFault, type Val, writeSig } from "./interp.ts";
import { parse, Unsupported } from "./syntax.ts";
import { KNOWN, listLines } from "./lists.ts";
import { cases } from "./cases.ts";
import { fileURLToPath } from "node:url";

export type Outcome = { kind: "ok" | "trap" | "fault" | "unsupported"; out: string[]; msg: string };

// The interpreter of the last run `interpret` finished cleanly (`instances` reads its table).
let lastInterp = null as Interp | null;
export function interpret(src: string, fuel = 2_000_000, dir: string | null = null): Outcome {
  lastInterp = null;
  let it = new Interp(fuel);
  try {
    // An `is` over a list written after it answers, on a second run, by the first run's writes.
    // A site whose writes that answer takes away (a write in the arm it chose) stays open.
    const prog = parse(src);
    const sig = (xs: Val[] | undefined) => (xs ?? []).map((w: Val | KV) => w instanceof KV ? show(w.k) + "=>" + show(w.v) : show(w)).join(",");
    // A write the run did not execute pins its list too. The first run, where every
    // unwritten list is open, reads the text's writes; a site they say something new about that
    // the run tested or fed a literal runs again. A later run never re-reads them.
    let prior: Map<object, Val[]> | null = null;
    let pins: Map<object, Val[]> | null = null;
    for (let pass = 0; pass < 3; pass++) {
      if (pass > 0) it = new Interp(fuel, prior, pins);
      const done = pass === 2;
      let err: unknown = null;
      try {
        it.run(src, prog, dir);
      } catch (e) {
        if (e instanceof Moved) {
          const progs = it.progs;
          it = new Interp(fuel, prior, pins);
          it.progs = progs;
          pass--;
          continue;
        }
        err = e;
      }
      const found: Map<object, Val[]> | null = pass === 0 ? newPins(it) : null;
      const next: Map<object, Val[]> | null = done ? null : rerun(it, prior, sig);
      if (!next && !found) {
        if (err !== null) throw err;
        break;
      }
      if (next) prior = next;
      if (found) pins = found;
    }
    lastInterp = it;
    return { kind: "ok", out: it.lines(), msg: "" };
  } catch (e) {
    if (e instanceof Trap) return { kind: "trap", out: it.lines(), msg: e.message };
    if (e instanceof TypeFault) return { kind: "fault", out: it.lines(), msg: e.message };
    if (e instanceof Unsupported) return { kind: "unsupported", out: it.out, msg: e.message };
    if (e instanceof RangeError) return { kind: "unsupported", out: it.out, msg: "host stack: " + e.message };
    // Anything else is a defect in the oracle itself: say so, never a verdict about VL.
    return { kind: "unsupported", out: it.out, msg: "ORACLE BUG: " + (e instanceof Error ? e.stack ?? e.message : String(e)) };
  }
}

// The text's writes, when one is news about a site the run tested or fed a literal: a written kind
// no executed write into that site had, or any write into a site an `is` tested, which a later run
// that skips the write's call would otherwise forget (a write fixes the element program-wide).
function newPins(it: Interp): Map<object, Val[]> | null {
  const pins = it.textPins();
  for (const [site, xs] of pins) {
    if (it.asked.has(site) && xs.length > 0) return pins;
    if (!it.litFed.has(site)) continue;
    const ran = new Set((it.writes.get(site) ?? []).map(writeSig));
    if (xs.some((v) => !ran.has(writeSig(v)))) return pins;
  }
  return null;
}

// The writes the next run answers by, or null when this run needs none: every site an `is` read
// that this run wrote, except one whose writes differ from the ones this run answered by.
function rerun(it: Interp, prior: Map<object, Val[]> | null, sig: (xs: Val[] | undefined) => string): Map<object, Val[]> | null {
  const asked = [...it.asked].filter((s) => it.writes.has(s) || prior?.has(s));
  if (!asked.length) return null;
  if (!prior) return it.writes;
  const keep = new Map([...prior].filter(([s]) => sig(it.writes.get(s)) === sig(prior.get(s))));
  return keep.size === prior.size ? null : keep;
}

// One cell's verdict, from the oracle's outcome and the compiled side's.
//   AGREE        both ran and printed the same thing, both trapped, or the checker refused and
//                the oracle faulted
//   DISAGREE     the compiled program ran and printed something else, or trapped where the oracle ran
//   UNSOUND      the checker accepted a program the oracle caught putting a value where its type forbids
//   COMPILED-BAD the compiled side failed (invalid wasm, trap, wrong value) and the oracle ran it
//   ORACLE-RUNS-REJECTED  `vl check` refused it, the oracle ran it to the expected output (clause-2 evidence)
//   REFUSED      `vl check` refused it and the oracle ran it (no expectation to compare): counted,
//                never agreement; fuzz.sh bounds a generator's share of these
//   REFUSED-FILED the compile failed with a refusal a known.txt row names (`diff` only): loud, filed,
//                 counted per row, not a miscompile
//   SKIP         outside the oracle subset
export type Verdict = "AGREE" | "DISAGREE" | "UNSOUND" | "COMPILED-BAD" | "REFUSED-FILED" | "REFUSED" | "ORACLE-RUNS-REJECTED" | "SKIP";

export type Compiled = { cls: "runs" | "rejected" | "trap" | "invalid" | "wrong"; out: string[] | null };

export function judge(o: Outcome, c: Compiled, expect: string[] | null): { v: Verdict; why: string } {
  // Compared as text: one empty line and no output are the same stdout once trailing newlines go.
  const same = (a: string[], b: string[]) => a.join("\n") === b.join("\n");
  if (o.kind === "unsupported") return { v: "SKIP", why: o.msg };
  if (o.kind === "fault") {
    if (c.cls === "rejected") return { v: "AGREE", why: "checker refused; oracle faulted: " + o.msg };
    return { v: "UNSOUND", why: o.msg };
  }
  // A refusal agrees only with an oracle that refuses too; one the oracle runs (to output or a
  // trap) is REFUSED, its own count, so a refused population can never read as agreement.
  if (c.cls === "rejected") {
    if (o.kind === "ok" && expect && same(o.out, expect)) return { v: "ORACLE-RUNS-REJECTED", why: "" };
    return { v: "REFUSED", why: o.kind === "trap" ? `checker refused; oracle traps (${o.msg})` : "checker refused; oracle ran" };
  }
  if (o.kind === "trap") {
    if (c.cls === "trap") return { v: "AGREE", why: "both trap" };
    if (c.cls === "invalid") return { v: "COMPILED-BAD", why: `compiled invalid; oracle traps (${o.msg})` };
    return { v: "DISAGREE", why: `oracle traps (${o.msg}); compiled ${c.cls}` + (c.out ? ` printing ${JSON.stringify(c.out)}` : "") };
  }
  // the oracle ran
  if (c.cls === "runs") {
    const got = c.out ?? expect ?? [];
    if (same(o.out, got)) return { v: "AGREE", why: "" };
    return { v: "DISAGREE", why: `oracle ${JSON.stringify(o.out)} compiled ${JSON.stringify(got)}` };
  }
  // `wrong`: the compiled stdout differs from the expectation. With the stdout in hand compare to
  // it; without it, an oracle that prints the expectation confirms the compiled side is wrong.
  if (c.cls === "wrong") {
    if (c.out && same(o.out, c.out)) return { v: "DISAGREE", why: "oracle agrees with the compiled output, not the expectation" };
    if (expect && same(o.out, expect)) return { v: "COMPILED-BAD", why: "compiled a wrong value; the oracle prints the expectation" };
    return { v: "DISAGREE", why: `oracle ${JSON.stringify(o.out)} matches neither the expectation nor the compiled output` };
  }
  return { v: "COMPILED-BAD", why: `compiled ${c.cls}; oracle ran ${JSON.stringify(o.out)}` };
}

function loadJsonl(path: string): Record<string, unknown>[] {
  return readFileSync(path, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
}
function knownLines(): string[] {
  return listLines(KNOWN).map((l) => l.split("#")[0].trim()).filter((l) => l);
}
const ROW_LINE = /^refused\s+(\S+)\s+(.+)$/;
function known(): Set<string> {
  return new Set(knownLines().filter((l) => !ROW_LINE.test(l)));
}
// A filed refusal: the row id and a fragment of the refusal's sentence.
export function knownRefusals(lines = knownLines()): { row: string; fragment: string }[] {
  return lines.flatMap((l) => {
    const m = ROW_LINE.exec(l);
    return m ? [{ row: m[1], fragment: m[2].trim() }] : [];
  });
}

// `sig` (recording mode only): the compiled stdout hash and outcome, which a base diff compares.
type Row = { cell: string; verdict: Verdict; why: string; sig?: string };

function report(rows: Row[], jsonOut: string | null, elapsed: number, base: Set<string> | null = null): number {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.verdict, (counts.get(r.verdict) ?? 0) + 1);
  const k = known();
  const inBase = (r: Row) => base !== null && base.has(sigOf(r));
  const fresh = rows.filter((r) => (r.verdict === "DISAGREE" || r.verdict === "UNSOUND") && !k.has(r.cell) && !inBase(r));
  for (const r of rows.filter((r) => r.verdict === "DISAGREE" || r.verdict === "UNSOUND" || r.verdict === "COMPILED-BAD")) {
    console.log(`${r.verdict.padEnd(12)} ${r.cell}${k.has(r.cell) ? " (known)" : inBase(r) ? " (on the base too)" : ""}  ${r.why.slice(0, 300)}`);
  }
  const perRow = new Map<string, number>();
  for (const r of rows) {
    if (r.verdict === "REFUSED-FILED") {
      const key = r.verdict + " " + r.why.split(" ")[0];
      perRow.set(key, (perRow.get(key) ?? 0) + 1);
    }
  }
  for (const [key, n] of [...perRow].sort()) console.log(`${key}: ${n} cell(s)`);
  if (jsonOut) writeFileSync(jsonOut, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const ran = rows.length - (counts.get("SKIP") ?? 0);
  console.log(
    `oracle: ${rows.length} cells, ${ran} in subset (${(100 * ran / Math.max(rows.length, 1)).toFixed(1)}%), ` +
      [...counts].sort().map(([v, n]) => `${v} ${n}`).join(", ") + `; ${fresh.length} new disagreement(s); ${elapsed} ms`,
  );
  return fresh.length ? 1 : 0;
}

function skipReasons(rows: Row[]) {
  const c = new Map<string, number>();
  for (const r of rows) if (r.verdict === "SKIP") { const k = r.why.replace(/line \d+/g, "line N").replace(/at \d+/g, "").slice(0, 70); c.set(k, (c.get(k) ?? 0) + 1); }
  console.log("skip reasons (top 25):");
  for (const [k, n] of [...c].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${String(n).padStart(6)}  ${k}`);
}

// `vl run --batch` wrote <name>.out for every case and <name>.err for a failing one.
function diff(args: string[]): number {
  const [cases, outDir] = args;
  const t0 = Date.now();
  const rows: Row[] = [];
  const refusals = knownRefusals();
  for (const ent of [...readdirSync(cases, { withFileTypes: true })].map((e) => e.name).filter((n) => n.endsWith(".vl")).sort()) {
    const src = readFileSync(`${cases}/${ent}`, "utf8");
    const o = interpret(src);
    let out: string[] = [];
    let err = "";
    // Each printed line ends in a newline; only that last terminator goes, so a final `print("")`
    // stays one empty line.
    try {
      const raw = readFileSync(`${outDir}/${ent}.out`, "utf8");
      out = raw === "" ? [] : (raw.endsWith("\n") ? raw.slice(0, -1) : raw).split("\n");
    } catch { /* none */ }
    try { err = readFileSync(`${outDir}/${ent}.err`, "utf8"); } catch { /* none */ }
    let cls: Compiled["cls"] = "runs";
    if (err) {
      // fuzz-vl.vl's classes: a check or parse refusal, then a module that does not build
      // (an emit refusal counts here: the checker accepted the program), then a trap.
      if (/type error|parse error/.test(err)) cls = "rejected";
      else if (/emit error|failed to compile|failed to parse WebAssembly|translation error|Invalid input WebAssembly|invalid module/.test(err)) cls = "invalid";
      else cls = "trap";
    }
    const j = judge(o, { cls, out }, null);
    // A loud refusal a row files is not a miscompile; a trap or a wrong value never matches one.
    const filed = j.v === "COMPILED-BAD" && cls === "invalid" && /emit error/.test(err)
      ? refusals.find((r) => err.includes(r.fragment)) : undefined;
    if (filed) {
      rows.push({ cell: ent.replace(/\.vl$/, ""), verdict: "REFUSED-FILED", why: filed.row + " | " + err.split("\n")[0].slice(0, 160) });
      continue;
    }
    rows.push({ cell: ent.replace(/\.vl$/, ""), verdict: j.v, why: j.why + (cls !== "runs" && cls !== "rejected" ? " | " + (/emit error/.test(err) ? "emit error: " : "") + err.split("\n")[0].slice(0, 160) : "") });
  }
  if (args.includes("--skips")) skipReasons(rows);
  return report(rows, flag(args, "--json"), Date.now() - t0);
}

// A scripts/sweep.vl recording: `stdout` is the first 16 hex digits of the sha256 of what the
// compiled program printed, so the oracle compares hashes and compiles nothing itself.
//
// A recorded case's `@log` lines are a third opinion. When the oracle prints them and the
// compiled program does not, the corpus oracle already reds the case, so it is COMPILED-BAD,
// not a new disagreement. `--base <base.jsonl>` judges the base recording the same
// way, and a disagreement the base already had (same cell, verdict and compiled stdout) is not new.
async function recording(args: string[]): Promise<number> {
  const t0 = Date.now();
  const budget = Number(flag(args, "--budget-ms") ?? "0");
  const only = flag(args, "--population") ?? "";
  const head = await judgeRecording(args[0], only, budget, t0);
  if (!head) return 2;
  let base: Set<string> | null = null;
  const basePath = flag(args, "--base");
  if (basePath) {
    const b = await judgeRecording(basePath, only, budget, t0);
    if (!b) return 2;
    base = new Set(b.map(sigOf));
  }
  if (args.includes("--skips")) skipReasons(head);
  return report(head, flag(args, "--json"), Date.now() - t0, base);
}

function sigOf(r: Row): string { return `${r.cell}\t${r.verdict}\t${r.sig ?? ""}`; }

// A case's expected stdout: its `// @log` lines, or undefined when it has none.
export function logExpectation(src: string): string | undefined {
  const logs = [...src.matchAll(/^[ \t]*\/\/[ \t]*@log(?: (.*))?$/gm)].map((m) => m[1] ?? "");
  return logs.length ? logs.join("\n") : undefined;
}

export async function judgeRecording(path: string, only: string, budget: number, t0: number): Promise<Row[] | null> {
  const rows: Row[] = [];
  const enc = new TextEncoder();
  for (const rec of loadJsonl(path)) {
    const key = String(rec.cell);
    if (!key.endsWith(".vl") || key.includes("#") || (only && !key.includes(only))) continue;
    if (budget && Date.now() - t0 > budget) { console.log(`oracle: wall-clock budget ${budget} ms exhausted after ${rows.length} programs`); return null; }
    const outcome = String(rec.outcome);
    if (outcome === "check_clean" || outcome === "timeout") continue;
    let src: string;
    try { src = readFileSync(key, "utf8"); } catch { continue; }
    const o = interpret(src);
    const cls: Compiled["cls"] = outcome === "runs" ? "runs" : outcome === "check_reject" ? "rejected" : outcome === "trap" || outcome === "run_error" ? "trap" : "invalid";
    let j = judge(o, { cls, out: [] }, null);
    if (o.kind === "ok" && cls === "runs") {
      const text = o.out.length ? o.out.join("\n") + "\n" : "";
      const h = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text)))).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
      const want = logExpectation(src);
      if (h === String(rec.stdout)) j = { v: "AGREE", why: "" };
      else if (want !== undefined && o.out.join("\n") === want) j = { v: "COMPILED-BAD", why: "compiled a wrong value; the oracle prints the corpus expectation" };
      else j = { v: "DISAGREE", why: `oracle printed ${JSON.stringify(o.out).slice(0, 200)}, a different stdout hash` };
    }
    rows.push({ cell: key, verdict: j.v, why: j.why, sig: String(rec.stdout ?? "") + "/" + outcome });
  }
  return rows;
}

function flag(args: string[], name: string): string | null {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === "run") {
    const o = interpret(readFileSync(rest[0], "utf8"));
    for (const l of o.out) console.log(l);
    if (o.kind !== "ok") console.error(`oracle: ${o.kind}: ${o.msg}`);
    process.exit({ ok: 0, trap: 3, fault: 4, unsupported: 5 }[o.kind]);
  } else if (cmd === "instances") {
    // The per-instance built-at table: `<callee>@<line>\t<key>\t<site kind>@<line>:<col>\t<type>`.
    instanceLog.on = true;
    instanceLog.sites = [];
    const o = interpret(readFileSync(rest[0], "utf8"));
    if (o.kind !== "ok" || !lastInterp) { console.error(`oracle: ${o.kind}: ${o.msg}`); process.exit(1); }
    for (const l of lastInterp.instTable()) console.log(l);
    process.exit(0);
  } else if (cmd === "diff") process.exit(diff(rest));
  else if (cmd === "recording") process.exit(await recording(rest));
  else if (cmd === "cases") process.exit(await cases(rest));
  else {
    console.error("usage: oracle.ts run <file.vl> | instances <file.vl> | diff <cases> <outdir> | cases [--write-baseline]");
    process.exit(2);
  }
}
