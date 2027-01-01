// Runs a module on Node for a script in VL, which has no engine: a program, or a compiler that compiles one file.
// Every exported `i64` global then goes to a file, a line `<name> <value>` each: what an instrumented module counted.
//
//     node scripts/lib/guest.mjs run <module> <globals>
//     node scripts/lib/guest.mjs compile <compiler> <globals> <entry.vl> <std dir> <out.wasm>
import { readFileSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { load } from "../../runtime/loader.js";

const [what, file, globals, entry, std, out] = process.argv.slice(2);

/** `<name>Len(...args)` bytes, each by `<name>At(...args, j)`. */
const bytesOf = (e, name, ...args) => Uint8Array.from({ length: e[`${name}Len`](...args) }, (_, j) => e[`${name}At`](...args, j));
const push = (f, s) => {
  for (const ch of s) f(ch.codePointAt(0));
};
const textOf = (path) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
};

/** Compiles `entry` on the compiler `e`, handing it each module that it asks for. */
const compile = (e) => {
  const src = readFileSync(entry, "utf8");
  e.modReset();
  e.srcReset();
  push(e.srcPush, src);
  if (e.srcNeedsModules() !== 0) {
    const commit = (key, text) => {
      push(e.modKeyPush, key);
      if (text !== undefined) push(e.modSrcPush, text);
      e.modCommit(text === undefined ? 0 : 1);
    };
    commit(entry, src);
    for (let n = e.modPendingCount(); n > 0; n = e.modPendingCount()) {
      const keys = Array.from({ length: n }, (_, k) => new TextDecoder().decode(bytesOf(e, "modPending", k)));
      for (const key of keys) commit(key, textOf(key.startsWith("std:") ? join(std, `${key.slice(4)}.vl`) : key));
    }
  }
  const rc = e.compileSrc();
  if (rc !== 0) throw new Error(`compileSrc on ${entry}: ${rc}`);
  writeFileSync(out, bytesOf(e, "rbyte"));
};

const write = (fd, b) => {
  for (let at = 0; at < b.length;) at += writeSync(fd, b, at);
};
const bytes = readFileSync(file);
let made;
if (what === "compile") {
  made = new WebAssembly.Instance(new WebAssembly.Module(bytes), {});
  compile(made.exports);
} else {
  made = (await load(bytes, { write })).instance;
}
const counted = Object.entries(made.exports)
  .filter(([, g]) => g instanceof WebAssembly.Global && typeof g.value === "bigint")
  .map(([name, g]) => `${name} ${g.value}\n`);
writeFileSync(globals, counted.join(""));
