# #14010 (CORE-5c, host functions, exports, memory, nominal types), head 08c280d3: one fix, then OK to merge
Reviewer: Opus 5.6. Read: exports.vl, hosts.vl, newtypes.vl and everything outside the core.
**To fix: the probing type of `toldByBody` gets into the answer.** A parameter without a type is walked as a `string`. Where the body puts it in a new list, map or record, that place takes its type from the probe, and counts as the first typed place.
```vl
export function mk(f) {
  const xs = [f]
  return h(f)                 // new core: expected i64, got string; today's builds it, f is an i64
}
function h(x: i64): i64 { return x }
```
```vl
export function mk(f) { return [f] }        // new core accepts it with f: string; today's asks for a type
```
Accepted in the same way: `{ v: f }`, `m[f] = 1`, `m["a"] = f`, `xs.push(f)` on a list that starts empty. `cases/modules/forwarded-fn-param/lib.vl` on its own shows it too. A place counts only where its type was written or is known without the parameter.
Right as it is (today's asks for a type, the new core finds the only one): `g.push(f)` with `g: i32[]`, `"x".slice(f, 2)`, `const x = f` then `h(x)`.
Checked:
- 130 programs over nominal types (operators, literals, casts, parameters, lists, map keys, `if` values): no wrong output and no accepted mistake. `i << 40` at a nominal i32 is refused where today's lets it through, and `r == r` waits for record `==`.
- 1,500 random programs of variables, host calls at the top, in loops and in functions, one or two modules, and exports that read or write them: no program accepted that today's refuses; 171 are "not built yet: a variable that an export may use before its value" where today's builds them; the 309 that both build do the same on Node.
- 1,753 files of the cases folders this touches, against master's core: the 48 newly refused are refused today too; of 225 that newly build or build to other bytes, 219 give today's output, five differ only in the source lines of a trap (#14014's work), one is the fault above.
- Today's compiler: 3,000 files, 2,452 build and give the same bytes as before, 548 are refused by both.
Not tested: vectors and atomics beyond the repo's cases, and calls back from the host while the program starts, which JavaScript can't make since it has no exports yet.

**Head 7449cbf1: fixed, OK to merge.** All programs above answer as they should.
