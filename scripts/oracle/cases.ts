// The oracle over `tests/cases`: each `@run` case (a multi-file one from its `entry.vl`) is run and compared with its
// own `@log` lines, or with its `@trap`. CI proves the compiled program prints those pins
// (`tests/vl-oracle`), so a difference here is a pin, the oracle or the spec at fault.
// Kind: oracle
//
//   node scripts/oracle/oracle.ts cases [--write-baseline] [--json OUT]
//
// The divergences on file are `cases-known.txt`, one `<case>\t<verdict>\t<family>` line each. A
// divergence not on file fails, so does a line whose case no longer diverges that way (the list
// only shrinks), and so does a line whose family is UNFILED.

import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { interpret } from "./oracle.ts";
import { holeKindStats, t25Stats } from "./interp.ts";
import { CASES_KNOWN, listLines, writeList } from "./lists.ts";

export type CaseRow = { name: string; v: "AGREE" | "DISAGREE" | "UNSOUND" | "SKIP"; why: string };
const ROOT = "tests/cases";

// Each case's directives as the one parser reads them (`scripts/case-directives.vl`), by its path.
type Directives = {
  run: boolean; skip: string | null; logs: string[]; trap: string[];
  errors: string[]; errorsAt: string[]; emitErrors: string[]; noInstantiate: string[];
};
let directives: Map<string, Directives> | null = null;
function directivesOf(path: string): Directives {
  if (!directives) {
    const r = spawnSync("scripts/vl-host/target/release/vl", ["run", "scripts/case-directives.vl", "--compiler", "build/vl-compiler.wasm"], {
      encoding: "utf8",
      maxBuffer: 1 << 28,
      env: { ...process.env, VL_STD: process.cwd() + "/std" },
    });
    if (r.status !== 0) throw new Error(`scripts/case-directives.vl exited ${r.status}: ${r.error ?? r.stderr}`);
    directives = new Map(r.stdout.split("\n").filter((l) => l).map((l) => {
      const d = JSON.parse(l) as Directives & { path: string };
      return [`${ROOT}/${d.path}`, d];
    }));
  }
  const d = directives.get(path);
  if (!d) throw new Error(`scripts/case-directives.vl lists no ${path}`);
  return d;
}

// Every case; a directory holding an `entry.vl` is one multi-file case, run from its entry,
// whose relative imports load the sibling files (interp.ts `importFile`).
function* walk(dir: string): Generator<{ path: string; multi: boolean }> {
  const ents = [...readdirSync(dir, { withFileTypes: true })].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  if (ents.some((e) => e.isFile() && e.name === "entry.vl")) { yield { path: `${dir}/entry.vl`, multi: true }; return; }
  for (const e of ents) {
    if (e.isDirectory()) yield* walk(`${dir}/${e.name}`);
    else if (e.name.endsWith(".vl")) yield { path: `${dir}/${e.name}`, multi: false };
  }
}

// Shard `k` of `n` (case index mod n) when given; every case otherwise.
export function caseVerdicts(shard?: { k: number; n: number }): CaseRow[] {
  const rows: CaseRow[] = [];
  let at = -1;
  for (const { path, multi } of walk(ROOT)) {
    at++;
    if (shard && at % shard.n !== shard.k) continue;
    const name = path.slice(ROOT.length + 1);
    const src = readFileSync(path, "utf8");
    const d = directivesOf(path);
    if (!d.run || d.skip || d.errors.length || d.errorsAt.length || d.emitErrors.length || d.noInstantiate.length) continue;
    const o = interpret(src, undefined, multi ? "file://" + process.cwd() + "/" + path.slice(0, path.lastIndexOf("/")) : null);
    const traps = d.trap.length > 0;
    let v: CaseRow["v"] = "AGREE", why = "";
    if (o.kind === "unsupported") { v = "SKIP"; why = o.msg; }
    else if (o.kind === "fault") { v = "UNSOUND"; why = o.msg; }
    else if (o.kind === "trap") { if (!traps) { v = "DISAGREE"; why = "oracle traps: " + o.msg; } }
    else if (traps) { v = "DISAGREE"; why = "the pin traps; the oracle prints " + JSON.stringify(o.out).slice(0, 200); }
    // `@log` text is trimmed by the directive parser, so the oracle's lines are too.
    else if (o.out.map((l) => l.trim()).join("\n") !== d.logs.join("\n")) {
      v = "DISAGREE";
      const i = o.out.findIndex((l, k) => l.trim() !== d.logs[k]);
      const at = i < 0 ? o.out.length : i;
      why = `line ${at + 1}: oracle ${JSON.stringify(o.out[at] ?? "(end)")}, pin ${JSON.stringify(d.logs[at] ?? "(end)")}`;
    }
    rows.push({ name, v, why });
  }
  return rows;
}

type Known = { name: string; v: string; family: string };
export function loadKnown(): Known[] {
  return listLines(CASES_KNOWN).map((l) => {
    const [name, v, family] = l.split("\t");
    return { name, v, family: family ?? "" };
  });
}

// The problems, one sentence each; empty when the run matches the file.
export function checkCases(rows: CaseRow[], known: Known[]): string[] {
  const bad: string[] = [];
  const byName = new Map(rows.map((r) => [r.name, r]));
  const filed = new Map(known.map((k) => [k.name, k]));
  for (const r of rows) {
    if (r.v !== "DISAGREE" && r.v !== "UNSOUND") continue;
    const k = filed.get(r.name);
    if (!k) bad.push(`${r.v} ${r.name} is not in scripts/oracle/cases-known.txt: ${r.why}`);
    else if (k.v !== r.v) bad.push(`${r.name} is filed as ${k.v} but is now ${r.v}: ${r.why}`);
  }
  for (const k of known) {
    const r = byName.get(k.name);
    if (!r || r.v !== k.v) bad.push(`${k.name} is filed as ${k.v} but is now ${r ? r.v : "gone"}: delete its line`);
    if (!k.family || k.family === "UNFILED") bad.push(`${k.name}: its line names no family`);
  }
  return bad;
}

// Every case's verdict, the cases dealt over `n` child processes: each case's run clears the
// interpreter's per-case state, so a verdict does not depend on which cases share a process.
// The rows come back in walk order, as one process gives them.
async function shardedVerdicts(n: number): Promise<CaseRow[]> {
  const dir = mkdtempSync(join(tmpdir(), "oracle-cases-"));
  try {
    const codes = await Promise.all(Array.from({ length: n }, (_, k) => new Promise<number>((res, rej) => {
      // A larger JS stack (inside the 8 MB thread stack) so the interpreter's own depth limit, not
      // the host stack, stops a deep case in a fresh process, as it does in one warmed process.
      const argv = [...process.execArgv, "--stack-size=3900", process.argv[1], "cases", "--shard", `${k}/${n}`, "--rows", join(dir, `rows${k}`)];
      const c = spawn(process.execPath, argv, { stdio: "inherit" });
      c.on("error", rej);
      c.on("exit", (code, sig) => res(code ?? (sig ? 128 : 1)));
    })));
    const bad = codes.findIndex((c) => c !== 0);
    if (bad >= 0) throw new Error(`oracle cases: shard ${bad}/${n} exited ${codes[bad]}`);
    const byName = new Map<string, CaseRow>();
    for (let k = 0; k < n; k++) {
      for (const l of readFileSync(join(dir, `rows${k}`), "utf8").split("\n")) if (l) { const r = JSON.parse(l) as CaseRow; byName.set(r.name, r); }
    }
    const rows: CaseRow[] = [];
    for (const { path } of walk(ROOT)) { const r = byName.get(path.slice(ROOT.length + 1)); if (r) rows.push(r); }
    if (rows.length !== byName.size) throw new Error(`oracle cases: ${byName.size} shard row(s), ${rows.length} in walk order`);
    return rows;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function cases(args: string[]): Promise<number> {
  // A shard writes its rows and stops; the parent checks the whole set.
  const sh = args.indexOf("--shard");
  if (sh >= 0) {
    const [k, n] = args[sh + 1].split("/").map(Number);
    const rows = caseVerdicts({ k, n });
    writeFileSync(args[args.indexOf("--rows") + 1], rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
    return 0;
  }
  const t0 = Date.now();
  // `$VL_JOBS` processes (default: the cores) share the cases; 1 runs them in this process.
  const jobs = Math.max(1, Number(process.env.VL_JOBS) || availableParallelism());
  const rows = jobs > 1 && !args.includes("--t25-stats") ? await shardedVerdicts(jobs) : caseVerdicts();
  const json = args.indexOf("--json");
  if (json >= 0) writeFileSync(args[json + 1], rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const known = loadKnown();
  if (args.includes("--write-baseline")) {
    const fam = new Map(known.map((k) => [k.name, k]));
    const lines: string[] = [];
    for (const r of rows.filter((r) => r.v === "DISAGREE" || r.v === "UNSOUND")) {
      const k = fam.get(r.name);
      lines.push(`${r.name}\t${r.v}\t${k && k.v === r.v ? k.family : "UNFILED"}`);
    }
    const fam3 = (l: string) => l.split("\t")[2] + "\t" + l;
    writeList(CASES_KNOWN, lines.sort((a, b) => fam3(a) < fam3(b) ? -1 : fam3(a) > fam3(b) ? 1 : 0));
  }
  const bad = checkCases(rows, args.includes("--write-baseline") ? loadKnown() : known);
  for (const b of bad) console.log(b);
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.v, (counts.get(r.v) ?? 0) + 1);
  console.log(`oracle cases: ${rows.length} @run cases, ` + [...counts].sort().map(([v, n]) => `${v} ${n}`).join(", ") +
    `; ${bad.length} problem(s); ${Date.now() - t0} ms`);
  // The T2.5 pass's counters (refactor note 2026-11-30-oracle-t25-use-join.md, S3).
  if (args.includes("--t25-stats")) {
    console.log(`oracle cases: hole-literal kind cache ${holeKindStats.hit} hit(s), ${holeKindStats.miss} miss(es), ${holeKindStats.sameAsOther} repeating another key's answer, ${holeKindStats.nonNull} typed hits; ` +
      `use-join ${t25Stats.cached} body pass(es) cached, ${t25Stats.dynamic} re-read per call`);
  }
  return bad.length ? 1 : 0;
}
