// Stage a program's `std:` imports into a seed instance, the way the checker host does: the entry
// source first, then every key the seed reports pending, read from the checkout's `std/`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { STD } from "./vl.ts";

type Seed = Record<string, (...a: number[]) => number>;

const push = (f: (c: number) => number, s: string): void => {
  for (const ch of s) f(ch.codePointAt(0)!);
};

const readKey = (e: Seed, i: number): string => {
  const n = e.modPendingLen(i);
  let k = "";
  for (let j = 0; j < n; j++) k += String.fromCharCode(e.modPendingAt(i, j));
  return k;
};

/** Reset `e` and stage `src` with every `std:` module it reaches, ready for `compileSrc`. */
export const stageWithStd = (e: Seed, src: string): void => {
  e.modReset();
  e.srcReset();
  push(e.srcPush, src);
  if (e.srcNeedsModules() === 0) return;
  const commit = (key: string, text: string | undefined): void => {
    push(e.modKeyPush, key);
    if (text === undefined) {
      e.modCommit(0);
      return;
    }
    push(e.modSrcPush, text);
    e.modCommit(1);
  };
  commit("<entry>", src);
  for (;;) {
    const n = e.modPendingCount();
    if (n === 0) return;
    const keys: string[] = [];
    for (let i = 0; i < n; i++) keys.push(readKey(e, i));
    for (const key of keys) {
      const m = /^std:(.+)$/.exec(key);
      let text: string | undefined;
      try {
        text = m ? readFileSync(join(STD, `${m[1]}.vl`), "utf8") : undefined;
      } catch {
        text = undefined;
      }
      commit(key, text);
    }
  }
};
