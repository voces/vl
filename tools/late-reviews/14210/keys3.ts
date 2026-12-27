// node keys3.ts SEED DIR FROM TO [show]: after edits inside functions of functions, what the editor says (names, colors,
// hints, hovers at every name, references) against a full check of the same text.
import { loadWasmChecker } from "/tmp/w/c2/lsp/src/wasmCheckerNode.ts"; import { hoverAt } from "/tmp/w/c2/lsp/src/features.ts";
import { readFileSync, readdirSync } from "node:fs";
const [seed, dir, from, to, show = "0"] = process.argv.slice(2); process.env.VL_CORE = "new";
const one = loadWasmChecker(seed, () => {})!, two = loadWasmChecker(seed, () => {})!;
const rd = (k: string) => { try { return readFileSync(k.startsWith("std:") ? `/tmp/w/c2/std/${k.slice(4)}.vl` : k.endsWith(".vl") ? k : k + ".vl", "utf8"); } catch { return undefined; } };
const counts: Record<string, number> = {}; const bump = (k: string) => { counts[k] = (counts[k] ?? 0) + 1; };
const all = async (c: any, s: string, path: string) => {
  const o: any = { hint: (await c.inlayHintsAt(s, path, rd)).map((x: any) => `${x.line}:${x.col}:${x.kind} ${x.type}`),
    bind: (await c.bindingsAt(s, path, rd)).map((x: any) => `${x.range.start.line}:${x.range.start.character}->${x.decl ? `${x.decl.line}:${x.decl.character}` : "-"}`),
    field: (await c.memberTokensAt(s, path, rd)).map((x: any) => `${x.line}:${x.char} ${x.isMethod}`), hover: [], refs: [] };
  const L = s.split("\n");
  for (let i = 0; i < L.length; i++) for (const m of L[i].matchAll(/[A-Za-z_]\w*/g)) {
    o.hover.push(`${i}:${m.index} ${JSON.stringify(await hoverAt(s, { line: i, character: m.index! }, { checker: c, entryKey: path, reader: rd, log: () => {} } as any))}`);
    if (/^\s*(const|let) $/.test(L[i].slice(0, m.index))) o.refs.push(`${i}:${m.index} ` + (await c.occurrencesAt(s, path, rd, i, m.index)).map((r: any) => `${r.range.start.line}:${r.range.start.character}`).sort().join(" "));
  }
  return o; };
for (const f of readdirSync(dir).filter((f) => f.endsWith(".vl")).sort().slice(+from, +to)) {
  const path = `${dir}/${f}`, text = readFileSync(path, "utf8"), L = text.split("\n");
  if ((await one.check(text, path, rd)).some((d: any) => (d.severity ?? 0) === 0)) { bump("refused"); continue; }
  await all(one, text, path);
  const ins = (i: number, ...m: string[]) => { const M = [...L]; M.splice(i, 0, ...m); return M.join("\n"); };
  const E: [string, string][] = [];
  const spots = L.map((l, i) => i).filter((i) => /^(const|let) /.test(L[i]) && !/SIZE = 192/.test(L[i]) && i > 2);
  for (const i of [spots[1], spots[spots.length >> 1], spots.at(-2)!]) {
    const nm = L[i].match(/^(?:const|let) (\w+)/)![1];
    E.push(["a lambda with a name", ins(i + 1, `const zs = (a) => [a, ${nm}]`, "const zt = zs"), ], ["a constant", ins(i + 1, "const zq = SIZE", "const zw: i64 = SIZE")],
      ["a comment", ins(i, "// c")], ["a lambda with a body", ins(i + 1, "const zb = (k: i32) => {", `  const zc = ${nm}`, "  const zd = () => zc", "  return zd()", "}", "const ze = zb(1)")]);
    const M = [...L]; M[i] = L[i].replace(/ \+ (n|by)/, " + 1 + $1").replace(/\* 2/, "* 3"); if (M[i] !== L[i]) E.push(["a number", M.join("\n")]);
    const Q = [...L]; Q[i] = L[i].replace(/^const (\w+) = (.*[^{])$/, "const $1 = [$2]"); if (Q[i] !== L[i]) E.push(["another type", Q.join("\n")]);
  }
  for (const [what, s] of E) {
    let a: any, b: any, err = false; try { a = await all(one, s, path); } catch (e: any) { a = { hint: ["DEAD " + e.message.slice(0, 80)] }; bump("DEAD"); if (+show) console.log("DEAD", f, what, e.message.slice(0, 200)); }
    two.bumpReaderGeneration?.(); err = (await two.check(s, path, rd)).some((d: any) => (d.severity ?? 0) === 0); b = await all(two, s, path);
    for (const q of Object.keys(b)) { const A = new Set(a[q] ?? []), B = new Set(b[q]); const gone = [...B].filter((x) => !A.has(x)), more = [...A].filter((x) => !B.has(x)); const d = gone.length + more.length;
      bump(`${q} ${d ? err ? "differs, with errors" : "DIFFERS: " + what : "same"}`); if (d && !err && +show) console.log(q, what, f, "GONE", gone.slice(0, 2).join(" | ").slice(0, 260), "MORE", more.slice(0, 2).join(" | ").slice(0, 260)); }
    await one.check(text, path, rd); await all(one, text, path);
  }
}
console.log(JSON.stringify(counts, null, 1)); process.exit(0);
