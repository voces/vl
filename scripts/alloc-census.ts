// Allocation census (D17919): for each `.vl` program, builds it, instruments the module with
// `scripts/alloc-census.vl`, runs both on V8, checks the outputs agree, and prints the
// instrumented run's allocations by kind (count and field bytes; object headers excluded).
// `--self` instead instruments a seed and compiles `entry` with it, checking the emitted bytes agree.
// `--sites` also prints the list-backing allocations of each allocating function, by bytes, with
// how many were under 8 elements (a grow helper's first backing), and the functions that call the
// `__grow_*` helpers, by calls: which push spellings grow. Names come from the module's name
// section (build it with `--names`; an unnamed function prints `#<index>`).
//   node scripts/alloc-census.ts [--json] [--sites] <program.vl>...      (from the checkout root)
//   node scripts/alloc-census.ts [--json] [--sites] --self <seed.wasm> <entry.vl> [--by-fn]
// `--by-fn` also prints, per function the seed's names section names, its list headers and
// backings and their difference, the functions with the most headers first.
// `--wasm` takes already-built modules in place of programs. `--no-same-output` skips the
// uninstrumented reference run and reports `sameOutput: null`: the gates use it where another
// run already proves the output. `$VL` names the host binary.
// Kind: census
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { vlHostImports } from "../compiler/vlHostImports.ts";

const ARGV = process.argv.slice(2);

/** Instantiate `wasm` over the shared JS imports: its printed lines, and its exports, which carry
 * the census's `__ac_*` counter globals. */
const runWasm = async (wasm: Uint8Array) => {
  const logs: string[] = [];
  const { extern, imports } = vlHostImports(logs);
  const { instance } = await WebAssembly.instantiate(wasm as BufferSource, { extern, imports });
  return { logs, exports: instance.exports };
};

const KINDS = [
  "union_box",
  "value_box",
  "string",
  "string_bytes",
  "list",
  "list_backing",
  "map",
  "closure",
  "record",
  "other",
];
const json = ARGV.includes("--json");
const sites = ARGV.includes("--sites");
const byFn = ARGV.includes("--by-fn");
const noSame = ARGV.includes("--no-same-output");
const prebuilt = ARGV.includes("--wasm");
const selfAt = ARGV.indexOf("--self");
const FLAGS = ["--json", "--sites", "--by-fn", "--no-same-output", "--wasm"];
const files = selfAt >= 0 ? [] : ARGV.filter((a) => !FLAGS.includes(a));
const censusArgs = (names: Map<number, string>) =>
  sites ? ["--sites", "--calls-to", growIndices(names).join(",") || "-1"] : [];

/** Function index → name, from a module's `name` custom section (subsection 1). */
const funcNames = (mod: WebAssembly.Module): Map<number, string> => {
  const names = new Map<number, string>();
  for (const sec of WebAssembly.Module.customSections(mod, "name")) {
    const b = new Uint8Array(sec);
    let p = 0;
    const u32 = () => {
      let r = 0, sh = 0, x;
      do {
        x = b[p++];
        r |= (x & 0x7f) << sh;
        sh += 7;
      } while (x & 0x80);
      return r >>> 0;
    };
    while (p < b.length) {
      const id = b[p++];
      const size = u32();
      const end = p + size;
      if (id === 1) {
        const n = u32();
        for (let i = 0; i < n; i++) {
          const idx = u32();
          const len = u32();
          names.set(idx, new TextDecoder().decode(b.subarray(p, p + len)));
          p += len;
        }
      }
      p = end;
    }
  }
  return names;
};

type Site = {
  fn: string;
  count: number;
  bytes: number;
  smallCount: number;
  smallBytes: number;
};

/** The indices of the `__grow_*` helpers, the functions `--calls-to` counts calls to. */
const growIndices = (names: Map<number, string>) =>
  [...names].filter(([, n]) => /^__grow_\d+__$/.test(n)).map(([i]) => i);

/** Per calling function, its calls to the `__grow_*` helpers, most first. */
const callerRows = (ex: Record<string, unknown>, names: Map<number, string>) =>
  Object.keys(ex).flatMap((k) => {
    const m = /^__ac_cc_(\d+)$/.exec(k);
    if (!m) return [];
    const calls = Number((ex[k] as WebAssembly.Global).value as bigint);
    return calls > 0
      ? [{ fn: names.get(Number(m[1])) ?? `#${m[1]}`, calls }]
      : [];
  }).sort((a, b) => b.calls - a.calls);

/** The `--sites` rows of an instrumented instance: list-backing count and bytes per function. */
const siteRows = (
  ex: Record<string, unknown>,
  names: Map<number, string>,
) => {
  const rows: Site[] = [];
  for (const k of Object.keys(ex)) {
    const m = /^__ac_sc_(\d+)$/.exec(k);
    if (!m) continue;
    const idx = Number(m[1]);
    const count = Number((ex[k] as WebAssembly.Global).value as bigint);
    const g = (p: string) =>
      Number((ex[`${p}${idx}`] as WebAssembly.Global).value as bigint);
    const bytes = g("__ac_sb_");
    if (count > 0) {
      rows.push({
        fn: names.get(idx) ?? `#${idx}`,
        count,
        bytes,
        smallCount: g("__ac_ss_"),
        smallBytes: g("__ac_st_"),
      });
    }
  }
  return rows.sort((a, b) => b.bytes - a.bytes);
};
const printSites = (
  label: string,
  rows: Site[],
  ex: Record<string, unknown>,
  names: Map<number, string>,
) => {
  const tb = rows.reduce((s, r) => s + r.bytes, 0);
  const tc = rows.reduce((s, r) => s + r.count, 0);
  // Every backing is allocated in some function, so the sites must sum to the kind's total.
  const kc = Number(
    (ex.__ac_c_list_backing as WebAssembly.Global).value as bigint,
  );
  const kb = Number(
    (ex.__ac_b_list_backing as WebAssembly.Global).value as bigint,
  );
  if (tc !== kc || tb !== kb) {
    throw new Error(
      `${label}: the sites sum to ${tc} backings and ${tb} B; the kind total is ${kc} and ${kb} B`,
    );
  }
  const callers = callerRows(ex, names);
  if (json) {
    for (const r of rows) console.log(JSON.stringify({ program: label, ...r }));
    for (const r of callers) {
      console.log(
        JSON.stringify({ program: label, growCaller: r.fn, calls: r.calls }),
      );
    }
    return;
  }
  console.log(
    `${label}: list backings by allocating function (${tc} allocations, ${tb} B); "first" is the under-8-element share`,
  );
  for (const r of rows) {
    const share = tb > 0 ? (100 * r.bytes / tb).toFixed(1) : "0.0";
    console.log(
      `  ${share.padStart(5)}%  ${String(r.bytes).padStart(13)} B  ${
        String(r.count).padStart(11)
      }  first ${String(r.smallCount).padStart(10)} / ${
        String(r.smallBytes).padStart(11)
      } B  ${r.fn}`,
    );
  }
  const calls = callers.reduce((s, r) => s + r.calls, 0);
  console.log(
    `${label}: calls to __grow_* by calling function (${calls} calls)`,
  );
  for (const r of callers.slice(0, 40)) {
    const share = calls > 0 ? (100 * r.calls / calls).toFixed(1) : "0.0";
    console.log(
      `  ${share.padStart(5)}%  ${String(r.calls).padStart(11)}  ${r.fn}`,
    );
  }
};
const vl = process.env.VL ?? "./scripts/vl-host/target/release/vl";
const censusVl = fileURLToPath(new URL("./alloc-census.vl", import.meta.url));
const sh = (args: string[]) => {
  const o = spawnSync(vl, args, { encoding: "utf8", maxBuffer: 1 << 30 });
  if (o.status !== 0) throw new Error(`vl ${args.join(" ")}: ${o.stderr ?? o.error}`);
};
const tmp = mkdtempSync(join(tmpdir(), "vl-alloc-"));

type Exp = Record<string, (...a: number[]) => number>;
// Compiles `entry` with one seed instance, staging every module it imports, as the corpus oracle
// does; the emitted module's bytes.
const compileWith = (exp: Exp, entry: string): Uint8Array => {
  const push = (f: (c: number) => number, t: string) => {
    for (const ch of t) f(ch.codePointAt(0)!);
  };
  const read = (key: string) => {
    const std = key.startsWith("std:") ? `std/${key.slice(4)}.vl` : key;
    try {
      return readFileSync(std, "utf8");
    } catch {
      return undefined;
    }
  };
  exp.modReset();
  const commit = (key: string, src: string | undefined) => {
    push(exp.modKeyPush, key);
    if (src !== undefined) push(exp.modSrcPush, src);
    exp.modCommit(src !== undefined ? 1 : 0);
  };
  const src = readFileSync(entry, "utf8");
  commit(entry, src);
  for (;;) {
    const n = exp.modPendingCount();
    if (n === 0) break;
    const keys: string[] = [];
    for (let i = 0; i < n; i++) {
      let k = "";
      const len = exp.modPendingLen(i);
      for (let j = 0; j < len; j++) {
        k += String.fromCodePoint(exp.modPendingAt(i, j));
      }
      keys.push(k);
    }
    for (const k of keys) commit(k, read(k));
  }
  exp.srcReset();
  push(exp.srcPush, src);
  const rc = exp.compileSrc();
  if (rc !== 0) throw new Error(`compileSrc rc ${rc}`);
  const len = exp.rbyteLen();
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) out[i] = exp.rbyteAt(i);
  return out;
};
const report = (
  name: string,
  same: boolean | null,
  ex: Record<string, unknown>,
) => {
  const row: Record<string, unknown> = { program: name, sameOutput: same };
  let tc = 0n;
  let tb = 0n;
  for (const k of KINDS) {
    const c = (ex[`__ac_c_${k}`] as WebAssembly.Global).value as bigint;
    const by = (ex[`__ac_b_${k}`] as WebAssembly.Global).value as bigint;
    row[`${k}_count`] = Number(c);
    row[`${k}_bytes`] = Number(by);
    tc += c;
    tb += by;
  }
  row.total_count = Number(tc);
  row.total_bytes = Number(tb);
  console.log(JSON.stringify(row));
};
/** `--by-fn`: each named function's list headers and backings, the most headers first. */
const reportByFn = (
  names: Map<number, string>,
  ex: Record<string, WebAssembly.Global>,
) => {
  const rows: { f: number; h: number; k: number }[] = [];
  for (const key of Object.keys(ex)) {
    if (!key.startsWith("__ac_fh_")) continue;
    const f = Number(key.slice(8));
    const h = Number(ex[key].value as bigint);
    const k = Number(ex[`__ac_fk_${f}`].value as bigint);
    if (h > 0 || k > 0) rows.push({ f, h, k });
  }
  rows.sort((a, b) => b.h - a.h);
  const th = rows.reduce((a, r) => a + r.h, 0);
  const tk = rows.reduce((a, r) => a + r.k, 0);
  console.log(`by function: headers ${th}, backings ${tk}, surplus ${th - tk}`);
  for (const r of (process.env.AC_ALL ? rows : rows.slice(0, 60))) {
    const nm = names.get(r.f) ?? `#${r.f}`;
    console.log(`${r.h}\t${r.k}\t${r.h - r.k}\t${nm}`);
  }
};
try {
  if (selfAt >= 0) {
    const seed = ARGV[selfAt + 1];
    const entry = ARGV[selfAt + 2];
    const inst = `${tmp}/seed.wasm`;
    const seedNames = funcNames(
      new WebAssembly.Module(readFileSync(seed)),
    );
    await sh([
      "run",
      censusVl,
      "--",
      ...censusArgs(seedNames),
      ...(byFn ? ["--by-fn"] : []),
      seed,
      inst,
    ]);
    const plain = noSame ? null : new WebAssembly.Instance(
      new WebAssembly.Module(readFileSync(seed)),
      {},
    );
    const ins = new WebAssembly.Instance(
      new WebAssembly.Module(readFileSync(inst)),
      {},
    );
    const b = compileWith(ins.exports as unknown as Exp, entry);
    const a = plain === null
      ? null
      : compileWith(plain.exports as unknown as Exp, entry);
    const same = a === null
      ? null
      : a.length === b.length && a.every((x, i) => x === b[i]);
    report(
      `self:${entry}`,
      same,
      ins.exports as unknown as Record<string, unknown>,
    );
    if (sites) {
      const ex = ins.exports as unknown as Record<string, unknown>;
      printSites(`self:${entry}`, siteRows(ex, seedNames), ex, seedNames);
    }
    if (byFn) {
      reportByFn(
        seedNames,
        ins.exports as unknown as Record<string, WebAssembly.Global>,
      );
    }
  }
  for (const f of files) {
    const plain = prebuilt ? f : `${tmp}/p.wasm`;
    const inst = `${tmp}/i.wasm`;
    if (!prebuilt) {
      await sh(["build", f, "-o", plain, ...(sites ? ["--names"] : [])]);
    }
    const plainNames = funcNames(
      new WebAssembly.Module(readFileSync(plain)),
    );
    await sh([
      "run",
      censusVl,
      "--",
      ...censusArgs(plainNames),
      plain,
      inst,
    ]);
    const b = await runWasm(readFileSync(inst));
    const a = noSame ? null : await runWasm(readFileSync(plain));
    const same = a === null ? null : a.logs.join("\n") === b.logs.join("\n");
    const ex = b.exports as Record<string, WebAssembly.Global>;
    const row: Record<string, unknown> = { program: f, sameOutput: same };
    let tc = 0n;
    let tb = 0n;
    for (const k of KINDS) {
      const c = ex[`__ac_c_${k}`].value as bigint;
      const by = ex[`__ac_b_${k}`].value as bigint;
      row[`${k}_count`] = Number(c);
      row[`${k}_bytes`] = Number(by);
      tc += c;
      tb += by;
    }
    row.total_count = Number(tc);
    row.total_bytes = Number(tb);
    if (json) {
      console.log(JSON.stringify(row));
    } else {
      const parts = KINDS.map((k) =>
        `${k} ${row[`${k}_count`]}/${row[`${k}_bytes`]}B`
      );
      console.log(
        `${f}: ${
          same === null
            ? "output not compared"
            : same
            ? "same output"
            : "OUTPUT DIFFERS"
        } · ${parts.join(" · ")}`,
      );
    }
    if (sites) printSites(f, siteRows(ex, plainNames), ex, plainNames);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
