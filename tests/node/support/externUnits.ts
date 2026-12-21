// The separately built extern units, read from `tests/fixtures/extern-units/<set>/`: one
// `<name>.vl` per unit, built in name order, and `logs.txt`, the comma-joined lines the linked
// program prints. `tests/vl/extern_link.test.vl` merges the same files with wasm-merge and runs
// them natively; `tests/node/extern.ts` links them in a JS embedder. One source for both.

import { readdirSync, readFileSync } from "node:fs";

export type Unit = { name: string; src: string };

const DIR = new URL("../../fixtures/extern-units/", import.meta.url);

const units = (set: string): Unit[] =>
  readdirSync(new URL(`${set}/`, DIR))
    .filter((f) => f.endsWith(".vl"))
    .sort()
    .map((f) => ({ name: f.slice(0, -3), src: readFileSync(new URL(`${set}/${f}`, DIR), "utf8") }));

const logs = (set: string): string => readFileSync(new URL(`${set}/logs.txt`, DIR), "utf8").trim();

// Unit A exports two functions, so `f` sits in a rec group with another functype.
export const WITNESS: Unit[] = units("witness");
export const WITNESS_LOGS: string = logs("witness");
// A four-unit chain over every extern scalar, a struct, a closure and a re-export.
export const CHAIN: Unit[] = units("chain");
export const CHAIN_LOGS: string = logs("chain");
// An extern taken as a VALUE in every delivery position.
export const VALUES: Unit[] = units("values");
export const VALUES_LOGS: string = logs("values");
