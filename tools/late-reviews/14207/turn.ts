// node turn.ts SEED DIR: one checker asks about several programs of a library in turn; each answer against a new checker's.
import { loadWasmChecker } from "/tmp/w/p8/lsp/src/wasmCheckerNode.ts"; import { readFileSync } from "node:fs";
const [seed, dir, order = "m1 m2 m1 m3 m4 m2 m3 m1 lib m2"] = process.argv.slice(2); process.env.VL_CORE = "new";
const rd = (k: string) => { try { return readFileSync(k.startsWith("std:") ? `/tmp/w/p8/std/${k.slice(4)}.vl` : k.endsWith(".vl") ? k : k + ".vl", "utf8"); } catch { return undefined; } };
const all = async (c: any, s: string, path: string) => JSON.stringify({ diag: (await c.check(s, path, rd)).map((d: any) => `${d.range?.start?.line}:${d.message}`),
  bind: (await c.bindingsAt(s, path, rd)).map((x: any) => `${x.range.start.line}:${x.range.start.character}${x.isDecl ? "d" : ""}->${x.decl ? `${x.decl.key.split("/").at(-1)}@${x.decl.line}:${x.decl.character}` : "-"}`),
  color: (await c.tokensAt(s, path, rd)).map((x: any) => `${x.line}:${x.char} ${x.bindKind}`), field: (await c.memberTokensAt(s, path, rd)).map((x: any) => `${x.line}:${x.char} ${x.isMethod}${x.isGetter}`),
  hint: (await c.inlayHintsAt(s, path, rd)).map((x: any) => `${x.line}:${x.col}:${x.kind} ${x.type}`) });
const kept = loadWasmChecker(seed, () => {})!; let bad = 0, n = 0;
for (const m of order.split(" ")) { const path = `${dir}/${m}.vl`, s = readFileSync(path, "utf8");
  let a = "", b = "";
  try { a = await all(kept, s, path); } catch (e: any) { a = "DEAD " + e.message; }
  try { b = await all(loadWasmChecker(seed, () => {})!, s, path); } catch (e: any) { b = "DEAD " + e.message; }
  n++; if (a !== b) { bad++; console.log("DIFF", m, "\n kept:", a.slice(0, 600), "\n new: ", b.slice(0, 600)); } else console.log("same", m, a.length, a.includes("DEAD") ? a : "", JSON.parse(a).diag.length ? JSON.parse(a).diag.join(" | ").slice(0, 200) : ""); }
console.log(`${n} asked, ${bad} differ`); process.exit(0);
