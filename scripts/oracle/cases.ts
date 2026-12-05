// The oracle over `tests/cases`: each `@run` case (a multi-file one from its `entry.vl`) is run and compared with its
// own `@log` lines, or with its `@trap`. CI proves the compiled program prints those pins
// (`tests/cases_wasm_*_test.ts`), so a difference here is a pin, the oracle or the spec at fault.
// Kind: oracle
//
//   node scripts/oracle/oracle.ts cases [--write-baseline] [--json OUT]
//
// The divergences on file are `cases-known/`, one `<case>\t<verdict>\t<family>` line each. A
// divergence not on file fails, so does a line whose case no longer diverges that way (the list
// only shrinks), and so does a line whose family is UNFILED.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { interpret } from "./oracle.ts";
import { fnTys, fnTysAsked, holeKindStats, keptAdoptions, moduleFacts, t25Stats, undoneAdoptions } from "./interp.ts";
import { parseDirectives } from "../../tests/support/caseDirectives.ts";
import { CASES_KNOWN_DIR, listFile, listLines } from "./lists.ts";

export type CaseRow = { name: string; v: "AGREE" | "DISAGREE" | "UNSOUND" | "SKIP"; why: string };
// A fact key (`<line>:<name>` or `<line>:<col>:<lambda>`) with its line moved by `off`.
function shiftKey(k: string, off: number): string {
  const i = k.indexOf(":");
  return `${Number(k.slice(0, i)) + off}${k.slice(i)}`;
}

const ROOT = "tests/cases";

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

export function caseVerdicts(): CaseRow[] {
  const rows: CaseRow[] = [];
  askedFnTys.clear();
  const adoptions = loadAdoptions();
  const tys = loadFnTys();
  for (const { path, multi } of walk(ROOT)) {
    const name = path.slice(ROOT.length + 1);
    const src = readFileSync(path, "utf8");
    const d = parseDirectives(src);
    if (d.mode !== "run" || d.skip || d.errors.length || d.errorsAt.length || d.emitErrors.length || d.noInstantiate.length) continue;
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
    const o = interpret(src, undefined, [], multi ? "file://" + process.cwd() + "/" + path.slice(0, path.lastIndexOf("/")) : null);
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
// `undoneAdoptions`). `--write-adoptions` regenerates it from the compiler, `--check-adoptions`
// reds when it is stale; both need the host binary and the seed.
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
function compilerFacts(): { adoptions: string[]; fnTys: string[]; rows: CaseRow[] } {
  // The cases whose run looks a function's type up, and only those keys, are what fntys.txt holds.
  const rows = caseVerdicts();
  const paths = [...walk(ROOT)].filter(({ path, multi }) => {
    const src = readFileSync(path, "utf8");
    if (multi) { const d = parseDirectives(src); return d.mode === "run" && !d.skip; }
    // Only a binding of an object or list literal reads the verdict (interp.ts `held`), and only a
    // case whose run looked a function's type up reads that (interp.ts `fnTys`).
    if (!/\b(const|let)\s+\w+\s*=\s*[{[]/.test(src) && !askedFnTys.has(path.slice(ROOT.length + 1))) return false;
    const d = parseDirectives(src);
    return d.mode === "run" && !d.skip && !d.errors.length && !d.errorsAt.length && !d.emitErrors.length && !d.noInstantiate.length;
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
    const lines: string[] = [], tys: string[] = [];
    // A row from an imported module names its file (`@lib.vl`); a multi-file case files it under
    // that sibling, and its names lose the merge's module suffix (`f$m123`, `"[]"@T$m123`). A row
    // from a std module, or from a module a single-file case imports, is no fact about the case.
    const fileOf = (cpath: string, at: string | undefined): string | null => {
      const c = cpath.slice(ROOT.length + 1);
      if (!at) return c;
      if (!c.endsWith("/entry.vl") || at.startsWith("std:")) return null;
      return c.slice(0, c.lastIndexOf("/") + 1) + at;
    };
    const demangle = (cpath: string, n: string) => cpath.endsWith("/entry.vl") ? n.replace(/\$m\d+/g, "").replace(/(.)@\S*$/, "$1") : n;
    for (const m of text.matchAll(/^\[check-cost\] (\S+): adopt (kept|undone) (?:@(\S+) )?(\d+) (\S+)(?: (.*))?$/gm)) {
      const f = fileOf(m[1], m[3]);
      if (f === null) continue;
      lines.push(`${f}\t${m[4]}\t${demangle(m[1], m[5])}\t${m[2]}` + (m[2] === "kept" && m[6] ? `\t${m[6].trim()}` : ""));
    }
    // Only a row whose key the oracle looks up is kept, so the table holds what it reads.
    for (const m of text.matchAll(/^\[check-cost\] (\S+): fnty (?:@(\S+) )?(\d+) (\d+) (\S+) (.*)$/gm)) {
      const f = fileOf(m[1], m[2]);
      if (f === null) continue;
      const n = demangle(m[1], m[5]), k = n === "<lambda>" ? `${m[3]}:${m[4]}:${n}` : `${m[3]}:${n}`;
      if (!askedFnTys.get(f)?.has(k)) continue;
      tys.push(`${f}\t${m[3]}\t${m[4]}\t${n}\t${m[6].trim()}`);
    }
    return { adoptions: [...new Set(lines)].sort(), fnTys: [...new Set(tys)].sort(), rows };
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
  return listLines(CASES_KNOWN_DIR).filter((l) => !l.startsWith("#")).map((l) => {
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
    if (!k) bad.push(`${r.v} ${r.name} is not in scripts/oracle/cases-known/: ${r.why}`);
    else if (k.v !== r.v) bad.push(`${r.name} is filed as ${k.v} but is now ${r.v}: ${r.why}`);
  }
  for (const k of known) {
    const r = byName.get(k.name);
    if (!r || r.v !== k.v) bad.push(`${k.name} is filed as ${k.v} but is now ${r ? r.v : "gone"}: delete its line`);
    if (!k.family || k.family === "UNFILED") bad.push(`${k.name}: its line names no family`);
  }
  return bad;
}

export function cases(args: string[]): number {
  if (args.includes("--write-adoptions") || args.includes("--check-adoptions")) {
    const facts = compilerFacts();
    if (args.includes("--write-adoptions")) {
      writeFileSync(ADOPTIONS, ADOPT_HEADER + facts.adoptions.join("\n") + "\n");
      writeFileSync(FNTYS, FNTY_HEADER + facts.fnTys.join("\n") + "\n");
      console.log(`oracle cases: wrote ${facts.adoptions.length} adoption line(s), ${facts.fnTys.length} function type line(s)`);
      return 0;
    }
    let red = 0;
    for (const [file, url, want] of [["adoptions.txt", ADOPTIONS, facts.adoptions], ["fntys.txt", FNTYS, facts.fnTys]] as const) {
      const have = readFileSync(url, "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("#"));
      const a = new Set(have), b = new Set(want);
      const stale = [...want.filter((l) => !a.has(l)).map((l) => "missing: " + l), ...have.filter((l) => !b.has(l)).map((l) => "stale: " + l)];
      for (const l of stale) console.log(l);
      console.log(`oracle cases: ${file} ${stale.length ? "is stale; run --write-adoptions" : "matches the compiler"} (${want.length} line(s))`);
      if (stale.length) red = 1;
    }
    // The same walk graded the cases' pins: a divergence cases-known/ does not file, or a filed
    // one that no longer diverges, fails here too (it was tests/node/oracle_cases.ts's own pass).
    const bad = checkCases(facts.rows, loadKnown());
    for (const b of bad) console.log(b);
    console.log(`oracle cases: ${facts.rows.length} @run cases graded; ${bad.length} pin problem(s)`);
    if (bad.length) red = 1;
    return red;
  }
  const t0 = Date.now();
  const rows = caseVerdicts();
  const json = args.indexOf("--json");
  if (json >= 0) writeFileSync(args[json + 1], rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const known = loadKnown();
  if (args.includes("--write-baseline")) {
    const fam = new Map(known.map((k) => [k.name, k]));
    const files = new Map<string, string[]>();
    for (const r of rows.filter((r) => r.v === "DISAGREE" || r.v === "UNSOUND")) {
      const k = fam.get(r.name);
      const family = k && k.v === r.v ? k.family : "UNFILED";
      const f = listFile(family.split(" ")[0]);
      files.set(f, [...files.get(f) ?? [], `${r.name}\t${r.v}\t${family}`]);
    }
    for (const e of readdirSync(CASES_KNOWN_DIR, { withFileTypes: true })) {
      if (e.isFile() && e.name.endsWith(".txt")) rmSync(new URL(e.name, CASES_KNOWN_DIR), { recursive: true, force: true });
    }
    for (const [f, ls] of files) writeFileSync(new URL(f, CASES_KNOWN_DIR), ls.join("\n") + "\n");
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
