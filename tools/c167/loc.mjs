import { readFileSync } from "node:fs";
export function locals(f) {
  const b = readFileSync(f); let p = 8, imp = 0; const L = [], names = new Map();
  const u = () => { let r = 0, s = 0, x; do { x = b[p++]; r += (x & 127) * 2 ** s; s += 7 } while (x & 128); return r };
  while (p < b.length) { const id = b[p++], n = u(), e = p + n;
    if (id == 2) { let c = u(); while (c--) { for (let k = 0; k < 2; k++) { const m = u(); p += m } const k = b[p++]; if (k == 0) { u(); imp++ } else throw "imp" } }
    if (id == 10) { let c = u(); while (c--) { const n = u(), q = p; let g = u(), t = 0; while (g--) { t += u(); const x = b[p++]; if (x == 0x64 || x == 0x63) { let y; do { y = b[p++] } while (y & 128) } } L.push([t, n]); p = q + n } }
    if (id == 0) { const m = u(), nm = b.toString("utf8", p, p + m); p += m; if (nm == "name") { while (p < e) { const s = b[p++], n = u(), q = p + n; if (s == 1) { let c = u(); while (c--) { const i = u(), m = u(); names.set(i, b.toString("utf8", p, p + m).replace(/\$m\d+/, "")); p += m } } p = q } } }
    p = e }
  return new Map(L.map((x, i) => [names.get(i + imp) ?? "f" + i, x])) }
const [a, e] = process.argv.slice(2, 4).map(locals), pick = process.argv.slice(4);
const sum = m => [...m.values()].reduce((s, x) => [s[0] + x[0], s[1] + x[1]], [0, 0]);
console.log("locals, bytes: A", sum(a), a.size, "E", sum(e), e.size);
for (const [k, v] of a) if (pick.some(x => k.startsWith(x + "@"))) console.log(k, "A", v, "E", e.get(k));
const d = [...a].filter(([k]) => e.has(k)).map(([k, v]) => [k, v[0], e.get(k)[0]]).sort((x, y) => (y[2] - y[1]) - (x[2] - x[1])); for (const x of d.slice(0, 12)) console.log(...x);
