// Runs the programs in cases.mjs: builds each, loads it with runtime/loader.js, and compares what it
// prints and what the host sees with the answer written in the case. JavaScript, because the host is.
//   node run.mjs [--build "env VL_CORE=new vl build"] [--repo /path/to/vl] [--only name,name] [--out DIR]
import { exec } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { cases } from "./cases.mjs";

const args = process.argv.slice(2);
const opt = (name, other) => args.includes("--" + name) ? args[args.indexOf("--" + name) + 1] : other;
const build = opt("build", "vl build");
const out = opt("out", "/tmp/core-host");
const only = opt("only", "")?.split(",").filter(Boolean);
const { load } = await import(join(opt("repo", process.env.VL_REPO ?? "/home/user/vl"), "runtime/loader.js"));

const sh = (cmd) => new Promise((done) => exec(cmd, { maxBuffer: 1 << 26, timeout: 60000 }, (e, so, se) => done({ code: e ? e.code ?? 1 : 0, text: so + se })));
const text = (v) => typeof v === "bigint" ? `${v}n` : v instanceof Uint8Array ? `[${[...v]}]` : typeof v === "string" ? JSON.stringify(v) : String(v);

async function one(c) {
  const dir = join(out, c.name);
  const files = typeof c.vl === "string" ? { main: c.vl } : c.vl;
  const marks = [];
  for (const [name, src] of Object.entries(files)) {
    const at = join(dir, name + ".vl");
    mkdirSync(dirname(at), { recursive: true });
    const body = src.replace(/^\n/, "");
    writeFileSync(at, body);
    body.split("\n").forEach((l, i) => { if (l.includes("//!")) marks.push(`${name}.vl:${i + 1}:`); });
  }
  const wasm = join(dir, "main.wasm");
  rmSync(wasm, { force: true });
  const b = await sh(`${build} ${join(dir, "main.vl")} -o ${wasm}`);
  if (marks.length > 0) {
    if (b.code === 0) return "let through";
    return marks.some((m) => b.text.includes(m)) ? "" : `refused, but not at ${marks.join(" or ")}\n${b.text}`;
  }
  if (b.code !== 0) return "not built\n" + b.text;
  const got = [];
  const say = (...xs) => { got.push(xs.map((x) => typeof x === "string" ? x : text(x)).join(" ")); };
  // What a call that must stop says: only that it did, and the reason the program gave.
  let why = "";
  const stops = (f) => { why = ""; try { f(); say("did not stop"); } catch (e) { say("stopped" + (why && ": " + why)); } };
  try {
    let vl = null;
    const externs = (h) => c.externs ? c.externs(say, () => h.exports, h) : {};
    vl = await load(readFileSync(wasm), { print: (l) => got.push(l), trap: (r) => { why = r; }, externs });
    if (c.use) await c.use(vl.exports, (...xs) => say(...xs.map((x) => typeof x === "string" ? JSON.stringify(x) : x)), stops, vl);
  } catch (e) {
    return `stopped: ${e}\n${got.join("\n")}`;
  }
  const want = c.want.trim().split("\n").map((l) => l.trim());
  return got.join("\n") === want.join("\n") ? "" : `printed\n${got.join("\n")}\nwanted\n${want.join("\n")}`;
}

const todo = cases.filter((c) => only.length === 0 || only.includes(c.name));
let bad = 0;
const queue = [...todo];
await Promise.all([0, 1, 2, 3].map(async () => {
  for (let c = queue.shift(); c; c = queue.shift()) {
    const r = await one(c);
    if (r !== "") { bad++; console.log(`== ${c.name}: ${r.trim().replaceAll("\n", "\n   ")}`); }
  }
}));
console.log(`host: ${todo.length - bad} of ${todo.length} right`);
process.exit(bad === 0 ? 0 : 1);
