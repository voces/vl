// The checker-sourced facts the oracle reads (`adoptions.txt`, `fntys.txt`), parsed from the
// `[check-cost]` lines `vl check` prints under `$VL_CHECK_COST=1`. No imports: both the oracle
// (`cases.ts`, which writes the files) and the corpus oracle's shards (`casesWasmOracle.ts`, which
// hold them fresh) read the lines through here, so the two cannot drift.
// Kind: oracle
// Siblings: scripts/oracle/cases.ts runs the interpreter over the cases and writes the files this
// parses; oracle.ts, t25.ts and the two grids interpret or grade programs and read no checker
// output; this one holds only the `[check-cost]` line format, so a Deno suite can import it.

const ROOT = "tests/cases";

// The case-relative file a row names: `cpath` is the entry path as the check was given it
// (relative or absolute), `at` the `@file` an imported module's row carries. A row from a std
// module, or from a module a single-file case imports, is no fact about the case.
function fileOf(cpath: string, at: string | undefined): string | null {
  const k = cpath.indexOf(ROOT + "/");
  const c = k < 0 ? cpath : cpath.slice(k + ROOT.length + 1);
  if (!at) return c;
  if (!c.endsWith("/entry.vl") || at.startsWith("std:")) return null;
  return c.slice(0, c.lastIndexOf("/") + 1) + at;
}

// A multi-file case's names lose the merge's module suffix (`f$m123`, `"[]"@T$m123`).
function demangle(cpath: string, n: string): string {
  return cpath.endsWith("/entry.vl") ? n.replace(/\$m\d+/g, "").replace(/(.)@\S*$/, "$1") : n;
}

export type Facts = { adoptions: string[]; fnTys: string[] };

// The adoption lines (`<file>\t<line>\t<name>\tkept|undone[\t<type>]`) and function-type lines
// (`<file>\t<line>\t<col>\t<name>\t<type>`) `text` holds, sorted and unique. A function-type row is
// kept only when `asked` says the oracle looks its key up (`<line>:<name>` or
// `<line>:<col>:<lambda>`, per file); with no `asked`, every row is kept.
export function factsOf(text: string, asked?: Map<string, Set<string>>): Facts {
  const lines: string[] = [], tys: string[] = [];
  for (const m of text.matchAll(/^\[check-cost\] (\S+): adopt (kept|undone) (?:@(\S+) )?(\d+) (\S+)(?: (.*))?$/gm)) {
    const f = fileOf(m[1], m[3]);
    if (f === null) continue;
    lines.push(`${f}\t${m[4]}\t${demangle(m[1], m[5])}\t${m[2]}` + (m[2] === "kept" && m[6] ? `\t${m[6].trim()}` : ""));
  }
  for (const m of text.matchAll(/^\[check-cost\] (\S+): fnty (?:@(\S+) )?(\d+) (\d+) (\S+) (.*)$/gm)) {
    const f = fileOf(m[1], m[2]);
    if (f === null) continue;
    const n = demangle(m[1], m[5]), k = n === "<lambda>" ? `${m[3]}:${m[4]}:${n}` : `${m[3]}:${n}`;
    if (asked && !asked.get(f)?.has(k)) continue;
    tys.push(`${f}\t${m[3]}\t${m[4]}\t${n}\t${m[6].trim()}`);
  }
  return { adoptions: [...new Set(lines)].sort(), fnTys: [...new Set(tys)].sort() };
}

// The lines of a committed facts file, comments and blanks dropped.
export function factLines(text: string): string[] {
  return text.split("\n").filter((l) => l.trim() && !l.startsWith("#"));
}

// Whether committed line `l` (its first column a case-relative file) belongs to case `name`: the
// file itself, or for a multi-file case (`<dir>/entry.vl`) any file under `<dir>/`.
export function ownedBy(l: string, name: string): boolean {
  const file = l.slice(0, l.indexOf("\t"));
  if (!name.endsWith("/entry.vl")) return file === name;
  return file.startsWith(name.slice(0, name.lastIndexOf("/") + 1));
}

// What is stale about case `name`'s committed facts against the fresh `text` of its check, as
// messages. Adoptions are held both ways when `exact` (a case whose source has a literal binding,
// the one the generator compiled for them); otherwise only the committed side, since the generator
// compiled the case only for the function types its run asked. A function-type row is held on the
// committed side alone: whether the oracle asks for more is the interpreter's to see.
export function staleFacts(name: string, text: string, adopt: string[], fnTys: string[], exact: boolean): string[] {
  const fresh = factsOf(text);
  const out: string[] = [];
  const mine = (ls: string[]) => ls.filter((l) => ownedBy(l, name));
  const freshA = new Set(mine(fresh.adoptions)), haveA = new Set(mine(adopt));
  for (const l of haveA) if (!freshA.has(l)) out.push("stale: " + l);
  if (exact) for (const l of freshA) if (!haveA.has(l)) out.push("missing: " + l);
  const freshT = new Set(mine(fresh.fnTys));
  for (const l of mine(fnTys)) if (!freshT.has(l)) out.push("stale: " + l);
  return out;
}
