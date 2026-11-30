// `scripts/sweep.vl`, the proof sweep: `diff` blocks exactly on a lost `runs` or a new
// compiler trap and reports every other movement, `merge` refuses a recording that does
// not cover the population, and `record` writes one line per program of its shard.

import { COMPILER, exists, nativeEnv, ROOT, VL } from "./support/tree.ts";
import { builtScript } from "./support/builtScript.ts";

const SCRIPT = "scripts/sweep.vl";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-sweep] skipped — missing vl binary or seed wasm.");
}

const dec = new TextDecoder();

const sweep = async (
  argv: string[],
): Promise<{ code: number; out: string }> => {
  const { code, stdout } = await new Deno.Command(VL, {
    args: ["run", await builtScript(SCRIPT, { cwd: ROOT }), "--", ...argv],
    cwd: ROOT,
    stdout: "piped",
    stderr: "piped",
    env: nativeEnv({ NO_COLOR: "1", JOBS: "2" }),
  }).output();
  return { code, out: dec.decode(stdout) };
};

type Rec = {
  outcome: string;
  exit?: number;
  stdout?: string;
  module?: string;
  msg?: string;
  said?: string;
};

const line = (cell: string, r: Rec) =>
  JSON.stringify({
    cell,
    exit: r.exit ?? 0,
    module: r.module ?? "m",
    msg: r.msg ?? "",
    outcome: r.outcome,
    stdout: r.stdout ?? "s",
    ...(r.said === undefined ? {} : { said: r.said }),
  }) + "\n";

const write = (dir: string, name: string, recs: Record<string, Rec>) => {
  const p = `${dir}/${name}`;
  Deno.writeTextFileSync(
    p,
    Object.entries(recs).map(([c, r]) => line(c, r)).join(""),
  );
  return p;
};

const want = (out: string, row: string, n: number) => {
  const esc = row.replace(/[()]/g, "\\$&");
  const m = new RegExp(`^  ${esc}\\s+(\\d+)$`, "m").exec(out);
  if (!m || Number(m[1]) !== n) {
    throw new Error(
      `want "${row}" ${n}, got ${m ? m[1] : "no such row"}:\n${out}`,
    );
  }
};

Deno.test({
  name:
    "sweep diff: counts each kind of mover and blocks only on lost runs and new traps",
  ignore: !ENABLED,
  async fn() {
    const dir = Deno.makeTempDirSync();
    try {
      const base = write(dir, "base.jsonl", {
        same: { outcome: "runs" },
        bytes: { outcome: "runs", module: "a" },
        printed: { outcome: "runs", stdout: "a" },
        loud: { outcome: "check_reject", msg: "x" },
        gone: { outcome: "runs" },
      });
      const quiet = write(dir, "quiet.jsonl", {
        same: { outcome: "runs" },
        bytes: { outcome: "runs", module: "b" },
        printed: { outcome: "runs", stdout: "b" },
        loud: { outcome: "check_reject", msg: "y" },
        added: { outcome: "runs" },
      });
      // An explicit empty list, so the repo's own scripts/sweep-owed.txt does not leak in.
      const noOwed = `${dir}/owed.txt`;
      Deno.writeTextFileSync(noOwed, "");
      const q = await sweep(["diff", base, quiet, "--owed", noOwed]);
      if (q.code !== 0) {
        throw new Error(`want exit 0, got ${q.code}:\n${q.out}`);
      }
      want(q.out, "same", 1);
      want(q.out, "bytes-only movers", 1);
      want(q.out, "output movers", 2);
      want(q.out, "only in base", 1);
      want(q.out, "only in candidate", 1);
      if (!q.out.includes("    printed  stdout a -> b")) {
        throw new Error(`want the stdout mover listed by key, got:\n${q.out}`);
      }

      const lost = write(dir, "lost.jsonl", {
        same: { outcome: "trap", exit: 1 },
        loud: { outcome: "compiler_trap", exit: 70 },
      });
      const l = await sweep(["diff", base, lost, "--owed", noOwed]);
      if (l.code !== 1) {
        throw new Error(`want exit 1, got ${l.code}:\n${l.out}`);
      }
      want(l.out, "runs -> not-runs  (blocking)", 1);
      want(l.out, "new compiler traps  (blocking)", 1);
    } finally {
      Deno.removeSync(dir, { recursive: true });
    }
  },
});

Deno.test({
  name:
    "sweep diff: an owed refusal passes only for a listed clause-1 row's witness refused at check",
  ignore: !ENABLED,
  async fn() {
    const dir = Deno.makeTempDirSync();
    try {
      const base = write(dir, "base.jsonl", {
        owed: { outcome: "runs" },
        trapped: { outcome: "runs" },
        unlisted: { outcome: "runs" },
        still: { outcome: "runs" },
      });
      const refused = write(dir, "refused.jsonl", {
        owed: { outcome: "check_reject", exit: 1, msg: "x" },
        trapped: { outcome: "runs" },
        unlisted: { outcome: "runs" },
        still: { outcome: "runs" },
      });
      const owed = (lines: string) => {
        const p = `${dir}/owed.txt`;
        Deno.writeTextFileSync(p, lines);
        return p;
      };

      // D10042 is a clause-1 row: its listed witness may stop running into a check refusal.
      const ok = await sweep([
        "diff",
        base,
        refused,
        "--owed",
        owed("owed D10042\n"),
      ]);
      if (ok.code !== 0) {
        throw new Error(`want exit 0, got ${ok.code}:\n${ok.out}`);
      }
      want(ok.out, "runs -> not-runs  (blocking)", 0);
      want(ok.out, "owed refusals accepted", 1);

      // Negated controls, each of which must still block.
      // The same move with no list entry is a lost run.
      const none = await sweep(["diff", base, refused, "--owed", owed("")]);
      if (none.code !== 1) {
        throw new Error(
          `unlisted: want exit 1, got ${none.code}:\n${none.out}`,
        );
      }
      want(none.out, "runs -> not-runs  (blocking)", 1);
      // A listed key whose row is not clause 1 (D10010 is clause 2) is refused.
      const c2 = await sweep([
        "diff",
        base,
        refused,
        "--owed",
        owed("owed D10010\n"),
      ]);
      if (c2.code !== 1) {
        throw new Error(`clause 2: want exit 1, got ${c2.code}:\n${c2.out}`);
      }
      // A listed key that moves into anything but a check refusal is still lost.
      const trap = write(dir, "trap.jsonl", {
        owed: { outcome: "trap", exit: 1 },
        trapped: { outcome: "runs" },
        unlisted: { outcome: "runs" },
        still: { outcome: "runs" },
      });
      const t = await sweep([
        "diff",
        base,
        trap,
        "--owed",
        owed("owed D10042\n"),
      ]);
      if (t.code !== 1) {
        throw new Error(`trap: want exit 1, got ${t.code}:\n${t.out}`);
      }
      want(t.out, "runs -> not-runs  (blocking)", 1);
      // A listed key that did not move is stale.
      const stale = await sweep([
        "diff",
        base,
        refused,
        "--owed",
        owed("owed D10042\nstill D10042\n"),
      ]);
      if (stale.code !== 1) {
        throw new Error(`stale: want exit 1, got ${stale.code}:\n${stale.out}`);
      }
      if (!stale.out.includes("still  (listed, but it did not move")) {
        throw new Error(`want the stale entry named, got:\n${stale.out}`);
      }
      // Once the fix is in the base, the entry is inert until the fold clears it.
      const landed = await sweep([
        "diff",
        refused,
        refused,
        "--owed",
        owed("owed D10042\n"),
      ]);
      if (landed.code !== 0) {
        throw new Error(
          `landed: want exit 0, got ${landed.code}:\n${landed.out}`,
        );
      }
    } finally {
      Deno.removeSync(dir, { recursive: true });
    }
  },
});

Deno.test({
  name:
    "sweep diff: an owed trap passes only for a listed clause-1 witness's __trap__ with its sentence",
  ignore: !ENABLED,
  async fn() {
    const dir = Deno.makeTempDirSync();
    try {
      const UNREACHABLE = "wasm trap: wasm `unreachable` instruction executed";
      const SAYS = "`u` read before it is assigned";
      const rec = (owed: Rec) =>
        write(dir, `y${Math.random()}.jsonl`, {
          owed,
          still: { outcome: "runs" },
        });
      const base = write(dir, "base.jsonl", {
        owed: { outcome: "runs" },
        still: { outcome: "runs" },
      });
      const designed = rec({
        outcome: "trap",
        exit: 1,
        msg: UNREACHABLE,
        said: SAYS,
      });
      const owed = (lines: string) => {
        const p = `${dir}/owed.txt`;
        Deno.writeTextFileSync(p, lines);
        return p;
      };
      const ENTRY = "owed D10042 trap: read before it is assigned\n";
      const diff = (y: string, list: string) =>
        sweep(["diff", base, y, "--owed", owed(list)]);

      // The listed clause-1 witness stops at the `__trap__` that prints its sentence.
      const ok = await diff(designed, ENTRY);
      if (ok.code !== 0) {
        throw new Error(`want exit 0, got ${ok.code}:\n${ok.out}`);
      }
      want(ok.out, "runs -> not-runs  (blocking)", 0);
      want(ok.out, "owed refusals accepted", 1);

      // Negated controls, each of which must still block.
      const blocks = async (what: string, y: string, list: string) => {
        const r = await diff(y, list);
        if (r.code !== 1) {
          throw new Error(`${what}: want exit 1, got ${r.code}:\n${r.out}`);
        }
      };
      await blocks(
        "another sentence",
        rec({
          outcome: "trap",
          exit: 1,
          msg: UNREACHABLE,
          said: "index 9 out of range",
        }),
        ENTRY,
      );
      await blocks(
        "a bare unreachable",
        rec({ outcome: "trap", exit: 1, msg: UNREACHABLE }),
        ENTRY,
      );
      await blocks(
        "another wasm trap",
        rec({
          outcome: "trap",
          exit: 1,
          msg: "wasm trap: out of bounds memory access",
          said: SAYS,
        }),
        ENTRY,
      );
      await blocks("unlisted", designed, "");
      await blocks("listed as a check refusal", designed, "owed D10042\n");
      const stale = await diff(
        designed,
        ENTRY + "still D10042 trap: read before it is assigned\n",
      );
      if (
        stale.code !== 1 ||
        !stale.out.includes("still  (listed, but it did not move")
      ) {
        throw new Error(
          `stale: want exit 1 naming the entry, got ${stale.code}:\n${stale.out}`,
        );
      }
      // Once the fix is in the base, the entry is inert until the fold clears it.
      const landed = await sweep([
        "diff",
        designed,
        designed,
        "--owed",
        owed(ENTRY),
      ]);
      if (landed.code !== 0) {
        throw new Error(
          `landed: want exit 0, got ${landed.code}:\n${landed.out}`,
        );
      }
    } finally {
      Deno.removeSync(dir, { recursive: true });
    }
  },
});

Deno.test({
  name:
    "sweep diff: an owed as!-trap passes only where the oracle traps and the line holds an as!",
  ignore: !ENABLED,
  async fn() {
    const dir = Deno.makeTempDirSync();
    try {
      const UNREACHABLE = "wasm trap: wasm `unreachable` instruction executed";
      // The cell key is the program's path, whose line 2 holds the `as!`.
      const key = `${dir}/miss.vl`;
      Deno.writeTextFileSync(
        key,
        'const u: i32 | string = "s"\nprint(u as! i32)\n',
      );
      const base = write(dir, "base.jsonl", {
        [key]: { outcome: "runs" },
        still: { outcome: "runs" },
      });
      const rec = (r: Rec) =>
        write(dir, `y${Math.random()}.jsonl`, {
          [key]: r,
          still: { outcome: "runs" },
        });
      const bare = rec({ outcome: "trap", exit: 1, msg: UNREACHABLE });
      const file = (name: string, text: string) => {
        const p = `${dir}/${name}`;
        Deno.writeTextFileSync(p, text);
        return p;
      };
      const ENTRY = `${key} D10042 as!-trap: 2\n`;
      const traps = file("traps.txt", `${key}\n`);
      const diff = (y: string, list: string, oracle: string | null) =>
        sweep([
          "diff",
          base,
          y,
          "--owed",
          file("owed.txt", list),
          ...(oracle === null ? [] : ["--oracle-traps", oracle]),
        ]);

      // The listed `as!` miss traps bare, and the oracle traps on the same program.
      const ok = await diff(bare, ENTRY, traps);
      if (ok.code !== 0) {
        throw new Error(`want exit 0, got ${ok.code}:\n${ok.out}`);
      }
      want(ok.out, "runs -> not-runs  (blocking)", 0);
      want(ok.out, "owed refusals accepted", 1);

      // Negated controls, each of which must still block.
      const blocks = async (
        what: string,
        y: string,
        list: string,
        oracle: string | null,
      ) => {
        const r = await diff(y, list, oracle);
        if (r.code !== 1) {
          throw new Error(`${what}: want exit 1, got ${r.code}:\n${r.out}`);
        }
      };
      // The seeded kill: a bare trap the oracle does NOT trap still vetoes.
      await blocks(
        "the oracle does not trap",
        bare,
        ENTRY,
        file("none.txt", "other\n"),
      );
      await blocks("no oracle verdicts", bare, ENTRY, null);
      await blocks(
        "a line with no as!",
        bare,
        `${key} D10042 as!-trap: 1\n`,
        traps,
      );
      await blocks(
        "another wasm trap",
        rec({
          outcome: "trap",
          exit: 1,
          msg: "wasm trap: out of bounds memory access",
        }),
        ENTRY,
        traps,
      );
      await blocks("unlisted", bare, "", traps);
      await blocks(
        "a line that is no number",
        bare,
        `${key} D10042 as!-trap: x\n`,
        traps,
      );
    } finally {
      Deno.removeSync(dir, { recursive: true });
    }
  },
});

Deno.test({
  name:
    "sweep diff: an owed refused-wrong passes only where the base printed other than the oracle",
  ignore: !ENABLED,
  async fn() {
    const dir = Deno.makeTempDirSync();
    try {
      const key = "witness#D13201";
      const MSG = "emitProgram: a value delivered at `A` is held as a record";
      const file = (name: string, text: string) => {
        const p = `${dir}/${name}`;
        Deno.writeTextFileSync(p, text);
        return p;
      };
      // The oracle's stdout, and its hash as a recording writes one (sha256, 16 hex digits).
      const oracleFile = file("oracle-stdout.txt", "A\n");
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode("A\n"),
      );
      const oracleHash = [...new Uint8Array(digest)]
        .map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
      const oracleOut = file("oracle-out.txt", `${key}\t${oracleFile}\n`);
      const base = (stdout: string) =>
        write(dir, `b${Math.random()}.jsonl`, {
          [key]: { outcome: "runs", stdout },
          still: { outcome: "runs" },
        });
      const head = (r: Rec) =>
        write(dir, `h${Math.random()}.jsonl`, {
          [key]: r,
          still: { outcome: "runs" },
        });
      const refused = head({
        outcome: "emit_reject",
        exit: 1,
        stdout: "",
        msg: `${MSG} ...`,
      });
      const ENTRY =
        `${key} D13201 refused-wrong: emitProgram: a value delivered at\n`;
      const diff = (b: string, h: string, list: string, out: string | null) =>
        sweep([
          "diff",
          b,
          h,
          "--owed",
          file("owed.txt", list),
          ...(out === null ? [] : ["--oracle-out", out]),
        ]);

      // The base ran and printed `B`, which the oracle does not: the refusal closes it.
      const ok = await diff(
        base("bbbbbbbbbbbbbbbb"),
        refused,
        ENTRY,
        oracleOut,
      );
      if (ok.code !== 0) {
        throw new Error(`want exit 0, got ${ok.code}:\n${ok.out}`);
      }
      want(ok.out, "runs -> not-runs  (blocking)", 0);
      want(ok.out, "owed refusals accepted", 1);

      const blocks = async (
        what: string,
        b: string,
        h: string,
        list: string,
        out: string | null,
      ) => {
        const r = await diff(b, h, list, out);
        if (r.code !== 1) {
          throw new Error(`${what}: want exit 1, got ${r.code}:\n${r.out}`);
        }
      };
      // The seeded kill: a refusal of a program whose base printed the oracle's answer still vetoes.
      await blocks(
        "the base printed the oracle's answer",
        base(oracleHash),
        refused,
        ENTRY,
        oracleOut,
      );
      await blocks(
        "no oracle output",
        base("bbbbbbbbbbbbbbbb"),
        refused,
        ENTRY,
        null,
      );
      await blocks(
        "another refusal message",
        base("bbbbbbbbbbbbbbbb"),
        head({
          outcome: "emit_reject",
          exit: 1,
          stdout: "",
          msg: "emitProgram: something else",
        }),
        ENTRY,
        oracleOut,
      );
      await blocks(
        "a trap, not a refusal",
        base("bbbbbbbbbbbbbbbb"),
        head({ outcome: "trap", exit: 1, msg: `${MSG} ...` }),
        ENTRY,
        oracleOut,
      );
      await blocks(
        "a row whose status names no refusal",
        base("bbbbbbbbbbbbbbbb"),
        refused,
        `${key} D10042 refused-wrong: emitProgram: a value delivered at\n`,
        oracleOut,
      );
      await blocks(
        "unlisted",
        base("bbbbbbbbbbbbbbbb"),
        refused,
        "",
        oracleOut,
      );
    } finally {
      Deno.removeSync(dir, { recursive: true });
    }
  },
});

Deno.test({
  name:
    "sweep record writes one line per program of its shard, and merge refuses a gap",
  ignore: !ENABLED,
  async fn() {
    const dir = Deno.makeTempDirSync();
    try {
      const out = `${dir}/rec.jsonl`;
      const r = await sweep([
        "record",
        "--compiler",
        COMPILER,
        "--population",
        "distilled",
        "--shard",
        "1/1000",
        "--out",
        out,
      ]);
      if (r.code !== 0) {
        throw new Error(`record: want exit 0, got ${r.code}:\n${r.out}`);
      }
      const m = /recorded (\d+) of (\d+) distilled programs/.exec(r.out);
      if (!m) throw new Error(`want the record summary, got:\n${r.out}`);
      const lines = Deno.readTextFileSync(out).split("\n").filter((x) =>
        x !== ""
      );
      const wantN = Math.ceil(Number(m[2]) / 1000);
      if (lines.length !== Number(m[1]) || lines.length !== wantN) {
        throw new Error(
          `want ${wantN} lines, got ${lines.length} (summary ${m[1]})`,
        );
      }
      for (const l of lines) {
        const j = JSON.parse(l);
        for (
          const k of ["cell", "exit", "module", "msg", "outcome", "stdout"]
        ) {
          if (!(k in j)) throw new Error(`want field ${k} in ${l}`);
        }
      }
      const g = await sweep([
        "merge",
        "--out",
        `${dir}/m.jsonl`,
        "--population",
        "distilled",
        out,
      ]);
      if (g.code !== 1 || !g.out.includes("missing")) {
        throw new Error(
          `merge of one shard: want exit 1 naming what is missing, got ${g.code}:\n${g.out}`,
        );
      }
    } finally {
      Deno.removeSync(dir, { recursive: true });
    }
  },
});
