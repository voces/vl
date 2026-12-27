import { loadWasmChecker } from "/home/user/vl/lsp/src/wasmCheckerNode.ts"; import { readFileSync } from "node:fs";
const [seed, path, l, c] = process.argv.slice(2); const s = readFileSync(path, "utf8");
const rd = (k: string) => { try { return readFileSync(k.startsWith("std:") ? `/home/user/vl/std/${k.slice(4)}.vl` : k.endsWith(".vl") ? k : k + ".vl", "utf8"); } catch { return undefined; } };
for (const core of ["", "new"]) { if (core) process.env.VL_CORE = core; const k = loadWasmChecker(core ? seed : "/home/user/vl/build/vl-compiler.wasm", () => {})!;
  console.log("O", core || "today", (await k.occurrencesAt(s, path, rd, +l - 1, +c - 1)).map((r: any) => `${r.range.start.line + 1}:${r.range.start.character + 1}`).join(" "));
  console.log("O", core || "today", (await k.memberTokensAt!(s, path, rd)).map((r: any) => `${r.line + 1}:${r.char + 1}${r.isGetter ? "g" : r.isMethod ? "m" : ""}`).join(" "));
  console.log("O", core || "today", (await k.bindingsAt(s, path, rd)).map((r: any) => `${r.range.start.line + 1}:${r.range.start.character + 1}`).join(" "));}
process.exit(0);
