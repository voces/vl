# Batch 8 (#14053) at 5a4dfed2: not yet

Reviewer on Fable 5.2. Built with #14050's compiler and the batch's host. Tools:
tools/late-reviews/batch-8/ (`scn8/`, `seq8.sh`, `rj.sh`).

## What blocks
1. **#14049 through the cache folder** (`scn8/t1` to `t4`): after the callee alone is edited so that it nulls
   its argument's field, `vl check` with `VL_CACHE_DIR` says no errors and `vl run` ends in "wasm trap: null
   reference"; a build from nothing refuses. The other way round the cached build refuses what a fresh one
   runs. #14027's own scenario `s17` (step 9) now differs the same way; the other 25 of its 26 sequences
   equal a fresh build. Detail: 14049-what-a-call-ends.md.
2. **#14043**: a record that `u is N` found, with `u: N | W`, goes to an `N` place and is then written as a
   `W` under another name: "cast failure" (14043-unions.md, second read).
3. **#14043, a wrong answer in a repo program**: arrays/list-literal-keeps-existing-element-apart.vl expects
   8, 2, 6, 6 and prints 8, 6, 6. Reduced (`14043/second/w2.vl`):

   ```vl
   function t() { return 1 == 1 }
   function mk() { return [1, 2] }
   const x = if t() { mk() } else { [2.5] }
   if x is i32[] { print(x[1]) } else { print("not i32[]") }
   ```

   The new core prints "not i32[]" (and takes `x is f64[]`), today's prints 2. With a named list in place of
   `mk()` it is right (`w3`). Not in known.txt; on master the program was refused.

## What held
- All 14,406 single-file repo programs against master: 3,439 newly right, one lost by name
  (generics/phantom-alias-param-binds-at-check.vl, "a print of this type"). Every program that runs where an
  error is expected (36) or differs from its expected lines is a known.txt row, except the one above and
  three `known/` cases that are now right.
- Unions over a rebuild with the cache folder, with edits that change the order in which types are met
  (`scn8/t5`, `t6`, six steps each): as a fresh build.
- Writes through a narrowed name while another name sees the other type: 20 programs, all refused or right.
- #14050 and #14051: see their files; both OK.

Not read: saved.vl and saved_code.vl by text, #14048, `-O`.

## Second read at 8a958d76 (10:55Z): the two batch faults are gone, #14043's two remain with its author

Checked on a build of 8a958d76 (`j2`), host built from the same tree.

- **The kept caller (#14049's fault): fixed.** Pairs q1 to q12 (tools/late-reviews/14049/pairs/, with `one.saved` in pair.vl): all 12 walk the caller again and give a fresh build's errors and bytes. Through the cache folder: scn8/t1 to t4 and eight new sequences u1 to u8 (a callee with a type parameter, the caller calling the generic itself, a helper of the callee that begins to write, no written types at all, a declared `+`, a method, three modules deep with the write coming and going twice, a lambda inside the callee): every step equals a build from nothing. #14027's 24 old sequences as well, s17 included.
- **The call's list beside a list of decimals: fixed** for w1, w2 and the repo case. Repo run: of 14,406 outputs one differs from 5a4dfed2's, `arrays/list-literal-keeps-existing-element-apart.vl`, now right.
- **One program still differs from today's (not blocking, CORE-4c's):** second/a16.vl. A list literal handed through an untyped function is still made a list of decimals by the other arm:
  ```
  function t() { return 1 == 1 }
  function id(v) { return v }
  const x = if t() { id([1, 2]) } else { [2.5] }
  if x is i32[] { print(x.length) } else { print("not i32[]") }
  ```
  today's prints 2, the new core "not i32[]". T6.2 as CORE-4c reads it (a list that a call gave stays itself) says 2.
- e17, e21, e23, e24 (a tested record handed on as an `N`) are as before, as expected: they wait for b943cbc8.
- **Warnings (#14048):** `vl check` on the 5,038 programs of tests/cases, new core against today's (batch-8/warn.sh): 2,690 the same, 487 differ, 1,861 have an error on one side. Nearly all differences are warnings the new core doesn't give yet (646 "redundant type annotation", 19 "can never run"). The new core gives two **false warnings**, both on master as well, so not this batch's:
  - second/g7.vl: `function u<T>(x: T) { const n = [x].map((e) => { if e == null { return null } return e }) … }` with one call `u(4)` warns "`e == null` is always false here (e is i32)". The same test outside the lambda (g2) doesn't warn, and with a second call `u(z)` of an `i32 | null` (g1) it doesn't either: the lambda's body warns per instance.
  - second/g3.vl: `type Js = { w: i32, xs: (f64 | null)[] }`, `function takeS(a) { if a is Js { print(a.xs.findIndex((v) => (v ?? 0.0) > 3.0)) } }`, `takeS({ w: 1, xs: [2.5, 3.5] })` warns "this `??` default is never used: `f64` is never null". The field is declared `(f64 | null)[]`; the warning also names the type where the place belongs.

## Third read at e6f5ba55 / d17964e0 (11:25Z): not yet, one fault of #14043's

- The batch's own repairs hold on e6f5ba55: t1, t4, t5, t6, u1, u3, u7 through the cache folder equal a fresh build; e17, e21, e23, e24, e25 are refused; w1 to w3 are right. The merge of b943cbc8 changed imports only in the three files that met.
- **Blocks:** a record seen through a type that doesn't name the written field is still read as the tested type after a write: tools/late-reviews/14043/third/h14.vl and eleven more stop with a cast failure (14043-unions.md, third read). Master's core refuses these as not built. Sent to CORE-4c.
- Not blocking: second/a16.vl (`id([1, 2])` beside `[2.5]`) still prints "not i32[]" where today's prints 2.
- The repo run and all edit sequences on d17964e0 follow below when its build is done.

### d17964e0 (11:55Z)
- h14, f35, f1, h4 stop with a cast failure here too. All 14 cache sequences (t1 to t6, u1 to u8) equal a fresh build.
- Repo run, 14,406 programs against 8a958d76: nine outputs differ, all from #14043's repair and all as its rule says. Refused by type now: the must-error pins `soundness/is-across-layouts-generic-whole-delivery-reject.vl`, `soundness/is-across-layouts-hole-push-reject.vl`, `arrays/error-is-record-list-arm-read-at-narrowed-record.vl` (these ran before, wrongly), and D17004 and D14827 (known cases where today's refuses too; they ran on 8a958d76). Refused as not built: D20693, D20830 (other words), `unions/if-of-two-number-lists-into-a-union-of-literals-and-floats.vl`. One message names its union's members in another order.
