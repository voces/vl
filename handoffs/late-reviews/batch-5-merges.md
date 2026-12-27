# Batch 5 (`claude/batch-1225g`): second review of the hand resolutions

Reviewer on Fable 5.2. Programs: `tools/late-reviews/batch-5/`, and those of 14033 and batch-4.

**Verdict: OK for both. One thing to carry: #14033 has a later commit (12641c48) that this batch doesn't hold.**

## ccad33f4, #14033 meeting #14029's warnings (nulls.vl, values.vl, exprs.vl)

Built the merge. Through `vl check`:

- The 45 programs of #14033's review that must be refused are all refused, and none gets a null warning.
- The valid ones (`v1`, `v3`, `y1`) get no null warning except y1's true one (`n: null` tested against null).
- `w1.vl`, seven functions that test a field or a shared variable a second time: after a call, after a write to
  the same field through another name, inside a loop that writes it later, after a callee wrote the shared
  variable, after a call in one arm of an `if`, in a `while` that calls. One warning comes, for the one test that
  really is always true (after a write to another field of the same record). The program prints `7 3 1 8 5 6 9`
  on the merge and on today's compiler, so each unwarned test did decide something.
- Read: `findsNull` takes its fact through `factOf(w, p.b, p.path)`, which asks `stands`, so a warning's
  "narrowed" can't come from a fact that a call or write ended; `again` carries `wrote` in both callers.

## 27ac65cf and 2f9357c0, #14030 meeting #14022 (program.vl, core_build.vl, module.vl)

- `tests/node/lsp_core.ts` on the merge: 8 of 8.
- The editor's diagnostics (`zz_diag.ts`) for files with exports that nothing calls, a generic export, a wrong name,
  wrong operands and null tests that do nothing: the export faults that only a host needs are left out, the rest
  reads as `vl check` says it, with the warnings.
- `tellExport` now drops "exported" where it dropped "host": right, exports.vl raises "exported" and "host" is the
  start order's and the machine's word.
- Not the merge's, and the same at #14030's own head: for `const b: u8 = 300` the editor says "not built yet: a
  variable whose type its value alone does not say" where `vl check` says that `u8` is a storage type, and says
  nothing of it when the file has a wrong name too.
