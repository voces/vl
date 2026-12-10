# INST I3: the frame-key producer, measured (2026-12-10)

#11060's I3 makes an instance's nested keys template facts read under the frame's key, by one
producer per frame, so the elaboration's instance re-check stops being the key discoverer. A
first cut is on `claude/i3-frame-keys` (unshipped):
- `compiler/inst_frame_keys.vl:instFrameRowInto`: a by-name call's row at key `k` is its template
  row (`callBindRow`) substituted at `k`;
- `instFrameCalls`: the frame's by-name calls from the template;
- `compiler/emit_elab.vl:elabTplTyAtIn`: a node's type under a key with no emitted function;
- `compiler/inst_ret_credits.vl`: a returned function credited over the call's full reach.

`claude/i3-cb-rep-key` parks the PR-clone step's callback kind: a builtin's callback lambda keyed
under the frame at its receiver's element storage (`$rep.0`).

Switching the tail of `elabOneAt` off the re-check (the body's call rows and callback rows) loses
430 regress classes, all loud: 303 "records no reach", 79 "unsupported argument type", 27 "a
generic function taken as a value reaches no call". Substituting the template's by-name rows,
with the re-check's rows dropped, loses the cases below. So the switch waits on the steps that
close them. The first plan (coordinator ruling 2026-12-10, 07:55Z) ordered PR-literal, then the
shadowed-name fix, then value calls, then the switch. Measuring PR-literal showed that the
literal blocker is not a substitution gap (below), so the steps are one per-frame call solve
(coordinator ruling 2026-12-10, 09:15Z, option (a)), which also completes L2 S4's literal and
arrow bounds per frame key.

## The switch's acceptance set

The switch is measured on the full corpus oracle and `vl check --batch`, plus the shadow below,
not on regress alone: regress grades each cell in its own process and missed blockers 1 and 2.

1. **A literal's width per caller through a hole forwarder** (`HD_LITW`). The template row binds
   the literal's default width; the re-check binds each caller's delivered width (`holeLitPin`).
   Closed by the per-frame call solve. Cells:
   - `functions/hole-leaf-literal-through-forwarder-instances-swapped.vl` (an invalid module under
     the template row);
   - `functions/hole-leaf-literal-through-forwarder.vl`;
   - `functions/forwarder-literal-adapts-to-callee-param.vl`;
   - `functions/hole-param-literal-per-caller.vl`;
   - `functions/list-literal-through-hole-forwarder-at-wider-list-positions.vl`;
   - `functions/literal-through-hole-forwarder-at-wider-param-positions.vl`;
   - `generics/hole-callee-scalar-argument-runs.vl`.
2. **A shadowed nested type parameter.** `elabSubstOpen` across a nested generic whose type
   parameter shares an outer one's name. Cell: `generics/nested-generic-shadowed-param-calls-generic.vl`
   (`convert str -> f64` under the template row).
3. **An open arrow a value call's demand closes** (census A1). A hole parameter bound to a hole
   function value is `(_, _) => _` in the template row; the re-check closes it to the signature
   the callee's body calls it at, e.g. `?app.0 = (i32, i32) => i32`. Closed by the value-call
   step (`instCalleeMembersAt`, `instClassDemand`). Dropping the re-check's binding loses 75
   regress classes: 63 "unsupported argument type", 6 "argument count", 3 "records no reach",
   and 3 others. Cells: `a3_f1_captured`, `a3_f1_captured_two_widths`, `a3_f1_chain6_captured`,
   `a3_f1_disagree`, `a3_f1_forwarded`, `a3_f3_record_held`, `a4_f4e_disagree`.
4. **A dead arm the re-check never enters.** `elabDeadKs` marks only nodes the re-check typed
   inside a dead arm. The template lists a call in an arm the instance never runs, and keying it
   first changes the instance's keys. Closed when arm liveness at a key is `isThenCase`'s. Cell:
   `d18676_recursive_member_hole_param`.

Also owed by the switch: the two `elabRetHoleRecGate` neighbours.
- `closures/hole-fn-list-param-arm-alias*.vl`: a parameter aliased through `const v = a`.
- `closures/set-call-arms-closures-agree-through-param-runs.vl`: a function returned in a record,
  read as `h.f(3)`.

They run only through the `HD_RET` record gate. Deleting the gate needs a returned value's leaves
resolved through the callee-members reader (rev-2 (b)).

## Shadow

A scratch shadow compares, at the tail of `elabOneAt`, each re-check row with the template row
substituted at `k` and reports the first disagreement through `emitFail`. Over the regress corpus
it disagreed on 863 of 17,572 cells:

| disagreement | cells | kind |
| --- | --- | --- |
| no template row | 444 | value calls |
| call outside the declaration's subtree | 207 | a tagged set's minted dispatch arms |
| extra template names | 175 | set calls; `U` bound by the template, not the re-check |
| different binding | 33 | open arrows (blocker 3) |
| open binding | 4 | open arrows (blocker 3) |

By-name rows otherwise agree.

## Measured traps

`elabTplTyAtIn(ix, k, -1)`, with no emitted function, reaches readers that index by `fnIx`. It
trapped `vl check --batch` over the whole corpus (exit 70, 2,679 corpus failures from one batch),
while each file checked alone passed.

## The literal blocker is a call solve, not a substitution

A probe of each binding on `claude/i3-switch-harness` (the producer on master, the template row
forced) shows the template does not hold the per-instance width at all:
- `three(h) { return apply(h, 3) }` at `h = (x: f32) => x`: the template row binds
  `?apply.1 = i32`, the literal's default, closed. The re-check binds `f32`.
- `outerA(h, v) { return fwdA(h, 3, [[v]]) }`: the template row binds `?fwdA.2 = _[][]`, which is
  `i32[][]` at the key; the re-check binds `f64[][]`, the type `g(x, y)` delivers `y` to in `nest`.

Neither reading the argument's type at the key (`elabTplTyAtIn(arg, k, -1)`, the literal's
delivered-width path) nor rebinding through a hole's link (`linkedHoleTyAt` under the row's own
bindings) moves them: the holes have no link, since a link records a lambda parameter's
destination, not a callee's demand.

The binding is the callee's demand on the argument, given the call's other bindings at the
instance: `?apply.1` is the parameter type of `?apply.0` because `apply`'s body calls `h(v)`. The
instance's check gets it by checking the call at the instance, whose interface solve
(`compiler/check_assignable.vl:ifaceSolveAt`) adopts the literal. The template's arrow rows
(`compiler/check_arrow.vl`) hold the same fact solved once, per outer call, not per frame key.

## The per-frame call solve (design, for review)

At frame key `k`, each call by name in `ekDecl[k]`'s own body (a nested declaration's calls are
its own keys': blocker 2) gets its row from one producer, `inst_frame_keys.vl:instFrameSolve(c, k)`:
1. The arguments' types at `k`, by the key-only type read (`elabTplTyAtIn(arg, k, -1)`). A literal
   argument no item fixes stays at its literal-bound hole, not its default.
2. `bindGenWalk` of the callee's parameter types against them: the declared type parameters and
   the callee's parameter holes.
3. The callee's interface bounds re-asked under that binding (`ifaceSolveAt`, the arg, adopt and
   arrow steps), in a frame-solve mode: no diagnostic and no pin of a template node. A literal
   bound settles at the parameter its hole call delivers to, and an arrow bound closes a hole
   function argument at the shape the callee calls it at (blocker 3). The solve's adoption is the
   row's only writer.
4. The row closes, or the call is not keyed at `k` and the reach stays open, which is loud.

It replaces the tail of `elabOneAt` for calls by name (the re-check's `elabCallIx/N/T/D` rows) and
the open-arrow residue. Dead arms (blocker 4) are skipped by `isThenCase` at `k` on the arm's
test, not by `elabDeadKs`.

Split:
- **PR-a:** the key-only type read made safe. Its cell is the `vl check --batch` trap: the read,
  added to the by-name row, traps a whole-corpus batch while every file alone passes.
- **PR-b:** the solve and the switch, with the acceptance set above.

Open for the design review: whether `ifaceSolveAt` can run outside a call's check (its rules read
argument nodes' template types and write pins) or needs a key-parameterised entry, and which of
the instance check's other binding writers (`instGenFnHolePins`, `pinHoleLambdaVals`,
`instAllocBound`, `elabCallBindSet`) the solve must also take.

## Design review (architecture-reviewer, PER-ROW) and the revised design

The review found that the per-key literal width is written by
`compiler/check_assignable.vl:adoptHoleLitArgs` (from `compiler/check_calls.vl`'s call check,
before `callBindNote`), not by `ifaceSolveAt`: gating that one write off in the re-check alone
reproduces blocker 1. A call's row at an instance comes from about fifteen binding writers inside
`checkCallOnFuncTyGo`, so a separate solve built from three of its stages would be a second
producer of a call's binding. Its smallest design that holds by construction, proposed for the
coordinator's ruling:
- One call check, shared by the template and the frame. At key `k`, inside the bracket
  `elabOneAt` already sets up (the environment at `k`, quiet, rolled back), check only the frame's
  own call nodes, post-order, through `checkCallOnFuncTyGo`, with each argument node's type
  answered by the key-only reader through the existing override (`luOvTyOf`). The row is what
  `callBindNote` records, the code that writes the template's row.
- Liveness from one decision taken out of `checkIfHead`, read by the re-check and the frame walk:
  `isThenCase` covers one of its sources (an `is` at the pin, a shape test, a diagnostic in the
  condition, `!`, an `else if` after an always-true link, the rest after an exiting always-true
  arm, `&&` and `||`).
- Staged scope: calls by name first; UFCS calls and `const` aliases named with their step.

The key-only read's trap is `elabDeliveredHook(ix, k, -1)`: skipping that one call in
`elabTplTyAtIn` ends it. Cell: `tests/cases/functions/maker-block-lambda-handed-in-generic-frame.vl`,
which the read traps alone.

Neighbours the review predicts, as the switch's further cells:
1. a default parameter's literal;
2. named arguments;
3. a two-hop forwarder;
4. a literal inside a literal or a call (`[3]`, `{ n: 3 }`, `-3`, `id(3)`);
5. a nested call as an argument;
6. a callee's hole call through an alias or an escaping lambda;
7. UFCS and a `const` alias of the callee;
8. calls in a capture-only lambda;
9. the widen pass (`pick(x, 2.5)`);
10. each dead-arm source above;
11. allocation entries (`fill(a, h(1))`);
12. recursion on the frame chain.
