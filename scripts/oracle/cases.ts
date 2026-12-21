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
import { fnTys, fnTysAsked, holeKindStats, keptAdoptions, moduleFacts, t25Stats, undoneAdoptions } from "./interp.ts";
import { factsOf } from "./facts.ts";
import { CASES_KNOWN, listLines, writeList } from "./lists.ts";

export type CaseRow = { name: string; v: "AGREE" | "DISAGREE" | "UNSOUND" | "SKIP"; why: string };
// A fact key (`<line>:<name>` or `<line>:<col>:<lambda>`) with its line moved by `off`.
function shiftKey(k: string, off: number): string {
  const i = k.indexOf(":");
  return `${Number(k.slice(0, i)) + off}${k.slice(i)}`;
}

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

// The function-type keys each case's run looks up, by case (`fnTysAsked`).
const askedFnTys = new Map<string, Set<string>>();

// Shard `k` of `n` (case index mod n) when given; every case otherwise.
export function caseVerdicts(shard?: { k: number; n: number }): CaseRow[] {
  const rows: CaseRow[] = [];
  askedFnTys.clear();
  const adoptions = loadAdoptions();
  const tys = loadFnTys();
  let at = -1;
  for (const { path, multi } of walk(ROOT)) {
    at++;
    if (shard && at % shard.n !== shard.k) continue;
    const name = path.slice(ROOT.length + 1);
    const src = readFileSync(path, "utf8");
    const d = directivesOf(path);
    if (!d.run || d.skip || d.errors.length || d.errorsAt.length || d.emitErrors.length || d.noInstantiate.length) continue;
    undoneAdoptions.clear();
    keptAdoptions.clear();
    fnTys.clear();
    fnTysAsked.clear();
    // A file's facts, its lines moved by `off`: 0 for the entry, a sibling module's offset for it.
    const offs = new Map<number, string>([[0, name]]);
    const install = (file: string, off: number) => {
      offs.set(off, file);
      for (const a of adoptions.get(file) ?? []) {
        if (!a.kept) undoneAdoptions.add(`${a.line + off}:${a.name}`);
        else if (a.ty) keptAdoptions.set(`${a.line + off}:${a.name}`, a.ty);
      }
      for (const [k, t] of tys.get(file) ?? []) fnTys.set(shiftKey(k, off), t);
    };
    install(name, 0);
    const abs = process.cwd() + "/" + ROOT + "/";
    moduleFacts.load = multi ? (p, off) => { if (p.startsWith(abs)) install(p.slice(abs.length), off); } : null;
    const o = interpret(src, undefined, multi ? "file://" + process.cwd() + "/" + path.slice(0, path.lastIndexOf("/")) : null);
    moduleFacts.load = null;
    undoneAdoptions.clear();
    keptAdoptions.clear();
    fnTys.clear();
    // An asked key is filed under the file whose lines it reads, at that file's own line.
    for (const k of fnTysAsked) {
      const line = Number(k.slice(0, k.indexOf(":")));
      const off = line >= 1_000_000 ? Math.floor(line / 1_000_000) * 1_000_000 : 0;
      const file = offs.get(off);
      if (!file) continue;
      const set = askedFnTys.get(file) ?? new Set<string>();
      set.add(shiftKey(k, -off));
      askedFnTys.set(file, set);
    }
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

// The checker's adoption verdicts (`adoptions.txt`, one `<case>\t<line>\t<name>\tkept|undone`
// line per literal binding an adoption reached): the one checker-sourced fact (interp.ts
// `undoneAdoptions`). `--write-adoptions` regenerates it from the compiler (the host binary and the
// seed); the corpus oracle (scripts/lib/corpus-oracle.vl) red when it is stale.
export const ADOPTIONS = new URL("./adoptions.txt", import.meta.url);
type Adoption = { line: number; name: string; kept: boolean; ty: string };
export function loadAdoptions(): Map<string, Adoption[]> {
  const m = new Map<string, Adoption[]>();
  let text = "";
  try { text = readFileSync(ADOPTIONS, "utf8"); } catch { return m; }
  for (const l of text.split("\n")) {
    if (!l.trim() || l.startsWith("#")) continue;
    const [c, line, name, how, ty] = l.split("\t");
    const xs = m.get(c) ?? [];
    xs.push({ line: Number(line), name, kept: how === "kept", ty: ty ?? "" });
    m.set(c, xs);
  }
  return m;
}

// The checker's type for each function with an unwritten parameter or result (`fntys.txt`, one
// `<case>\t<line>\t<col>\t<name>\t<type>` line each): checker-sourced fact 2 (interp.ts `fnTys`).
// A named function is keyed `<line>:<name>`, a lambda `<line>:<col>:<lambda>`; a key the compiler
// reports twice at different types is dropped, so no read guesses between them.
export const FNTYS = new URL("./fntys.txt", import.meta.url);
export function loadFnTys(): Map<string, Map<string, string>> {
  const m = new Map<string, Map<string, string>>();
  let text = "";
  try { text = readFileSync(FNTYS, "utf8"); } catch { return m; }
  const bad = new Set<string>();
  for (const l of text.split("\n")) {
    if (!l.trim() || l.startsWith("#")) continue;
    const [c, line, col, name, ty] = l.split("\t");
    const k = name === "<lambda>" ? `${line}:${col}:${name}` : `${line}:${name}`;
    const xs = m.get(c) ?? new Map<string, string>();
    if (xs.has(k) && xs.get(k) !== ty) bad.add(c + "\t" + k);
    xs.set(k, ty);
    m.set(c, xs);
  }
  for (const b of bad) { const [c, k] = b.split("\t"); m.get(c)!.delete(k); }
  return m;
}

// The adoption and function-type rows the compiler reports over the @run cases that can read them,
// as each file's lines: a multi-file case's under the module file each row names.
function compilerFacts(): { adoptions: string[]; fnTys: string[] } {
  // The cases whose run looks a function's type up, and only those keys, are what fntys.txt holds.
  caseVerdicts();
  const paths = [...walk(ROOT)].filter(({ path, multi }) => {
    const src = readFileSync(path, "utf8");
    if (multi) { const d = directivesOf(path); return d.run && !d.skip; }
    // Only a binding of an object or list literal reads the verdict (interp.ts `held`), and only a
    // case whose run looked a function's type up reads that (interp.ts `fnTys`).
    if (!/\b(const|let)\s+\w+\s*=\s*[{[]/.test(src) && !askedFnTys.has(path.slice(ROOT.length + 1))) return false;
    const d = directivesOf(path);
    return d.run && !d.skip && !d.errors.length && !d.errorsAt.length && !d.emitErrors.length && !d.noInstantiate.length;
  }).map(({ path }) => path);
  const out = mkdtempSync(join(tmpdir(), "oracle-adopt-"));
  try {
    // One batch per slice of the cases, $VL_JOBS (default 4) at once: a single batch compiled them
    // one after another, about two thirds of this check's wall. Rows carry their case path and the
    // results are sorted below, so the slices' order does not reach the files.
    const jobs = Math.max(1, Math.min(Number(process.env.VL_JOBS) || 4, paths.length));
    const per = Math.ceil(paths.length / jobs);
    for (let i = 0; i < jobs; i++) writeFileSync(join(out, `list${i}`), paths.slice(i * per, (i + 1) * per).join("\0"));
    const batch = `scripts/vl-host/target/release/vl run --compiler build/vl-compiler.wasm --batch --key-by-path --case-timeout 30 --out-dir "$1/out$i"`;
    const r = spawnSync("sh", ["-c", `for i in $(seq 0 $(($2 - 1))); do xargs -0 ${batch} < "$1/list$i" > "$1/log$i" 2>&1 & done; wait`, "fanout", out, String(jobs)], {
      env: { ...process.env, VL_CHECK_COST: "1", VL_STD: process.cwd() + "/std" },
      encoding: "utf8",
    });
    if (r.error) throw r.error;
    let text = "";
    for (let i = 0; i < jobs; i++) text += readFileSync(join(out, `log${i}`), "utf8");
    const { adoptions, fnTys } = factsOf(text, askedFnTys);
    return { adoptions, fnTys };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

const FNTY_HEADER = `# The checker's type for each function with an unwritten parameter or result type, one
# \`<case>\\t<line>\\t<col>\\t<name>\\t<type>\` line each (a lambda is \`<lambda>\`, at its first token).
# Checker-sourced fact 2 (interp.ts \`fnTys\`); written by \`oracle.ts cases --write-adoptions\`.
`;

const ADOPT_HEADER = `# The checker's adoption verdict per literal binding (D2996: a fresh binding adopts its delivery's
# record type unless the re-check undoes it), one \`<case>\\t<line>\\t<name>\\tkept|undone[\\t<type>]\` line
# each: a kept one names the delivery's type the binding adopted.
# The one fact the oracle takes from the checker; written by \`oracle.ts cases --write-adoptions\`.
`;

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
  if (args.includes("--write-adoptions")) {
    const facts = compilerFacts();
    writeFileSync(ADOPTIONS, ADOPT_HEADER + facts.adoptions.join("\n") + "\n");
    writeFileSync(FNTYS, FNTY_HEADER + facts.fnTys.join("\n") + "\n");
    console.log(`oracle cases: wrote ${facts.adoptions.length} adoption line(s), ${facts.fnTys.length} function type line(s)`);
    return 0;
  }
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
