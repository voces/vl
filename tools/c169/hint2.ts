import { loadWasmChecker } from "/home/user/vl/lsp/src/wasmCheckerNode.ts"; import { readFileSync } from "node:fs";
const [seed, path] = process.argv.slice(2); const s = readFileSync(path, "utf8");
const rd = (k: string) => { try { return readFileSync(k.startsWith("std:") ? `/home/user/vl/std/${k.slice(4)}.vl` : k.endsWith(".vl") ? k : k + ".vl", "utf8"); } catch { return undefined; } };
for (const core of ["", "new"]) { if (core) process.env.VL_CORE = core; const c = loadWasmChecker(core ? seed : "/home/user/vl/build/vl-compiler.wasm", () => {})!;
  console.log("== " + (core || "today")); for (const h of await c.inlayHintsAt(s, path, rd)) console.log("H", h.line, h.kind, h.type); console.log("M B", (await c.bindingsAt(s, path, rd)).filter((x: any) => x.range.start.line === 10).map((x: any) => `${x.range.start.character + 1}->${x.decl?.key}`).join(" ")); console.log("M", (await c.memberTokensAt!(s, path, rd)).map((x: any) => `${x.line + 1}:${x.char + 1}`).join(" ")); }
process.exit(0);
