# INST I3: the frame check, measured (2026-12-10)

#11060's I3 makes an instance's call keys the call check's at the instance's key, so the
elaboration's body re-check stops being the key discoverer. The mechanism, its invariant and its
staged gaps are on the inst page ([How it works](../architecture/inst/README.md#how-it-works), the
frame-check gap under Status and gaps); this file holds the step's acceptance set and what the
review predicts next.

The producer is `compiler/inst_frame_keys.vl:instFrameCheck`. At key `k`, inside the bracket
`elabOneAt` already sets up, it checks each unit of the body through the one call check
(`checkCallOnFuncTyGo`, so `callBindNote` writes the row as it writes the template's), with each
read of a binding on `k`'s chain answered by the key-only reader (`elabTplTyAtIn`) through the
checker's override (`frameArgOv`). A separate solve built from some of the call check's binding
writers would be a second producer of a call's binding: about fifteen writers run inside the call
check, the literal width's among them (`compiler/check_assignable.vl:adoptHoleLitArgs`).

## The switch's acceptance set

Measured on the full corpus oracle and `vl check --batch`, not on regress alone: regress grades
each cell in its own process and misses a whole-batch trap.

1. **A literal's width per caller through a hole forwarder** (`HD_LITW`):
   - `functions/hole-leaf-literal-through-forwarder-instances-swapped.vl`;
   - `functions/hole-leaf-literal-through-forwarder.vl`;
   - `functions/forwarder-literal-adapts-to-callee-param.vl`;
   - `functions/hole-param-literal-per-caller.vl`;
   - `functions/list-literal-through-hole-forwarder-at-wider-list-positions.vl`;
   - `functions/literal-through-hole-forwarder-at-wider-param-positions.vl`;
   - `generics/hole-callee-scalar-argument-runs.vl`;
   - D19104's witness (an invalid module): an empty `Map()` stored into a hole map's slot is
     built at its own default type, not the key's slot type.
2. **A shadowed nested type parameter**: `generics/nested-generic-shadowed-param-calls-generic.vl`.
   A captured binding is read at its declaring frame's key.
3. **An open arrow a value call's demand closes** (census A1): `a3_f1_captured`,
   `a3_f1_captured_two_widths`, `a3_f1_chain6_captured`, `a3_f1_disagree`, `a3_f1_forwarded`,
   `a3_f3_record_held`, `a4_f4e_disagree`.
4. **A dead arm the re-check never enters**: `d18676_recursive_member_hole_param`. Units skip an
   arm dead at the key (`elabDeadAt`); liveness stays the re-check's (staged).
5. **A result pinned by a later use** (`HD_RET`): `d18424_result_pushed_string`,
   `d18424_result_pushed_f64`, `d18424_result_pushed_bool_control`, `d18424_two_calls_two_types`.
   Staged on the re-check's row (the page's gap).
6. **A loop variable read in a call** (`e.f(3)`): `d16278_annotated`, `d16278_witness`,
   `d16279_literal_for`, `d16279_witness`, `lt_r2b_002` to `lt_r2b_005`.
7. **A closed nested function's narrowing**: `d18975_match_hole_fit_stored`,
   `unions/is-across-layouts-instance-captured-reads.vl`, `d3469_closure_field`,
   `narrowing/instance-recheck-walks-body-as-first-check.vl`.
8. **A generic function handed through a closed nested function**: `lt_r2a_075`, `lt_r2d_013`.
9. **A reassigned `let` holding a function**: `lt_r2a_025`, `lt_r2a_122`, `lt_r2a_011`.

The key-only read traps a whole-corpus `vl check --batch` (exit 70) where it reaches the place
classes mid-run (`instDeliveredPlace`); cell
`tests/cases/functions/maker-block-lambda-handed-in-generic-frame.vl`.

## Predicted neighbours

From the design review and the step's architecture review:
1. a call's copy pinned only by a later use of its result: `const r = a(Map()); r["k"] = 1.5`,
   `a(Set())` then `add`, `a([[]])` then `r[0].push(1.5)`, a two-hop `b(a, [])`, a result pinned
   inside a closed nested function or a later loop, `const o = { r: a([]) }; o.r.push(1.5)`;
2. a module `let` the frame reassigns and passes to a hole callee; a `match` payload or `catch`
   binding read inside a closed nested function of a hole frame;
3. an `OptMember` callee object `p?.h(v)` with `p` a frame parameter holding a hole function;
   `(v as T)` or `v!` as an argument where `v` is a key-answered parameter;
4. a hole lambda that escapes uncalled (`const k = (y) => h(y); return k`);
5. a hole literal `[3]` or `{ n: 3 }` through a forwarder, its width now the unit's;
6. a frame-own local whose later flow differs between two keys (`let acc = []; acc.push(h(v))` at
   `i32` and `string`);
7. a default parameter's literal; named arguments; a two-hop forwarder; a nested call as an
   argument; UFCS and a `const` alias of the callee; the widen pass (`pick(x, 2.5)`); allocation
   entries (`fill(a, h(1))`); recursion on the frame chain.
