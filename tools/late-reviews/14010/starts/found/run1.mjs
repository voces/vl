import { readFileSync } from "node:fs"; const { load } = await import("/home/user/vl/runtime/loader.js");
const real = WebAssembly.instantiate; let I; WebAssembly.instantiate = async (...a) => { const r = await real.call(WebAssembly, ...a); I = (r.instance ?? r).exports; return r; };
await load(readFileSync(process.argv[2]), { print: (l) => console.log("prints", l), externs: { go: () => { console.log("host calls back", process.argv[3]); I[process.argv[3]](); } } });
