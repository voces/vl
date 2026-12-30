// The TS hosts' half of the invalid-module report (the native host calls the seed's
// `invalidReportOut`, compiler/invalid_report.vl): a module the engine refuses is the
// compiler's bug, located in the source by the guest's spans.

import type { Exports } from "./wasmChecker.ts";

/** The engine's refusal of `bytes` as V8 words it, or "" when the module compiles. */
export const engineRefusal = (bytes: Uint8Array): string => {
  try {
    new WebAssembly.Module(bytes as Uint8Array<ArrayBuffer>);
    return "";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
};

/** The byte offset an engine message names: V8's `@+N`, else wasmtime's `at offset N`. */
const failOffset = (msg: string): number => {
  const v8 = /@\+(\d+)\s*$/.exec(msg);
  if (v8) return Number(v8[1]);
  const wt = [...msg.matchAll(/at offset (0x[0-9a-fA-F]+|\d+)/g)].pop();
  return wt ? Number(wt[1]) : -1;
};

/** The validator's own sentence: V8's text after `failed: `, without the trailing offset. */
const sentenceOf = (msg: string): string => {
  const k = msg.indexOf("failed: ");
  return (k >= 0 ? msg.slice(k + 8) : msg).replace(/\s*@\+\d+\s*$/, "");
};

const guestStr = (len: number, at: (j: number) => number): string =>
  String.fromCodePoint(...Array.from({ length: Math.max(0, len) }, (_, j) => at(j)));

/** Where the failure lies: the owning body's file and line (when it has one), and the headline
 * the native host prints, `<file>:<line>:<col>: the emitted module failed to validate inside
 * `f`: <sentence>`. For an offset in no body, the clause is omitted. */
export type Located = { headline: string; file?: string; line?: number; col?: number };

export const invalidHeadline = (exp: Exports, msg: string, entryKey: string): Located => {
  const sentence = sentenceOf(msg);
  const plain = { headline: `the emitted module failed to validate: ${sentence}` };
  const { emitFnSpanAt: at, emitFnSpanNameLen: nlen, emitFnSpanNameAt: nat } = exp;
  const off = failOffset(msg);
  if (off < 0) return plain;
  const i = at(off);
  if (i < 0) return plain;
  const name = guestStr(nlen(i), (j) => nat(i, j));
  const kind = exp.emitFnSpanKindOf(i);
  // The seed's `emitFnSpanWhere` ladder (compiler/driver.vl), kind by kind.
  const what = kind === 1
    ? " inside the module's top-level code"
    : kind === 2
    ? ` inside the export wrapper for \`${name}\``
    : kind === 3
    ? ` inside the shared runtime helper \`${name}\``
    : kind === 4
    ? ` inside the top-level code of ${entryKey}`
    : ` inside \`${name}\``;
  const line = exp.emitFnSpanLine(i);
  if (line <= 0) return { headline: `the emitted module failed to validate${what}: ${sentence}` };
  const col = exp.emitFnSpanCol(i);
  const m = exp.emitFnSpanModule(i);
  const file = m >= 0 && m < exp.modKeyCount()
    ? guestStr(exp.modKeyAtLen(m), (j) => exp.modKeyAtCharAt(m, j))
    : entryKey;
  return {
    headline: `${file}:${line}:${col + 1}: the emitted module failed to validate${what}: ${sentence}`,
    file,
    line,
    col,
  };
};
