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

/**
 * `checker` for a test that asks `scopeAt`, `memberCompletionsAt` or `ufcsCandidatesAt` at a place without a
 * name being typed: a line, or a receiver without its dot. The compiler reads what a name there can be, so its
 * text gets one, as `completionsAt` gives it one.
 */
export const probing = (checker: WasmChecker): WasmChecker => {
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
