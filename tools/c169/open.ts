import { loadWasmChecker } from "/home/user/vl/lsp/src/wasmCheckerNode.ts"; import { readFileSync } from "node:fs";
process.env.VL_CORE = process.argv[4] ?? "new";
const [seed, path] = process.argv.slice(2); const c = loadWasmChecker(seed, () => {})!; const s = readFileSync(path, "utf8");
const rd = (k: string) => { try { return readFileSync(k.startsWith("std:") ? `/home/user/vl/std/${k.slice(4)}.vl` : k.endsWith(".vl") ? k : k + ".vl", "utf8"); } catch { return undefined; } };
for (const t of [s, s + "\n// a"]) { const a = performance.now(); const d = await c.check(t, path, rd); console.log(path, "open", (performance.now() - a).toFixed(0), "found", d.length); }
process.exit(0);
