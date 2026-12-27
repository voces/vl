import { readFileSync } from "node:fs";
Error.stackTraceLimit = 100000;
const { createWasmChecker } = await import("/home/user/base15/lsp/src/wasmChecker.ts");
const [w, kind] = process.argv.slice(2);
const N = 600; let o = "", c = "";
for (let k = 0; k < N; k++) { if (kind == "loop") { o += `@L${k} while true { acc = acc + 1; `; c = `; acc = acc + 1; break @L${k} } ` + c } else { o += "{ const m = acc + 1; acc = m; "; c += "} " } }
const src = `function f(a: i32): i32 {\n  let acc = 0\n  ${o}${c}\n  return acc\n}\nprint(f(1))\n`;
const mod = new WebAssembly.Module(readFileSync(w));
const inst = new WebAssembly.Instance(mod, {});
const ck = createWasmChecker(() => inst.exports);
const step = async (n, f) => { try { await f(); console.log(n, "ok") } catch (e) {
  const names = e.stack.split("\n").slice(1).map(l => l.trim().replace(/^at /, "").replace(/ \(wasm.*$/, "").replace(/\$m\d+/, ""));
  const m = new Map(); for (const x of names) m.set(x, (m.get(x) ?? 0) + 1);
  console.log(n, String(e.message), names.length, [...m].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${v} ${k}`).join("\n   ")) } };
await step("check", () => ck.check(src, "/tmp/main.vl", () => undefined));
await step("format", () => ck.formatSrc(src));
await step("compile", () => ck.compile(src, "/tmp/main.vl", () => undefined));
