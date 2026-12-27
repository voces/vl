import { readdirSync, readFileSync, existsSync } from "node:fs";
const { load } = await import("/home/user/vl/runtime/loader.js");
let same = 0, diff = 0, one = 0;
for (const f of readdirSync("o").filter((x) => x.endsWith(".n.wasm"))) {
  const run = async (p) => { const got = []; let vl;
    try { vl = await load(readFileSync(p), { print: (l) => got.push(l), externs: { tick: (n) => { got.push("t" + n); }, ask: (n) => { got.push("a" + n); return n * 3; } } });
      for (const k of ["e0", "e1"]) for (const n of [5, 8]) if (vl.exports[k]) got.push(k + vl.exports[k](n));
    } catch (e) { got.push("stop " + String(e).slice(0, 60)); }
    return got.join(" "); };
  const o = "o/" + f.replace(".n.", ".o."); if (!existsSync(o)) { one++; continue; }
  const a = await run("o/" + f), b = await run(o);
  if (a === b) same++; else { diff++; if (diff < 5) console.log(f, "\n ", a, "\n ", b); }
}
console.log({ same, diff, one });
