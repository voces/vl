// Runs a module on Node for a script in VL, which has no engine: a program, or a compiler with command lines. Every
// exported `i64` global then goes to the file <globals>, a line `<name> <value>` each: what an instrumented module counted.
//
//     node scripts/lib/guest.mjs run <module> <globals> [<line of standard input>...]
//     node scripts/lib/guest.mjs vl <compiler> <globals> build <entry.vl> -o <out.wasm> [-- check <path>]...
//
// The tool that `build -O` starts is the program `$VL_WASM_OPT` names.
//
// Each command line gets a compiler of its own, on `$VL_JOBS` threads. A line `exit <code>` stands before its globals.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { availableParallelism, tmpdir } from "node:os";
import process from "node:process";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { load } from "../../runtime/loader.js";

const bytesOf = (e, name) => Uint8Array.from({ length: e[`${name}Len`]() }, (_, j) => e[`${name}At`](j));
const textOf = (e, name) => new TextDecoder().decode(bytesOf(e, name));
const push = (f, s) => {
  for (const ch of s) f(ch.codePointAt(0));
};
/** What `f` returns, or undefined where the file system refuses. */
const tried = (f) => {
  try {
    return f();
  } catch {
    return undefined;
  }
};

/** The nearest directory above `file` that marks a project's root, else "". */
const rootOf = (file) => {
  for (let dir = dirname(resolve(file)); ; dir = dirname(dir)) {
    if (existsSync(join(dir, "vl.json")) || existsSync(join(dir, ".git"))) return dir;
    if (dirname(dir) === dir) return "";
  }
};

/** How many bytes the compiler takes at once from the start of its memory. */
const STAGED = 65536;

/** Serves the command line `argv` of the compiler `e` (`compiler/cli.vl`'s `CMD_*`): its exit code, and what it said. */
const serve = (e, argv) => {
  let out = "", err = "", scratch = "", files = 0;
  const std = resolve("std");
  const answer = (text) => {
    push(e.cliResultPush, text ?? "");
    e.cliFileCommit(text === undefined ? 0 : 1);
  };
  e.cliArgReset();
  const host = argv[0] === "build" ? ["--color-stderr=never", "--stdout-tty=no", "--build-host=0"] : [];
  for (const a of [argv[0], ...host, ...argv.slice(1), "--color=never"]) {
    push(e.cliArgPush, a);
    e.cliArgCommit();
  }
  push(e.vlRootPush, dirname(std));
  e.vlRootCommit();
  push(e.cwdPush, process.cwd());
  e.cwdCommit();
  for (;;) {
    const asked = e.cliNext();
    const path = textOf(e, "cliCmdPath");
    if (asked === 0) {
      if (scratch) rmSync(scratch, { recursive: true });
      return { code: e.cliExitCode(), out, err };
    } else if (asked === 1) {
      const found = tried(() => readdirSync(path, { withFileTypes: true }));
      for (const d of found ?? []) {
        push(e.cliDirNamePush, d.name);
        e.cliDirEntryPush(d.isDirectory() ? 1 : 0);
      }
      e.cliDirCommit(found ? 1 : 0);
    } else if (asked === 2) {
      const isStd = path.startsWith("std:");
      if (!isStd) {
        push(e.modRootKeyPush, path);
        push(e.modRootDirPush, rootOf(path));
        e.modRootCommit();
      }
      answer(tried(() => readFileSync(isStd ? join(std, `${path.slice(4)}.vl`) : path, "utf8")));
    } else if (asked === 4) out += textOf(e, "cliCmdData");
    else if (asked === 5) err += `${textOf(e, "cliCmdData")}\n`;
    else if (asked === 17) answer(tried(() => realpathSync(path)));
    else if (asked === 16) {
      const bytes = tried(() => readFileSync(path));
      e.cliBytesInReset();
      for (let at = 0; at < (bytes?.length ?? 0); at += STAGED) {
        const part = bytes.subarray(at, at + STAGED);
        new Uint8Array(e.memory.buffer).set(part);
        e.cliBytesInLoad(part.length);
      }
      answer(bytes && "");
    } else if (asked === 20) answer(undefined); // No cache: nothing is found,
    else if (asked === 21) continue; // and nothing kept.
    else if (asked === 22) {
      const tool = process.env.VL_WASM_OPT ?? path;
      const ran = spawnSync(tool, textOf(e, "cliCmdData").split("\n").filter((a) => a !== ""), { stdio: "inherit" });
      answer(ran.error ? undefined : `${ran.status ?? 1} ${tool}`);
    } else if (asked === 23) writeFileSync(path, bytesOf(e, "buildBytes"));
    else if (asked === 24) {
      scratch ||= mkdtempSync(join(tmpdir(), "vl-guest-"));
      const file = join(scratch, `${files++}`);
      writeFileSync(file, "");
      answer(file);
    }
    else if (asked === 10) e.cliValidateCommit(1);
    else if (asked === 25) answer("");
    else throw new Error(`the compiler asked for command ${asked}, which scripts/lib/guest.mjs doesn't serve`);
  }
};

const write = (fd, b) => {
  for (let at = 0; at < b.length;) at += writeSync(fd, b, at);
};
const counted = (e) =>
  Object.entries(e)
    .filter(([, g]) => g instanceof WebAssembly.Global && typeof g.value === "bigint")
    .map(([name, g]) => `${name} ${g.value}\n`)
    .join("");

/** What the command line `argv` of the compiler `module` did, and its section of <globals>. */
const command = (module, argv) => {
  const e = new WebAssembly.Instance(module, {}).exports;
  const did = serve(e, argv);
  return { ...did, counts: `exit ${did.code}\n${counted(e)}` };
};

/** `lines` served on threads, in order. The threads share the module, and with it the code that V8 makes of it. */
const onThreads = (module, lines) => {
  const all = [];
  let next = 0;
  const work = () =>
    new Promise((done, failed) => {
      const limits = { stackSizeMb: 64, maxOldGenerationSizeMb: 4096 };
      const w = new Worker(new URL(import.meta.url), { workerData: module, resourceLimits: limits });
      const give = () => {
        if (next < lines.length) return w.postMessage({ k: next, argv: lines[next++] });
        w.terminate();
        done();
      };
      w.on("error", failed);
      w.on("message", ({ k, did }) => {
        all[k] = did;
        give();
      });
      give();
    });
  const jobs = Math.min(lines.length, Number(process.env.VL_JOBS) || availableParallelism());
  return Promise.all(Array.from({ length: jobs }, work)).then(() => all);
};

if (!isMainThread) {
  parentPort.on("message", ({ k, argv }) => parentPort.postMessage({ k, did: command(workerData, argv) }));
} else {
  const [what, file, globals, ...rest] = process.argv.slice(2);
  const bytes = readFileSync(file);
  rmSync(globals, { force: true });
  if (what === "vl") {
    const lines = [[]];
    for (const a of rest) a === "--" ? lines.push([]) : lines.at(-1).push(a);
    const module = new WebAssembly.Module(bytes);
    const all = lines.length === 1 ? [command(module, lines[0])] : await onThreads(module, lines);
    for (const did of all) {
      write(1, Buffer.from(did.out));
      write(2, Buffer.from(did.err));
    }
    writeFileSync(globals, all.map((did) => did.counts).join(""));
  } else {
    const { instance } = await load(bytes, { write, stdin: rest.join("\n") });
    writeFileSync(globals, `exit 0\n${counted(instance.exports)}`);
  }
}
