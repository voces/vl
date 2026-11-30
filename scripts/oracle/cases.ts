// The oracle over `tests/cases`: each single-file `@run` case is interpreted and compared with its
// own `@log` lines, or with its `@trap`. CI proves the compiled program prints those pins
// (`tests/cases_wasm_*_test.ts`), so a difference here is a pin, the oracle or the spec at fault.
//
//   deno run -A scripts/oracle/oracle.ts cases [--write-baseline] [--json OUT]
//
// The divergences on file are `cases-known.txt`, one `<case>\t<verdict>\t<family>` line each. A
// divergence not on file fails, so does a line whose case no longer diverges that way (the list
// only shrinks), and so does a line whose family is UNFILED.

import { interpret } from "./oracle.ts";
import { parseDirectives } from "../../tests/support/caseDirectives.ts";

export type CaseRow = { name: string; v: "AGREE" | "DISAGREE" | "UNSOUND" | "SKIP"; why: string };

const ROOT = "tests/cases";
export const KNOWN = new URL("./cases-known.txt", import.meta.url);

// Every single-file case; a directory holding an `entry.vl` is one multi-file case, outside the
// oracle's subset (it has no module loader).
function* walk(dir: string): Generator<{ path: string; multi: boolean }> {
  const ents = [...Deno.readDirSync(dir)].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  if (ents.some((e) => e.isFile && e.name === "entry.vl")) { yield { path: `${dir}/entry.vl`, multi: true }; return; }
  for (const e of ents) {
    if (e.isDirectory) yield* walk(`${dir}/${e.name}`);
    else if (e.name.endsWith(".vl")) yield { path: `${dir}/${e.name}`, multi: false };
  }
}

export function caseVerdicts(): CaseRow[] {
  const rows: CaseRow[] = [];
  for (const { path, multi } of walk(ROOT)) {
    const name = path.slice(ROOT.length + 1);
    const src = Deno.readTextFileSync(path);
    const d = parseDirectives(src);
    if (d.mode !== "run" || d.skip || d.errors.length || d.errorsAt.length || d.emitErrors.length || d.noInstantiate.length) continue;
    if (multi) { rows.push({ name, v: "SKIP", why: "multi-file case" }); continue; }
    const o = interpret(src);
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
  let text = "";
  try { text = Deno.readTextFileSync(KNOWN); } catch { return []; }
  return text.split("\n").filter((l) => l.trim() && !l.startsWith("#")).map((l) => {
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
    if (!k) bad.push(`${r.v} ${r.name} is not in cases-known.txt: ${r.why}`);
    else if (k.v !== r.v) bad.push(`${r.name} is filed as ${k.v} but is now ${r.v}: ${r.why}`);
  }
  for (const k of known) {
    const r = byName.get(k.name);
    if (!r || r.v !== k.v) bad.push(`${k.name} is filed as ${k.v} but is now ${r ? r.v : "gone"}: delete its line`);
    if (!k.family || k.family === "UNFILED") bad.push(`${k.name}: its line names no family`);
  }
  return bad;
}

const HEADER = `# Divergences between the oracle and tests/cases' pins, one \`<case>\\t<verdict>\\t<family>\` line each.
# \`oracle.ts cases\` fails on a divergence not listed here and on a line that no longer diverges, so
# the list only shrinks. A family names the mechanism (\`oracle:\` the oracle lacks a rule the
# compiler implements by a ruling, \`spec:\` the spec is silent, \`D<id>\` a filed row). A \`msg:\`
# family is grouped by the oracle's fault message, not by an ablation.
`;

export function cases(args: string[]): number {
  const t0 = Date.now();
  const rows = caseVerdicts();
  const json = args.indexOf("--json");
  if (json >= 0) Deno.writeTextFileSync(args[json + 1], rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const known = loadKnown();
  if (args.includes("--write-baseline")) {
    const fam = new Map(known.map((k) => [k.name, k]));
    const lines = rows.filter((r) => r.v === "DISAGREE" || r.v === "UNSOUND").map((r) => {
      const k = fam.get(r.name);
      return `${r.name}\t${r.v}\t${k && k.v === r.v ? k.family : "UNFILED"}`;
    });
    Deno.writeTextFileSync(KNOWN, HEADER + lines.join("\n") + "\n");
  }
  const bad = checkCases(rows, args.includes("--write-baseline") ? loadKnown() : known);
  for (const b of bad) console.log(b);
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.v, (counts.get(r.v) ?? 0) + 1);
  console.log(`oracle cases: ${rows.length} @run cases, ` + [...counts].sort().map(([v, n]) => `${v} ${n}`).join(", ") +
    `; ${bad.length} problem(s); ${Date.now() - t0} ms`);
  return bad.length ? 1 : 0;
}
