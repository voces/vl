// speed.ts SEED FILE: one key typed into FILE, then what each query of the new core takes after it.
import { loadWasmChecker } from "/home/user/vl/lsp/src/wasmCheckerNode.ts"; import { readFileSync } from "node:fs";
const [seed, path, keys = "9"] = process.argv.slice(2);
process.env.VL_CORE = "new"; const c = loadWasmChecker(seed, () => {})!; const base = readFileSync(path, "utf8");
const rd = (k: string) => { try { return readFileSync(k.startsWith("std:") ? `/home/user/vl/std/${k.slice(4)}.vl` : k.endsWith(".vl") ? k : k + ".vl", "utf8"); } catch { return undefined; } };
const at: Record<string, number[]> = {};
const time = async (k: string, f: () => Promise<any>) => { const t = performance.now(); const r = await f(); (at[k] ??= []).push(performance.now() - t); return r; };
await time("open", () => c.check(base, path, rd));
const L = base.split("\n"); const spots = L.map((l, i) => i).filter((i) => /^  (const|let|return) .*\w$/.test(L[i]) && !/`|"/.test(L[i]));
for (let k = 0; k < Number(keys); k++) {
  const i = spots[Math.floor((k + 0.5) * spots.length / Number(keys))]; const M = [...L]; M[i] += k % 2 ? " " : "x"; const s = M.join("\n");
  if (process.env.CHECK) await time("check", () => c.check(s, path, rd)); await time("edit", () => c.hoverTypeAt(s, path, rd, i, 3)); await time("colors", () => c.tokensAt(s, path, rd)); await time("fields", () => c.memberTokensAt!(s, path, rd));
  await time("hints", () => c.inlayHintsAt(s, path, rd)); await time("same", () => c.occurrencesAt(s, path, rd, i, L[i].length - 1));
}
for (const [k, v] of Object.entries(at)) { v.sort((a, b) => a - b); console.log(k.padEnd(7), "median", v[v.length >> 1].toFixed(0), "max", v.at(-1)!.toFixed(0)); }
process.exit(0);
