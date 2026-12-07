// The JS hosts' half of a trapped program's report: the seed renders it (`trapReportBuild`,
// compiler/trap_report.vl), as `vl run` does natively, and this file only hands it the facts —
// the module's bytes, the engine's name and message, and each wasm frame's module offset read
// off the engine's stack. No report wording lives here, so a playground trap reads as `vl run`'s.

import { type SeedExports, stageBytes } from "./optHost.ts";

export type { SeedExports };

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

/**
 * The report of a trap that `engine` raised with `message` while running `bytes`, its frames read
 * from the `stack`; `undefined` when the seed predates the renderer. `codeOffsetDelta` is how far
 * the engine ran the code from where `bytes` holds it (the JS loader's start deferral).
 */
export const trapReport = (
  exp: SeedExports,
  bytes: Uint8Array,
  engine: string,
  message: string,
  stack: string | undefined,
  codeOffsetDelta = 0,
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
  if (!((exp.ioMem ?? exp.memory) instanceof WebAssembly.Memory)) return undefined;
  at("trapReset")();
  stageBytes(exp, bytes, at("srcInReset"), at("srcInLoad"));
  at("trapRowsSet")(at("srcRowsLoad")() === 1 ? 1 : 0);
  for (const [field, text] of [[2, engine], [3, message]] as const) {
    for (const ch of text) at("trapInPush")(ch.codePointAt(0)!);
    at("trapInCommit")(field);
  }
  for (const off of wasmFrameOffsets(stack)) at("trapFrameAdd")(off - codeOffsetDelta);
  at("trapReportBuild")();
  const n = at("trapReportLen")();
  const out = new Uint8Array(n);
  for (let j = 0; j < n; j++) out[j] = at("trapReportAt")(j);
  return new TextDecoder().decode(out);
};
