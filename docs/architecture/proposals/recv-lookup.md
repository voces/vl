# One lookup finds a declaration by its receiver (`recv-lookup`)

[Architecture](../README.md) › [Proposals](README.md) › `recv-lookup`

**Status:** planned; the operator half is partial.

**Invariant.** A use that reaches a function through its receiver (a method call `x.f(…)`, an
operator use `a + b`, `a[i]` or `a[i] = v`) finds its declaration by one lookup: the candidates
the use's module binds, else those the module declaring the receiver's named type exports, with one
selection among them by the receiver's head class, in which two candidates the receiver selects are
ambiguous, never ordered.

**Spec:** [M5.4](../../spec/modules.md#m5-4) (the lookup), [E11.4](../../spec/expressions.md#e11-4)
(a method call), [E17.1](../../spec/expressions.md#e17-1) and
[E17.2](../../spec/expressions.md#e17-2) (an operator use is a method call spelled as a symbol);
the candidate sets follow [M5.1](../../spec/modules.md#m5-1)'s receiver overloading.

## Prevents by construction

Two modules' declarations for one record shape competing by declaration or import order; a use in
one instance dispatching to the declaration another instance of the same layout selected; a use reaching a declaration its module neither declares nor can reach through the
receiver's named type (an orphan method or operator); a method and an operator of one receiver
having different reach.

## Interface

- **The use's scope.** A method call reads the binder's resolution of its spelling and the
  per-module scope rows (`compiler/ast.vl:ufcsScopeAdd`, banked by `compiler/driver.vl:
  modBankUfcsScope`). An operator names nothing to bind, so its scope is the module of its node:
  `compiler/check_callee.vl:opUseMod`, through the copies the node descends from (`idCanon`,
  `ufcsSiteRoot`); -1 for a one-module program, where every declaration is in scope, and -2 for a
  merged program's site that maps to no module, which reaches only through the receiver's type.
  A deferred operator result (`HD_BINOP`) carries its use (`hdSiteNote`, `hdSiteOf`), so a pin
  asks from the body's module.
- **The candidates.** Methods: the scope rows. Operators: the hoisted declaration list
  (`opIdxOps`, `opIdxFns`, `opIdxDecls`, filled by `compiler/check_top_level.vl:progRegisterOpDecl`)
  filtered to a module (`opDeclsIn`) or to its exports (`opDeclsExportedBy`, by
  `declExported`).
- **The home module.** `compiler/check_getter_effects.vl:homeModuleOf`, from the declared name the
  receiver's type was written through; -1 for a structural type, which finds only its scope.
- **The sets.** Every module's same-named `self`-functions (`modNoteOverloads`) and every module's
  declarations of one operator (`modNoteOpSets`) are one set row each (`ovSetAdd`), judged once by
  `modOvCheckSet`, which refuses two candidates of overlapping head class (a same-shape pair
  included) and records each head (`ovFnHead`).
- **The selection.** `compiler/check_relate_core.vl:ovPickAmong`: the candidate whose head is the
  receiver's, else the one whose `self` accepts it; "*" when two do. `ovPickFor` is it over a set row.
- **The hole seed.** `compiler/check_call_resolve.vl:opSelfFnKeyOnly` seeds an operand hole from
  the program's one declaration of the operator, and only when the use can reach it; with two
  anywhere, the pin decides.
- **The per-instance pick.** Writers: `compiler/check_callee.vl:opPickFnNote` (the function holds
  one, `ovPickFns`) and `compiler/check_demands.vl:opPinBank` with the binary pin (the pick per
  site and receiver, `ovInstNote`). Readers: `elabKeyOf` (instance keys) and `ovInstPicksDiffer`
  (the emitter's rewrite of a shared site). `monoOpCall` does not read the rows: it resolves
  through `opDeclFor` at the pinned type, the lookup the pin asked.
- **Readers.** Method calls: `compiler/check_member_call.vl:ufcsCalleeOf`, then
  `typeBoundNameIn` for the home rung. Operators: `opDeclFor`, read by the checker's sites and pins
  through `opSelfFnKeyFor` (which also settles an un-annotated return) and by the monomorphizer
  (`compiler/emit_mono.vl`, a generic body's `a + b` at its instance's type).

## How it would be built

An operator use reads `opDeclFor`, and no reader scans every declaration of the operator to
choose one. In a generic or un-annotated body each instance takes its own: an operator use on a
type parameter or hole marks its function as holding a per-instance pick (`opPickFnNote` writes
`ovPickFns`, as member calls do), so instances of one layout and two declared types stay apart; a
pin banks the pick it resolves per (site, receiver) (`opPinBank`, `ovInstNote`); a shared site whose
instances banked different picks names no one declaration (`ovInstPicksDiffer`, read by the
emitter's rewrite), and the monomorphizer resolves each instance's use at its pinned receiver
(`compiler/emit_mono.vl:monoOpCall`, for `a op b`, `a[i]` and `a[i] = v`). What is left makes the
operator half reach every position and makes method calls read the same producers:

1. A lambda in a generic body and a generic that only calls the function holding the operator
   share one instance's pick, and a compound or postfix index operator at a site with several
   picks is refused at emit. The marker propagates to a caller that hands its type parameter on,
   and the IR builder's index dispatch reads the bank per instance (`ovInstPickAt`).
2. Method calls take their scope from the binder's per-spelling resolution and operators from the
   use's module, two readers of one fact. Quoted names join the binder's module scope, and both
   read it.
3. The method call's home rung reads exports by spelling (`ufcsExportedScopeIn`), the operator's
   by declaration (`declExported`); one export fact per declaration serves both.
4. A method call's home rung is skipped when its scope binds the spelling to a `self`-function
   that does not take the receiver (`ufcsScopeStepsAside` steps aside only for a newtype), where
   an operator use goes on to the receiver type's module. Both take M5.4's rung.
5. A getter (`get x(self: T)`, [E11.5](../../spec/expressions.md#e11-5)) has its own registry
   (`getFns`) and joins the lookup as a third reader.

## Status and gaps

- `opSiteDecls` (`compiler/check_callee.vl`) answers every declaration of the operator for a site
  that banked none. It is an over-approximation for effects, sound, and goes once every operator
  site banks its pick.
- At a site whose instances picked differently, a compound or postfix index operator, an index read
  inside a compound right-hand side (`s += v[i]`) and a receiver the monomorphizer cannot type (a
  call result, `id(v)[i]`) are refused at emit; a lambda body and a caller that only hands its type
  parameter on share one instance's pick (step 1).
- `ovInstPicksDiffer` counts only instances that banked a row; an instance at a built-in indexable
  receiver, or one pinned in a quiet probe, banks none, so the site's bank answers for it.
- A question asked with no use node (`memCstrMsg` at -1) has no scope of its own (-2 in a merged
  program). It feeds only a refusal's sentence.
- `binOpSymDeclared` (`compiler/check_callee.vl`), the pin-deferral gate, asks whether the operator
  is declared anywhere, not whether the use can reach a declaration. It over-defers, which is
  sound.
- An ambiguous operator use ("*") is refused as not defined, without naming the two candidates;
  same-module ambiguity is refused first at the declarations.
