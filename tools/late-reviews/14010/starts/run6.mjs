import { readdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
const { load } = await import("/home/user/vl/runtime/loader.js");
const d = process.argv[2]; const c = {}; const n = (k) => c[k] = (c[k] ?? 0) + 1; const log = [];
const run = async (p) => { const got = []; const hs = [0,1,2].map((x) => new WebAssembly.Global({ value: "i32", mutable: true }, 10 + x)); let vl = null, depth = 0, turns = 0;
  const back = () => { const I = globalThis.rawI; if (!I || depth > 0 || turns++ > 40) return; depth++; try { for (const k of Object.keys(I).sort()) if (/^[abc]f\d$/.test(k)) got.push(k + "=" + I[k](2)); for (const k of Object.keys(I).sort()) if (/^[abc]v\d$/.test(k)) { try { I[k].value = I[k].value + 100; got.push(k + "+"); } catch { got.push(k + ":" + I[k].value); } } for (const h of hs) h.value += 1000; } finally { depth--; } };
  
  try {
    if (!WebAssembly.real) { WebAssembly.real = WebAssembly.instantiate; WebAssembly.instantiate = async (...a) => { const r = await WebAssembly.real.call(WebAssembly, ...a); globalThis.rawI = (r.instance ?? r).exports; return r; }; }
    globalThis.rawI = null;
    vl = await load(readFileSync(p), { print: (l) => got.push(l), externs: { host0: hs[0], host1: hs[1], host2: hs[2], tick: (x) => { got.push("t" + x); back(); }, ask: (x) => { got.push("a" + x); back(); return x * 3; } } });
    got.push("|"); globalThis.rawI = vl.exports; turns = 0; back();
  } catch (e) { got.push("stop " + String(e).slice(0, 50)); }
  return got.join(" "); };
for (const k of readdirSync(d)) { const f = `${d}/${k}/`; const h = (x) => existsSync(f + x);
  if (h("n.wasm") && h("o.wasm")) { const a = await run(f + "n.wasm"), b = await run(f + "o.wasm"); if (a === b) n("same"); else { n("DIFF"); log.push(k + "\n  n " + a.slice(0, 300) + "\n  o " + b.slice(0, 300)); } if (a.includes("=")) n("called back"); if (a.includes("stop")) n("stops"); }
}
console.log(JSON.stringify(c)); writeFileSync(d + ".diff", log.join("\n"));
