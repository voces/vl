// The seed's checker for the editor tests, and a document as the import edits read it. A test
// using either is skipped with `SEED_SKIP` when no seed is built.

import { sourceTextOf } from "../../../lsp/src/features.ts";
import type { SourceText } from "../../../lsp/src/typeFeatures.ts";
import type { WasmChecker } from "../../../lsp/src/wasmChecker.ts";
import { loadWasmChecker } from "../../../lsp/src/wasmCheckerNode.ts";
import { UFCS_PROBE_PROP } from "../../../lsp/src/typeFeatures.ts";
import { COMPILER, SEED_SKIP } from "./vl.ts";

const loaded = SEED_SKIP ? undefined : loadWasmChecker(COMPILER, () => {});

export const seedChecker = (): WasmChecker => {
  if (loaded === undefined) throw new Error("no compiler seed");
  return loaded;
};

export const file = (text: string): SourceText => sourceTextOf(text, seedChecker());

/** Whether the new core answers the editor in this run (`$VL_CORE`, else the seed's own choice). */
export const NEW_CORE = loaded?.asksCore() ?? false;
if (process.env.VL_CORE === "new" && loaded && !NEW_CORE) throw new Error(`VL_CORE=new, and ${COMPILER} holds no new core`);

/** What the core of this run has to answer, where the two rightly differ. */
export const byCore = <T>(today: T, now: T): T => NEW_CORE ? now : today;

/** `why`, for the `todo` of a test that the new core doesn't pass yet: it runs and is reported, and fails nothing. */
export const newCoreLacks = (why: string): string | false => NEW_CORE && why;

/**
 * `checker` for a test that asks `scopeAt`, `memberCompletionsAt` or `ufcsCandidatesAt` at a place without a
 * name being typed: a line, or a receiver without its dot. The new core reads what a name there can be, so its
 * text gets one, as `completionsAt` gives it one.
 */
export const probing = (checker: WasmChecker): WasmChecker => {
  if (!checker.asksCore()) return checker;
  const { scopeAt, memberCompletionsAt, ufcsCandidatesAt } = checker;
  // The text with `.name` behind the word at the place, and the place of that name.
  const after = <T>(ask: (...at: Parameters<typeof scopeAt>) => Promise<T>) =>
  (...[text, key, read, line, character]: Parameters<typeof scopeAt>): Promise<T> => {
    const lines = text.split("\n");
    const end = character + (/^\w*/.exec(lines[line].slice(character))![0].length);
    lines[line] = `${lines[line].slice(0, end)}.${UFCS_PROBE_PROP}${lines[line].slice(end)}`;
    return ask(lines.join("\n"), key, read, line, end + 1);
  };
  return {
    ...checker,
    memberCompletionsAt: after(memberCompletionsAt),
    ufcsCandidatesAt: after(ufcsCandidatesAt),
    // The name stands on a line of its own above.
    scopeAt: (text, key, read, line) => {
      const lines = text.split("\n");
      lines.splice(line, 0, UFCS_PROBE_PROP);
      return scopeAt(lines.join("\n"), key, read, line, 0);
    },
  };
};
