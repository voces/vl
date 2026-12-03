// The I8 holdouts' rules, shared by both test runners' readers (`tests/support/holdouts.ts` for
// Deno, `tests/node/support/holdouts.ts` for Node): where a row lives, what a holdout's build must
// say, and a test body graded as a holdout. Pure: the readers supply the rows.

export const HOLDOUTS_DIR = "scripts/ir-i8-census/holdouts";
export const HOLDOUT_REFUSAL = "cannot yet lower";

/** The file a holdout row for `prog` lives in, checkout-relative. */
export const holdoutFile = (prog: string): string =>
  `${HOLDOUTS_DIR}/${prog.replace(/[^A-Za-z0-9._-]/g, "_")}.tsv`;

/** Each holdout's program mapped to its class, from `[file name, line]` rows. */
export const holdoutMap = (rows: [string, string][]): ReadonlyMap<string, string> => {
  const out = new Map<string, string>();
  for (const [, line] of rows) {
    const f = line.split("\t");
    out.set(f[0], f[2] ?? "");
  }
  return out;
};

/** "" when holdout `prog`'s build was refused with `cannot yet lower`, else why it fails. */
export const holdoutVerdict = (
  prog: string,
  refused: boolean,
  err: string,
): string => {
  if (!refused) {
    return `holdout ${prog} is no longer refused: delete its file, ${
      holdoutFile(prog)
    }`;
  }
  if (!err.includes(HOLDOUT_REFUSAL)) {
    return `holdout ${prog} fails without \`${HOLDOUT_REFUSAL}\`: ${err}`;
  }
  return "";
};

/** `holdoutTest` over `holdouts`: `fn` as a test body graded as holdout `key` when that key is
 * listed, passing only while it fails with `cannot yet lower`; an unlisted key runs `fn`. */
export const holdoutTestOver =
  (holdouts: ReadonlyMap<string, string>) =>
  (key: string, fn: () => void | Promise<void>): () => Promise<void> =>
  async () => {
    if (!holdouts.has(key)) return await fn();
    let err = "";
    try {
      await fn();
    } catch (e) {
      err = e instanceof Error ? e.message : String(e);
    }
    const why = holdoutVerdict(key, err !== "", err);
    if (why !== "") throw new Error(why);
  };
