# #14210 editor hints inside inner functions, constants per place, names in function types, at 297b0554
Opus 5.6, 2026-12-26. **OK to merge.** Read whole, built with batch 39 and four other PRs.
- 14210/gen.py with keys3.ts: 952 edits inside inner functions, what the editor says after the edit against a full check: hints, declarations, methods, hovers at every name, references. Hints agree after 894; on batch 39 they differ after nearly every one. lsp_core.ts: 18 of 18.
- Left, also on master: `const add = [(p: i32) => p + by]` shows `function[]` and no hint after the edit; `const e = []` with `e.push(x)` in an inner function loses its hint `i32[]`.
