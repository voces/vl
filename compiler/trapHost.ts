// The JS hosts' half of a trapped program's report: the seed renders it (`trapReportBuild`,
// compiler/trap_report.vl), as `vl run` does natively, and this file only hands it the facts —
// the module's bytes, the engine's name and message, and each wasm frame's module offset read
// off the engine's stack. No report wording lives here, so a playground trap reads as `vl run`'s.

/** The seed's raw exports: its functions plus the staging memory (`ioMem`, else `memory`). */
export type SeedExports = Record<string, unknown>;

type Fn = (...args: number[]) => number;

const fn = (exp: SeedExports, name: string): Fn | undefined => {
  const f = exp[name];
  return typeof f === "function" ? (f as Fn) : undefined;
};

/** Every wasm frame's module byte offset in a V8 stack, innermost first. */
export const wasmFrameOffsets = (stack: string | undefined): number[] => {
  const out: number[] = [];
  for (const line of (stack ?? "").split("\n")) {
    const m = /wasm-function\[\d+\]:0x([0-9a-fA-F]+)/.exec(line);
    if (m) out.push(parseInt(m[1], 16));
  }
  return out;
};

// Stages `bytes` as the seed's `srcIn`, through linear memory in chunks.
const stageModule = (exp: SeedExports, bytes: Uint8Array, load: Fn, reset: Fn): boolean => {
  const mem = exp.ioMem ?? exp.memory;
  if (!(mem instanceof WebAssembly.Memory)) return false;
  reset();
  const cap = Math.max(mem.buffer.byteLength, 1);
  for (let off = 0; off < bytes.length; off += cap) {
    const chunk = bytes.subarray(off, Math.min(off + cap, bytes.length));
    new Uint8Array(mem.buffer).set(chunk, 0);
    load(chunk.length);
  }
  return true;
};

/**
 * The report of a trap that `engine` raised with `message` while running `bytes`, its frames read
 * from the `stack`; `undefined` when the seed predates the renderer.
 */
export const trapReport = (
  exp: SeedExports,
  bytes: Uint8Array,
  engine: string,
  message: string,
  stack: string | undefined,
): string | undefined => {
  const names = [
    "trapReset",
    "trapInPush",
    "trapInCommit",
    "trapFrameAdd",
    "trapRowsSet",
    "trapReportBuild",
    "trapReportLen",
    "trapReportAt",
    "srcInReset",
    "srcInLoad",
    "srcRowsLoad",
  ];
  const f = Object.fromEntries(names.map((n) => [n, fn(exp, n)]));
  if (names.some((n) => f[n] === undefined)) return undefined;
  const at = (n: string): Fn => f[n]!;
  at("trapReset")();
  const staged = stageModule(exp, bytes, at("srcInLoad"), at("srcInReset"));
  at("trapRowsSet")(staged && at("srcRowsLoad")() === 1 ? 1 : 0);
  for (const [field, text] of [[2, engine], [3, message.replace(/\s+/g, " ")]] as const) {
    for (const ch of text) at("trapInPush")(ch.codePointAt(0)!);
    at("trapInCommit")(field);
  }
  for (const off of wasmFrameOffsets(stack)) at("trapFrameAdd")(off);
  at("trapReportBuild")();
  const n = at("trapReportLen")();
  const out = new Uint8Array(n);
  for (let j = 0; j < n; j++) out[j] = at("trapReportAt")(j);
  return new TextDecoder().decode(out);
};
