// Which compiler functions a corpus never runs. Instruments a `--names` seed with binaryen's
// `--log-execution` (a call at every function entry, loop and return), drives `compileSrc` over
// each program on the instrumented module, and lists the functions no id of theirs fired in.
// Kind: census
// Siblings: scripts/fn-coverage.vl is this instrument in VL, byte-identical; `--matrix` runs it.
// Run by hand: to find compiler code a corpus never reaches, and (`--per-program`) as the test-redundancy scan's pre-filter.
//
//   vl build compiler/entry.vl --names -o /tmp/names.wasm
//   node scripts/fn-coverage.ts --names /tmp/names.wasm [--list <file>] [--matrix]
//     [--jobs 4] [--out <never.json>] [--per-program <out.jsonl>]
//
// The default population is every `.vl` under tests/, std/, scripts/ and bench/, plus
// compiler/entry.vl; `--matrix` adds every cell program the capability-matrix templates generate
// (`capability-matrix.vl --generate`), which the tree holds only as templates. A function this reports is one `compileSrc` never reached on that population,
// not a dead one: the CLI, lint, fmt, LSP and optimiser entries are not driven, and a refusal or an
// env-gated instrument never fires on a corpus that holds no emit reject.
//
// `--per-program` also writes each program's own reach, one line per program:
// `{"path": ..., "sites": <base64 bitset of the ids it fired>}`, sorted by path; `<out>.sites.json`
// names the function each id sits in. Ids are per instrumented seed, so compare lines of one run only.

import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ARGV = process.argv.slice(2);
const ROOT = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const BIN = `${ROOT}/node_modules/.bin`;

type Exports = Record<string, (...a: number[]) => number>;

const arg = (name: string): string | undefined => {
  const i = ARGV.indexOf(name);
  return i >= 0 ? ARGV[i + 1] : undefined;
};

// `cmd` to completion, its stderr passed through and `quiet` dropping its stdout; its exit code.
const exec = (cmd: string, args: string[], opts: { cwd?: string; quiet?: boolean } = {}) =>
  new Promise<number>((resolve, reject) => {
    const p = spawn(cmd, args, {
      cwd: opts.cwd,
      stdio: ["ignore", opts.quiet ? "ignore" : "inherit", opts.quiet ? "ignore" : "inherit"],
    });
    p.on("error", reject);
    p.on("close", (code) => resolve(code ?? 1));
  });
const run = async (cmd: string, args: string[]) => {
  if (await exec(cmd, args) !== 0) throw new Error(`${cmd} ${args.join(" ")} failed`);
};

const push = (fn: (c: number) => number, t: string) => {
  for (const ch of t) fn(ch.codePointAt(0)!);
};

const readStr = (len: number, at: (j: number) => number) => {
  const b = new Uint8Array(len);
  for (let j = 0; j < len; j++) b[j] = at(j);
  return new TextDecoder().decode(b);
};

const readOr = (paths: string[]): string => {
  for (const p of paths) {
    try {
      return readFileSync(p, "utf8");
    } catch {
      // Try the next spelling of the key.
    }
  }
  return "";
};

// The ids set in `cur` as a base64 bitset, clearing them.
const drain = (cur: Uint8Array): string => {
  let last = -1;
  for (let i = 0; i < cur.length; i++) if (cur[i]) last = i;
  const bits = new Uint8Array((last >> 3) + 1);
  for (let i = 0; i <= last; i++) {
    if (cur[i]) {
      bits[i >> 3] |= 1 << (i & 7);
      cur[i] = 0;
    }
  }
  let s = "";
  for (const b of bits) s += String.fromCharCode(b);
  return btoa(s);
};

// Worker mode: compile shard `shard` of `n` of the list, writing the ids that fired, and each
// program's own ids to `<out>.per` when `per` is set.
const worker = (
  wasm: string,
  list: string,
  shard: number,
  n: number,
  out: string,
  per: boolean,
) => {
  const mod = new WebAssembly.Module(readFileSync(wasm));
  const hit = new Uint8Array(1 << 20);
  const cur = new Uint8Array(1 << 20);
  const lines: string[] = [];
  const imports = {
    env: {
      log_execution: (i: number) => {
        hit[i] = 1;
        cur[i] = 1;
      },
    },
  };
  const files = readFileSync(list, "utf8").split("\n").filter((x, i) =>
    x !== "" && i % n === shard
  );
  let threw = 0;
  for (const f of files) {
    try {
      const exp = new WebAssembly.Instance(mod, imports)
        .exports as unknown as Exports;
      exp.modReset();
      const commit = (key: string, src: string) => {
        push(exp.modKeyPush, key);
        push(exp.modSrcPush, src);
        exp.modCommit(1);
      };
      const src = readFileSync(f, "utf8");
      const dir = f.slice(0, f.lastIndexOf("/"));
      commit(f, src);
      for (let round = 0; round < 64 && exp.modPendingCount() > 0; round++) {
        const keys: string[] = [];
        for (let i = 0; i < exp.modPendingCount(); i++) {
          keys.push(
            readStr(exp.modPendingLen(i), (j) => exp.modPendingAt(i, j)),
          );
        }
        for (const k of keys) {
          commit(
            k,
            k.startsWith("std:")
              ? readOr([`${ROOT}/std/${k.slice(4)}.vl`])
              : readOr([k, `${k}.vl`, `${dir}/${k}`, `${dir}/${k}.vl`]),
          );
        }
      }
      exp.srcReset();
      push(exp.srcPush, src);
      exp.compileSrc();
    } catch {
      threw++;
    }
    if (per) lines.push(JSON.stringify({ path: f, sites: drain(cur) }));
  }
  const ids: number[] = [];
  for (let i = 0; i < hit.length; i++) if (hit[i]) ids.push(i);
  writeFileSync(
    out,
    JSON.stringify({ files: files.length, threw, ids }),
  );
  if (per) {
    writeFileSync(
      `${out}.per`,
      lines.map((l) => l + "\n").join(""),
    );
  }
};

// The function each logged id sits in, from the instrumented module's text.
const idMap = (wat: string): { byId: Map<number, string>; fns: string[] } => {
  const byId = new Map<number, string>();
  const fns: string[] = [];
  let fn = "";
  let pending = false;
  for (const l of wat.split("\n")) {
    const f = /^ \(func (\$\S+)/.exec(l);
    if (f) {
      fn = f[1];
      fns.push(fn);
    } else if (l.includes("call $fimport$0")) {
      pending = true;
    } else if (pending) {
      const c = /i32\.const (\d+)/.exec(l);
      if (c) byId.set(+c[1], fn);
      pending = false;
    }
  }
  return { byId, fns };
};

const listCorpus = (): string[] => {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = `${d}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".vl")) out.push(p);
    }
  };
  for (const d of ["tests", "std", "scripts", "bench"]) walk(`${ROOT}/${d}`);
  out.push(`${ROOT}/compiler/entry.vl`);
  return out.sort();
};

// Every capability-matrix template's cell programs, generated under `dir`, `jobs` templates at a
// time; a template that fails to generate is counted, not fatal.
const matrixPrograms = async (dir: string, jobs: number): Promise<string[]> => {
  const tdir = `${ROOT}/scripts/capability-probes/matrix`;
  const tpls = readdirSync(tdir)
    .filter((n) => n.endsWith(".matrix.vl"))
    .sort();
  const vl = `${ROOT}/scripts/vl-host/target/release/vl`;
  let next = 0;
  let failed = 0;
  const one = async () => {
    while (next < tpls.length) {
      const i = next++;
      const code = await exec(vl, [
          "run",
          `${ROOT}/scripts/capability-matrix.vl`,
          "--",
          `${tdir}/${tpls[i]}`,
          "--generate",
          "--out-dir",
          `${dir}/${i}`,
      ], { cwd: ROOT, quiet: true });
      if (code !== 0) failed++;
    }
  };
  await Promise.all([...Array(jobs).keys()].map(one));
  const out: string[] = [];
  for (let i = 0; i < tpls.length; i++) {
    try {
      for (const name of readdirSync(`${dir}/${i}`)) {
        if (name.endsWith(".vl")) out.push(`${dir}/${i}/${name}`);
      }
    } catch {
      // A template that wrote nothing.
    }
  }
  console.log(
    `matrix: ${tpls.length} templates, ${failed} failed to generate, ${out.length} programs`,
  );
  return out.sort();
};

const main = async () => {
  const shard = arg("--shard");
  if (shard !== undefined) {
    const [i, n] = shard.split("/").map(Number);
    worker(
      arg("--wasm")!,
      arg("--list")!,
      i,
      n,
      arg("--out")!,
      ARGV.includes("--per"),
    );
    return;
  }
  const names = arg("--names");
  if (names === undefined) {
    throw new Error("usage: --names <seed built with --names>");
  }
  const jobs = Number(arg("--jobs") ?? "4");
  const tmp = mkdtempSync(join(tmpdir(), "vl-fncov-"));
  try {
    const logged = `${tmp}/logged.wasm`;
    // Custom descriptors off: V8 does not load the exact heap types binaryen writes with them.
    await run(`${BIN}/wasm-opt`, [
      names,
      "-g",
      "--all-features",
      "--disable-custom-descriptors",
      "--log-execution",
      "-o",
      logged,
    ]);
    await run(`${BIN}/wasm-dis`, [logged, "-o", `${tmp}/logged.wat`]);
    const { byId, fns } = idMap(readFileSync(`${tmp}/logged.wat`, "utf8"));
    rmSync(`${tmp}/logged.wat`);
    const list = arg("--list") ?? `${tmp}/list.txt`;
    if (arg("--list") === undefined) {
      const progs = listCorpus();
      if (ARGV.includes("--matrix")) {
        progs.push(...await matrixPrograms(`${tmp}/matrix`, jobs));
      }
      writeFileSync(list, progs.join("\n") + "\n");
    }
    const perOut = arg("--per-program");
    const self = fileURLToPath(import.meta.url);
    await Promise.all([...Array(jobs).keys()].map((i) =>
      run(process.execPath, [
        ...process.execArgv,
        self,
        "--shard",
        `${i}/${jobs}`,
        "--wasm",
        logged,
        "--list",
        list,
        "--out",
        `${tmp}/ids-${i}.json`,
        ...(perOut === undefined ? [] : ["--per"]),
      ])
    ));
    if (perOut !== undefined) {
      const lines: string[] = [];
      for (let i = 0; i < jobs; i++) {
        lines.push(
          ...readFileSync(`${tmp}/ids-${i}.json.per`, "utf8").split("\n")
            .filter((l) => l !== ""),
        );
      }
      const keyed = lines.map((l) => [JSON.parse(l).path as string, l]);
      keyed.sort((a, b) => a[0] < b[0] ? -1 : 1);
      writeFileSync(perOut, keyed.map((k) => k[1] + "\n").join(""));
      const sites: (string | null)[] = [];
      for (const [id, f] of byId) sites[id] = f;
      writeFileSync(
        `${perOut}.sites.json`,
        JSON.stringify(sites) + "\n",
      );
    }
    const ran = new Set<string>();
    let files = 0;
    let threw = 0;
    for (let i = 0; i < jobs; i++) {
      const r = JSON.parse(readFileSync(`${tmp}/ids-${i}.json`, "utf8"));
      files += r.files;
      threw += r.threw;
      for (const id of r.ids) {
        const f = byId.get(id);
        if (f !== undefined) ran.add(f);
      }
    }
    const logged_ = new Set(byId.values());
    const never = fns.filter((f) => logged_.has(f) && !ran.has(f));
    const byMod = new Map<string, number>();
    for (const f of never) {
      const m = /@([\w./]+\.vl):\d+$/.exec(f)?.[1] ?? "(unnamed)";
      byMod.set(m, (byMod.get(m) ?? 0) + 1);
    }
    console.log(
      `${files} programs (${threw} threw); ${fns.length} functions, ${ran.size} ran, ${never.length} never`,
    );
    for (const [m, c] of [...byMod].sort((a, b) => b[1] - a[1])) {
      console.log(`${c}\t${m}`);
    }
    const out = arg("--out");
    if (out !== undefined) {
      writeFileSync(out, JSON.stringify(never, null, 1) + "\n");
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
};

await main();
