// node keys2.ts SEED LIST [show]: after an edit inside a function, what the whole file is said to hold (names with their
// declarations, colors, fields, hints) against a full check of the edited text. LIST holds absolute paths.
import { loadWasmChecker } from "/home/user/vl/lsp/src/wasmCheckerNode.ts"; import { readFileSync } from "node:fs";
const [seed, list, show = "0"] = process.argv.slice(2);
process.env.VL_CORE = "new"; const one = loadWasmChecker(seed, () => {})!, two = loadWasmChecker(seed, () => {})!;
const rd = (k: string) => { try { return readFileSync(k.startsWith("std:") ? `/home/user/vl/std/${k.slice(4)}.vl` : k.endsWith(".vl") ? k : k + ".vl", "utf8"); } catch { return undefined; } };
const counts: Record<string, number> = {}; const bump = (k: string) => { counts[k] = (counts[k] ?? 0) + 1; };
const all = async (c: any, s: string, path: string) => ({ bind: (await c.bindingsAt(s, path, rd)).map((x: any) => `${x.range.start.line}:${x.range.start.character}${x.isDecl ? "d" : ""}->${x.decl ? `${x.decl.key.split("/").at(-1)}@${x.decl.line}:${x.decl.character}` : "-"}`),
  color: (await c.tokensAt(s, path, rd)).map((x: any) => `${x.line}:${x.char} ${x.bindKind}${x.isDecl ? "d" : ""}`), field: (await c.memberTokensAt(s, path, rd)).map((x: any) => `${x.line}:${x.char} ${x.isMethod}${x.isGetter}`),
  short: (await c.shorthandsAt(s, path, rd)).map((x: any) => `${x.start.line}:${x.start.character}`), hint: (await c.inlayHintsAt(s, path, rd)).map((x: any) => `${x.line}:${x.col}:${x.kind} ${x.type}`) });
for (const path of readFileSync(list, "utf8").split("\n").filter((f) => f)) {
  const text = readFileSync(path, "utf8"), L = text.split("\n");
  try {
    if ((await one.check(text, path, rd)).some((d: any) => (d.severity ?? 0) === 0)) continue;
    await all(one, text, path);
    const heads = L.map((l, i) => i).filter((i) => /^function \w+\(.*\{$/.test(L[i]));
    const tops = L.map((l, i) => i).filter((i) => /^(const|let) (\w+) = /.test(L[i])).map((i) => L[i].match(/^(?:const|let) (\w+)/)![1]);
    const edits: [string, string[]][] = [];
    for (const h of [heads[0], heads[heads.length >> 1], heads.at(-1)]) {
      if (h === undefined) continue;
      let end = h + 1; while (end < L.length && L[end] !== "}") end++;
      const par = L[h].match(/\((\w+)[:,)]/)?.[1];
      const ins = (at: number, ...more: string[]) => { const M = [...L]; M.splice(at, 0, ...more); return M; };
      if (par && par !== "self") edits.push(["use of a parameter", ins(h + 1, `  const zq = ${par}`, `  const zr = [zq, zq]`)]);
      if (tops.length) edits.push(["use of a module name", ins(h + 1, `  const zq = ${tops[0]}`)]);
      edits.push(["three lines", ins(h + 1, "  const zq = 1", "", "  // c")]);
      const pr = [...Array(end - h - 1).keys()].map((k) => h + 1 + k).filter((i) => /^  (print\(.*\)|\w+ [+-]?= [\w .+*()]+)$/.test(L[i]));
      if (pr.length) { const M = [...L]; M.splice(pr[0], 1); edits.push(["line deleted", M]); edits.push(["line doubled", ins(pr[0], L[pr[0]])]); }
      if (/^function \w+\([^)]+\)/.test(L[h]) && !/\.\.\./.test(L[h])) { const M = [...L]; M[h] = L[h].replace(/\)/, ", zq: i32 = 0)"); edits.push(["parameter added", M]); }
      { const M = [...L]; M[h] = "export " + L[h]; edits.push(["export before", M]); }
      const lam = [...Array(end - h - 1).keys()].map((k) => h + 1 + k).find((i) => /^  (const|let) \w+ = /.test(L[i]));
      if (lam !== undefined) { const M = [...L]; const nm = L[lam].match(/^  (?:const|let) (\w+)/)![1]; M.splice(lam + 1, 0, `  const zs = () => ${nm}`); edits.push(["lambda over a local", M]); }
    }
    for (const [what, M] of edits) {
      const s = M.join("\n");
      const a: any = await all(one, s, path); two.bumpReaderGeneration?.(); const errs = (await two.check(s, path, rd)).some((d: any) => (d.severity ?? 0) === 0); const b: any = await all(two, s, path);
      for (const q of Object.keys(a)) { const A = new Set(a[q]), B = new Set(b[q]); const gone = [...B].filter((x: any) => !A.has(x)), more = [...A].filter((x: any) => !B.has(x));
        const kind = `${q} ${gone.length + more.length ? errs ? "differs, text has errors" : "DIFFERS" : "same"}`; bump(kind); if (kind.endsWith("DIFFERS")) { bump(`${q} DIFFERS after: ${what}`); if (Number(show)) console.log(kind, what, path, "gone", gone.slice(0, 3), "more", more.slice(0, 3)); } }
      // back to the first text, so that every edit starts from a checked one
      await one.check(text, path, rd); await all(one, text, path);
    }
  } catch (e: any) { bump("DEAD " + String(e.message).slice(0, 60)); if (Number(show)) console.log("DEAD", path, String(e.stack).slice(0, 300)); }
}
console.log(JSON.stringify(counts, null, 1)); process.exit(0);
