# PR 14168 (CORE-4): typed field writes, a list of one's own, map walks

Read at 085f8016 (compiler) by the second reviewer, Fable 5.2, 2026-12-26 15:41Z. The head 8d8df1fb7 adds three
lines to scripts/both-cores/right.txt and has the same compiler. Base: master 0e234227 (build r67).

**Verdict: OK to merge.** No wrong answer, no accepted mistake, no invalid module, no internal error.

**Correction, 16:08Z: this OK missed a wrong answer.** The architecture review found it after the merge:
under `if p.next != null && p.next.next != null`, the write `q.next = t` (with `q` another name of `p`) keeps the fact
about `p.next.next`, and the read traps (tools/core4/map-method-reach/n1.vl; confirmed on my build of 085f8016).
None of the 90 mistakes below had the written field's name twice on the tested path. The repair is #14172.

## What was tried

Programs are in tools/late-reviews/14168/ (throwaway shell and one Python judge; nothing there
needs a feature vl lacks, they were only quicker to write).

- **Mistakes that must stay refused: 90, all refused.** e01 to e20 and e60 to e99 write a field through a second name
  of the same record and then use the first name's fact: a value of another member, `null`, a wider value, a choice
  with one wrong arm, a value from a call that writes, a write inside a value's block, a write through `?? `, a
  lambda made between two writes, a generic field walk, a record of the nested type, literal types (`"a" | "b"`,
  `1 | 2 | f64`), whole numbers at `f64 | i32` and `i64 | i32` (the fact ends where the value's written type is
  another member; the answers that still run are today's). e31 to e46 and e64 to e72 reach a list of one's own by
  another route (a choice, a block's value, a list of lists, a parameter of the same name in an inner block, a
  shadowing `const`). e51 to e56 and e73 change a map inside a walk of it, or an inner map of a map of maps.
- **Valid programs: v1 to v6 give today's answers** (`14 14 14`, `12`, `13`, `s s w`, `1.5`); v4 is refused as on
  today's. The author's probes in tools/core4/typed-write-own-list/ answer as its message says.
- **Whole repo, against master's core:** 16,557 programs (the flat copy and the 2,151 newer ones), 4 answers
  differ. Three run now and print today's answers or their `@log` lines
  (generics_hole-field-else-arm-admitted-write-keeps-remainder, objects_place-narrowed-nullable-array-element,
  soundness_alias-write-ends-place-narrowing). The fourth is the note below. Nothing lost.
- **Folders and `_aux` programs:** 384 of 384 as master's.
- **Kept builds (check, run, bytes, -O bytes; cached against fresh):** two new scenarios in scn/ (k1: the field's
  type and the write change between builds in another module, 9 steps; k2: a list of one's own and a callee that
  writes, 6 steps) and 59 steps of earlier ones: all equal, but k5 and k6 of #14149, which differ as on master
  (the cached refusal names a function type `function`; #14163 is about that).

## Notes, older than this PR

- maps/narrowed-map-arm-reread-through-index-path.vl runs on today's compiler. Master's core refused it six times
  with "not built yet"; the head gets past the walk and `delete`, then refuses lines 48 to 50 with a type error's
  words ("`m["k"]` may be `null` again here"). The words are master's own for the small form (f1.vl there:
  `if m["k"] is Map<string, i32> { m["k"].delete("a"); print(m["k"].length) }`, today's prints 1), so the PR
  only uncovered them. `m["k"]["c"] = 3` and `push` on a list member keep the fact (f2 to f4), `delete` on the
  tested map itself does not. By the naming rule this should say "not built yet" or run.
- f6.vl (`xs[0].push(1); xs[0][0] = 4; return xs[0].length` under `xs[0] != null`) is "not built yet" on both.
- known/D2101-covariant-record-reaching-function-value.vl runs on master's core and here (`1 2`), where today's
  refuses it and batch 29 gave a type error. A lambda that writes the field, a second function in the list, and a
  later `const r: { x: i32 } = q` are all refused (d1 to d4.vl), so nothing unsound was found; it has no line in
  right.txt.
