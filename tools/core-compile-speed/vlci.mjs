// The seed compiler on a JS engine: the host's half of
// `stage_program` (scripts/vl-host/src/main.rs) and a `compileSrc`, on `node:*`. Prints its phase
// times and RSS to stderr; the module is byte-identical to `vl build`'s.
//
//     node|bun|deno run -A bench/js-compile/vlc.mjs <seed.wasm> <std dir> <entry.vl> <out.wasm>
import * as fs from "node:fs";
import * as path from "node:path";
const [seedPath, stdDir, entryArg, outPath] = process.argv.slice(-4);
const t0 = performance.now();
const mod = new WebAssembly.Module(fs.readFileSync(seedPath));
const inst = new WebAssembly.Instance(mod, {});
const x = inst.exports;
const tLoad = performance.now();
const mem = x.ioMem ?? x.memory;
function send(name, s) {
  const cps = [];
  for (const ch of s) cps.push(ch.codePointAt(0));
  if (x[name + "Reserve"]) x[name + "Reserve"](cps.length);
  const load = x[name + "Load"];
  if (load && mem && mem.buffer.byteLength > 0) {
    const cap = mem.buffer.byteLength >> 2;
    for (let off = 0; off < cps.length; off += cap) {
      const n = Math.min(cap, cps.length - off);
      new Uint32Array(mem.buffer, 0, n).set(cps.slice(off, off + n));
      load(n);
    }
    return;
  }
  const push = x[name + "Push"];
  for (const c of cps) push(c);
}
function pushEach(push, s) {
  for (const ch of s) push(ch.codePointAt(0));
}
function readStr(len, at) {
  const b = new Uint8Array(len);
  for (let j = 0; j < len; j++) b[j] = at(j);
  return new TextDecoder().decode(b);
}
const SENT = ["deno.json", "package.json", ".git"];
function rootOf(key) {
  let d = path.dirname(path.resolve(key));
  for (;;) {
    if (SENT.some((s) => fs.existsSync(path.join(d, s)))) return d;
    const p = path.dirname(d);
    if (p === d) return "";
    d = p;
  }
}
function readKey(key) {
  try {
    if (key.startsWith("\0root:")) return rootOf(key.slice(6));
    if (key.startsWith("std:")) {
      return fs.readFileSync(path.join(stdDir, key.slice(4) + ".vl"), "utf8");
    }
    return fs.readFileSync(key, "utf8");
  } catch {
    return undefined;
  }
}
const entry = entryArg;
const source = fs.readFileSync(entry, "utf8");
if (x.setOneShot) x.setOneShot(1);
if (x.vlRootPush) {
  pushEach(x.vlRootPush, path.dirname(path.resolve(stdDir)));
  x.vlRootCommit();
}
if (x.cwdPush) {
  pushEach(x.cwdPush, process.cwd());
  x.cwdCommit();
}
if (x.checkEntryPathPush) {
  pushEach(x.checkEntryPathPush, entry);
  x.checkEntryPathCommit();
}
if (x.setCoreNew && process.env.CORE==="new") x.setCoreNew(1);
x.modReset();
const commit = (key, src) => {
  if (x.modRootCommit && !key.startsWith("std:")) {
    send("modRootKey", key);
    send("modRootDir", readKey("\0root:" + key) ?? "");
    x.modRootCommit();
  }
  send("modKey", key);
  if (src !== undefined) send("modSrc", src);
  x.modCommit(src !== undefined ? 1 : 0);
};
commit(entry, source);
let nmods = 1;
for (;;) {
  const n = x.modPendingCount();
  if (n === 0) break;
  const keys = [];
  for (let i = 0; i < n; i++) {
    keys.push(readStr(x.modPendingLen(i), (j) => x.modPendingAt(i, j)));
  }
  for (const k of keys) {
    commit(k, readKey(k));
    nmods++;
  }
}
const tStage = performance.now();
const rc = (process.env.CHK ? x.checkSrc() : x.compileSrc());
const tCompile = performance.now();
if (rc !== 0) {
  console.error(`rc ${rc}`);
  for (let i = 0; i < Math.min(8, x.diagCount()); i++) console.error(`${x.diagLine(i)}:${x.diagCol(i)} ` + readStr(x.diagMsgLen(i), (j) => x.diagMsgAt(i, j)));
  process.exit(1);
}
if(x.zzOwn){const N=JSON.parse(fs.readFileSync(process.env.NAMES));fs.writeFileSync(process.env.NAMES+".out",N.map((n,i)=>[n,x.zzOwn(i),x.zzInc(i),x.zzNum(i)].join(" ")).join("\n"))}
const n = x.rbyteLen();
const out = new Uint8Array(n);
if (x.rbyteStore && mem) {
  let off = 0;
  while (off < n) {
    const want = Math.min(n - off, mem.buffer.byteLength);
    const got = x.rbyteStore(off, want);
    out.set(new Uint8Array(mem.buffer, 0, got), off);
    off += got;
  }
} else for (let i = 0; i < n; i++) out[i] = x.rbyteAt(i);
fs.writeFileSync(outPath, out);
const tEnd = performance.now();
const rss = process.memoryUsage().rss;
console.error(JSON.stringify({
  modules: nmods,
  bytes: n,
  load_ms: Math.round(tLoad - t0),
  stage_ms: Math.round(tStage - tLoad),
  compile_ms: Math.round(tCompile - tStage),
  read_ms: Math.round(tEnd - tCompile),
  total_ms: Math.round(tEnd - t0),
  rss_mb: Math.round(rss / 1048576),
}));
