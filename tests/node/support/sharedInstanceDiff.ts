// The shared-instance differential: a program compiled on a FRESH instance must compile the same
// (rc, every diagnostic, module bytes) right after another program on one reused instance, as the
// LSP, the playground and the case suite reuse one. A leak shows only after the right predecessor,
// so each program runs after predecessors chosen to COLLIDE with it (most declared type and field
// names in common) and one seeded random one. Used by `tests/node/shared_instance_diff.ts`
// (a sample, in the gate) and `scripts/shared-instance-diff.ts` (the whole corpus, on the sweep).

import { readdirSync, readFileSync } from "node:fs";

type Exports = Record<string, (...args: number[]) => number>;

export type Prog = { path: string; src: string; names: Set<string> };

const pushString = (push: (cp: number) => number, text: string) => {
  for (const ch of text) push(ch.codePointAt(0)!);
};

/** The declared names a leak keys on: type names and the field names their bodies declare. */
export const declaredNames = (src: string): Set<string> => {
  const out = new Set<string>();
  for (
    const m of src.matchAll(/\btype\s+(\w+)\s*(?:<[^>]*>)?\s*=\s*([^\n]*)/g)
  ) {
    out.add(`T:${m[1]}`);
    for (const f of m[2].matchAll(/(\w+)\s*\??:/g)) out.add(`F:${f[1]}`);
  }
  return out;
};

/** Every single-file case under `casesDir` that imports nothing, sorted by path. */
export const corpus = (casesDir: string): Prog[] => {
  const files: string[] = [];
  const walk = (d: string) => {
    for (
      const e of [...readdirSync(d, { withFileTypes: true })].sort((a, b) =>
        a.name < b.name ? -1 : 1
      )
    ) {
      const p = `${d}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (p.endsWith(".vl")) files.push(p);
    }
  };
  walk(casesDir);
  const out: Prog[] = [];
  for (const path of files) {
    const src = readFileSync(path, "utf8");
    if (/^\s*import\b/m.test(src) || /\/\/ file:/.test(src)) continue;
    out.push({ path, src, names: declaredNames(src) });
  }
  return out;
};

/** The `k - 1` programs sharing the most declared names with `progs[i]`, then one seeded random. */
export const predecessors = (
  progs: Prog[],
  i: number,
  k: number,
  seed: number,
): number[] => {
  const me = progs[i].names;
  const scored: [number, number][] = [];
  if (me.size > 0) {
    for (let j = 0; j < progs.length; j++) {
      if (j === i) continue;
      let n = 0;
      for (const x of progs[j].names) if (me.has(x)) n++;
      if (n > 0) scored.push([n, j]);
    }
  }
  scored.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const out = scored.slice(0, k - 1).map(([, j]) => j);
  let r = (Math.imul(seed ^ (i + 1), 2654435761) >>> 0) % progs.length;
  while (r === i || out.includes(r)) r = (r + 1) % progs.length;
  out.push(r);
  return out;
};

/** What one compile answers: its rc, every diagnostic in order, and the module bytes' hash. */
export const compileSig = (exp: Exports, src: string): string => {
  exp.modReset();
  exp.srcReset();
  pushString(exp.srcPush, src);
  let rc: number;
  try {
    rc = exp.compileSrc();
  } catch (e) {
    return `trap ${String(e).split("\n")[0]}`;
  }
  const parts: string[] = [`rc=${rc}`];
  const n = exp.diagCount();
  for (let i = 0; i < n; i++) {
    const b = new Uint8Array(exp.diagMsgLen(i));
    for (let j = 0; j < b.length; j++) b[j] = exp.diagMsgAt(i, j);
    parts.push(
      `${exp.diagLine(i)}:${exp.diagCol(i)} ${new TextDecoder().decode(b)}`,
    );
  }
  if (rc === 0) {
    const len = exp.rbyteLen();
    let h = 2166136261;
    for (let i = 0; i < len; i++) h = Math.imul(h ^ exp.rbyteAt(i), 16777619);
    parts.push(`bytes ${len} ${h >>> 0}`);
  }
  return parts.join("\n");
};

/** The disagreements of `progs[i]` after each predecessor in `preds`, one line each. */
export const diffAfter = (
  module: WebAssembly.Module,
  progs: Prog[],
  i: number,
  preds: number[],
): string[] => {
  const fresh = () =>
    new WebAssembly.Instance(module, {}).exports as unknown as Exports;
  const want = compileSig(fresh(), progs[i].src);
  const out: string[] = [];
  for (const j of preds) {
    const shared = fresh();
    compileSig(shared, progs[j].src);
    const got = compileSig(shared, progs[i].src);
    if (got !== want) {
      out.push(
        `${progs[i].path} after ${progs[j].path}\n  want (fresh): ${
          want.replaceAll("\n", " | ").slice(0, 240)
        }\n  got (shared): ${got.replaceAll("\n", " | ").slice(0, 240)}`,
      );
    }
  }
  return out;
};
