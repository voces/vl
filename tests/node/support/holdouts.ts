// The I8 holdouts for `node --test` (`tests/support/holdoutRules.ts`), read with `node:fs`: the
// twin of `tests/support/holdouts.ts`. Keys are checkout-relative paths, or
// `tests/node/<file>.ts#<case>` for a program a test writes inline.
import { readdirSync, readFileSync } from "node:fs";
import { HOLDOUTS_DIR, holdoutFile, holdoutMap, holdoutTestOver } from "../../support/holdoutRules.ts";

export { HOLDOUTS_DIR, holdoutFile };

const DIR = new URL(`../../../${HOLDOUTS_DIR}/`, import.meta.url);

/** Every row of the directory, one per `.tsv` file, as `[file name, line]`, sorted by file. */
export const holdoutRows = (): [string, string][] => {
  const out: [string, string][] = [];
  let names: string[] = [];
  try {
    names = readdirSync(DIR, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".tsv")).map((e) => e.name);
  } catch {
    return out;
  }
  for (const nm of names.sort()) {
    for (const line of readFileSync(new URL(nm, DIR), "utf8").split("\n")) if (line !== "") out.push([nm, line]);
  }
  return out;
};

/** A test body graded as holdout `key` when that key is listed (`holdoutTestOver`). */
export const holdoutTest = holdoutTestOver(holdoutMap(holdoutRows()));
