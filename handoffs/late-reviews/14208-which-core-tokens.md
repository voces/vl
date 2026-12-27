# PR 14208 at c23490c0 (which core answers, hidden mistakes, tokens for JavaScript), Opus 5.6
Verdict: OK to merge. Two points to repair before the switch, neither worse than today's core.
1. Wrong answers that today's core stops with a trap: `{ k: "a" | "b" | "c" }` handed to an export that takes `{ k: "a" | "b" }` (also from
   `{ k: string }`), `string[]` to `("a" | "b")[]`, `Map<string, string>` to `Map<string, "a" | "b">`. The value is outside the type.
   Also any reference to `i32 | string` answers as the string. Same on batch 35: older than this PR.
2. A function whose type nobody wrote crosses as a reference, and a written parameter takes tokens, so the right function is refused:
   `export function mkl(n: i32) { return (x: i32) => x + n }` handed to `ap(f: (x: i32) => i32)`. Today's core: 15. Batch 35: traps.
   With `mk1() { return inc }` batch 35 gave 11 and now it is refused (today's core refuses it too).
- 51 types against each other (3,600 pairs), 38 single cases, the 181 programs core-hidden.vl leaves out (no real miss), four compilers with
  VL_CORE unset, empty, old, new; 480 rebuilds; tests/node with `VL_CORE=old`: one failure, a stack limit of this machine, on batch 35 too.
