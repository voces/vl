// The checker's module-level mutable state that the per-compile reset surface does not reach: every
// `let`, and every `const` array or map, in `compiler/check_*.vl` that no function on the surface
// assigns, empties or sets through its `<name>Set` setter. The surface is `initChecker` and every `*Reset`/`reset*`/`checkerReset*`
// function reached from it, or from `compileSrc`/`checkSrc`/`checkSrcSym`, through reset-named
// calls only. Read by `tests/vl_checker_state_ratchet_test.ts`; `--write-baseline` rewrites
// `scripts/checker-state-baseline.txt` (one `file name` line each, sorted).

const ROOT = new URL("../../", import.meta.url).pathname.replace(/\/$/, "");
export const BASELINE = `${ROOT}/scripts/checker-state-baseline.txt`;
export const OPTOUT = `${ROOT}/scripts/checker-state-optout.txt`;
export const KEYED_BASELINE = `${ROOT}/scripts/keyed-state-baseline.txt`;

type Fn = { file: string; body: string };

const fnsOf = (): Map<string, Fn[]> => {
  const fns = new Map<string, Fn[]>();
  for (const e of Deno.readDirSync(`${ROOT}/compiler`)) {
    if (!e.name.endsWith(".vl")) continue;
    const s = Deno.readTextFileSync(`${ROOT}/compiler/${e.name}`);
    // A block body, and a one-line one (`function xReset() { return x = Map() }`).
    const re =
      /^(?:export )?function (\w+)\s*\([^)]*\)[^{\n]*\{\n([\s\S]*?)^\}/gm;
    const one = /^(?:export )?function (\w+)\s*\([^)]*\)[^{\n]*\{(.*)\}\s*$/gm;
    for (const m of [...s.matchAll(re), ...s.matchAll(one)]) {
      const list = fns.get(m[1]) ?? [];
      list.push({ file: e.name, body: m[2] });
      fns.set(m[1], list);
    }
  }
  return fns;
};

const isReset = (n: string) =>
  /Reset$|^reset|Reset[A-Z]|^initChecker$|^checkerReset/.test(n);
const callsIn = (body: string) =>
  [...body.matchAll(/\b([A-Za-z_]\w*)\s*\(/g)].map((m) => m[1]);

/** The reset surface: the functions whose own bodies may reset checker state. */
export const surface = (fns: Map<string, Fn[]>): Set<string> => {
  const seen = new Set<string>();
  // The emitter's own per-compile reset runs from `emitProgram`, not from a reset-named call.
  const work = ["initChecker", "emitProgramReset"];
  for (const e of ["compileSrc", "checkSrc", "checkSrcSym"]) {
    for (const f of fns.get(e) ?? []) {
      for (const c of callsIn(f.body)) if (isReset(c)) work.push(c);
    }
  }
  while (work.length > 0) {
    const n = work.pop()!;
    if (seen.has(n) || !fns.has(n)) continue;
    seen.add(n);
    for (const f of fns.get(n)!) {
      for (const c of callsIn(f.body)) {
        if (isReset(c) && !seen.has(c)) work.push(c);
      }
    }
  }
  return seen;
};

/** Each `file name` of a checker global no surface function assigns or empties, sorted. */
export const unreset = (): string[] => {
  const fns = fnsOf();
  const surf = surface(fns);
  const bodies: Fn[] = [];
  for (const n of surf) bodies.push(...fns.get(n)!);
  const out: string[] = [];
  for (
    const e of [...Deno.readDirSync(`${ROOT}/compiler`)].sort((a, b) =>
      a.name < b.name ? -1 : 1
    )
  ) {
    if (!/^check_.*\.vl$/.test(e.name)) continue;
    const s = Deno.readTextFileSync(`${ROOT}/compiler/${e.name}`);
    const globals: [string, boolean][] = [];
    for (const m of s.matchAll(/^(export )?let (\w+)\b/gm)) {
      globals.push([m[2], !!m[1]]);
    }
    const cre =
      /^(export )?const (\w+)\s*(?::\s*(?:\{\[|[\w<>]*\[\]|Map<)[^=]*)?=\s*(?:Map\(\)|\[\])/gm;
    for (const m of s.matchAll(cre)) globals.push([m[2], !!m[1]]);
    for (const [name, exported] of globals) {
      const write = new RegExp(
        `(?<![\\w.])(${name}(\\s*=(?!=)|\\.length\\s*=|\\.clear\\(\\))|${name}Set\\()`,
      );
      const reset = bodies.some((b) =>
        (exported || b.file === e.name) && write.test(b.body)
      );
      if (!reset) out.push(`${e.name} ${name}`);
    }
  }
  return out.sort();
};

/**
 * Each `file name` of a compiler global keyed by node or type index (`Map<i32, …>`, `{[i32]: …}`),
 * in any `compiler/*.vl`, that is written and that no surface function clears: such a table read
 * on a shared instance answers for another program's nodes (D18242). A reassignment off the
 * surface, at a pass start or behind a check such as an arena-length test, counts as no reset.
 */
export const keyedUnreset = (): string[] => {
  const fns = fnsOf();
  const surf = surface(fns);
  const bodies: Fn[] = [];
  for (const n of surf) bodies.push(...fns.get(n)!);
  const all: Fn[] = [...fns.values()].flat();
  const out: string[] = [];
  const decl = /^(export )?(?:let|const) (\w+)\s*:\s*(?:Map<i32,|\{\[i32\]:)/gm;
  for (
    const e of [...Deno.readDirSync(`${ROOT}/compiler`)].sort((a, b) =>
      a.name < b.name ? -1 : 1
    )
  ) {
    if (!e.name.endsWith(".vl")) continue;
    const s = Deno.readTextFileSync(`${ROOT}/compiler/${e.name}`);
    for (const m of s.matchAll(decl)) {
      const [name, exported] = [m[2], !!m[1]];
      const mine = (b: Fn) => exported || b.file === e.name;
      const clear = new RegExp(
        `(?<![\\w.])(${name}(\\s*=(?!=)|\\.clear\\(\\))|${name}Set\\()`,
      );
      const write = new RegExp(
        `(?<![\\w.])${name}(\\[[^\\]]*\\]\\s*=(?!=)|\\.set\\(|\\.delete\\()`,
      );
      if (
        !all.some((b) => mine(b) && (write.test(b.body) || clear.test(b.body)))
      ) {
        continue;
      }
      if (!bodies.some((b) => mine(b) && clear.test(b.body))) {
        out.push(`${e.name} ${name}`);
      }
    }
  }
  return out.sort();
};

const REASONS = [
  /^content-keyed cache$/,
  /^rebuilt by (\w+) at pass start$/,
  /^constant after init$/,
];

/** The opt-out file's entries, `file name` to reason; throws on a line with no allowed reason. */
export const optOuts = (): Map<string, string> => {
  const out = new Map<string, string>();
  let text = "";
  try {
    text = Deno.readTextFileSync(OPTOUT);
  } catch {
    return out;
  }
  const fns = fnsOf();
  for (const line of text.split("\n")) {
    if (line.trim() === "" || line.startsWith("#")) continue;
    const m = line.match(/^(\S+) (\S+)\s{2,}(.+)$/);
    if (!m) {
      throw new Error(`opt-out line is not \`file name  reason\`: ${line}`);
    }
    const why = REASONS.map((r) => m[3].match(r)).find((x) => x);
    if (!why) {
      throw new Error(
        `opt-out reason is not one of the allowed three: ${line}`,
      );
    }
    if (why[1] !== undefined && !fns.has(why[1])) {
      throw new Error(`no function ${why[1]}: ${line}`);
    }
    out.set(`${m[1]} ${m[2]}`, m[3]);
  }
  return out;
};

/** The opt-outs a keyed global may use: a content-keyed cache is still keyed by another program. */
export const keyedOptOuts = (): Map<string, string> =>
  new Map([...optOuts()].filter(([, why]) => why !== "content-keyed cache"));

if (import.meta.main && Deno.args.includes("--write-baseline")) {
  const opt = optOuts();
  const rows = unreset().filter((r) => !opt.has(r));
  Deno.writeTextFileSync(BASELINE, rows.join("\n") + "\n");
  console.log(
    `checker-state: wrote ${rows.length} unreset globals to ${BASELINE}`,
  );
  const kopt = keyedOptOuts();
  const keyed = keyedUnreset().filter((r) => !kopt.has(r));
  Deno.writeTextFileSync(KEYED_BASELINE, keyed.join("\n") + "\n");
  console.log(
    `checker-state: wrote ${keyed.length} keyed globals no reset clears to ${KEYED_BASELINE}`,
  );
}
