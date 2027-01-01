// Stage a program's `std:` imports into a seed instance, the way the checker host does: the entry
// source first, then every key the seed reports pending, read from the checkout's `std/`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { STD } from "./vl.ts";

type Seed = Record<string, (...a: number[]) => number>;

/** `s` to the export `f`, one code point a call. */
export const push = (f: (c: number) => number, s: string): void => {
  for (const ch of s) f(ch.codePointAt(0)!);
};

const readKey = (e: Seed, i: number): string => {
  const n = e.modPendingLen(i);
  let k = "";
  for (let j = 0; j < n; j++) k += String.fromCharCode(e.modPendingAt(i, j));
  return k;
};

/** Reset `e` and stage `entry` under `entryKey`, answering every key the seed reports pending
 * with `resolve` (undefined: the module is unavailable). Ready for `compileSrc` or `checkSrc`. */
export const stageGraph = (
  e: Seed,
  entryKey: string,
  entry: string,
  resolve: (key: string) => string | undefined,
): void => {
  e.modReset();
  e.srcReset();
  push(e.srcPush, entry);
  const commit = (key: string, text: string | undefined): void => {
    push(e.modKeyPush, key);
    if (text === undefined) {
      e.modCommit(0);
      return;
    }
    push(e.modSrcPush, text);
    e.modCommit(1);
  };
  commit(entryKey, entry);
  for (;;) {
    const n = e.modPendingCount();
    if (n === 0) return;
    const keys: string[] = [];
    for (let i = 0; i < n; i++) keys.push(readKey(e, i));
    for (const key of keys) commit(key, resolve(key));
  }
};

/** `std:<name>` read from the checkout's `std/`, else undefined. */
export const readStd = (key: string): string | undefined => {
  const m = /^std:(.+)$/.exec(key);
  try {
    return m ? readFileSync(join(STD, `${m[1]}.vl`), "utf8") : undefined;
  } catch {
    return undefined;
  }
};

/** Reset `e` and stage `src` with every `std:` module it reaches, ready for `compileSrc`. */
export const stageWithStd = (e: Seed, src: string): void => {
  e.modReset();
  e.srcReset();
  push(e.srcPush, src);
  if (e.srcNeedsModules() === 0) return;
  stageGraph(e, "<entry>", src, readStd);
};
