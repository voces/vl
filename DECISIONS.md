# VL — Design Decisions

Decisions where the **rationale isn't recoverable from the code**.
Implementation detail lives in the code, git history, and `docs/`; this file is
the "why we chose X over Y." Keep entries terse (≈2–4 lines) — the decision and
rationale, not a code walkthrough. Append new entries under the relevant
section. Roadmap items reference these by their tag (e.g. A15, B14).

_(Consolidated from ROADMAP.md, 2026-06-05.)_

## Types & semantics

- **A HEX OR BINARY LITERAL IS A BIT PATTERN OF ITS DESTINATION'S WIDTH; A DECIMAL LITERAL IS
  A VALUE** (2026-09-04, owner ruling: *"Let's take the literal rule"*). A radix literal
  (`0x…`, `0b…`, `0o…`) must FIT the destination's width; a decimal literal must fit the
  destination's value RANGE, exactly as before. Width comes from CONTEXT first — the declared
  type of the binding, parameter, field, return or array element it is delivered to, or the
  type of the other operand in a binary operation or comparison — and, with no context, from
  the digit count: up to 8 significant hex digits (32 binary) is `i32`, up to 16 (64) is
  `i64`, more is an error. Leading zeros and `_` separators are not significant. `u8` is an
  8-bit destination and keeps its own range message. Unary minus applies to the pattern's
  value afterwards, so `-0xFF` is −255, as in Java.

  | spelling | before | ruled |
  | --- | --- | --- |
  | `const k: i32 = 0xb81a1aaa` | error (i64 does not fit) | −1206248790 |
  | `fbI32Const(0x85ebca6b)` (param `i32`) | error | the pattern |
  | `x >= 0x80000000` with `x: i64` | 2147483648 | unchanged |
  | `const m: i64 = 0xFFFFFFFF` | 4294967295 | unchanged (low 32 bits of a 64-bit word) |
  | `const seed = 0xEEEEEEEE` (no context) | i64 4008636142 | i32 −286331154 |
  | `print(0xDEAD_BEEF)` (no context) | 3735928559 | −559038737 |
  | `const big = 0x1_0000_0000` | i64 | unchanged (9 digits) |
  | `const c: i32 = 0x1_0000_0000` | error | error (does not fit 32 bits) |
  | `bytes.push(0xFF)` / `bytes.push(0x1FF)` (u8) | 255 / error | unchanged |
  | `4294967295` anywhere i32 | error | unchanged |
  | `0xFFFFFFFF == -1` (i32 peer) | false/error | true |

  Precedent is Java, which is also unsigned-free and reads hex as a pattern; VL improves on it
  by taking the width from the DESTINATION first, so a `byte b = 0xFF`-shaped case works
  rather than needing a cast. **Declined**, for the record: an intrinsic `lo32` (owner:
  *"intrinsics are a mystery"*), and `as%` alone — the wrap cast landed
  alongside this and stays the answer for a COMPUTED value, where there is no pattern to
  read; a literal is where the pattern is written and does not need a cast to say so. Reported by glean,
  the language's first external consumer, as VL-023 (a 32-bit pattern with the top bit set
  cannot be written as an i32) and VL-044 (`as!` traps on one, with no non-trapping form).

  **The refusal the rule owes** names the width it applied and both ways out:
  `` 0x1_0000_0000 does not fit a 32-bit destination — a hex literal is a bit pattern of the
  destination's width; write it in decimal for its value, or give it an i64 destination ``.
  A pattern past 64 bits is refused at the literal itself, since no VL destination is wider.
  **Upward adoption only at an operand peer**: an i64 peer widens the literal, a 32-bit peer
  leaves a wider one alone, so `x + 0x1_0000_0000` over an `i32` still widens to i64 rather
  than becoming a new refusal. A negated literal is read at the destination's width too, so
  `const x: i64 = -0xFFFFFFFF` is −4294967295 (unlike Java's `long x = -0xFFFFFFFF`, which is 1);
  the next entry makes that one rule for every negation chain.

- **A NEGATION CHAIN OVER ONE INTEGER LITERAL IS A LITERAL TREE, ADOPTED AT A 64-BIT DESTINATION**
  (2026-09-28, D3043/D3049/D3050, #3265). An i64 binding, return, argument, operator peer or
  `as i64` computes `-(-lit)` at 64 bits exactly as it computes `1 + 2`, so the checker and the
  emitter agree on a chain's type and value at every nesting. This CHANGES the value of programs
  that ran: `const x: i64 = -(-0x80000000)` was −2147483648 and is 2147483648, and
  `const C0: i64 = -(-2147483648)` likewise; `-(-0xffffffff)` at i64 was −1 and is 4294967295.
  The old values were the checker typing the chain i32 while the emitter read one negation at
  64 bits — no reading of the language produced them. With no 64-bit destination a chain keeps
  its own width, so `print(-(-2147483648))` still wraps at i32. A chain over a decimal that fits
  i32 never wraps, so it is left at i32 and widened after (same value, no adoption cost).

- **`T | null` IS VALUE-COMPARABLE EXACTLY WHEN `T` IS** (2026-09-03, D1180). `isEquatable`
  refused every nullable field on the stated ground that "discriminating the variant would be
  required first". That is true of a MAP (no defined equality) and of a general union (two arms
  may mean different things by `==`); it is false of `T | null`, whose equality is fully
  determined — `null == null` true, one-sided null false, otherwise `T`'s own compare — and the
  language already agreed, since `string | null == string | null` runs and answers correctly at
  the direct spelling. The blanket rule was a REP observation (the niche needs a null guard) in
  a soundness gate's clothes; D101 had already carved out the two i32-sentinel niches for the
  same reason. Genuinely undefined inners stay refused through the recursion, so
  `{[string]: i32} | null` is still a check reject. The emitter side is one guard over the
  non-null twin's core (`nulFieldInnerCode`), shared by the struct and variant field ladders.

- **AN ELSE-LESS `if` THAT ENDS AN ARM IS A VALUE, `T | null`** (owner, 2026-09-22). The
  top-level rule already made a tail `if c { 5 }` yield `i32 | null`; the same `if` one level
  down, as the tail of an arm of a tail `if`/`else` or `match`, is the same value, at any
  depth. `function f(c, d) { if c { if d { 5 } } else { 6 } }` returns `5`, `null` or `6` and
  infers `i32 | null`, and an exiting then-arm (`if d { return 5 }`) leaves the `null` path as
  the arm's value. The alternative — reading the arm as value-less, so the whole tail becomes a
  statement — silently answered `null` where the source says `6`. It interacts with the
  void-context rule below only as that rule already says: in a void context the tail is a
  statement whatever its arms yield (D1995).
- **VOID CONTEXTS DISCARD IMPLICIT TAIL VALUES; AN EXPLICIT `return expr` STAYS AN ERROR,
  ANCHORED AT THE RETURN** (2026-08-31). VL is expression-oriented and effectively
  semicolon-less at line ends — `fmt` normalizes semicolons away — so there is no Rust-style
  statement/tail lever to silence a trailing value, and without discard every void callback
  ending in a value-bearing call (`g(() => { xs.pop() })`-shaped code) failed with no
  idiomatic fix. So a function literal checked against an expected `(…) => void`, and a
  declared-void body, both accept a value-bearing tail and DROP it. `return expr` stays
  strict because it states an intent the compiler should hold the author to, and its
  diagnostic anchors at the return (`return type mismatch: expected void, got T`), never at
  the call's closing token. The discard is keyed on the CONTEXT's return type being void —
  never on the tail's shape — so a bare-tail callee with a non-void return keeps returning
  its value (`tests/cases/functions/nonvoid-bare-tail-value-*.vl` pin the keying).
- **FUNCTION VALUES COERCE WHOLESALE INTO VOID SLOTS, AND THE LITERAL/VALUE ASYMMETRY IS
  CHOSEN** (2026-08-31). `(P…) => T` is assignable where `(P…) => void` is expected
  (TS/Kotlin-adapted-reference precedent) — otherwise extracting an inline lambda to a named
  function would break the call that worked. So a named `(): i32` function with explicit
  returns coerces as a VALUE while the same body written INLINE errors on its explicit
  return: deliberate, not accidental — the literal is being written against the void context
  and the compiler holds its author to the stated intent; the value already exists for its
  own callers and is merely being adapted. Wasm makes the adaptation real: a `>v` `$fnsig`
  call signature-checks a 0-result functype, so the emitter mints a capture-free VOID TWIN
  per coerced target (`synthVoidTwins`) rather than granting a rep-less variance. The grant
  is scoped to what a twin can stand in for — a paren-peeled Ident naming an unshadowed
  module-scope `function` with a concrete signature; params, locals, fields and generic
  templates keep the mismatch (no name a capture-free twin could call).
- **A SHAPE→ROW RESOLVER AND THE LITERAL→ROW MATCHER ARE ONE QUESTION, SO A WIDENING ONE
  SIDE ACCEPTS THE OTHER HAS TO NAME** (2026-08-31, silent-class-inventory D733 / D702's filed
  residue). `structIndexOfObjCtx` builds `{ r: 7 }` at a declared `type Circle = { r: i64 }` —
  an integer literal reaches the wider slot (`anonValueFitsField`) — while both field-set
  resolvers refused the same pair on the field CODE, so `shapeNominalOfTy` answered "" for a
  value that is already a `(ref $Circle)` and every container keyed on the recorded shape fell
  to its scalar default. Widening is added as a SECOND PASS behind the strict one, never as a
  looser first pass (D461's own measurement: one lenient pass hands a single-field render the
  first box row instead of the exact one and loses a corpus module), and `shapeNominalOfTy`
  orders strict-struct → strict-variant → widened-struct → widened-variant so a widening can
  never outrank a row identity.
- **THE WIDENED STRUCT PASS DEMANDS A UNIQUE CLAIMANT AND THE WIDENED VARIANT PASS KEEPS FIRST
  MATCH, AND THE ASYMMETRY IS THE POINT** (2026-08-31, D733). Two widened matches are two
  LAYOUTS, so on the struct side — where no single function decides which row a literal builds
  that the scan can be checked against — the scan has no evidence and declines. The variant
  side HAS that function: `objVariantName`, first match over `uVariants` by field-NAME set with
  no scalar tightening, is what `letObjLitVariantIdx` calls to decide the binding's arm. A
  first-match widened scan there answers the row the value already carries, and the widening is
  a strict subset of what `objVariantName` accepts, so it can only agree or decline. Demanding
  uniqueness there would refuse exactly the layout-twin programs the value resolved without
  difficulty.
- **A CAPABILITY FLOOR IS A CLAIM ABOUT THE EMITTED HEAP TYPE, SO ASK THE HEAPS AND NOT THE
  TWIN COLUMNS** (2026-08-31, D732). The value-call arm-parameter floor refused any argument
  that was not the arm, a box holding it, or a literal — and a declared LAYOUT TWIN of the arm
  is none of those while being, in the emitted module, the very same heap type (`uVarSTwin`,
  D280). `sHeapIdx[row] == uVarHeap[vi]` is the predicate, verbatim the one `emitUnionBoxArg`
  already applies at the box boundary: it asks the conjunction of `sTwin`, `uVarTwin` and
  `uVarSTwin` at once, and it is the type the `call_ref` functype actually declares, so the
  guard cannot disagree with the bytes.
- **CANON IS A ONE-WAY REWRITE OVER ANNOTATION NODES, SO ANY EMIT-TIME KEY BUILT FROM AN
  ARENA TYPE HAS TO CARRY CANON'S OWN EQUIVALENCES** (2026-08-30, silent-class-inventory
  D611 / #2024). `canonEmitTypeNames` rewrites `TypeRef` nodes in place and banks the
  rewritten spelling's type in `canonTyIxCol`; `cUserTypes` is populated during checking and
  canon never revisits it. So an INLINE shape row records a post-canon type and a DECLARED
  alias row records a pre-canon one, and `type Box1 = {r: N}` beside `{r: N}` reached
  `buildStructTwins` as two layout-identical rows with two `repCanonId`s — two heap types for
  one shape, check-clean invalid wasm. The fix is to restate canon's rule on the arena side
  (`repCanonFieldTy`: a numeric literal union is its base scalar), not to chase the mint
  sites; there are four of them and only three are named anywhere.
- **A REP-KEY SOFTENING IS SCOPED BY THE POSITION WHERE THE REP IS ACTUALLY THE SAME, AND
  THAT SCOPE IS MEASURED** (2026-08-30, D611 / #2024). A numeric literal union is its base
  scalar in a struct FIELD slot; in the list / map-value / union-member layers it is not the
  same interned row as its base. Softening at the top of `repCanonId`/`repCanonKey` — every
  position — buys the same 227 census cells as the field-only rung and LOSES 21 that run
  today (`d362*_numlitun_*`: `type Z = 0 | 1` under `type L = Z[]`, a map value, a union
  member, all going `runs` → "expected (ref $type), found i32"). Refused on `runs` lost. The
  softening also stays out of the STRING base by construction: a `"a" | "b"` alias NAME is
  its interned-atom identity, so fusing it onto `string` would store an atom id in a
  `(ref $array)` cell.
- **A KEY AND ITS SHADOW ARE ONE CHANGE** (2026-08-30, D611 / #2024). `repCanonId` and
  `repCanonKey` are two recursions over one partition and `hcCheckKey` asserts one key per
  id. Softening only the id fixes the defect and makes the oracle report every merge it buys
  as drift (`merge=4 len=9` under `VL_REP_SHADOW=1`); softening only the string fixes nothing
  (`slotCanonId` consumes the id) and reports `split=4`. Either alone is a worse tree than
  the base.

- **A RUNG THAT CLAIMS "THE SOLE DESTINATION" MUST BE CHECKED AGAINST THE COERCION, NOT
  AGAINST THE ONE DESTINATION SOMEBODY HAD IN HAND** (2026-08-29, silent-class-inventory
  D601 / #2022). `listElemIsBool` lets a DECLARED element name outvote the answer derived
  from the binding's initializer, because the boolean→number coercion adapts an array
  literal element-wise and the annotation is what every `e[i]` read is typed as. The rung
  claimed `i32` and said in its own comment that `i32` was the only spelling that needed
  claiming, "the sole destination the coercion has". `assignableExpr` has TWO: the A7 arm
  (`i32`) and the `u8` arm above it, whose source set is `i32 | u8 | boolean`. So
  `const c: u8[] = [b]` printed `true` for a byte holding 1, while `let d: u8[] = []; d =
  [b]` printed `1` — not because the second consulted anything better, but because its
  initializer was the EMPTY literal and the fall-through has nothing to read there. **The
  set is CLOSED at two, and that is a property of `assignableExpr`, not of this file**:
  every other element name either is `boolean` or is not a destination a boolean can reach,
  so the initializer can never hand it a boolean to outvote. **Since 2026-09-29 the set is
  EMPTY** (D3218, ruling C retired A7 and the `u8` arm's `boolean` source): no boolean
  reaches a numeric element, and the rung stays only because a declared numeric element is
  still the right answer for a list whose initializer reads otherwise.

- **A CHECK THAT ACCEPTS A LITERAL ELEMENT-WISE MUST SAY SO ON THE LITERAL, BECAUSE THE
  EMITTER CLASSIFIES A LIST FROM THE CHECKER'S COLUMN AND NOT FROM THE REP SIDECAR**
  (2026-08-29, silent-class-inventory D591 / #2021). `assignableExpr`'s array-literal
  recursion accepts `[0, b]` into `i32[]` element by element while the literal's own type
  stays the join `(i32 | boolean)[]`. The row proposed `recordRepTyAdopt` on the accepted
  path; it was ALREADY there and already recorded `i32[]`. **`nodeRepTyIx` and `nodeTyIx` are
  two columns and the list classifier reads the second one** — `nodeArrayElemName` says so in
  its own header — so a rep sidecar cannot answer a question the name path asks. The rung is
  therefore a `nodeTyIx` re-stamp beside the litunion and niche arms that were already there
  for the same reason, keyed on the mismatch rather than on the destination: the JOIN
  produced a union and the destination has none. A destination that IS a union is excluded,
  so the union-arm adoption below it keeps deciding for itself.

- **AN UN-ANNOTATED RETURN IS ONE QUESTION, NOT A WHITELIST OF SHAPES** (2026-08-29,
  silent-class-inventory D592 / #2021). `monoMakeInstance` substituted the type argument into
  the return only when an annotation existed, and matched return-expression SHAPES otherwise
  — a `Call` through a closure-pinned param, an `Index` over a param pinned to `f64[]`, an
  `Ident` naming a local. Four spellings the grid found silent are four node kinds and one
  question, and the next spelling nobody has written down is the same question again. The
  ladder now falls through to a re-check that asks the return EXPRESSION its own type.
  **Binding the TYPE parameters is what makes that re-check answer at all**: `checkFuncDecl`
  keeps a generic's type parameters in scope bound to an opaque `mkTyVar`, so `const xs: T[]`
  resolves to a hole however concretely the VALUE parameters are pinned — the first cut
  returned "" everywhere and the probe read `nret` unchanged. It is FILTERED to the reps the
  i32 default gets wrong, so an i32/boolean/u8 return still mints nothing and stays
  byte-identical.

- **THE STRUCT ARM OF THAT FALL-THROUGH IS REFUSED, AND THE PRICE IS MODULES RATHER THAN
  CELLS** (2026-08-29, silent-class-inventory D592 / #2021). Extending the re-check to a
  STRUCT return buys six more cells and kills FOUR corpus modules: it mints an annotation
  naming an inline shape nothing registered, and the emitter answers `emitProgram: ref
  valtype with no interned shape`. Every grid column stayed flat under it — 22 cells
  `invalid -> runs`, 0 lost, 0 wrong value — so the veto term was one no cell grade could
  report. `joingrid.py --refused <seed>` keeps the refusal executable against the four
  modules; the candidate re-derives from `scratch-int/d591/mkvariant.py R1R0R2R3`.

- **AN "INERT" REFACTOR OF AN ISOLATED RE-CHECK IS A BEHAVIOURAL CLAIM, AND THE READ HAS TO
  STAY INSIDE THE ISOLATION** (2026-08-29, #2021). `monoInferListElem` and
  `monoInferLocalScalar` were two copies of one 90-line isolated body re-check differing only
  in what they read back, and D592 needed a third reader. A first extraction returned the
  arena ROW and let each wrapper render it afterwards — with the scope popped and
  `inferQuiet` / `symEnabled` restored — and THREE corpus modules stopped building
  ("type mismatch: expected f64, found i32"), while every grid column, every histogram and
  every `runs`/`not-runs` grade stayed flat. Split into `monoRecheckBegin` /
  `monoRecheckEnd` around each caller's own read, it measures 1,967 identical · 0 DIFFER ·
  0 LOST. **The saved state is an ARRAY both halves index in one order**, because the two
  halves have to agree on the SET of eighteen tables and a forgotten one leaks emit-time
  speculation into the column the emitter still reads.

- **A PIN THAT RE-ASKS A BODY'S QUESTION MUST BE HANDED THE SUBSTITUTED TYPE, NOT ONLY THE
  SUBSTITUTED PAIR** (2026-08-29, silent-class-inventory D581 / #2020). D551's rule was "call
  the function the body called"; this is its other half. `validateLetCstrs` handed
  `assignableExpr` a correctly substituted `(i32[], string[])` and got TRUE, because that
  function's array-literal recursion re-derives each element's type from the element NODE
  (`nodeTyIxOf`) — which at the pin still carries the UN-SUBSTITUTED hole. **A predicate that
  reads anything off the AST is only as substituted as the thing it reads.** Its ObjLit
  sibling reads the field type off `srcTy` and was correct all along, which is why the object
  literal was loud and the array literal was not; the fix is to make the array arm read the
  container the same way, gated on the element's own record being hole-bearing so the
  per-element adaptation rules are untouched everywhere else.

- **A MUTUAL-ASSIGNABILITY JOIN SILENTLY DELETES A HOLE, SO A GATE THAT ASKS "DOES THIS TYPE
  CARRY A HOLE" CAN BE ASKING ABOUT A TYPE THE HOLE WAS ALREADY REMOVED FROM** (2026-08-29,
  silent-class-inventory D581 / #2020). `checkArrayLitNode` joins its element types with
  `joinTys`; a hole is permissively assignable BOTH ways, so `[true, self]` collapses to
  `boolean` and the hole is gone before `noteLetCstr` ever sees it. `joinRetTys` carries this
  exact note for the return accumulator ("a HOLE must not collapse HERE") and nobody had
  asked it at the element join. **Two repairs are available and they are not equivalent.**
  Reconstructing the dropped union and recording it as the CONTAINER's type reproduces the
  direct spelling's sentence VERBATIM — and then the pin hands every element the JOIN of all
  of them, so `const xs: i32[] = [0, self]` at `g(true)`, which runs and prints `1` through
  the A7 coercion, becomes a false reject. Asking per SLOT keeps the coercion and pays a
  vaguer message. **When a reconstruction is coarser than what it reconstructs, prefer the
  finer ask and accept the weaker sentence**; the refused candidate is kept buildable and its
  two-cell price is in `named/`. (The A7 instance of this is gone since 2026-09-29 — D3218,
  ruling C — and `[0, self]` at `g(true)` now refuses at the pin as its direct twin does; the
  per-slot ask still decides the brand and `u8` literal adoptions the same way.)

- **A DEFERRED-CONSTRAINT TABLE IS DEFINED BY WHAT ITS PIN CAN ASK, NOT BY WHAT IT RECORDS —
  WHICH IS WHY THE BUILTIN ARGUMENTS COULD NOT JOIN `argCstr`** (2026-08-29,
  silent-class-inventory D582 / #2020). `argCstr` looks like the right home for "an argument
  the body could not judge", and it is not: it is owned by a callee it can NAME (a builtin
  has no `FuncDecl`), and its pin asks plain `assignable` with no argument NODE in hand.
  Three of the fourteen builtin arms ask `assignableExpr`, so that pin would refuse
  `xs.push(self)` over an `i32[]` at `g(true)` — D551's first cut, one callee kind over — and
  asking the expression predicate for all fourteen leaks the other way, waving
  `"abc".charCodeAt(self)` at `g(true)` past a check its direct spelling fails. The seventh
  table therefore carries the argument node and a FORM, and `bmArgPred` keys the predicate
  off the form. **Mirror the arm, arm for arm; one predicate for a heterogeneous surface is
  wrong in both directions at once.**

- **THE ONE INSTRUMENT THAT CAN SEE A COMPILER TRAP IS THE ONE THAT BUILDS REAL MODULES**
  (2026-08-29, silent-class-inventory D582 / #2020). The slot walk's destination peel read
  `T.tys[dtix]` before testing the index; `let x = null` binds `mkNullableTy(-1)`, whose inner
  is not yet a type and which `tyHasHole` answers FALSE for, so one peel reaches `-1` and the
  second read traps. 33 corpus modules died. **Every grid column stayed flat** — the grid's
  own cells do not write `null` into an un-annotated binding — and so did every histogram and
  every `runs`/`not-runs` count. Only `corpuscmp`'s LOST column saw it, which is why it is
  the FIRST instrument a landing runs and not a formality after the grid is green.

- **A PIN THAT RE-ASKS A BODY'S QUESTION MUST CALL THE FUNCTION THE BODY CALLED, NOT AN
  EQUIVALENT ONE** (2026-08-29, silent-class-inventory D551 / #2017). `validateRetCstrs` asks
  `assignableExpr` on the substituted pair, not `assignable`. The two differ: the f32-literal
  adoption, the literal-type member rule and the nominal-literal brand waiver all live at the
  EXPRESSION seam and are deliberately absent from the plain predicate (so did the A7
  boolean-to-`i32` coercion, the example this entry was written against, until its
  retirement on 2026-09-29 — D3218, ruling C). Asking `assignable` made the generic spelling REFUSE
  `function g<T>(self: T): i32 { return self }` at `g(true)` while the direct spelling runs —
  a false reject invented by the fix. **The identity is the soundness argument**: parity with
  the direct spelling is structural, not a second rule that can drift the way `checkBinary`
  and `binOpDefinedFor` did (D492/D493). The recorded column is therefore the returned
  EXPRESSION's node, not a position for the diagnostic.

- **A REJECT IS NOT AVAILABLE WHEN THE PROGRAM IT WOULD DEMAND CANNOT BE WRITTEN — SO DRAW
  THE RULE AROUND THAT PROGRAM RATHER THAN DROPPING IT** (2026-08-29, silent-class-inventory
  D561 / #2017, revised by D561's close). D551's rule generalises one column over — a
  concrete body under a type-parameter RETURN is the same silent module beside the same loud
  direct twin — and the widening ALONE was refused, because it costs
  `tests/cases/memory/flat-generic-rows-branded.vl`, where a generic hands back an `i32`
  address as a `new i32` brand: the direct spelling is a loud `return type mismatch`, so the
  pin would be RIGHT, but `(self.base + i * 4) as A` is `` `as` supports numeric conversions
  only ``. **"Make it loud" is only an answer when the author has a spelling for what they
  meant** — and the converse also holds: **the absence of a spelling bounds ONE mismatch, not
  the whole rule.** What ships is the widening minus `retNomOnlyAtHole`, which defers exactly
  the mismatch with no writable repair (a want-side-only constraint whose destination is a
  newtype BRAND over a base the body's type already fits). Four cells close and the corpus is
  byte-identical. The residue is D571; the day `as A` exists it goes with the exemption.

- **THE HOLE'S SIDE DECIDES WHICH RULE ADJUDICATES IT, AND ONE PREDICATE FOR BOTH RE-OPENS
  THE ROW BELOW IT** (2026-08-29, silent-class-inventory D561 / #2017). `retCstr` now records
  which side carried the hole. A hole on the BODY side sits under a declaration the author
  SPELLED, so the repair is writable and D551 holds them to it; a hole on the DECLARED side
  is a destination named `A`, and there is no cast to hold anyone to. Asking the newtype
  exemption of both took `function g<T>(self: T): A1 { return self }` from D551's positioned
  reject to `runs` printing `6`. **A candidate that INVENTS a passing program is invisible to
  a price ledger, which counts lost `runs`** — so the grid grew a second ledger (`refute`)
  and the tree a must-reject fixture.

- **A GRID THAT DROPS THE VALUE CANNOT SEE A REP-COMPATIBLE TYPE ERROR, AND WILL SCORE ITS
  FIX AS A REGRESSION** (2026-08-29, silent-class-inventory D561 / #2017). The `wanthole`
  block printed `1` at every cell, so `d551w_bool_typar` — `function g<T>(self: T, n: i32): T
  { return n + 1 }` at a `boolean` — read as a healthy `runs`, and the standing gate blocked
  the fix that closed it. Printed, it is `false` for an argument that was `true`: i32 and
  boolean share a rep, so there was no invalid wasm to trip over and only the VALUE says
  anything. Second time in one week (`pingrid2` could not see wrong values at all).
  **Where a row is a type mismatch, print the result.**

- **A DEFERRED TYPE IS A TYPE NOTHING IN THE BODY CHECKS, SO THE DEFERRAL HAS TO STOP WHERE
  A CHECK WOULD HAVE RUN — AND THE CHECK IS BUILDABLE** (2026-08-29, silent-class-inventory
  D532 / #2016; RESOLVED by D551 / #2017: the bound named its own successor and is now gone,
  and restoring it costs two corpus modules). `HD_BINOP`
  hands a generic body's `a op b` a hole instead of an answer, which is right precisely
  because the body cannot decide it. But an ANNOTATED return is a check the body *can* run,
  and a hole is permissively `assignable` to anything: with the deferral inside one,
  `function g<T>(a: T, b: T): V { return a < b }` stops being a loud `return type mismatch`
  and becomes check-clean invalid wasm at an `i32` pin. Both readings are defensible and only
  one was measured — 4 cells — so the rung is bounded to un-annotated bodies and the
  remainder is filed as D551 rather than argued about. **Deferring an answer is not free; it
  costs every check that would have consumed the answer, and those are enumerable.**

- **THE ADJUDICATOR A ROW NAMES IS NOT NECESSARILY THE ADJUDICATOR** (2026-08-29, D532 /
  #2016). The row filed a stated obstacle — "no positioned reject is available at either
  layer as the code stands", because "the pin's adjudicator (`binOpDefinedFor`) returns a
  BOOLEAN with no channel to correct a recorded type". The sentence is TRUE of
  `binOpDefinedFor` and the conclusion is still false: the pin's adjudicator is
  `validateBinCstrs`, which emits positioned diagnostics at the call, and the layer that
  decides a hole's answer per pin is `substHoleTy`, which returns TYPES and has had a
  four-kind derivation table since W6. The obstacle was a fact about one function read as a
  fact about a layer. **Re-derive an inherited obstacle against the code, not against the
  sentence** — the capability the row called "strictly more work than either gate this row's
  parent built" was one derivation kind wide.


- **A ROW'S HEADLINE IS A HYPOTHESIS ABOUT THE CAUSE; THE GRID NEEDS AN AXIS THAT CAN
  REFUTE IT** (2026-08-29, silent-class-inventory D511 / #2015). The row said an operator
  overload lowers "only when the call's LEFT argument is SPELLED like the parameter", and
  the witness it shipped was consistent with that: rename the two constants and the program
  breaks. It was still the wrong cause — the constants in that witness are BOTH the call's
  arguments and the module's bindings, so the witness cannot separate them. The separating
  cell adds an unused `const a: V` beside `p`/`q` and passes `p`/`q`: it RUNS, so what is
  consulted is `structIndexOfExpr`'s bare `declaredStructIndex(name)` — a module-scope
  lookup with no scope test — and the call never enters it. **When a row's witness varies
  two things at once, the axis that holds one of them fixed is the whole instrument**, and
  it belongs in the grid rather than in the prose.

- **A GRID CAN BE STRUCTURALLY BLIND TO A DEFECT BECAUSE OF WHAT ITS CELLS ARE NAMED**
  (2026-08-29, D511 / #2015). `d492/pingrid.py` names every module constant `a`/`b`, which
  are the generic's own parameter names — so every one of its `objop` cells dispatches
  through the name leak, and the leak is invisible in all 894 of them. The grid was not
  wrong; a naming convention chosen for readability pinned an axis nobody knew existed.
  **A new defect found in a grid's residue deserves a new population, not a re-grade of the
  old one** — the residue is exactly where the old grid's fixed choices show.

- **ONE MECHANISM AND ONE HOME IS NOT THE SAME CLAIM AS ONE EDIT, AND THE ABLATION IS WHAT
  SEPARATES THEM** (2026-08-29, D511/D512 / #2015). #2010 asked whether one edit closed its
  pair and measured YES: stripping a single arm restored all 168 cells. The same question
  here measures NO. D511 and D512 are one mechanism (a question asked of a hole instead of a
  pin), share one home (a per-instance body rung), and share a traversal that is worth ZERO
  cells and zero corpus bytes on its own — but each row needs its OWN arm, and stripping
  either leaves the other open. Reporting "one edit" would have been the natural summary and
  it would have been false. **Ask the question of each row separately; the shared rung's own
  score is a third measurement, not an average of the two.**

- **A `--price` CHECK THAT CANNOT RUN IS THE RIGHT OUTCOME WHEN THERE IS NO PRICE**
  (2026-08-29, #2015). `pingrid2.py --price` exits 1 with "EMPTY POPULATION … This is a
  FAILURE, not a pass" on this landing, and that is correct rather than a defect: the
  landing lost 0 `runs` cells, so there is no override to validate. #2011 made an empty
  population a failure because a missing ledger printed three `0 fail` lines and "override
  holds"; the same rule read the other way says **a landing with no price should never
  produce a green `--price` line**, and a reviewer who sees one should ask which ledger was
  read.

- **THE PREDICATE A NEW SITE NEEDS IS OFTEN ALREADY EXPORTED, WITH ITS HEADER SAYING WHY**
  (2026-08-29, D512 / #2015). `tyExcludesNull` was already split out of
  `nodeTyExcludesNull` and exported, its header stating it is "shared so the CHECKER (which
  holds a type, not a node) and the emit-time fold (which holds a node) cannot disagree".
  The pin is a third holder of a TYPE, and it reads the same predicate rather than a fourth
  copy of the rule. Grep for the type-taking twin before writing one — the reason it exists
  is usually the reason you need it.
- **A PRICE LEDGER'S OWN CELLS CAN BE BLIND, AND A `--price` CHECK MUST SAY SO RATHER
  THAN COUNT THEM AS PASSES** (2026-08-29, silent-class-inventory D521 / #2014). The
  runs-lost override turns on term (c): the lost cell printed a value its own source
  CONTRADICTS. Four of D521's twenty could not answer it — `>` and `>=` at `1, 2` are
  natively `false` and their bodies also return `false`, so stdout cannot separate dispatch
  from inert. They passed (c) silently, because `output != declaration answer` is false in
  exactly the same way for a blind cell as for a correct one. **The do-nothing rule applies
  to the cells a check READS, not only to the ones a grid GENERATES** — an older ledger's
  axes are not re-derivable and cannot be fixed in place. The fix is a distinguishing TWIN
  the check runs (the same program returning the other constant) and its own reported
  column, never a fold into the pass count.

- **WHEN EVERY GATE IN A FAMILY IS RAISED FROM ONE PASS, THAT PASS'S POPULATION IS AN
  UNEXAMINED AXIS** (2026-08-29, silent-class-inventory D541 / #2014). Five separate
  declaration-site rules — D444, D445, D471, D425, D491/D521 — were each argued on the
  right predicate and each raised from `checkProgram`'s pass-1 hoist, which walks
  `gRootStmts`. Nothing was wrong with any of the predicates; the shared blind spot was
  that a `function "+"` one level down is not in that list, so all five missed it at once
  and the class stayed silent through six landings. **The question that finds this is not
  "is the predicate right" but "over what population is it evaluated" — and it is cheap:
  the answer was one grep for an indented operator declaration and one four-line program.**
  The same question fired again one level down: writing the POSITION as a grid axis rather than
  assuming it meant "inside a function" is what showed a top-level `if` BLOCK is equally
  outside `gRootStmts` — and that the fix's own first message was false of half the
  population it catches.

- **A REACH PROBE ON ONE SITE MEASURES A NUMBER; IT DOES NOT MEASURE A CAUSE — PUT THE
  SAME PROBE ON THE CALLERS** (2026-08-29, silent-class-inventory D501 / #2012). D411's
  close probed `letRefListDestSlot`, got `reach=0` on exactly the 28 cells that did not
  move, and filed a row whose whole content was that partition. The number reproduced
  EXACTLY on an independent rebuild — and the cause the row inferred from it
  (*"something upstream claims the literal's element row … `scanArrLitCommit` is the first
  place to probe"*) was **wrong**. Probing the three CALLERS as well showed all three
  entered for the binding in all 28 cells, each returning early because the binding already
  had an ANNOTATION: the arm pin, four passes out, not the row's guess. `reach=0` at a
  callee is compatible with "nobody asks", "the caller declines" and "the caller's earlier
  arm answered", and only a probe that spans the call can tell them apart. **Cost of the
  wider probe: one extra tag per call site in the same build.**

- **A SAFETY PROPERTY IS ONLY AS COMPLETE AS THE THINGS ITS SCAN CAN SEE** (2026-08-29,
  D501 / #2012). The arm pin's rule is *"every destination must agree"*, and it is right.
  Its holes are not in the rule: `dstPinMapValue` **skips** a map whose value spelling names
  no arm instead of pushing the `""` that every other leg pushes, there is no leg for a
  struct FIELD (measured as a loud floor for an OBJECT literal, which a LIST field is not),
  and `synthRetPinAnn` has no agreement gate at all and runs after the one that does. So a
  destination that disagreed was simply never counted. **When a pass's correctness rests on
  a scan, the audit is over the scan's legs, not over the rule** — and a leg that *gates its
  push* is a hole, where a leg that *pushes a decline* is not.

- **A REFUSAL THAT NAMES TWO LAYERS HAS NOT NAMED EVERY LAYER** (2026-08-29,
  silent-class-inventory D491 / #2012). #2007 refuted a declaration-site rule (the same
  generic operator dispatches at an object receiver) and a call-site rule (an unconstrained
  `T` is assignable from everything, so the reject spreads to `40 + 2` in another function)
  and concluded *"no positioned reject is available at either layer today"*. Both
  refutations hold and the conclusion does not follow: the missing input is the **conjunction
  of the two ends**, and the checker holds both before `checkProgram` returns. Banking
  `checkBinary`'s own per-site `if odsp is TyObj` decision by operator NAME, and reading it
  back once at the end of the pass, refuses a hole-`self` declaration no site dispatched to
  while at least one took the built-in — positioned at the declaration, at `vl check`.
  **When two layers are each refuted for lacking half the information, the next question is
  where the two halves MEET, not whether a third layer has both.**

- **A ROW'S PROPOSED MECHANISM IS THE PART TO RE-MEASURE, EVEN WHEN THE ROW IS RIGHT TO
  REFUSE** (2026-08-29, D491 / #2012). The row's remaining candidate was the monomorphizer,
  *"where a `<T>` pinned at `i32` becomes a concrete signature while the struct instantiation
  still has to dispatch"*. There is no `i32` instantiation: `dispatchRewrite` never rewrites
  `a + b` into a call, so `monoInstantiate` is not entered and the declaration is replaced by
  a `() -> void` prune stub — `wasm-dis` shows the empty stub beside the object twin's real
  `(ref $1),(ref $1) -> i32`. The layer's real discriminator is "instantiated at all", a
  whole-program fact, not "pinned at i32 versus at V"; and it fires after `vl check` has
  passed, which is a different silent class. **Two refusals in a row were correct with a
  false reason attached, and the false reason is what the next person builds against.**

- **NARROW A GATE BY THE POPULATION THAT BLOCKS, AND FILE THE POPULATION** (2026-08-29,
  D491 / D521 / #2012). D491's first cut keyed on "the `self` type carries a hole", which is
  true of an UN-annotated `self` too — a parameter with no annotation is a fresh type
  variable. Measured, that costs 20 `runs` cells (`d425c001`..`d425c039` odd) whose recorded
  expectation is the BUILT-IN's `10`: the corpus calls them correct programs, so the gate
  blocks. The 19 cells the row actually names were recorded by its parent with the
  DECLARATION's answer as their expectation, so they never scored `runs` and cost nothing.
  **The same transition is a price or a veto depending on which answer the named set wrote
  down** — which is the strongest argument yet for recording the declaration's answer rather
  than a quiet `runs`. The wider population is filed as D521 with its 20 cells named.

- **A ROW'S OWN ARITHMETIC IS EVIDENCE, AND IT CONTRADICTED ITS OWN PROSE** (2026-08-28,
  silent-class-inventory-2 D451 / #2007). The row named "the SIX reps whose nullable is a BOX
  rather than a niche", then listed **seven** and computed `6 × 4 × 2 = 48 + 8` for a 56-cell
  family that is `7 × 4 × 2`. Re-grading per rep took one command and found all seven 8/8
  silent — **and that only four of them are boxes at all**. `new string` is a nullable-STRING
  niche and the two three-deep arrays are nullable-REF-ARRAY niches; the three families give
  three different wasm errors and needed three different rungs, so a fix built to the row's
  stated mechanism would have closed 32 of 56 and left 24 looking like a second defect. **The
  rule: when a row's count and its list disagree, the list is usually right and the mechanism
  sentence is usually the thing that was never re-measured.** Re-grade the population by rep
  before believing a family is one family — a per-rep histogram of a named set costs ~10
  invocations and is what separated three mechanisms here.

- **A SILENT DEFECT'S OWN GRID CANNOT GRADE ITS SOUNDNESS RUNGS, AND WHICH REP HIDES THEM IS
  PREDICTABLE** (2026-08-28, D451 / #2007). The candidate that closed all 56 of D451's cells,
  minus its two write-retirement rungs, scores **0 silent and 150 runs on all 184 grid cells**
  and loses **three `runs` programs to `wasm trap: null reference`**. The grid is a READ grid:
  guard, then read. Every rung that lives in the *statement between them* is invisible to it,
  and no derived corpus can find them either, because on the landed compiler those programs
  behave exactly like their class-mates. **What is generalisable is which rep exposes them.**
  A cell whose declared rep the CHECKER refuses to read hides the emit half completely — for a
  boxed `NtI32 | null` there is no `print` lowering, so a read after a retiring write is a
  check reject whether or not the emitter retired anything. Only a NICHE cell (`string | null`
  prints as `null`) is check-clean at the declared rep and so reaches the emitter at all. The
  checker's own four `index-place-narrowing-*` soundness fixtures are all box-ish and were
  blind to this. **When adding an emit-side twin of a checker rule, build the soundness
  witness on the rep whose UN-narrowed read the checker ACCEPTS — that is the only rep where
  the two sides can disagree out loud.**

- **A REFUSED REFINEMENT'S PRICE CAN BE NEGATIVE FOR A REASON NOBODY FILED, AND ANOTHER ROW'S
  CLOSE FLIPS IT** (2026-08-28, silent-class-inventory-2 D452 / #2007). D452 was filed as "a
  refinement, not a defect: the blunt rule is SOUND and the precise one is not yet written" —
  a cost stated purely as work-not-done. Measured by lifting `callInvalidatesReal`'s blunt `[`
  leg on both compilers, the box and `arr3` spellings it would newly admit were **check-clean
  INVALID WASM on the base** and run on the D451 landing. So refining it before D451 would
  have converted loud rejects into silent cells for exactly the reps D451 covered: **D451 was
  D452's precondition and neither row said so.** This is the D207 lesson in a second shape —
  a refusal is a measurement with a timestamp — with the twist that the staleness was not in
  the number but in a dependency that was never written down. **When filing a refinement,
  measure what it would ADMIT, not only what it costs to write; and name the rows whose state
  that measurement depends on.**

- **A REFUSAL IS A CLAIM ABOUT AN ANSWER SET, AND THE SET IS USUALLY "WAYS TO MAKE IT RUN"**
  (2026-08-28, silent-class-inventory D411 / #2008). D411 was filed as "a REFUSAL, not a gap"
  and enumerated three fixes — a checker variance rule, a store-side coercion, a binding
  split. All three were re-tested and all three still stand refused, one of them now with a
  price attached (the variance rule reddens D381's own subject, 7 measured control cells).
  **What the enumeration left out is that a program the compiler cannot lower is a LOUD
  REJECT.** Turning 68 check-clean invalid modules into 68 positioned emit errors costs
  nothing that runs and is strictly better, which is the same move `Root A` describes for the
  86-cell union-box family. So the rule for this inventory: when a row's refusal enumerates
  only ways to make the witness RUN, it has not yet been asked whether the class can be made
  loud — and closing it as a SILENT class is a real close even when the defect stays.

- **A LENIENCY THAT MAKES A RESOLVER AGREE WITH ITS TWIN MUST BE A SECOND PASS, NOT A WIDER
  FIRST ONE** (2026-08-28, silent-class-inventory D461 / #2008). `structIndexOfObjCtx` (node
  input) and `structIndexOfTypeName` (name input) answer the same question — which struct row
  a literal builds at — and differed by exactly one arm: a union-BOX field accepts every atom
  on the node side and was a proven mismatch on the name side. Adding that arm to the name
  side in ONE pass is a regression, measured: first-match-wins then hands every single-field
  render the first BOX row rather than the exact row later in the table, and
  `tests/cases/maps/inferred-map-destination-shape.vl` stops building. Running the strict scan
  first and the lenient scan only for a render that placed NOWHERE keeps every existing answer
  byte-identical and adds an answer only where the caller had none. **Generalise it: a
  leniency added to reconcile two resolvers belongs strictly below the answers that already
  exist, because what makes the twin's answer right is the adoption that already happened, not
  a rule about the types.**

- **AN ARITY TEST OVER SPELLINGS IS A DISTINCTNESS TEST, AND WRITING IT AS `length == 1` HIDES
  A WHOLE DECLARATION FORM** (2026-08-28, silent-class-inventory D446 / #2008).
  `unionStructAliasShape` gated the struct-alias path on `variants.length == 1`, which is right
  for the intersection spelling it was written for (`&` concatenates into one variant string)
  and wrong for `type AB = {a,b} | {a,b}`, which denotes exactly one struct and reads 2 because
  nothing on the declaration route dedups. The declaration was therefore invisible to the
  entire struct-alias path including #2004's R2/R3. **The arity of a variant list is a proxy;
  the question is how many DISTINCT arms there are.** Kept spelling-distinct rather than
  type-distinct on purpose: two arms of one type may be spelled two ways, and collapsing those
  is a nominal question (#1942) this predicate has no standing to settle.

- **THE GATE'S CRITERION AND THE SHIPPING CRITERION ARE ONE CRITERION, and letting them drift
  cost this repo a large net win for a day** (2026-08-28, silent-class-inventory-2 D11 /
  #1993 → #2003). `scripts/silent-sweep/distilled/regress.vl` blocks on `runs → not-runs` and
  on nothing else, for a reason it states: *a program that did not work before and does not
  work now has not regressed in the sense a gate should stop the world for*. The shipping bar
  drifted stricter than that without anyone deciding it should, and #1993 refused a candidate
  that bought **72 cells `loud check reject` → `runs`** and lost **zero** running programs,
  because it also moved 48 cells loud→silent. Re-measured and landed at #2003 the same
  candidate buys 86 and 40 and still loses zero. **The rule now written down: refuse on a
  `runs` cell lost, on a new COMPILER trap, or on a corpus module that stops building.
  Loud→silent is a PRICE to measure and to keep whole in `distilled/named/` — that is what
  `named/` is for — never a veto.** The asymmetry is not a preference, it is what the two
  outcomes cost a user: a loud reject that becomes a silent one costs a person who was
  already blocked a worse diagnostic, while a working program that stops working costs a
  person who was not blocked at all.

- **A CONSTANT-INDEX ELEMENT IS A PLACE, and the retirement side is what makes that true —
  keying one without it is a check-clean run-time trap** (2026-08-28,
  silent-class-inventory-2 D11/D341). `writeRetiresNarrowing`'s header used to record the old
  symmetry as a proof: *"An unkeyable target (`xs[i] = …`) names no place and retires nothing
  — and no narrowing can key one either, so both sides stay consistent."* That is true and it
  is not free: the moment `placeKeyOf` keys `xs[0]`, three writes stop retiring anything (a
  VARIABLE-index write keys `""`, a ROOT rebind matches only `tgtKey + "."`, and an aliasing
  call has no index sub-path in its write-effect summary) and each becomes a program that
  type-checks and dies `wasm trap: null reference` — a column the census records as ZERO
  across 250,238 cells. So the key arm and the three retirement arms are ONE landing, and
  #1993 was right to refuse the key on its own; what it got wrong was pricing the traps as
  unavoidable rather than building the three rungs, each of which is a few lines.
  **The general form, which is the part worth keeping**: a comment that says two sides stay
  consistent *because* one of them cannot answer is a dependency, not an invariant. Teaching
  the silent side to answer is what breaks it, and the grep for the next instance is the word
  "either" in a header.

- **An index cell's aliasing-call retirement is deliberately UNREFINED, and the bluntness is a
  measured position rather than an omission** (2026-08-28, silent-class-inventory-2 D452).
  Everywhere else `callInvalidatesReal` refines by write effect — a callee that only READS
  keeps every narrowing, which is what makes the rule usable rather than merely sound. It
  cannot refine an index cell, because `fnWriteEffects`' summaries are `,`-terminated FIELD
  sub-paths and `placeSubPath` answers `""` for `ys[0] = …`: a callee that nulls the cell and
  a callee that touches nothing record the identical summary, so consulting it would fail
  OPEN on exactly the construct the rule exists for. Matching `ak + "["` and returning true is
  the same choice the `key == ak` leg beside it already makes about a write to the argument
  place itself. The refinement — a distinguished `[]` component in the summary vocabulary that
  `pathHitsAny` can never match against a field path — is filed as D452 and is a refinement,
  not a repair; the cost of not having it is bounded and local (`const t = xs[0]` before the
  call).

- **A REFUSAL IS A MEASUREMENT WITH A DATE ON IT, AND THE ROW THAT NAMES ITS OWN UNBLOCKER
  IS THE ONE TO RE-RUN FIRST** (2026-08-28, silent-class-inventory D207). D207 was refused on
  2026-08-27 for a measured 889-cell loud→silent price and the row wrote down exactly what
  would retire it: *"Closing D181 is what unblocks this row, and the bound is the one line to
  delete."* **D181 closed the next day**, and for a further day D207 kept reading as a live
  refusal because the inventory is not the file the fixer edits. Re-graded unchanged, the same
  one-line lift now costs **zero** — 6,037 census cells loud→`runs`, no `runs` lost, nothing
  into silence. The rule this earns: a refusal that cites a *specific open row* as its cause
  is not a standing decision, it is a subscription, and the cheapest thing to re-run when that
  row closes is every refusal that named it. Grading a citation is also how D461 was found —
  D207 said its other half was "filed as D209", and D209 had closed under a *different*
  witness, so the map spelling had been standing behind another row's ID with no row of its own.

- **A LENIENT MATCH THAT REFUTES ONLY ON FULLY-KNOWN EVIDENCE MUST NOT BE FED IN DEPENDENCY
  ORDER — THE FIX IS A PRE-PASS, NOT A NEW RULE** (2026-08-28, silent-class-inventory D391;
  D-ANONORDER). `anonValueFitsField`'s code-15 arm already refuses to merge two same-fieldset
  literals whose nested field points at different targets, and it was correct and unreachable:
  it can only refute when BOTH target names are known, a name is
  `sNames[structIndexOfObj(inner)]`, and the second literal's nested value was skipped by
  `anonNestNeedsRow` *precisely because* it had no name yet — which is what kept it nameless.
  A circularity, not a missing discriminator. The row's own parked question asked for a new
  one (promote `structIndexOfObjCtxGo`'s `strict` to a real discriminator); that was built and
  refuted — `strict` stays true on both sides here, so promoting it changes nothing. The tell
  that named the real cause was a CONTROL, not a reading: **delete the union declaration and
  the same pair already worked on every compiler**, with separate owner rows in the
  disassembly. The union case differed in one respect only — its arm-claimed nested literals
  are minted late. So when a resolver looks right and fires wrong, vary what it is allowed to
  KNOW before adding to what it is allowed to say.

- **A binding's CELL and its initializer's BUILD are ONE landing, so a destination-driven
  element rep has to reach both rungs or it is a new invalid module** (2026-08-28,
  silent-class-inventory D381). An un-annotated `const lv1 = [{ r: 7 }]` types its list from
  its own elements; `letRefListDestSlot` corrects that from the declared destination the
  binding flows into (`letMapDestShape`'s D203 shape, one container over), and the row that
  filed it prescribed exactly that. What the row did not say is that `collectLocals` picks the
  local's valtype through `letRefListSlot` while `emitLetDeclStmt` seeds the literal's
  construction through `pendingListKind`/`pendingListSlot`: give the destination to one and
  not the other and the binding stores an arm list into a box cell, which is the same
  check-clean invalid wasm at a new offset. `letListBuild` returns the pair,
  and it is one function precisely so the two halves cannot drift. The same rule chose the map
  arm's input: reading the destination map's INTERNED shape (`mvRlSlot[mapShapeOfExpr(…)]`,
  the obvious route and the one `letMapDestShape` uses) answers only after the map's value
  slot exists, so with the literal declared BEFORE the map the CELL half got -1 and the BUILD
  half got the slot — measured, not feared. The shipped arm reads the map's ANNOTATION, which
  the annotation walk interns ahead of both. The rung is a FIND: every slot it returns was
  already interned by the destination's own annotation, so it can move a binding onto an
  existing slot and can never mint one or skip a mint.

- **A loud floor whose whole justification is refuted comes OFF, and the price it was kept for
  is re-measured on every block that ever priced it** (2026-08-28, silent-class-inventory
  D223). Reverses the entry above: `armRecvHoldsBareArm`'s ref-list-element decline is deleted.
  Its stated reason — "the module is already invalid before the read" — is refuted in the type
  section (the inner list is `array.new_fixed` of the `Circle` STRUCT and the outer of that
  list's own wrapper; the construction was well-typed and the decline was stopping emission
  first), and the 24 cells it was kept for were D361's silence rather than its own price. Held
  to the standard the refusal set: D219 priced the decline on blocks B and E, #1995 re-graded
  only E, and the close re-graded **B, C, D and E — 100,014 cells, cell-matched** — for
  **1,329 cells moved, all `loud emit reject` → `runs`, `runs` LOST 0, → silent 0**. Block A is
  not re-graded and the gap is stated rather than implied: no loud→silent move was ever priced
  there. The named set `d223-lift-price` is kept, with its baseline flipped from `loud emit
  reject` to `runs` — a tripwire that fired is worth more as a landed set than as a deleted one.

- **PARENTHESES ARE NOT PART OF A PLACE, and the peel goes at the HEAD of the key rather
  than at its callers** (2026-08-28, silent-class-inventory D352). `placeKeyOf` is the
  checker's narrowing key and has fifteen callers — the member read, the fact collector, the
  assignment retirement, the write barrier, the dead-`??` hint. Teaching each caller to
  `unwrapParen` its own argument was the alternative and is rejected for the reason D222's
  emitter half already paid for: three callers were taught there and the SIXTH read, in the
  key itself, kept the defect alive. `Member` and `OptMember` reach their receivers through
  `placeKeyOf` itself, so one arm at the head covers the node, its receiver and every link.
  **The third arm is a DECLINE and it must land with the other two**: `placeHasOptionalHop`
  is what stops an else-branch refining a place behind a `?.`, and with the key peeling and
  that predicate raw it answers FALSE for `(x?.y)` — a soundness rule sold for 28 cells. It
  moves 0 cells on every derived population; its two witnesses are kept whole.

- **The fifth `arrSpineIs*` twin asks the leaf's DECLARATION, and repeats none of the
  renderer's exceptions** (2026-08-28, silent-class-inventory D362). A declared alias at an
  array leaf is a one-member `TyUnion` in the arena, never its own constructor, so all four
  declared-alias leaf kinds decline all four existing predicates at once.
  `arrSpineIsUnionAlias` gates on `unionAliasDeclNameOfTy` being non-empty and stops there.
  The alternative considered — repeating the numeric-litunion exception the sibling
  predicates' headers warn about (`type Z = 0 | 1` must render `i32[]`, never `Z[]`) — is
  rejected because `tyToNominalNameGo` already short-circuits such an alias to its base
  scalar, so a copy here would be a second home for one rule and the two could drift. The
  claim and the render leg are ONE landing: the leg moves 0 of 322 grid cells, 0 of 1,477
  derived classes and 0 corpus bytes on its own, and without it the intersection leaf the
  claim buys goes straight back to a loud emit reject.

- **`.length` on an unbounded type parameter is ADMITTED, and the disagreement it resolves is
  with `x[i]` rather than with anything about `T`** (2026-08-28, silent-class-inventory-2
  D14). VL has no bounds, so neither operation can be justified from the type alone; what
  decides it is that `checkIndexNode` already admits `x[i]` for every type variable while
  `checkMemberNode` admitted `.length` only for the `?`-prefixed inference hole, and nothing
  wrote down that they should differ. Resolving toward the STRICT side was the other option
  and is rejected because it would refuse `x[i]`, which D3 and the corpus depend on. The
  price is named and paid in MESSAGES, not in silence: seven of fifteen argument reps move
  from a positioned check reject to a positioned emit reject, and `memFloorMsg` makes that
  message say `.length` instead of naming a struct field. **The permissive side is not
  copied wholesale** — `print(x[0])` through an unbounded `T` over a list-of-list is
  check-clean invalid wasm on three reps and is filed as D401 rather than matched.

- **A compiler probe reports through `tErr`, never `print`** (2026-08-28, learned twice in
  one session). A compiler run under `--compiler` has no `__print_*` imports wired, so a
  `print`-based probe build dies with `unknown import: imports::__print_i32__` before it
  compiles anything — and the harness reads that as **reach=0 at every site**, which is
  indistinguishable from "the arm is never reached". Two probe builds were thrown away to it
  while measuring D362. The diagnostic channel is always live, accumulates rather than
  throwing, and prints positioned.

- **`x is T` asks a TAG question, so `assignable` is the wrong predicate for it — a numeric
  WIDENING is not a variant** (2026-08-28, silent-class-inventory D228). The soundness gate on
  `is` asks whether the check type can flow into the receiver's non-null part, which is the
  right question for a STORE and the wrong one for a runtime tag test: the widening lattice
  (i32→i64, i32→f64, f32→f64) is a set of CONVERSIONS, and codegen emits a real instruction at
  each boundary, so the value in the slot is not of the source type and no tag says it is. The
  alternative considered was leaving it to the emitter's `vbHeapIdxOfKind` guards, which is what
  the tree did: the test was admitted, the then-branch narrowed the binding VERBATIM, and the
  emitter either lowered a value-box read for a box the module never minted (a loud reject since
  #1972, a `ref.cast (ref 0)` on dead code before it) or let a dead branch through. Rejected
  because a second error channel doing the checker's job is the shape this gate's own header
  names as a LAUNDER, and because the outcome depended on what ELSE the module declared — one
  unrelated `const h: i32 | null = 3` mints the box and the same line builds. **The price is 44
  programs that ran**, all with an always-false test and a dead `then`; it is a named set
  (`d228-is-widen`) rather than a reason to keep the hole. Same-primitive pairs are never a
  widening, stated in NAMES rather than arena indices so a newtype brand cannot slip through
  identity.

- **A `{`-leading type-declaration body owns its `[]` SUFFIX, at the declaration fork rather
  than at any later reader** (2026-08-28, silent-class-inventory D188). `parseTypeDecl` sends a
  `{`-leading body to the struct path and tested only for `&` and `|` after the closing brace; a
  `[` matched nothing, so `type L = {n: i32}[]` declared the struct `{n: i32}` and the two
  brackets became the next STATEMENT — an empty array literal, accepted silently. The suffix is
  consumed at the fork, ahead of the `&`/`|` continuation, because it binds tighter than both:
  `{a: i32}[] | null` is a nullable ARRAY and the union loop must see `{a:i32}[]` as its first
  member. `atTypeCont` is `parseTypeAtom`'s own suffix test, so the two grammars cannot disagree
  about what a `[]` suffix is, and no newline is skipped ahead of it — a `[` on the next line
  opens a statement, exactly as after any other annotation. The rung MUST NOT land alone: with
  the parser producing an array alias the transparency rule has no arm for, nine programs of
  this family go from a loud check reject to check-clean invalid wasm (`d188-rung-price`).

- **A loud floor over a defect that is silent at the neighbouring spelling is still worth
  keeping, until the defect closes** (2026-08-28, silent-class-inventory D223/D361).
  `armRecvHoldsBareArm` declines a ref-list ELEMENT receiver, and both it and D223 justified the
  decline as "the module is already invalid before the read". That is refuted — lift the decline
  and D223's own witness RUNS and prints the right answer, and the decline costs **828** census
  block-E cells that go loud → `runs` with 0 `runs` lost. It is kept anyway, for the **24** cells
  the lift takes loud → check-clean invalid wasm. The argument for lifting is that those 24 are
  already silent on master one binding away (`const e0 = g1[0]` instead of `(g1[0]).r`), so the
  loudness belongs to a spelling rather than to the class; the argument against, which wins, is
  this programme's own standing rule that loud → silent is a blocker in its own right. The 24
  coordinates are committed so the trade can be re-made in one command the day D361 closes.
  **D361 is now closed, and the re-grade says the trade is free**: the BARE lift still costs
  exactly those 24 (re-measured on `1e598e2b`, set-identical to the committed coordinates),
  and on top of D361's landing the same lift moves 852 block-E cells, all 852 loud → `runs`,
  0 → silent, with all 24 among them. The 24 were D361's silence, not the lift's price.
  **SUPERSEDED 2026-08-28** — the decline is off; see the D223 entry at the top of this
  section for the four-block re-grade that took it.

- **The recorded UNION of a list literal's elements is a JOIN of their SHAPES; the box
  decision is about their ROWS, and the two are not the same question** (2026-08-28,
  silent-class-inventory D361). `arrLitObjElemBoxVariant` — the one home of the
  object-literal widening rule, asked by all three element classifiers — fired whenever the
  arena said the array's element was a non-literal union of two or more members, and then
  widened element 0's variant to that variant's union. Its own header already argued the
  narrower version of this point (a structural field-name scan must not answer a question
  the checker answered) and stopped one step short. `[{ r: {c2:1} }, { r: {s2:1} }]` over
  `type Circle = { r: Shape2 }` joins to `{r:Cir2}|{r:Sq2}` because the two `r` VALUES have
  different shapes, while both literals are the one arm `Circle` by field-name set — so the
  literal minted a box list, a declared `Circle[]` destination wanted the arm's struct, and
  the module was `vl check` rc 0 and refused by the engine. The rung asks the arm's own
  predicate of EVERY element instead of element 0, and declines the widening when they all
  answer one name. It never looks at the destination: **the literal was wrong standing
  alone**, which is what the row's own filed diagnosis ("the fix has to reach the
  destination") had backwards. Its bounds are two or more elements, all object literals, all
  naming the same row — and the last two are load-bearing, measured: dropping "all object
  literals" takes `[{ r: 7 }, c]` from `runs` to a loud emit reject, dropping "the same row"
  stops a corpus fixture compiling at all. **The grid the landing was priced on separates
  none of the three**; only the corpus and two hand-built witnesses do.

- **A narrowing's retirement is split by CAUSE, not by SPELLING — a direct write reads at the
  declared type, an aliased write through a call still refuses** (2026-08-28,
  silent-class-inventory-2 D8). A retired BARE-NAME narrowing has always left the name readable
  at its declared type; the property-PATH spelling refused outright, and the reason on record
  was "a path narrowing also dies to an ALIASED write through a call, which the emitter has no
  relation to detect". That is a true statement about ONE of the two things `npInvBy` records.
  A direct `w.f = e` is a statement the emit walk passes over exactly as it passes over
  `f = e`, so the emit side can retire it and does; the call cause cannot be seen and keeps the
  refusal. Splitting by cause rather than by spelling is what makes the two sides agree — and
  the emitter's Member write-retirement arm is not optional: without it eight scalar-newtype
  cells emit `bare null needs a struct-typed context`, because the checker widened the read
  while the emit stack still held the narrowed rep. **A general rule this instance is worth
  keeping for**: when a refusal is justified by what the emitter cannot see, check whether the
  refusal is wider than the blindness. Here it was exactly twice as wide.

- **What a place ACCEPTS is its storage type even after the narrowing has been retired, and
  asking otherwise made a write-effect summary look like a rep axis** (2026-08-28,
  silent-class-inventory-2 D8). `writeStorageTy` declined for a slot whose `npInvBy` was
  already set. Inside one assignment statement that is an ordering bug: `lt` is read off the
  target BEFORE the right-hand side is checked, so it is the narrowed type; the RHS is then
  checked and an opaque callee retires the path; and the storage question, asked afterwards,
  sees the retirement and declines — leaving the write checked against a type the storage never
  had. The observable was `cannot assign {[string]: i32} | null to {[string]: i32}` when the
  RHS callee's body used a METHOD call and clean when it used an index write, which inventory-2
  filed as a property of the SET rep. Answering for a retired narrowing is also right on its
  own terms: a retired narrowing means the place reads at its declared type from there on.

- **An INDEX place is deliberately not narrowable, and the retirement machinery is written
  against that** (2026-08-28, silent-class-inventory-2 D11/D341). Making `xs[0] != null` narrow
  `xs[0]` takes four checker rungs and buys 72 of 184 cells. It is REFUSED because the rest of
  the system states the invariant it breaks: `writeRetiresNarrowing`'s header reads "An
  unkeyable target (`xs[i] = …`) names no place and retires nothing — and no narrowing can key
  one either, so both sides stay consistent". Keying one breaks all three retirement paths — a
  variable-index write keys `""`, a root rebind misses because the prefix leg matches
  `tgtKey + "."` and never `tgtKey + "["`, and an aliasing call misses because the write-effect
  summaries have no index sub-path vocabulary — and the emitter has no index-place narrowing
  channel at all, so 48 loud rejects become check-clean invalid wasm. Measured price:
  `scripts/silent-sweep/census/d341-index-place-price.json`. **Closing it is a whole landing of
  its own, and a PARTIAL one is strictly worse than today**: every missing part converts a loud
  reject into a silent class.

- **A read that stops being a BOX must stop being one in every classifier that answers for it,
  and "how many consumers would have to learn it" is a count, not an argument** (2026-08-28,
  silent-class-inventory D311). D209 made an un-narrowed code-16 read DELIVER a bare atom where
  its channel predicate fires, and taught `exprUnion` — the classifier every box consumer asks —
  to stop calling such a read a union value. Two functions that answer the same question were
  left behind: `memberUnionReadKind` (the member dual of `unionIdentReadKind`, whose documented
  contract is "the atom KIND this read currently reads as") kept answering `-2` for "a box", and
  `unionNameOfExpr`'s Member arm kept NAMING the union, so a binding over such a read was
  registered as a union binding. Both are now gated on the same `memReadUnboxAtomKind` the read
  site and `exprUnion` ask. `memberUnionFieldNameRead`'s header already stated the rule for the
  WIDENING direction — *the three read classifiers are one decision and must widen together* —
  and this is the same rule in the other direction, which nothing had written down.

  **The entry above this one estimated the cost of that as "every consumer classifier (`print`
  alone reads four) would then have to learn the predicate, and the un-taught ones fail
  SILENTLY". The count was right and the inference was wrong, and the correction is worth
  keeping**: four of the five classifiers `print` dispatches on — `exprIsF32` / `exprIsF64` /
  `exprIsI64` / `exprIsBool` — open with a typed-IR FAST PATH reading the CHECKER's recorded type
  for the node, and the atom this channel delivers IS the checker's type for the node, so they
  were already correct and a Member arm on each measured `ans=0` at 31,062 corpus reaches.
  `exprString` is the exception and it is a principled one: canon SOFTENS a literal union to the
  spelling `string` while its rep is an interned i32 atom, so a fast path there would mis-claim
  it (`letIsString`'s own header refuses the same substitution for the same reason). **The
  number of consumers a contract change touches is measurable before it is argued about — build
  the arm on each, count `reach` and `ans`, and let the ones that score zero stay unwritten.**

- **A UNION BOX's WIDENING is a function, and both ends of the box ask it** (2026-08-28,
  silent-class-inventory D291). `emitUnionCoerce` widens an i32 value into a union whose only
  numeric arm is `i64` / `f64` / `f32`, and an f64 into an `f32`-only one — the STORE's own
  promotion ladder. That ladder is now `unionStoreAtomKind(unionName, kind)` and the
  un-narrowed code-16 READ asks the same function to learn which value box the payload it is
  looking at was put in. **The alternative considered and rejected was to let the read DELIVER
  the atom the box holds** rather than the atom the checker typed the consumers against: that
  is the larger change, because every consumer classifier (`print` alone reads four) would then
  have to learn the predicate, and the un-taught ones fail SILENTLY. Keeping the delivered atom
  as the contract means the conversion is confined to the read, and it is exact — the payload
  can only have been widened FROM the checker's atom, which is what the ladder answering a
  different kind means.

- **A promotion ladder that two sites re-derive is a defect waiting for its second half**
  (2026-08-28, D291). Before this, three places decided which arm of a union a scalar is stored
  under: `emitUnionCoerce` (the full ladder, i64 then f64 then f32), `unionEqAtomOf` (the i64
  branch only) and `memReadUnboxAtomKind`'s condition 3 (plain membership, no promotion at all).
  The i32→f64 half of `unionEqAtomOf` had been missing since the coerce ladder was taught it, and
  the symptom was `runs but wrong value`: `const v: C = { r: 7 }` over `{ r: f64 | null }` made
  `(v).r == 7` silently false. **The rule is not "share the code because duplication is bad" —
  it is that a store and a read of the same box are one decision, and a copy is a place for them
  to disagree that no test names.**

- **Structural identity ignores FIELD ORDER — except for flat types** (owner ruling
  2026-08-19). `{a: i32, b: i32}` and `{b: i32, a: i32}` are the same type, and the
  emitter's shape dedup keys on a sid-SORTED `(field name, field code, element, map-key
  bit, atom bit)` multiset so that order cannot change the identity. Until this ruling the
  property was EMERGENT — it fell out of matching each queried field by name — rather than
  stated, which is why the sort is now deliberate and commented as the rule it enforces.
  **The exception is FLAT types, where field order IS the byte layout**, so a permuted twin
  is a different layout and must not dedup. *(Open: confirm "flat" means the buffer/view
  family, and pin a fixture proving a flat type does not dedup with a field-permuted twin —
  nothing enforces the exception today.)*

- **A declared alias and its inline spelling are the SAME TYPE; the DIAGNOSTIC shows the
  LOCAL spelling** (owner ruling 2026-08-19). `type A = {v: i32}` and a bare `{v: i32}`
  denote one type, and the compiler may merge their rows freely — this is what licenses the
  emitter's arena-keyed row lookups, where two structurally identical rows interned under
  different spellings resolve to whichever comes first. **But a message must render the
  spelling the user WROTE at that position**, not whichever spelling the merged row happens
  to carry: being told about `A` when you wrote `{v: i32}` is confusing, and the merge is an
  implementation fact the reader has no way to know. Owner direction is additionally that a
  reader should be able to DIVE into a spelling's depth — `A` by default, expanded to
  `{v: i32}` on demand — rather than the compiler choosing one level for them. *(The
  local-spelling renderer and the depth affordance are both unbuilt; the merge itself is
  live.)*

- **Fully typed, no `dynamic`.** Types are hidden by aggressive inference, but
  `Unknown`/`Infer` are inference _holes that resolve_ to concrete types — there
  is no gradual/untyped escape hatch. Blueprint: Elixir v1.20 set-theoretic
  types. (A0)
- **`==`/`!=` are structural (by value), and DATA-ONLY.** `{x:1} == {x:1}` is `true`
  — consistent with numerics and strings and VL's value semantics. A function value
  has no structural equality (extensional equality is undecidable; comparing captured
  VALUES would be a third relation nobody has), so `==` on two functions is a CHECK
  ERROR pointing at `===`, and a struct with a function field refuses `==` by field
  name (Go's rule). There is no custom `==` — `function "=="` is a parse error (D46).
  (A15; functions RE-RULED 2026-09-01 — they had compared "by reference" under `==`,
  which was identity wearing the structural operator.)
- **Referential identity is `===`/`!==` — one `ref.eq`, reference reps only.** Owner
  ruling 2026-09-01, ten decisions taken one at a time over `docs/identity-design.md`
  (§0 carries them) and its three-lens critique
  (`docs/internals/identity-critique-synthesis.md`). Operands: struct, list/array, map,
  function value, or a nullable of one. A union of struct arms compares the PAYLOAD,
  never the per-widening-site box (`u === u` must be `true` outside an `is` guard). A
  function is the same iff same table index AND the same captured-environment object:
  `mk(1) === mk(1)` is `false` with equal captures, `const a = f; const b = f; a === b`
  is `true` — the closure struct is per-binding and is NOT what is compared.
  `null === null` is `true`, statically; `x === null` gets a hint pointing at `== null`.
  Scalars, `string` (a value in VL) and any union with a scalar/string arm are check
  errors — one template, three arms, rendered at the user's spelling (`Id`, never the
  erased `string`). Kotlin kept `===` and retrofitted these diagnostics; Dart removed
  it; the choice is made knowing both. Generics: a body's `===` is an inferred
  constraint on `T`, reported at the call on the offending argument like every
  operator. A newtype has exactly its base's identity (the brand is erased);
  cross-brand `===` rejects like every mixed-brand operator. A list's identity is its
  `{backing, len, cap}` header's — §VL.7's header-less rep inherits that as a
  constraint. (A15)
  **Reconfirmed by the owner 2026-11-13**, after the "VL has no `===`" diagnostic
  (DV-1214) had told users otherwise: build `===`/`!==` as ruled, after step 7. `string`
  stays refused — a string has no identity a program can rely on (literal sharing and
  concatenation results are compiler choices), so `===` on it is a check error pointing
  at `==`; any future identity on strings is a named std helper, never `===`. (D15975)
  **Reconfirmed and extended by the owner 2026-11-14:** `==` on two functions is a check error
  pointing at `===`, landing with `===`. The rule is: `==` is refused exactly when both operands
  can hold a function in the same position — a union arm, a nullable's inner type, a record field
  or a list element. `u == 5` and `cb == null` stay legal; `u == v` over two function-holding
  unions is refused (narrow first, or `===`); a list of functions refuses `==` as a record with a
  function field does. Go, Rust, Swift and Haskell reject value equality on functions; JS,
  Python and Java fall back to identity, the reading A15 rejected. (D15975)
- **Keys: `Map`/`Set` keys are STRUCTURAL, and key-eligible = `==`-comparable.** Every
  field kind `==` accepts keys — `f64`, lists, nested structs included; the key hash and
  `==` share ONE lowering (D1017 is why). Consequences recorded rather than
  special-cased, all three in the `Map` header: a struct key holding a NaN is inserted
  and never found (IEEE — Go's behaviour; JS `Map` and Java special-case it, VL keeps
  one relation); the hash folds `-0.0` into `0.0` so `0.0 == -0.0` finds its entry; a
  key mutated after insertion is lost (Java's rule). **`IdentityMap<K, V>` /
  `IdentitySet<K>` are the identity-keyed containers** — separate concrete types with
  `Map`/`Set`'s whole surface, `K` = anything `===` accepts. `{[K]: V}` names the
  concrete map, not a capability (Q1, 2026-09-25, reversing C2), so a signature that
  accepts any mapping writes a bound (the concrete names are annotation-legal and
  `Map<string, i32>()` parses TS-style since A15 item 3 — `Map<K, V>` a long spelling of
  `{[K]: V}`, `Set<T>` its own type per Q2; see "`{[K]: V}` and `T[]` are concrete
  types" below, and the entry after this one for the parse rule). Rep: the existing 7-field map
  struct with `ref.eq` as the probe compare; v1 is a flat scan, and the lazy `i64`
  per-class serial is the optimisation that follows ONLY WHEN MEASURED NECESSARY — the
  API is identical, so nothing waits on it. Identity keys keep their objects alive;
  there are no weak references. (A15)
- **Bare literals default to their base type.** `let x = 0` is `i32`, not the
  singleton `0`; the literal type survives only via an explicit annotation
  (`let x: 0 | 1`). (A16) Refined 2026-09-29, for now: a `let` a bare literal initialises
  takes its type from its deliveries and stores, and such a `const` is its literal at every
  read (see "A literal binding takes its type from its uses").
- **A literal in an f32 context is admitted when f32 holds the best
  representation of what was WRITTEN** — which means the two literal kinds take
  different rules, by force rather than for symmetry. A `.` literal is
  *context-typed*: it is f32 from birth and rounds ONCE at 24 bits (never
  decimal→f64→f32; the two differ, and
  `tests/cases/numerics/f32-literal-single-round.vl` is the witness). Gating it on
  exactness instead would reject `0.1`/`3.14` and leave nothing to admit. An
  INTEGER literal is *exactness-gated*: it denotes an exact integer, so admitting
  one f32 cannot hold would be the silent lossy conversion the lossless-only rule
  exists to forbid. Escape hatches stay one token (`16777217.0`, or `as f32`), so
  the gate removes silence, not reach. Chosen over C/Rust's uniform
  context-typing, which loses the digit without a word. (webcraft P2)
- **`let x = null` is a nullable hole, not the `null` type.** `null` is
  hole-bearing like `[]` (it inhabits every `T | null`), so its `T` is inferred
  from later usage and the initializer contributes the `| null`: `let x = null;
  x = 5` ⇒ `x: i32 | null`. This fills an open hole — NOT a pin violation: VL
  pins _complete_ types (`let x = 7; x = "foo"` errors, no `i32 | string`
  widening), but `null` isn't complete, so assigning into it selects its `T`
  rather than conflicting. Flow-narrowing strips the `| null` on paths where `x`
  is definitely assigned (no null tax on the straight-line case); an
  unconstrained `let x = null` resolves to `null`. Chosen over the
  consistent-but-annotation-heavy alternative (exact `null` type, write
  `let x: T | null = null`) so the conditional-assign idiom
  (`let x = null; if c { x = f() }`) works annotation-free. `null` is the one
  scalar literal treated as hole-bearing. (A-infer-null)
- **Uninitialized `let x` / `let x: T` is non-null + definite-assignment-checked,
  not implicitly null.** A read where `x` is not provably written on every
  preceding path is an error ("used before assigned"); the declaration itself is
  fine — the _reads_ are gated. Chosen over implicit-null (which would tax every
  declare-then-assign binding with a sticky `| null` and null-check noise) and
  over mandatory initializers (a dummy `= 0` masks the forgot-to-assign bug that
  definite assignment catches). Closes a live soundness gap: today
  `let x: i32; return x` compiles and returns a silent `0`. Reuses the
  CFG/narrowing machinery the `is`-guards already need. So the three let-forms
  are distinct: `let x = null` (nullable, initialized), `let x` / `let x: T`
  (non-null, must-write-before-read), `let x = expr` (type from `expr`).
  (A-definite-assign)
- **Literal unions are the enum idiom — no separate `enum` construct.**
  `0 | 1 | 2`, `"expense" | "reimbursement"`. (A16)
- **`?.` is null-only.** Optional chaining guards `null`, not a union variant —
  a value-union arm (`foo: i32 | {x}`) is discriminated with `is`. So a `null`
  result always means "the receiver was null," never "wrong variant." (A5)
- **Bodyless `type Point` is a clean error.** A bodyless `type` decl is a
  diagnostic, not a silent self-referential alias. (A14)
- **A nominal type is `type N = new B`, and it is ERASED.** `new` is a
  CONTEXTUAL keyword (only after a `type` declaration's `=`), so it stays a legal
  identifier everywhere else. The brand is a checker-side arena-index sidecar —
  the arena stays structural — and the emitter never learns the name, because
  canon's alias-transparency arm has already rewritten the annotation to its base
  by the time it runs. So a newtype has NO wrapper, NO private heap type, and no
  emitter file knows it exists. A syntactic LITERAL is brand-polymorphic (it has
  no prior identity to confuse); a VARIABLE needs `as` in either direction;
  same-brand arithmetic keeps the brand and a mixed pair rejects. This
  deliberately does NOT take the forward-compat seam below: injecting nominal
  identity into `repCanonKey` would cost a wasm type per declaration and break
  the byte-identity that IS the zero-cost claim. That seam stays right for a
  future OPAQUE type that needs runtime identity.
  (A14 / webcraft P1.5 → `docs/internals/newtype-design.md`)
- **Object-literal field-value mismatches are errors, except behind an alias
  leaf.** `ensureType`'s `Object` case raises on a wrong-typed field value
  (`{ value: i32 }` given `"x"`). It stays lenient _only_ when the
  expected/actual field type resolves to a user-`type` alias leaf (a `Type`
  wrapper) or `Never`: an object literal is a bare `Object`, so checking it
  against a recursive alias arm (`left: Tree | null`) hits the
  `Type`-vs-bare-`Object` false-negative the A11 traversal depends on, and
  `Never` is an upstream-error placeholder. Tightening only the non-alias-leaf
  case closes the soundness gap without re-introducing infinite recursion on
  self-references. (A12)
- **Type negation is `!A`, not `not A`; the negated guard is `x !is T`.**
  Surface syntax for the intersection/negation algebra: `A & B` (intersection,
  binds tighter than `|`), `!A` (negation, prefix, binds tighter than `&`), and
  `x !is T` (negated type-guard). Rationale: VL already chose `!` over the `not`
  keyword for boolean negation (B10), so a single negation token across values,
  types, and guards keeps the surface consistent and reintroduces no `not`
  keyword. `x !is T` follows Kotlin's `!is` (negate the operator) over C#'s
  `is not` / `is !T` — it reads cleanly and stays `!`-consistent; it desugars to
  the existing `is` node with a `negated` flag and mirrors `is` narrowing
  (then-branch subtracts `T`, else-branch narrows to `T`). Surface type negation
  is rare across languages (TS has only the named `Exclude<A,B>`; set-theoretic
  systems write `¬t`/difference internally) — Whiley is the main precedent for a
  `!`-style negation type. (A3/A4)
- **`const` = immutable binding, `let` = reassignable (JS/TS semantics),
  enforced.** `const x` cannot be rebound (`x = …`, `x++`/`x--` are errors);
  `let x` can. This corrects an earlier inverted state where `const` was the
  reassignable form and immutability wasn't enforced at all. Rationale: match
  the overwhelmingly familiar JS/TS meaning rather than surprise every newcomer.
  **Binding mutability is a distinct axis from data mutability:** `const`
  governs only whether the _name_ may be rebound — the data behind it may still
  mutate (`const o = {…}; o.x = 2` and `a[i] = …` stay legal). Read-only data
  and deep immutability ride a separate axis (A9 `readonly` + immutable value
  types like strings), not the binding keyword. Follow-up: the `prefer-const`
  lint (PR #75) must be re-pointed to flag an unmutated `let` (suggest `const`)
  once both land.

- **`void` is a real type in the lattice — a unit type wearing the `void`
  spelling — and it is NOT `null`.** The keyword stays (no churn, and it reads
  as every C-family author expects), but the checker treats it as a type with a
  single value rather than a marker for "no type". Four consequences, ruled
  together because they are one root: (a) `return <void expr>` is legal in a
  void function and lowers to `expr; return`; (b) a function value is
  **covariant in a void return** — `() => i32` is assignable to `() => void`,
  i.e. a caller may discard a result; (c) a type parameter may instantiate at
  void, and the monomorphizer emits an empty result for that instance; (d) void
  stays **non-storable** — no `void[]`, no `void | i32`, no void map value.
  Chosen because languages that make void a keyword instead of a type (Java,
  C#, C++) all grow the same hole at generics and then need a `Void`/`Unit`
  patch, while the ones that made it a real unit type (Rust `()`, Kotlin/Scala
  `Unit`, Swift `Void`) need no special case anywhere — and VL had already hit
  the Java hole (`function call<T>(f: () => T): T { return f() }` at `T = void`
  was `vl check`-clean invalid wasm). Explicitly NOT unified with `null`:
  `T | null` is the absence idiom in the errors-as-values design, so a void
  function returning `null` would make `if writeFile(p) == null` look like a
  failure check that is unconditionally true. (d) is what #1435's `void | i32`
  join gate was already enforcing; it stays, and its justification becomes
  "unit has no representation" rather than an ad-hoc refusal. Point (b)
  retires the `done()` wart — `beforeEach(() => { hits = hits + 1 })` failing
  with `expected () => void, got () => i32` — without disturbing the
  assignment-is-an-expression rule below, which is what produces the `i32`.
  (#1435, ROADMAP `:746`) (d) covers every written annotation, a result
  annotation included: a written `T | void` parameter, binding, field or result
  is refused, pointing to `T | null` (owner, 2026-10-24, D12467).

- **Variance and exactness: inferred, with no annotation surface in v1.**
  Parameters are Inexact by default and values Exact (A8); `Readable`/
  `Writable` are applied automatically during parameter inference (A9), with no
  spelling an author writes. The defaults are the owner's own, from
  `docs/guide/language-todo.md:15-20`; what is decided here is the **surface**
  (none) and the **migration** (nothing to migrate). The migration half was
  settled by measurement rather than preference: the population of programs an
  A9 tightening could break is empty of *working* programs. Every container
  subtype→supertype passing shape is already in a failing column — the struct
  width family (`Cat[]` → `Animal[]`, writing body, read-only body, or an
  un-annotated source) is a loud reject behind #1456's width gate, and the
  union-widening family (`i32[]` → `(i32|null)[]`, `K[]` → `string[]`) is
  `vl check`-clean invalid wasm in BOTH directions. So A9's Writable half only
  moves cells up a column (check-clean invalid wasm → loud reject) and harms
  nothing, while its Readable half is blocked on **representation**, not on
  this ruling: `peek(xs)` reading an `i32[]` as `(i32|null)[]` is sound, the
  checker already agrees, and the emitter cannot express it (different WasmGC
  array types, no conversion). An annotation is wanted later, for one reason
  worth recording so it survives: with inference alone, variance is a property
  of a function's BODY, so adding a `.push` to a body silently breaks every
  caller and the error lands at the call site rather than at the change. That
  is an API-stability argument that only bites once there are cross-module
  consumers, and the annotation is additive, so it waits. (A8, A9)

  **WHICH HALF IS THE WORK, MEASURED 2026-08-31 (silent-class-inventory D773 /
  D774).** The migration sentence above is right and has been read as though it
  made `Writable` the half worth building first. It is not. Of the 80 corpus
  cells `goal-scoreboard.py` attributed to array covariance on `b7d5e593`,
  **exactly 2 contain a store or a `.push` anywhere in the program**; the other
  78 are read-only, and adding a store to one of them changes neither the
  message nor its position (`d774_k1k2_{nostore,store,param_store}` are the
  identical positioned emit reject). So `Writable` reaches 2 of 80 — both of
  them clause-1 traps, which is exactly why it is still worth building — and
  **`Readable` is the other 78.** The Readable half's blocker is unchanged and
  now has a witness rather than a description: `const a: Circle[] = […]` then
  `const b: Shape[] = a`, reading only, is `vl check` rc 0 and an invalid
  module. And the copy this ruling calls unavailable is unavailable only on the
  WRITABLE side: for a read-only destination an element-converting copy is
  indistinguishable from the alias, because no write through either handle can
  observe the difference. D661B's refusal of a converting copy — "gives one
  destination a private list, which no other list assignment in the language
  does" — is a statement about a writable destination and does not reach a
  readable one.

  **BUILT 2026-08-31 (silent-class-inventory D791), AND THE SURFACE IS STILL NONE.**
  The `Readable` half above is no longer blocked: an element-CONVERTING COPY landed
  in the emitter and a whole-program write scan licenses it, closing **63 of the
  family's 76 corpus cells** — `runs` 4,250 -> 4,313 of 7,262, `goal-scoreboard.py`
  79 -> 16 against the goal, 0 `runs` lost, 0 cells into any silent class. Nothing
  an author writes changed: there is no new syntax, no migration, and no annotation,
  exactly as this ruling requires. Three corrections it earns:

  * **The blocker was REPRESENTATION and it was not WasmGC's to remove.** The
    sentence above says the emitter "cannot express it (different WasmGC array
    types, no conversion)", and the reason no `(sub …)` edge can be built is worth
    stating rather than leaving as a fact about today's emitter: a **mutable array
    is INVARIANT in WasmGC**, so #2040's structural width subtyping cannot relate a
    `Circle[]` backing to a `Shape[]` one no matter how the element types are
    declared — and a union BOX is not a width supertype of its arm in any case. A
    copy is not one lowering among several; it is the only one.

  * **The LICENCE is what a copy needs, and it is a whole-program property.** The
    copy is sound exactly where nothing writes through either handle, so the
    inference is not per-binding: a write in ANY function, through ANY alias, is the
    write that observes the divergence. What shipped is rep-scoped and whole-program
    ("does anything in this program store into, push to, or clear a list whose
    element rep is this row"), which is conservative — it declines a legal program
    whose write is to an unrelated list of the same element rep. That is a residual
    clause-2 gap, filed as D791/D793 rather than described as the ruling's intent.

  * **`Writable` is still unbuilt, and it now has a predicate rather than only a
    name.** The four cells it would reach are D793. What that row adds to the
    migration argument above: the write scan computes the right question at the
    wrong granularity — declining a LOWERING on a rep-scoped answer costs nothing,
    but REFUSING a program on one is a false reject, so the `Writable` rule needs a
    per-value analysis this landing did not build.

  **`Writable` BUILT 2026-08-31 (silent-class-inventory D821/D822), AND THE SURFACE IS
  STILL NONE.** Both halves of A9 are now real. A covariant list assignment whose value
  is WRITTEN THROUGH is a positioned CHECK reject naming the write; a read-only one takes
  the converting copy. Nothing an author writes changed: no syntax, no migration, no
  annotation. `goal-scoreboard.py` **14 -> 5** against the goal on the 7,279-cell corpus
  (clause 1 **10 -> 3**), `runs` 4,332 -> 4,335, **0 `runs` lost, 0 cells into any silent
  class**. Four things this half earns:

  * **The per-value analysis the bullet above asked for is a NAME-BASED ALIAS CLOSURE
    with a WHITELIST accounting pass, and it is three-valued.** 0 = nothing writes this
    value, 1 = something does, 2 = it escapes through a form the closure does not model.
    Only 1 refuses; 2 keeps the rep-scoped decline, i.e. master's behaviour. **A false
    reject is the one outcome clause 2 rules out, so an unknown is never a refusal.**
    Name-based is a sound over-approximation here — merging two same-named bindings only
    ENLARGES the set — which is why it needs no scope stack, unlike D661's destination
    scan where merging produced a wrong answer.

  * **THE RULE IS NOT `assignable`'s COVARIANCE, AND THE GRID SAYS WHY.** A written-through
    covariant assignment whose every declared handle demands the SAME element storage is
    SOUND and runs today: the literal is built at the box and all the handles alias it, so
    the store is visible through every one. `d741_w4_same_union` and `d741_w5_no_narrow`
    are those programs. `Writable` therefore fires only where the value has to be stored
    TWO ways — a boxed union element and a plain struct row — which is co-extensive with
    "a converting copy is needed". Dropping that gate is array invariance in miniature: it
    buys two clause-1 traps and costs those two running cells, measured, and is refused
    (D824).

  * **`Readable`'s SEVEN delivery forms were seven `let`s.** A module GLOBAL is an eighth:
    its cell is `globalRefListSlot` and its initializer is lowered by the synthetic start
    function, so D773's own read-only witness at MODULE scope was `vl check` rc 0 and an
    invalid module while the function-scope original ran (D822). A const global's init is
    a wasm constexpr and cannot carry the copy loop, but a global whose init reads another
    global is non-constexpr by construction and always runs in the start function.

  * **THE CLAUSE-1 WITNESS D661B FILED IS CLOSED BY THIS HALF.** That row's `poison(a)` —
    a `Circle[]` passed to a `Shape[]` parameter whose body stores — was the live soundness
    violation no corpus cell reached, and it is now refused at the call. The row's own
    conclusion stands unchanged: for a written-through pair no lowering is correct, and the
    rule belongs in the checker. What it could not price was a rule that says so without
    also rejecting the read-only pass.

  **THE SURFACE IS NO LONGER NONE, FOR ONE CONSTRUCTOR: `readonly T[]` (owner ruling
  2026-09-06, D1686/D1687).** A read-only list view — covariant in its element, invariant
  when mutable, and SHALLOW: it forbids writes to the list's own shape (`push`, `pop`,
  `clear`, index assignment) and says nothing about an element's fields, as Kotlin's `List`
  and C#'s `IReadOnlyList` do. Four things decide the design and are worth keeping:

  * **A FLAG ON `TyArray`, NOT A `Ty` VARIANT.** `TyArray = { aElem, aRead }`. A variant
    would owe an arm in eighteen `TyArray` ladders and in every `_`-less `match` over `Ty`,
    and `scripts/ladder-sets.vl` re-derives the closed set from the `export type` and would demand
    each one. A flag is invisible to every ladder that does not ask.

  * **`repCanonId` IGNORES IT, SO A VIEW IS THE SAME VALUE.** No copy, no new heap type, and
    byte-identity for every module that does not spell the marker — measured at 2,545 of
    2,545 buildable `tests/cases` modules. `canonEmitTypeNames` strips the marker, so the
    emitter's vocabulary is the list's alone and no rep-keyed table grows a second row.

  * **THE ONE ASYMMETRY IS WHAT MAKES IT A VIEW.** `T[]` -> `readonly T[]` passes;
    `readonly T[]` -> `T[]` is refused at every position. Without that, one binding launders
    every write the marker forbids, and the marker means nothing.

  * **AND THE REFUSAL HAS A POSITION THAT IS NOT THE RECEIVER'S.** An un-annotated type
    parameter (`function grow<T>(xs: T) { xs.push(1) }`) is re-typed as a freshly synthesized
    MUTABLE list, and nothing re-checks the argument against that synthesis — so `assignable`
    never sees the view and the write lands. The write is filed on the hole and the PIN
    refuses a view, keyed by the OWNING FUNCTION: a declared type parameter's hole is named
    `T`, so three `<T>`s share one row and a name-only key is a false reject. The mutable
    controls and every read-only use of the same hole are unmoved.

  * **IT ROUTES THE READ-ONLY PROOF THROUGH THE TYPE.** The `Readable` half's licence is a
    whole-program alias closure, and D1686/D1687 are the two shapes where it cannot find a
    handle — a nameless call result, a callee whose parameter list the program does not
    spell. A `readonly` parameter needs no handle: nothing may write through it, so the
    closure ends at that edge rather than guessing. Both rows close as DESIGN with their
    filed refusal intact at the mutable spelling, and the refusal names the spelling that
    works. A9 stays the general rule (inference, and the other constructors); this is one
    constructor's spelling, built so A9 can subsume it.


- **BOUNDS ARE ANNOTATIONS, AND THE CHECKER'S OWN COLUMN WAS REFUSED ON A MEASUREMENT**
  (2026-09-01, constraints phase 1). A `<T: Showable>` bound is stored as a `TypeRef` NODE
  index on two sparse side tables in `ast.vl`, not as a checker-recorded shape — because
  `silent-class-inventory` D976 measured that the column the checker writes for an inferred
  parameter shape does NOT survive into emit, and a bound must (the monomorphizer re-resolves
  each instance's member calls). An annotation survives, and three existing mechanisms then
  carry the feature for free: the module merge renames it through `modRwType`, its spelling
  tree writes back through `tsToName`, and `vl fmt` recovers it verbatim from source.
- **SATISFACTION IS THE EXISTING CALL RESOLUTION, ASKED AT BOUND-CHECK TIME** (2026-09-01).
  `{ m(A): R }` means "`x.m(a)` type-checks with result R" — field first, then a UFCS free
  function — so no second satisfaction judgment exists to disagree with the first. A method
  member is stored as the plain function type of the CALL (`(A) => R`, no receiver slot),
  which is why a zero-ary closure field satisfies a method bound by ordinary assignability
  and a UFCS-satisfied value does not satisfy a field bound: the directionality falls out of
  the representation instead of being enforced anywhere. Measured on the pre-change seed:
  `x.toString()` inside a generic body already checked, monomorphized and RAN — the emitter
  needed nothing, and the whole feature is the judgement the emitter never asked for.
- **A BOUND IS NOT A TYPE, AND THAT IS A DESIGN RULE WITH A SENTENCE** (2026-09-01). A bound
  alias registers in its own table, never in `cUserTypes`, so it has no arena entry to be
  spelled with in value position; `{ m(): R }` there would be an existential needing dynamic
  dispatch, which monomorphized VL has deliberately not built. Both annotation routes (the
  rendered-name arm and the spelling-tree arm) raise the identical refusal, because a design
  rule enforced on one route only is one a re-render walks around.
- **COHERENCE KEYS ON `tyToStr`, BECAUSE THE TYPE ARENA HAS NO IDENTITY TO KEY ON**
  (2026-09-01). The plan said "key by interned identity, never by rendered spelling". `addTy`
  appends unconditionally — `mkArrayTy(TY_I32)` twice gives two indices for one type, and the
  only dedupe is `annotNameMemo`, keyed on SPELLING and bypassed whenever a type-param
  environment is live. So the key is `tyToStr`, the CHECKER's renderer, whose contract is that
  `tyEq` is exactly its string equality and which folds nominality in. It is not `canon`, the
  emit-side spelling-dependent renderer that warning was about.
- **BOUNDS CHAIN BY SUBSUMPTION, NOT BY DEFERRAL** (2026-09-01). Every other generic-body
  constraint in the checker defers to the call-site pin; a bound must not. When the argument
  is another generic's type parameter there is no instantiation type, but the demand is still
  decidable — does the caller's bound grant what the callee's needs — and deferring instead
  left `describe<T: Showable>` relayed through an unbounded `twice<U>` as check-clean invalid
  wasm. Deciding it statically also puts the error on the declaration that is wrong.
- **A BOUND HAS NO `Self`; IT NAMES THE TYPE PARAMETER IN SCOPE** (2026-09-01). A bound's
  member types are ordinary annotations resolved where the bound is USED, with the function's
  type parameters live, so `{ eq(T): boolean }` already means "takes another one of me". The
  consequence is accepted rather than papered over: a bound ALIAS body resolves in its own
  scope, so an alias naming `T` fits `<T: …>` and not `<U: …>`, and the refusal hands over the
  inline spelling. F-bounded generic bound aliases are not in phase 1.
- **A SET OF FUNCTIONS IN ONE SLOT NEED NOT RETURN ONE TYPE** (2026-11-11, orchestrator ruling
  on D15791, recorded 2026-11-12 with D15225). `every function a call through X may run must
  return one type` was a soundness guard, not a language contract: an un-judged call through a
  slot of differing results built one closure and trapped (D15221). A call through a slot whose
  members' results differ instead keeps the set and dispatches on the member id, its result the
  join of theirs; the refusal stays only where no dispatch is built yet.

## An object literal a union arm's field-name set MATCHES is not thereby a union BOX — and the row it gets is gated on the OWNER, not on the literal

`collectAnonShapes` mints an anonymous struct row for every object literal that names no
declared struct. It skips one that `objVariantName` claims, on the reading "this literal
will be boxed into the union, and a row would make `emitObjLitNode`'s `structIndexOfObj` arm
build a bare struct where a `{tag, value}` box was expected". That reading is right about
the literals it was written for and wrong about the question it asks: `objVariantName` is a
GLOBAL scan over every declared variant with no context at all — its own header says so, and
`unionArmVariantForObj` exists because of it. It answers *some union arm somewhere in this
program has this field-name set*.

The gap that opens is a nested literal. In `const c = [{ r: { c2: 1 } }]` beside
`type Shape2 = Cir2 | i32`, the checker types the inner `{ c2: 1 }` as the inline shape
`{c2: i32}` — measured, not assumed — and nothing boxes it: it is the field value of an
anonymous literal whose field type IS that shape. Denied a row, it leaves
`anonFieldElemName` with `""` for the owner's code-15 field, so the OWNER declines too, and
a program whose only ref-array-shaped type is that list interns nothing at all. That is
silent-class-inventory D179 and D227.

**The rule taken: rescue the literal when its OWNER is itself getting an anonymous row, and
only when the owner's row would be MONOMORPHIC at that field.** Both halves are load-bearing
and the second was found by measurement, not by review.

- The owner test is what keeps a genuinely boxed literal on the box path. A literal the
  context adopts into a union (`const x: U = { r: { c2: 1 } }`) has an owner that
  `objVariantName` claims, or one that matches a declared row, and neither is an
  anonymous-row candidate.
- The monomorphism test is what keeps a LOUD REJECT from becoming a SILENT CLASS.
  `structIndexOfObj` matches a literal to a row by field-NAME set, so two owner literals
  that share a set and disagree about the nested layout cannot both have an anonymous row:
  the second matches the first's and builds a union box into a field typed as the first's
  nested struct. Without the test, census block D moved **16 cells from `loud emit reject`
  to `check-clean invalid wasm`**. That is the worst trade this project makes, and the
  reason the condition is not an optimisation.

**Why the fix is not in `collectS`.** The state D179 is missing really is the `sNames` row
`collectS` withholds from a union arm — declare a non-variant twin of the arm's layout, even
unused, and the whole program runs on master. But interning the arm as a standalone struct
re-shapes every union program (the arm's variant struct and the standalone struct are
distinct heap types by design, and `structIdxMatchesVariantIdx` exists to bridge them).
`collectAnonShapes` is the pass whose job is exactly *supply a shape when no declaration
does*, so that is where the missing row belongs.

**What is deliberately NOT done.** Making the polymorphic pair work needs
`structIndexOfObj` to discriminate a code-15 field by its TARGET rather than by the field
name alone. The bookkeeping is already there — `structIndexOfObjCtxGo` computes a `strict`
count beside its lenient one — and it is used only as an ambiguity tiebreak, deliberately,
to keep the lenient resolution byte-identical. Promoting it is a separate landing with its
own price. `docs/internals/silent-class-inventory.md` D391 is the pin that will say whether
it worked.


## Memory, runtime & object model

- **AN `extern function` IS PICKED UP BY THE COMPILE, AND THE IMPORT SECTION IS THE MANIFEST**
  (2026-09-05, owner ruling: *"Externs should be enforced in terms of the invoker HAVING to
  implement them somehow. But I don't think they should have to be restricted to just one file
  or stated in a config or the build tool; they should automatically be picked up via
  compile/run etc."*). So there is no `extern` block, no manifest file and no build-tool flag:
  a declaration in ANY module is collected into the wasm import section, under the `extern`
  namespace (std's floor keeps `imports`), and the engine's own link step is the enforcement.

  Three consequences that are decisions rather than mechanics. **The LINK name and the VL name
  are two different things.** The link name is what the import section carries, so it is one
  flat program-wide namespace — forced by the section holding exactly one entry per name, and
  the rule C, Zig and Rust `extern` blocks have; so two modules may declare one extern (no
  diagnostic, one import) and a disagreement is a check error at the second declaration. The
  VL name is an ordinary module binding, mangled by the merge, so `export` on an extern is
  ordinary visibility (owner ruling, 2026-09-05: *"export extern makes sense to me if you want
  to just define all the types in one place then everywhere else you just import by name"*) —
  one module owns the host boundary, everyone else imports the names with no re-declaration,
  and a non-exported extern is unspellable elsewhere. **The alternative — refusing `export
  extern` — lost**: it read the link name as *the* name, and it bought nothing, since `export`
  here publishes a VL name and never a wasm one (an exported extern adds no export-section
  entry, so a host-callable shim stays a separate feature either way). **Only scalars
  cross** (`i32 i64 f32 f64 boolean`) — measured, a `u8[]` crosses to wasmtime, which reads GC
  objects, and is opaque to a browser, which cannot build or read one, so admitting it would
  make a declaration link natively and fail in the browser it was written for; bytes travel as
  a `Buf`'s `base` and `length` into the `memory` the module already exports. **Every DECLARED
  extern is imported**, called or not — the manifest reading of the ruling, and what this tree
  already does for `std:fs`, where importing `readFile` alone emits seven fs imports.

  Full argument, the JS loader shape, and why std's own floor is NOT migrated:
  `docs/internals/extern-design.md`.

- **AN EXTERN STATES ITS RESULT, `: void` INCLUDED** (2026-09-22, owner ruling on plumb's PL-013,
  D1997). `extern function g(a: i32): void` is a wasm import with an empty result list, and a
  call to it is a statement: using its value where one is required is the check error a void
  `function` gets. An extern with NO return type is a check error naming the fix — a `function`
  infers its result from its body, and an extern has none, so a missing annotation cannot be
  read as a choice. (The first design read it as a void import; the call lowering never agreed,
  and the program built invalid wasm.) `void` is legal in the return position only, never as a
  parameter. **The old refusal of `: void` was not a decision**: the return annotation went
  through the parameter whitelist (`externScalarTy`), whose message is about bytes and `Buf`, so
  `void` was rejected incidentally rather than because a result-less import was unwanted. Two
  declarations of one link name that disagree (`: void` beside `: i32`) stay refused by the
  existing link-signature rule.

- **A `string` is UTF-8 BYTES behind a slice header, and the surface is
  BYTE-INDEXED.** `s[i]` is a byte (0–255, O(1)), `.length` is the byte count
  (O(1)), `slice(a, b)` takes byte offsets and returns an O(1) view; code points
  come from `for cp in s` (a UTF-8 decode with a variable stride), `s.cpAt(i)`
  (O(1), at a BYTE offset) and `s.cpLen()` (O(n), named so the cost is visible).
  `s.bytes()` is the storage as a `u8[]`, `s.isCharBoundary(i)` an O(1) bit test.
  This puts VL in the Go/Rust camp and was taken on measurement, not taste: a
  census of `compiler/*.vl` found **zero** true random-access indexed string
  reads (63% sequential, 29% length-relative, 8% constant), so code-point
  indexing's whole purpose — O(1) access by character — had no demand, while its
  price was an ASCII fast-path flag and an **O(n²) indexed-loop cliff** that
  triggered on exactly the input an English-speaking developer never tests.
  Validity is **Go-lean**: no boundary validation, slicing off a character
  boundary is legal, and a malformed sequence decodes leniently to U+FFFD —
  never a trap, never a rejection. `fromCodePoints` SUBSTITUTES U+FFFD for a
  value with no UTF-8 encoding (a lone surrogate, out of range, negative),
  because the storage cannot hold one and dropping it would change `.length`
  undetectably; `print` agrees with it rather than dropping. Measured: 40 M live
  ASCII characters cost 161 MB of backing before and 44.6 MB after (3.6×, 4× on
  the character payload alone). (`docs/guide/strings-design.md`, Stage 2c)
- **Allocation = WasmGC.** Heap values (closures, objects, arrays, strings) are
  WasmGC structs/arrays; linear memory is an opt-in escape hatch;
  escape-analysis stack allocation is a later optimization. Lean on binaryen's
  Heap2Local rather than hand-rolling SROA. (B1)
- **No second, self-managed object model — linear memory stays ONE scoped tier.**
  A linear-memory heap would unlock what WasmGC structurally forbids (SIMD over
  bytes, inline aggregates, slices-as-views, explicit free), but it costs a
  hand-written tracing collector plus a shadow stack on every call (wasm cannot
  scan a frame's locals for roots) and it retires the wasm validator as VL's
  memory-safety proof — today an emitter type confusion is a loud invalid module.
  A whole-program "own memory" mode would also double the corpus/fuzz/fixpoint
  surface for a mode almost nobody would pick. The scoped alternative (a `Buffer`
  escape for FFI/SIMD/bulk-I/O inside a GC program) gets most of the win for one
  type. The one argument that WOULD justify a real second backend is running on
  non-GC engines (WAMR/wazero/wasm2c) — a distribution call, not a perf one.
  (`docs/internals/memory-gc-design.md`)
- **The collector is a RUNTIME knob, never language surface.** `vl run` defaults to
  the engine's tracing collector; `$VL_GC` (`auto|tracing|refcount|none`) overrides
  it. Deferred reference counting — the previous default — is ~21× slower on
  allocation-heavy code and, because it cannot reclaim cycles, holds ~175× the
  memory on cyclic garbage. An env var rather than a `--gc` flag because the engine
  is built before any guest code runs and all `vl` flag parsing lives in the guest.
  Nothing in a `.vl` file may depend on the choice: a module shipped to a browser
  gets whatever that engine provides. The compiler's own null collector (one-shot
  batch work) stays internal and is NOT routed through the knob.
- **Keep binaryen (unlike antlr4).** Pure WASM/JS, does the IR/validate/optimize
  heavy lifting, and is a library binding that does _not_ block self-hosting —
  it stays for the TS compiler. (Track B)
- **Struct heap-type identity is STRUCTURAL: structural twins share one WasmGC
  heap type.** VL is structurally typed — `type A = {v:i32}` and `type B = {v:i32}`
  are THE SAME type (the checker accepts a `B` wherever an `A` is expected), so they
  MUST share one heap type. Minting a distinct heap type per declared alias was an
  active soundness bug: a `B`-value flowing into an `A`-typed slot emitted an
  un-instantiable module (`expected (ref $A), found (ref $B)` — the checker accepted
  it, codegen produced invalid wasm). The emitter now dedups struct slots by the
  cycle-terminating canonical key `repCanonKey` (full traversal; de Bruijn back-edge
  tokens make recursive twins `type L1={n:L1|null}` / `type L2={n:L2|null}` share a
  key), guarded by an emitter field-CODE match so a key collision whose emitted
  LAYOUT would differ (an atom-backed litunion field vs a string one) never merges.
  Each alias keeps its own `sNames` entry and field table (so diagnostics still read
  the declared name); only `sHeapIdx` collapses — twins get one heap-type index
  (`sTwin`, built in `buildStructTwins`). Non-twins (`{f:i32}` vs `{f:i64}`) keep
  distinct keys and slots. This SUPERSEDES the earlier nominal-slot framing: nominal
  names are a WasmGC implementation detail (heap types need names), not semantics.
  A14 forward-compat: a future nominal/opaque type opts OUT of dedup by injecting
  its nominal identity into `repCanonKey`, giving it a unique key and a private heap
  type — no other change needed. (structural slot dedup, roadmap Next#1)
  The same dedup extends to the REF-LIST table: a ref-list's (backing, wrapper) pair
  is structurally uniform across element kinds, so two slots resolving to the same
  element heap (`A[]` and `B[]` after struct dedup) emit identical pairs and share
  one wrapper (`rlTwin` → shared `rlBackIdx`/`rlWrapIdx`) — fixing the same
  invalid-wasm crossing one list level up (a `B[]` passed where an `A[]` is
  expected). The map-array element and any unresolved element stay unique (the
  map-struct index interlock); non-twins (`i32[]` vs `i64[]`) keep distinct element
  heaps and wrappers. (structural slot dedup, ref-list layer)
  The dedup is CANONICAL, not just nominal: an INLINE-SHAPE slot (a `{v:i32}` field
  shape `collectNestedFieldShapes` interned BEFORE its declared twin existed) keys
  into `buildStructTwins` by resolving its spelling through the checker's name
  grammar to the same `repCanonKey` vocabulary, and a shape SPELLING with no
  `sNames` entry of its own (deduped onto the declared struct at intern time)
  resolves through the layout-guarded structural bridge (`structIndexOfTypeName`,
  tightened with the field-TYPE compat check) at the ref-array classification /
  element-heap / twin-sig sites. Lookup follows the same nominal-fast-path,
  canonical-fallback pattern: `rlSlotByName` falls back to the slot whose element
  is a canonical-key + field-code layout twin (`repStructSlotsTwin`) with matching
  `| null` niche parity. The bridge is GATED on a DECLARED twin (`nameIsStructDecl`):
  a spelling matching only an anonymous-literal shape keeps its loud reject — the
  union-arm narrow machinery it would newly enter still mis-lowers an inferred
  closure-call binding's read (roadmap repOf item (d)). (structural slot dedup,
  ref-list canonical layer)
  The MAP-VALUE table joins the same discipline. A map-value slot's 7-field map
  struct varies ONLY in its vals-list wrapper, so slots whose VALUE types are
  layout twins share one `mvMapTypeIdx` (`mvTwin` — `repMapValSlotsTwin`: the
  canonical value key via `repNameCanonKey`, guarded per value KIND by the layer
  that owns the rep — `repStructSlotsTwin` for struct values, `rlSlotsLayoutTwin`
  for list/nested-map values, kind identity for the singleton scalar/string/box/
  closure vals lists). The vals ref-list's map-element sig keys on the canonical
  mv representative (`mvCanonRepOf`), so a twin propagates through nested maps
  and lists of maps; and the union-box tag (`mapSlotTag`) + arm-slot guard
  (`unionHasMapArmSlot`) canonicalize through the SAME representative — keying
  the tag on the nominal slot would make a twin-spelled `is {[string]: {v:i32}}`
  silently miss its `{[string]: A}` carrier once the heaps merged, so tag
  identity and heap identity move together. (structural slot dedup, map-value
  layer)
  **The map-value layer's canonical key is now a FALL-THROUGH, not a precondition,
  and the representative is a CLOSURE rather than a first hit** (D300, 2026-08-28).
  A map struct's identity is exactly `(keys wrapper, vals wrapper)` — its other five
  fields are constant — so ref-list slot EQUALITY already proves two slots are one
  heap type, whatever the checker says about their value TYPES. `{r: null}` (what an
  un-annotated `Map()` infers at its first key write) and a declared `{r: i32|null}`
  resolve one struct row and one vals slot and are two different `repCanonId`s, so the
  key-first order minted two identical map structs and the store between them was
  invalid wasm. The layout question is therefore asked FIRST for the two rl-backed
  kinds, and the key survives as the fall-through for pairs the layout cannot see
  (D48's arm twins, whose ref-list rows are distinct). **The consequence worth
  recording is the one that is not local:** a layout rung is sound but NOT transitive
  — the union of two equivalences is not one — and `mvCanonRepOf` returned the FIRST
  twin on a stated premise of transitivity while `mAssignTypeIndices`'s mint already
  CHAINED. Any layout-only rung therefore makes those two disagree, which trips the
  "twins resolved different vals wrappers" interlock; and because `emitFail` does not
  halt, the interlock's -1 becomes `typeOffset` and the emit walks off a parallel
  table — a compiler trap rather than a diagnostic. **The rule: a chokepoint that
  picks a representative must compute the transitive closure whenever the underlying
  relation is a union of guards, not the first hit.** Chaining is inert until such a
  rung exists (byte-identical on 1,945 of 1,945 corpus modules alone) and is the
  difference between a landing and a dead compiler once one does.
  **And the layout question is about the WRAPPER, not the slot** (D301, 2026-08-28).
  Slot equality is the tightest evidence of one wrapper and it is not the widest true
  statement of it: two DECLARED names of one layout intern two `rlInternName` rows, which
  `rlTwin` then gives one wrapper because a struct element's signature is
  `"h:" + sHeapIdx[rlElemStructRow(row)]`. Slot equality is blind to exactly that, so
  `type Circle` beside `type CircleN` of the same shape kept two map structs over one vals
  wrapper and the nested store between them was invalid wasm. The rung asks
  `repStructSlotsTwin` over the two rows' element struct rows — the `sTwin` equivalence the
  ref-list signature is itself built from. **It is asked as that LEG and not through
  `rlSlotsLayoutTwin`**, whose cross-table arm merges a registered arm with a plain-struct
  row and carries `mvValStructIdxOf`/`mvValVariantOf` with it: measured twice now, at D300
  and again here, that costs 21 census cells of `bare null needs a struct-typed context`
  and closes nothing the leg does not. **The constraint that picks the spelling is TIMING**:
  `rlSig`'s own map-element arm calls `mvCanonRepOf` while `rlTwin` is being built and
  before `rlWrapIdx` exists, so the wrapper cannot be read from the table that holds it —
  only from the pairwise, memoized relation the table's signature is derived from. A
  chokepoint consulted DURING the construction of the table it describes must be answerable
  from that table's inputs, never from the table.
  VARIANT structs complete the slot layers, deduping by the same two layers
  (`buildVariantTwins` → `uVarTwin`/`uVarHeap`: the canonical variant key via
  `repNameCanonKey` + a per-field storage guard whose ref-bearing field codes
  delegate to their layer's twin equivalence — ref-list fields to
  `rlSlotsLayoutTwin`, nested-struct fields to `repStructSlotsTwin`, map fields
  to the canonical mv representative); the arithmetic `uVarIdx + vi` heap
  identity is retired for the table (`uVarIdx` deleted). Twin keys are computed
  ONCE per slot (`buildStructTwins` discipline) — the compiler's own unions
  carry hundreds of variants, so a per-pair key recomputation is the audit's
  hot-path anti-pattern. This closed a REAL trap: a `Cat` boxed into
  `Kot | Bird` (a structural-twin arm) already PASSED the tag compare
  (`variantSig` keys on field names, so twins share a tag by construction) but
  the narrowed read's cast targeted the twin's distinct heap type — with one
  shared heap type, tag and cast agree. The SAME variant name declared in two
  unions (each push minted its own heap type) is the degenerate twin and now
  emits once. The variant⇄struct-TABLE seam (a declared struct twin in a
  variant-arm position) stays nominal — chartered as repOf item (e), wanting
  the #911 declared-twin gate at the variant resolvers. **That gate is now taken
  at two resolvers and the pair is worth reading together, because it is ONE
  predicate in two spellings.** `rlElemStructRow` declines for an element NAME the
  variant table claims and the struct table does not (D32); `shapeNominalOfTy`
  asks the variant table by ARENA IDENTITY (`variantRowOfTy`) where it already
  asked the struct table that way (D33). Same rule, one keyed on the name and one
  on the arena index, each placed AFTER its struct-table twin so struct-row
  identity still wins where it exists. **What both are for is the same thing: a
  NOMINAL question must not be settled by whichever STRUCTURAL rung happens to
  fire first.** A layout twin is claimed by every structural rung by construction,
  so rung ORDER was the whole answer in both — which is why neither fix is a
  tightening of the structural matcher. No tightening could work: `repRowOfTyStruct`
  and the field-set scans cannot tell `Circle` from `Dot`, and that is the point of
  keeping the seam nominal rather than a shortcoming of theirs. The declines this
  buys are exactly the ones the `tySame`-membership refusal below asks for.
  **The residue is where NEITHER table owns the name**: an ANONYMOUS shape has no
  declaration identity, both arena rungs correctly decline, and the structural
  scans decide it with nothing to break the tie (D36). That is a real remaining
  cell of the class and it is not reachable by a third rung of this shape — it
  needs the seam to answer a question about a value with no nominal identity at
  all.
  **HALF OF THAT RESIDUE IS NOW CLOSED, AND SPLITTING IT IS THE POINT** (D280 then
  D282, 2026-08-28). The paragraph above is about RESOLVERS — *which nominal name
  does this value take* — and that half is still open and still correctly declined
  (D209 is its filed witness). The other half is not a resolver question at all: it is
  *do the two nominal answers land on ONE WasmGC heap type*, and by the very rule the
  struct layer is built on they must, because the checker accepts either wherever the
  other is expected. `uVarSTwin` (`variantStructHeapTwinAt`) is that merge across the
  variant⇄struct seam; its first key, `repSlotOfTy(uVarTyIx[vi])`, sees DECLARED rows
  only, so it was extended with the arena-keyed whole-table scan `repRowOfTyStruct`,
  which reaches an interned `#anonN` row through `slotCanonId`'s `sTyIx` rung. Both
  resolvers above are UNTOUCHED and stay nominal; what changes is that when they
  disagree, the disagreement no longer produces two heap types. Measured over
  `tests/cases`: the declared key answers 73 times, the anonymous one 304. **The
  charter's sentence — "the variant⇄struct-TABLE seam stays nominal" — was read for a
  year as licensing two HEAP TYPES, and those are different claims.**
  **AND THERE IS A THIRD PLACE FOR THE SAME RULE THAT IS NOT A RESOLVER RUNG AT ALL:
  a layer whose ONLY view of the value is a RENDER.** The map-VALUE layer holds
  `tyToEmitName(t.mVal)`, and that render spells a declared arm `{r:i32}` — the same
  characters an anonymous shape produces — so BOTH gates above are unreachable there:
  the name one because the name is gone, and the arena one because re-resolving the
  render mints a fresh index rather than recovering the declaration's (D34, measured:
  `vTy=61` where the declaration is `40`). **The rule for such a layer is to CARRY the
  nominal channel from the node that still has it, not to add a structural tiebreak** —
  the annotation node the collect walk already holds. It enters as an ARM-ONLY hint
  used after the mint is decided, which is what keeps it compatible with D-MAPNODETY's
  refusal to front the slot FIND with a better answer. The direction generalises: where
  a nominal question reaches a layer that only has a render, the fix is upstream of the
  layer, and adding a rung to the layer is guaranteed not to work — a render of `Circle`
  and a render of `{r:i32}` are the same string.
  **Slot IDENTITY is now closed at that seam too, and the arm is its THIRD component**
  (D48, 2026-08-26). The pair (key rep, value type) left an arm-valued and a twin-struct-
  valued map sharing ONE mv slot, because both components read the render. The arm is
  carried the way this entry prescribes — from the node that still has it — but as a
  TRI-STATE, and the third state is the whole of why a two-value parity was not enough:
  `MV_ARM_NOHINT` (no type to ask; matches any slot, which is what every un-hinted entry
  point passes and why none of them moved), `-1` (a RESOLVED type that is not an arm; the
  state that stops the twin's mint from finding the arm's slot), and the arm's own row. A
  hint FILTERS the two find rungs and never creates a match, so it sits under a MINT without
  violating D-MAPNODETY: the mint runs in strictly more cases and is skipped in none.
  **The dedup gate below it was arm-gated for this day and its test was wrong in one
  direction.** Its zero is no longer a reachability zero: over a 1,070-cell grid the kind-1
  arm's cross rung (one arm, one struct → refuse) fires 22 times and the both-arms rung 10,
  while the corpus's 46 pre-existing entries over 25 files take the STRUCT rung on every one
  (re-measured on the post-#1951 base, which moved variant index resolution; the grid
  counters are identical call for call, and the two live rungs now have a corpus witness in
  `tests/cases/maps/arm-valued-map-beside-layout-twin.vl`). And the branch shipped as an IDENTITY test where the question is a HEAP one: two arms
  of two DIFFERENT unions over one field set are `uVarTwin` layout twins and therefore one
  variant heap, so their maps DO share a map struct — refusing that merge cost 2 grid cells
  `runs` → check-clean invalid wasm. It now asks `repVariantSlotsTwin`, the variant layer's
  pairwise twin relation (the `repStructSlotsTwin` sibling); cross-table is a flat 0 because
  a variant struct and a struct row are never one heap. The `both arms, NOT heap twins` rung
  reads 0 on grid, corpus and a hand attempt — reported, not deleted, on the standing rule
  that an unreached rung is not a wrong one.
  (structural slot dedup, variant layer)
- **The shape-INTERN table keys on field CODES (layout), not `repCanonKey`
  (structure); the two are deliberately separate layers.** `annShapeIndexOf` is a
  LAYOUT table — two structurally-identical checker types can lower to DIFFERENT
  layouts (an atom-backed litunion field `type K="a"|"b"` vs an inline `"a"|"b"`
  string field), and the emitter must keep them apart. `repCanonKey` equates them,
  so it is confined to the heap-dedup layer, where `structFieldCodesEq` re-imposes
  the layout guard before any merge. "Recursive structural interning" is this
  two-layer split (field-code intern + structural heap dedup, with the per-field
  recursive element-text comparison in `annShapeIndexOf` separating nested reps) —
  NOT a single `repCanonKey`-keyed intern, which would over-merge distinct layouts.
  Verified complete: `{f:i32}`/`{f:i64}`, deep same-shape, union-of-shape, and
  generic `Pair<i32,i64>`/`Pair<i32,i32>` all stay distinct and lower correctly. The
  remaining rep-fuzz families are genuine MISSING reps in composition (typed-value
  maps, 2-D arrays, nullable-list-in-field, struct-through-list, composite closure
  results), not intern losses — see `docs/internals/rep-fuzz-findings.md`.
  (structural interning, roadmap Next#1)
- **No `this` keyword.** A method is a function whose first parameter is `self`
  (Rust-style); `o.f(a)` is sugar for `f(o, a)` (UFCS). `self` is an _explicit,
  optional_ marker: first param `self` → a method reachable as `o.f()`; no
  `self` → a plain function, not reachable through an instance (no namespace
  pollution, crisp errors, the method-vs-static split for free). `o.f()`
  resolution: a callable _field_ wins (container/data, no receiver), else a free
  `self`-function, else error. Receiver is any expression (incl. literals).
  Mutation is free (objects are refs); "may a method mutate its receiver?" is an
  A9 variance question, not a receiver one. (B14)
- **One lambda form: `function(params) body`.** No bare `(params) body` (arrow
  ambiguity); an explicit `=>` arrow is deprioritized (purely cosmetic — no
  `this` to rebind). Declaration-vs-value: a top-level `function` monomorphizes
  per call site (polymorphic across shapes); a `let`-bound lambda is a
  single-signature closure value (monomorphic, pinned by use). (B15)
- **Only `!`, not `not`.** Logical operators are symbolic (`&&`/`||`/`!=`); the
  lone word operator was dropped. (B10)
- **One binding per name per scope** (no ad-hoc overloading for ordinary named
  functions); nested shadowing is allowed. Operators are the standing exception,
  and it widened — see (B14). (B16)
- **Operator / call / index dispatch via well-known methods**, resolved
  statically (no runtime `Proxy`): `"+"`, `"()"`, `"[]"`/`"[]="` are typed
  methods in a shape's contract. (B13)
- **Operators are FREE functions dispatched by receiver TYPE, and are the one
  place ad-hoc overloading is allowed — originally just `[]`/`[]=`, now every
  arithmetic/relational operator too.** `function "[]"(self: T, i: I)` /
  `function "+"(self: T, other: T)` beat a closure FIELD because each is a
  direct call rather than an indirect one through a per-value allocation.
  Several declarations may share an operator symbol — one per receiver type —
  which the general no-overloading rule above forbids for named functions; the
  exception is bounded by there being no single name to overload globally (the
  receiver type is the dispatch key) and it is what lets two nominal newtypes
  over one structure carry different operators. The `self` annotation is
  required: it IS the dispatch key. **#3003** generalized this from the index
  operators alone to binary arithmetic and relational operators (`+ - * / % ^
  > >= < <=`), keyed `(symbol, receiver)`: a type may define its own `+` in its
  OWN declaring module, and the orphan rule (only the declaring module defines
  a type's operators) is what keeps two declarations for different receivers
  from colliding. Equality (`==`/`!=`) is unaffected — it stays non-overloadable,
  refused at the parser (D46). (B14)
- **Size members follow the uniform-access principle.** `length` is a contract
  member via property syntax, dispatched to a native lowering (not a structural
  field — that broke index-sig subtyping). Property syntax (no parens) is
  reserved for O(1) members (`length`/`count`); computing ops
  (`push`/`map`/`slice`) are methods (parens). `length` is read-only; sparse
  collections use distinct `count`/`extent`, never an overloaded
  `length`. (B6)
- **No public `.capacity`.** Capacity exposes the growth strategy — a leaky
  detail scripting languages (Python/JS/Ruby/Lua) hide and only systems
  languages surface; VL is scripting-feel. The `cap` field stays internal (push
  needs it). Removing it also lets build-loop fusion pick any representation
  without an observable contract. (B6)
- **Build-loop fusion: pre-sized indexed fill, not per-element push.**
  A loop building a fresh local list by one push per iteration — `for i in A to B
  [step S] { a.push(e) }` or the counter-`while` `while i <cmp> N { a.push(e);
  i = i ± C }` — lowers to one pre-sized backing + an in-range fill loop. A
  frontier `array.set` at the moving `len` carries a bounds check the engine
  can't elide (~3.8x a sequential in-range write it can); fusion turns the former
  into the latter. A counter-while IS a for-range (`i < N` ⇔ `i ≤ N-1` for
  integers), so both feed one (from, inclusive-to, const-step) descriptor → one
  fill core, rather than per-shape matchers. Sound because the result is
  bit-identical to the push build and the guards forbid any mid-build observation
  (fresh array-literal local, untouched until the loop; body exactly one push;
  `e`/bounds free of `a`); anything unproven falls back to push. The list is
  rebound at the loop (the tiny initial backing is discarded) so the recognizer
  can sit at the loop and tolerate an intervening counter declaration.
  Field-target lists, multi-loop builds, and `for…in` are not yet covered. (B6b)
- **String-accumulation fusion: buffer-and-materialize, not per-`+` concat.**
  > **REGRESSED — THIS DOES NOT SHIP. Read this note before relying on the entry
  > below.** B7b was implemented in `compiler/toWasm.ts` (#168) and **deleted with the
  > TS core (#466); it was never ported to the self-hosted `compiler/*.vl`.** There is
  > no recognizer in the VL compiler — `grep -rn "accumulat" compiler/*.vl` finds only
  > unrelated comments — and `s = s + piece` in a loop measures **quadratic** today
  > (0.31 s / 1.44 s / 9.47 s at 20k / 40k / 80k appends). The `tests/cases/strings/
  > accum-*.vl` fixtures still pass because they assert only the RESULT, which
  > per-append concat also produces — **they are blind to the cost class they were
  > written to pin.** Until it is re-ported, build strings by filling an `i32[]` and
  > calling `fromCodePoints` once (`compiler/format.vl`); that is 28 ms vs 12,475 ms on
  > a 40,000-piece join. Tracked as the live half of `strings-design.md` OQ-2.
  >
  > *A DECISIONS entry records what was decided and shipped; nothing sweeps it when a
  > later refactor deletes the implementation. A shipped-then-deleted feature reads as
  > still-shipped forever. Re-derive before citing one as precedent.*
  >
  > The original entry follows, describing the TS implementation.
  `let s = ""` built purely by `s = s + e` appends in a loop (any number, incl.
  conditional and multi-piece `+`-chains) lowers to a growable char buffer with
  amortized appends, materialized to one new immutable string after the loop —
  O(n²)→O(n). This is the sanctioned in-place/builder optimization of
  `docs/guide/strings-design.md` (§Mutability: in-place when the value is provably
  unaliased/dead; OQ-A's perf half), and it does NOT change string storage (still
  `array i32` of code points — frozen until self-hosting), only how a recognized
  accumulation loop lowers. Sound because the accumulator is fresh, never read
  mid-loop, and only appended (so its old value is dead), and the result is a new
  string identical to the concat build; the guards (statement-position appends
  reconciled against every `name` occurrence, pieces free of the accumulator,
  freshness) fall back to per-`+` concat on anything unproven. The piece is
  lowered with a string desired type so a value-returning call isn't dropped (the
  normal assignment sets that; the early interception bypasses it). A builder
  type + interpolation sugar remain OQ-A's open ergonomic halves. (B7b)
- **String methods follow JS semantics.** `slice(start, end)` is the half-open
  `[start, end)` range with JS clamping (negative counts from the end, bounds
  clamp to `[0, len]`, `start >= end` → empty); `indexOf("")` returns 0. Chosen
  for least-surprise over Python-style slicing; method types live in
  defaultScope (no typecheck changes), toWasm lowers each by name. (A7)
- **Maps are a separate hash type, not every-object-as-table.** Three
  representations under one `[]`/`.field` surface: static-string-key structs
  (fastest), `i32`-key arrays (native, contiguous), arbitrary-key maps (hashed,
  heap) — you pay hashing only when you use a `Map`. (B6a)
- **`Map`/`Set` are ordered open-addressing hash maps (Python-dict shape).** A
  `{keys,vals,live,index,
  count,size}` struct: insertion-ordered entry
  arrays + a hash index → entry; iteration walks entries in order
  (deterministic, for multiplayer/replay). **Delete tombstones + compacts**
  (rebuild from live entries, index sized to the live count, not unconditionally
  doubled) — the first cut doubled on every delete and OOM-trapped under
  add/delete churn. Spelled with the index-sig syntax (`{[string]:V}` map,
  `{[T]:boolean}` set). (B6a)
- **An i32 KEY re-types one field, it does not fork the map.** `{[i32]: V}` is the
  same 7-field rep with `keys` re-typed to the i32 list, a different hash (an
  integer mix, not FNV over code points) and an `i32.eq` compare — everything else,
  including the ordered entry arrays, the tombstones and `__map_resize__`, is
  literally shared. Chosen over hashing i32 keys as formatted strings (the ask is
  fourCC tables — formatting them is the thing the ask exists to avoid) and over an
  identity hash (fourCCs share their high bytes, so an identity hash clusters an
  open-addressing table into a linear scan). Insertion-ordered iteration is the
  contract for BOTH keys — replay depends on it, so no scheme that reorders on
  rehash is admissible. (B6a)
- **A map-value SLOT is keyed on the (KEY, VALUE) PAIR, and the slot is what the
  emitter threads.** The map struct's only key-varying field is field 0 (`keys`:
  the string-ref list wrapper, or the i32 list wrapper), so two slots agreeing on
  the value and differing on the key are two LAYOUTS — `mvKeyI32` is the second
  identity column and `repMapValSlotsTwin` refuses to merge across it. Chosen over
  the alternative of threading the key as a second parameter beside every shape:
  downstream of the intern the slot is SELF-DESCRIBING, one integer answering both
  halves, so `mapTypeIdxOf`, the `cm*` emit accessors and the typed per-slot
  scratch frames took no new argument. A value on the shared i32 `vals` list interns
  no slot on either key, so "mono" is still a SENTINEL — but a PAIR of them
  (`-1` string-keyed, `-4` i32-keyed), named once at `mapMonoShapeOfKey`, because a
  resolver landing on mono must still say which of the two structs it means. (B6b)
- **Every boundary that can CONSTRUCT a map is seeded with the shape it must
  build, and the boundaries are enumerated, not discovered.** `Map()` builds
  whatever `pendingMapSlot` says; unseeded it builds the MONO struct, which is
  correct for exactly the values that have no struct of their own (`i32`,
  `boolean`, a literal-union atom) and invalid wasm — `vl check` clean — for every
  other. Three boundaries were taught the seed one bug at a time (a let / return /
  global init, then struct + variant fields, then the map VALUE in #1286, then the
  ARRAY ELEMENT here), and each time the tell was the same: the MONO values worked.
  So the rule is now stated positively — a position that can hold a map is a
  position that must name its shape — and the answer per position lives in ONE
  named function (`letMapShapeOf`, `mvInnerMapShape`, `rlElemMapShape`) rather than
  at the seed site, so a second consumer of the same position cannot re-derive it
  differently. (B6b)
- **A typed-value map has ONE struct heap type per value type, resolved
  position-independently.** `{[string]:f32}` mints its own `mvMapTypeIdx` struct
  (its `vals` field differs from the mono `$mStructIdx`); a map in COMPOSITION (a
  list element, a nested-map value, a struct field) resolves that SAME struct — the
  ref-list element heap picks `mvMapTypeIdx`, not the mono struct, and a
  composition read binds the yielded map with its typed mv slot. Distinct value
  types keep distinct layouts (no over-merge); an atom/mono value keeps the shared
  mono struct. (B6a)
- **Generics infer through collections, not just scalars.** A generic element
  type is pinned from the argument's element type (the checker unifies
  index-signature _value_ types, not just keys), so `first<T>(xs: T[])` resolves
  `T` per call. Read-side only for now — building a new array of an inferred
  element type (`map`/`filter`) waits on growable lists (B6 tier-2). (A10)
- **Generic type aliases are substitution, not a new nominal kind.**
  `type Box<T>` stores the body plus its param holes; applying `Box<i32>` clones
  the body, mapping each hole directly to its argument — so a concrete
  application is a concrete object and `Box<T>` in a generic fn keeps `T` linked
  to the function's hole (correlation flows through the existing
  monomorphization). (A10)
- **Growable `T[]` ships as compiler-emitted helpers, not a `.vl` std module
  (yet).** The design's end-state is to write the collection in `.vl` over an
  intrinsic floor (ports for free under self-hosting), but that needs a module
  system VL doesn't have. So v1 lowers `T[]` to a `{backing,len,cap}` WasmGC
  struct with lazily-emitted **per-element-wasm-type helpers** (in the self-hosted
  `compiler/wasmEmit.vl`; this was `compiler/builtins/lists.ts` in the retired TS
  compiler) — exactly how strings already work (`__string_eq__`). Migrate to
  `.vl`-std when modules land. The _type_
  representation stays `{[i32]:T}` (so generic inference/equality/`.length` are
  untouched — it is purely a codegen change); `string` is excluded from the
  struct rep via `isListType = arrayElementType(t) && t.name===undefined`. (B6)
- **Sequence indexing traps; `.get`/map-lookup return `T|null`.**
  `a[i]`/`a[i]=v` trap on out-of-bounds (a bug, bound = `len`), matching the
  raw-array MVP; the safe checked accessor is `.get(i): T|null`, and `pop()` on
  empty is `T|null` (normal absence). A sentinel-encoded scalar nullable
  (`boolean|null`) builds its `null` from the i32 sentinel, not `ref.null`. (B6,
  §VL.6)
- **Single-instruction numeric operations are compiler intrinsics, spelled as
  bare free functions, and shadowable.** A std function needs a body; these have
  only an opcode, so `std/` cannot hold them. Bare over dunder because the rule
  the builtin surface actually follows is *raw-floor machinery is dunder, safe
  total functions are bare* (`print`/`fromCodePoint` vs
  `__trap__`/`__store_i32__`; `toString` was in that list until 2026-09-01, when
  it left the builtin surface entirely for `std:fmt` — see the entry below). Shadowable because `min`/`max`/`abs` are the names
  programs most often define themselves, and an intrinsic that captured such a
  call would silently kill the user's function. Width comes from the operands
  under the binary operators' rule, not from a second declaration — VL has no
  overload resolution and gains none.
- **Unsigned integer ops are operations, not a `u32` type.** `divU`/`ltU` read
  the same bit pattern under a different interpretation; VL's `i32` is signed
  (`/` is `div_s`) and already exposed one unsigned instruction as an operator
  (`>>>`). A `u32` would touch the type arena, every rep table, every widening
  rule and every emitter kind code to express something the operand need not
  carry. *Amended 2026-10-03:* VL adds `u32` and `u64` as value types, and the
  unsigned operations stay for `i32` and `i64` operands (§"`u32` and `u64` are value
  types").
- **No transcendental as a compiler intrinsic; they live in `std:math`.** No wasm
  opcode computes `sin`/`pow`/`exp`, so any implementation is a library whose last
  bit is a policy choice, and that library is not the compiler's. This entry first
  said "no transcendentals, ever, as a language or std primitive"; the std half was
  superseded by `docs/internals/std-math-design.md`, which owns the choice in
  `std:math` (pure VL, the same bits on every host, a published ulp bound). A
  program that must match some other implementation exactly still owns that choice
  itself. (`docs/internals/numeric-intrinsics.md`)

- **A classifier's "no answer" sentinel is NOT neutral when the caller has a
  default — so a DECLINE LIST is a set of testable claims, and each entry must be
  measured by lifting it ALONE.** `fnAssignKindGuard` returned `null` for five
  cell kinds under a header that called `null` "no answer, leave every classifier
  exactly as it was". Its caller's default was `i32`, so every decline was really
  a claim that an `i32` result valtype beats the named one — and under a body
  pushing a ref that is check-clean invalid wasm, not a no-op. Four of the five
  recorded reasons were false once each was lifted on its own and the grid
  re-graded; the fifth named a real mechanism but a false premise about it. The
  transferable rule: state a decline against the DEFAULT the caller will fall back
  to, never against "whatever the code did before", and measure entries one at a
  time — a list measured as a block cannot tell you which entry is carrying it.
  The corollary is that a decline is worth keeping only when it is LOUDER than the
  default: `nulreflist` and `variant` are NOT declined precisely because naming
  them reaches `fbValtype`'s out-of-bounds guard and a loud reject. (#1938, D27 /
  D28 / D29; `docs/internals/silent-class-inventory.md`)

- **A struct row's identity is its storage; a function set is never part of it** (coordinator
  ruling, 2026-11-29, D17937). A tagged function leaf keys a row as the `i32` id it is stored
  as, so records apart only in the set groups they hold, at any depth, are one row and one wasm
  type. One instance serving two set members otherwise built a value at one twin and returned or
  received it at the other (an invalid module). A row's recorded type then names whichever
  member's sets interned it, so a pin never reads a set off a row: `monoPinRowTy` takes a closed
  value type naming other groups over it, and an `emitFail` names a speller that does not.

## A `$fnsig` KEY must render the row whose HEAP TYPE the functype carries — and the token CHAR is a second contract

`$fnsig` interning gives two closures one functype exactly when their keys match. The keys
are minted by five producers (`cloParamTok`, `cloRetKeySuffix`, `annParamKind`,
`paramTokOfTy`, `retTokOfTy`) and the BYTES are streamed from the key's representative
through `fbValtype`, which reads `sHeapIdx[slot]` / `uVarHeap[slot]`. So the KEY and the
BYTES are two functions of the same slot, and the ruling is: **the key renders the row the
byte writer will land on, never the row the resolver happened to name.**

`repSigSlotTokOfKind` has always done this for a STRUCT slot (`repStructSlotRep`, the
`sTwin`-canonical representative, computed timing-independently so the intern-time and
emit-time renders agree). It did NOT for a VARIANT slot, and that asymmetry is
silent-class-inventory **D199**: two layout-twin arms share one `uVarHeap` heap type and
keyed `V0;>V0;` and `V1;>V1;`. Two structurally identical functypes at two indices of one rec
group are DISTINCT types in WasmGC, so a closure value crossing between them validates and
traps at run time — `indirect call type mismatch`, after the program has already printed.
`repVariantSlotRep` closes it, and `repSigVariantTok` is the one place the digit is minted so
the five producers cannot drift apart again.

### The token CHAR is NOT free to change, so cross-table identity is the POOL's question

The obvious next step is to fold across the two tables: a union arm whose layout a DECLARED
struct also claims already shares that struct's heap type (D280), so rendering the arm's slot
as `s<row>;` would make the two sides key one functype and close 12 live `trap_loads` cells.

**It was built and refused, on a measurement.** `sigParamKindAt` reports the token CHARACTER,
and `emitCallRef` reads that character to decide how to coerce an argument: `"variant"`
selects the arm coercion (unbox the box, build the literal as the arm), `"struct"` selects
none. An arm parameter spelled `s…;` therefore stops being an arm parameter at the coercion
ladder, and six programs that D269's landing makes RUN go check-clean invalid wasm. Buying 12
silent cells with 6 new ones is not a trade this family takes.

The rule the refusal establishes: **a slot token's CHARACTER is a coercion contract, not
merely a namespace tag.** Two kinds may share a heap type and still need distinct tokens,
because a consumer reads the token to decide what to do with the VALUE, not only where the
type lives. Both halves of the trade are kept as a named set
(`scripts/silent-sweep/census/d351-crossfold-price.json`) so the next candidate re-grades them
instead of re-discovering them.

### D351's close: the pool folds on RENDERED BYTES, and the row's own prescription named the wrong MOMENT

The paragraph above ends by saying the fold belongs to the `$fnsig` POOL, and that is right.
The D351 row then said where: *"dedup at the INTERN level — `internCloSigKey` sharing one slot
between two keys whose rendered functypes are byte-identical."* **That cannot be built, and
the reason is the whole shape of the fix.** At intern time there are no rendered functypes:
`collectCloSigs` runs before `mAssignTypeIndices`, which is where `sHeapIdx` / `uVarHeap` /
`rlWrapIdx` are minted, and the entire content of the question "are these two functypes
byte-identical" is which heap INDEX each slot resolves to. An intern-time comparison would
have to re-derive the whole index assignment, which is the thing whose answer it needs.

So the fold happens where the bytes exist: **as `emitTypeSection` writes the pool.** Each
entry is rendered exactly once (`emitCloSigFunctype`), straight into the section buffer, and
compared against the entries already written (`wRangeEq` over ranges of that same buffer —
no scratch copy, no second render). The smallest byte-identical position goes in `cloSigTwin`,
and `cloSigTypeIdxAt` becomes the one place a pool position turns into a type index.

Three consequences worth stating, because each is a choice:

- **The emission does not collapse, only the references.** Skipping a twin's bytes would mean
  skipping its ALLOCATION in `mAssignTypeIndices`, and the pool's size would then depend on
  the typed-map value structs that pass mints AFTER the pool — circular. A duplicate functype
  nobody references costs a handful of bytes and keeps the type section byte-identical, which
  is also what makes the corpus diff for this landing legible: nine modules changed, every
  one of them a functype index and nothing else, all nine the same SIZE as before.
- **This is the general rule the per-table folds were approximating.** `repStructSlotRep`,
  `repVariantSlotRep` and `rlTwin` each canonicalise ONE table's slots inside the key. Byte
  identity is the union of all of them plus the cross-table merges, in one comparison — and
  read off the disassembly, NOT ONE of the seven pre-existing corpus modules it moves is the
  arm⇄struct case D351 names. Six merge functypes over a LIST WRAPPER (`{(ref array), i32,
  i32}` — two `>rN;` keys whose wrappers `rlTwin` had already collapsed) and the seventh over
  the 7-field MAP struct. Each of those is a table with its own key-level fold, and none of
  those folds reaches across to the others.
- **All four consumers move together or the landing is worse than nothing.** Route the
  declaration and not the call (or the reverse) and twelve `hof2_decl`/`hofret_decl` programs
  that run on every compiler start trapping. Under the first of those the grid's histogram is
  IDENTICAL to the base while 24 cells have moved, so only a cell-matched grade sees it. Those
  12 are `scripts/silent-sweep/census/d351-halfroute-price.json`.

One consumer, `.map`/`.filter`'s closure-VALUE callback, scores **zero on every population the
repo had** — the 210-cell grid never reaches it, the distilled corpus never reaches it, and
over the whole `tests/cases` tree its answer changed on nothing. It is load-bearing regardless,
and `tests/cases/closures/map-callback-value-fnsig-pool-twin.vl` is the program that says so:
it runs on master, traps with that one site unrouted, and is now the single module in the tree
whose `.map` site sees a duplicate. The fourth,
the all-i32 arity fallback, **cannot be witnessed at all** — `i*ar>i` is the only key the token
alphabet can spell that renders `(structref, i32*ar) -> i32`, so it is always its own
representative. It is routed for the invariant, and the difference between those two cases is
recorded rather than smoothed over.

### The corresponding rule on the read side: unwrap the node, not only its receiver

`memberPathKeyOf` is the narrowing stack's member-path KEY, and three emitter readers ask it
about a receiver. It peeled a `Paren` off its receiver and not off its own node, so
`(t.v).r` keyed `""` while `(t).v` keyed `t.v` — the same function, two behaviours, one
paren apart. **D222** is that, plus the three readers' own raw `is Ident` tests. The rule is
the one the rest of the emitter already follows and this key did not: **a syntactic
classifier peels parens at its ENTRY, so no caller has to remember to.** Fixing it at the
three callers instead would have been three more places to forget.

## Parser, distribution & bootstrapping

- **ONE string form, and it spans lines (owner ruling 2026-09-06).** A `"…"` literal keeps a
  raw newline as content, and a `\` immediately before a newline joins the next line and
  strips its indentation — Rust's rule, chosen because it lets a long literal be laid out with
  the code that holds it without the layout becoming part of the string. The backtick form is
  REMOVED, not deprecated: it existed for six days and carried multiline alone, which was the
  only rule the two grammars disagreed about, so unifying them deletes a grammar rather than
  adding one (`compiler/lexer.vl` shrank). A backtick is refused BY NAME, naming the surviving
  spelling — the refusal lives in the lexer, where the character is seen, because lexing and
  parsing are one phase to `vl check` and a character with no meaning needs no token kind.
  The one non-additive edge is the indentation strip: `"ab\<newline>  cd"` was `ab  cd` and is
  now `abcd`, so a space that is wanted goes BEFORE the backslash, where it is content.
- **Explicit type arguments on a call use TypeScript's disambiguation (A15 item 3).**
  After a name, `<` opens type arguments only when the run parses as a comma-separated
  type list with no diagnostic, closes with `>` (a fused `>>`/`>>>` included), and is
  followed DIRECTLY by `(`; otherwise the parser restores its cursor, token stream,
  diagnostics and spelling stack and the `<` is a comparison. Chosen over a lexical rule
  (no space before `<`) because it is the one a TS reader already carries, and over a
  turbofish (`f::<T>()`) because the price is small and measured. Two forms change meaning.
  The chain `a < b > (c)` was already a check error, since `a < b` is a `boolean`. The
  COMMA form `f(a < b, c > (d))` is not: it ran before, as two comparison arguments, and
  now reads as one call `a<b, c>(d)` and is refused — with a hint naming this rule and the
  fix, `f((a < b), c > (d))`. Neither form occurred once in `tests/cases` (3,596 files), the
  distilled corpus (7,589 cells), `std/`, `scripts/`, the compiler, glean (319 files) or
  plumb's sources (104); the owner accepted the ambiguity as TypeScript does, and the comma
  form is flagged to the owner separately. A line break inside the `<…>` is not tolerated
  (the list must sit on one line); left as is. Scope today: a direct call of a
  declared generic function, and `Map<K, V>()` / `Set<T>()`; the written types bind the
  type parameters in declaration order before any argument is checked. A method call
  (`o.f<T>()`) and an instantiation expression without a call (`const g = id<i32>`) are
  not parsed.
- **Hand-written parser over a generator.** Dropped antlr4 (Java/Gradle build
  step; can't be part of a self-hosted compiler). Chose hand-written (Pratt)
  over peggy/parser-combinators for error quality and bootstrappability. (Track
  G)
- **Newlines are SOFT statement boundaries.** Never force-required — statements
  abut freely on one line (`let a = 1 let b = 2`, `return 1 print(9)`). A newline
  is load-bearing only where omitting it is genuinely ambiguous (a leading
  `+`/`-` that would otherwise continue the previous expression: `a` ⏎ `-b` is
  two statements, `a - b` is subtraction) or carries a real perf cost. Applies to
  both the TS parser and the self-hosted `parser.vl` being built for the
  bootstrap. (G8)
- **Self-hosted WASM emission: emit bytes directly + optional `wasm-opt`.**
  binaryen's npm build is JS-bound (Emscripten glue, not a standalone WASI
  module), so the self-hosted compiler emits the wasm binary encoding itself and
  treats `wasm-opt` (native CLI) as an _optional_ optimizer rather than
  embedding binaryen. Caveat: loses Heap2Local scalarization until `wasm-opt`
  runs. (binaryen stays for the TS compiler.) (H4)
- **Off-V8: binaryen's role collapses from IR builder to optional optimizer.**
  The TS backend (`compiler/toWasm.ts`) uses binaryen as its codegen data
  structure — ~640 `m.<op>(…)` IR-builder calls. The self-hosted backend
  (`compiler/wasmEmit.vl`) emits the wasm binary encoding _directly_, so that
  builder role — and all ~640 calls — simply doesn't exist to port; only an
  _optional optimizer over bytes_ remains. Reaching it needs no JS engine:
  default to the `wasm-opt` subprocess (zero bindings, H4), with an in-process
  **libbinaryen FFI** slice (~5–6 C calls: read → set GC features → optimize →
  write → dispose, vs. the 640 builder calls) as an upgrade when subprocess
  latency/`PATH` bites. Self-hosting removes the reason V8 ships (the TS
  compiler); direct emission removes the reason binaryen ships as a builder.
  Full analysis: `docs/internals/binaryen-transition.md`. (H4.1)
- **B-validwasm is the gate that makes optimization optional.** Today some
  constructs only _validate_ after `optimize()` runs (binaryen's passes quietly
  fix up naive emission), so the "unoptimized" path isn't actually optional.
  Emitting wasm that validates _as emitted_ (B-validwasm) is the highest-value
  transition work, independent of optimizer choice — it's what lets
  `wasm-opt`/libbinaryen be skipped at all and unblocks leaning on wasmtime's
  own JIT. The libbinaryen route additionally needs a WasmGC-array ↔
  linear-memory ↔ libbinaryen byte handoff (**H4.5**); the `wasm-opt` subprocess
  sidesteps it (bytes go out a pipe, not across FFI). Target runtime:
  **wasmtime** (stable WasmGC, ≈v27+). (H4.5)
- **`-O3` stays the named release profile, and the emitter is the long-term
  route.** A three-rung sweep over all 46 benchmarks
  (`bench/findings/three-rung-sweep.tsv`) settles the per-program split as the
  answer rather than leaving it open: at a 5% materiality floor `-O3` beats
  `-O` on **12 rows** (`lambda-hot` 2.23x, `dispatch-table` 1.43x, `mandelbrot`
  1.28x) and loses on **4** (`sort-heap` 1.37x, then three at ~1.05x) — it wins
  materially three times as often as it loses, and its largest win exceeds its
  largest loss. The nominal 23/23 split is noise. `sort-heap`'s shape is
  written down as the named exception instead of flipping the rung for it.
  Costs accepted: ~50% more wall time and ~1.3 KB on the 1.1 MB compiler
  (19.5 s / 919,547 B vs 13.1 s / 918,258 B). Reversal stays one line
  (`RELEASE_PASSES`, `scripts/vl-host/src/main.rs:1493`) and the melt/loop
  goldens already carry all three columns, so a later flip re-labels rather
  than re-measures. **Direction:** optimization should eventually be
  internalized so it can be applied selectively — keeping the wins where they
  are and avoiding the regressions where they are not — but that work is gated
  on whether it meaningfully improves OVERALL self-compile time; individual
  function wins do not qualify. (P1.3, `O-release-rung-default`)
- **The binaryen inline budget is a build flag, never a default.**
  `--always-inline-max-function-size=60` melts the view descriptor outright
  (`axpy-view` 1.736 -> 0.636 ns/elem, in a kernel module 113 B smaller), but on
  the 1.16 MB compiler module it costs **+82% bytes** (955,265 -> 1,740,871) and
  **+127% `wasm-opt` time** (22 s -> 50 s) for no self-compile speedup at all.
  `--flexible-inline-max-function-size=60` is the shippable half: 1.45x for
  +28% compiler size. Same shape and same answer as the names section (C10) —
  a large fixed tax on every module to buy a win only some modules want, so the
  consumer passes the flag. Note the hand-written spelling needs no flag and is
  faster than either (hoist `byteAddrF32(0)` and `.length`, then bare
  `__load_f32__`/`__store_f32__`: 0.296-0.500 ns at all three rungs), so the
  flag is a convenience over an existing route, not the only one. (P1.3, C3)
- **Versioning (when needed): rustup/Volta model, not nvm.** A launcher that
  resolves a committed project pin and auto-installs the right toolchain — not
  manual `use`/shims. Deferred until multiple releases warrant it. (H5)
- **Modules: whole-program merge to ONE wasm module, not separate
  compilation/linking.** N `.vl` files resolve into a single `VLProgramNode` the
  existing `toWasm` compiles unchanged — the natural fit for VL's
  monomorphization + single-wasm output and the H-M2 end-state (one module).
  Rejected wasm-linking (cross-module ABI + linker, fights monomorphization).
  Syntax: explicit `export` modifier on `function`/`let`/`const`/`type`
  (greppable public surface, not Go capitalization or Python export-all); named
  `import { a, b as c } from "./util"` only, relative specifiers with the `.vl`
  extension OMITTED (resolution appends it, no index guessing). Per-module name
  isolation by **mangling** every module's top-level value names (`name$mN`) and
  rewriting references — so two files' private `helper`/`Tok` coexist (self-host
  gap #1) and an `import` rewrites to the exporter's mangled target; user
  `type`s are already structural at codegen so only value names need it. The
  single-string `compile(source)` is untouched (back-compat); the graph driver
  is `compileProgram`/`checkProgram` over an injected file reader
  (runtime-agnostic, like the rest of the core). Phase 1 = relative user-file
  imports only; the `std:` scheme + embedded std (phase 2) and cross-file LSP
  (phase 3) are deferred, as are import maps / namespace+default imports /
  re-exports. Design + full rationale: `docs/internals/modules-design.md`. (H0)
  - _Sub-questions resolved at implementation:_ (a) the entry module is mangled
    uniformly like every other (simpler rule, debuggable names) rather than kept
    verbatim; (b) modules merge in dependency-first (import topological) order
    so a dependency's top-level initializers run before its dependents' — the
    design's open cross-module `let`-init-order question is answered as "import
    order, cycle = error" for phase 1; (c) a file compiled single-string with a
    stray `import` is harmless (the names just don't bind) rather than a hard
    error — imports are only meaningful through the graph driver; (d) `export`
    keyword spelling chosen over `pub` (matches the `import`/ES family).

- **Host-callable wasm exports: entry-module only, thin scalar wrapper.**
  Entry-module only because binaryen treats exports as DCE roots — non-entry
  exports would pin otherwise tree-shakeable functions. Thin wrapper because
  every VL function carries a leading `structref` closure-env param; the wrapper
  drops that param and forwards a null env, giving hosts a clean scalar ABI
  (scalar params/returns only for v1). (H6, PR #141)

- **Integer divide-by-zero stays a trap.** The universal wasm/hardware
  convention; no checked division by default. A `divChecked: i32|null` dual is a
  possible future opt-in but not planned for v1. (B-debug)

## Editor / LSP

- **D2 symbol table reuses the parser's scope walk, not a second resolver.**
  Go-to-definition / find-references resolve use→declaration, which the parser
  already does as it walks the live `scopes` stack — so the symbol table is
  populated during that same walk rather than by a separate post-parse resolver
  (which would duplicate scope/shadowing logic and drift from the checker).
  Position-indexed, single-document; cross-file and builtins are out of scope.
  (D2)

## Assignment is an expression yielding its right-hand side

`x = e` evaluates to `e`'s value (so `b = (a = 5)` gives 5, `while (line = next()) != ""`
works, and a function whose trailing statement is an assignment returns the assigned value
via the trailing-expression rule — `function bump() { count = count + 1 }` returns the new
count). Confirmed deliberate (2026-06): the classic `if (x = 5)` C foot-gun is mostly
defused by VL's mandatory-`bool` conditions; the residual hole — `if x = true` with a
boolean `x` — is handled by LINT, not semantics (an assignment whose RHS is a LITERAL in
condition position warns; see ROADMAP B17), keeping the expression semantics uniform.

## `else if`, not a fused `elseif` keyword

A chain is `else` whose branch is another `if` (the brace grammar nests with no extra
terminator — the C / Rust / Swift / JS form). The fused `elseif` keyword was removed as a
pure alias (it parsed to the identical nested-`IfStmt` AST and was used once in the whole
corpus vs 571 `else if`). A dedicated `elseif`/`elif` keyword only earns its keep in
block-terminator languages (Python/Lua/Ruby) where `else if` would force an extra `end`;
VL's `{}` blocks make it redundant. One form means no parser ambiguity and no formatter
surface-recovery for the chain keyword.

## `then` removed — braces are the one branch spelling (owner, 2026-08-31)

`if cond then stmt` / `if c then a else b` was never designed: it arrived as host-parity
sugar in 654722e3 (June 2026, the "parser/lexer sugar tail"), the TS compiler it mirrored
is retired, and the tree had ZERO organic uses — std/ and compiler/ never wrote it, and
its only producer was `vl fmt` itself, which canonicalized simple if-EXPRESSIONS into the
`then` spelling. Braces already covered both of its positions (`if c { s }` statements and
`print(if c { 7 } else { 8 })` expressions, both verified running before the removal), so
the keyword was a second spelling of a form the grammar already had — the same shape as
`elseif` above, plus a soft-keyword ambiguity (`then` doubled as an ordinary identifier)
the parser and every editor surface had to carry.

Removed in one go, ordered so no intermediate tree is broken: (1) fmt flips to braced
rendering while the parser still accepts `then` — which also fixed a standing formatter
bug (a `then`-spelled `else if` chain made fmt emit an empty `else ` clause and refuse its
own output); (2) the tree migrates mechanically on the new fmt (45 fixture files, 2 TS
tests; the distilled corpus and the filed Repro blocks held zero `then` programs); (3) the
parser arm drops. Old code is not stranded on a generic "expected `{`": an `if` condition
followed by the identifier `then` refuses with `` `then` was removed — wrap the branch in
braces: `if cond { … }` `` and recovery-parses the old shape so every occurrence in a file
reports. `then` remains a perfectly good identifier (the lexer soft-keyword
fixtures now double as that regression's coverage), and the contextual soft-keyword set is
five: `as` `from` `in` `step` `to`.

## `toString` is std's name, not the compiler's — the ambient builtin is retired (owner, 2026-09-01)

VL had TWO number renderers with two names. `toString(x)` was a compiler BUILTIN: in scope
with no import, typed `(i32 | boolean) => string` in `driver.vl`'s default-scope list, and
lowered inline by `emitToString` into the string-op scratch frame. `std:fmt` exported
`toStr(self: i32 | i64 | boolean | f64)`, pure VL, reached by an import and readable as a
UFCS method. The ruling: **there is one, it is std's, and it is spelled `toString`.**

**Why `toString` and not `toStr`.** It is the cross-language-conventional spelling — Java,
C#, JavaScript, Kotlin, Scala and Dart all write the word out, and Rust's `to_string` is the
same word in its own casing. Nothing in VL abbreviates a name to save five characters, and
the abbreviation only ever existed because the full spelling was TAKEN by the builtin. With
the builtin retired the vacancy is real, and a std name is close to permanent — this was the
cheapest moment it will ever be to pick the better one.

**Why the builtin goes rather than both staying.** Two names for one operation is the flat-
namespace hazard `std:fmt`'s own header argues at length about `split`, one level up: a
reader who learned `toString(42)` and a reader who learned `n.toStr()` are writing different
programs for the same thing, and neither spelling can be recommended without qualification.
Worse, the builtin was the WEAKER of the two — its domain `i32 | boolean` is a strict subset
of the export's `i32 | i64 | boolean | f64` — so the name everyone reaches for first was the
one that refused an i64 and a float.

**Three measurements settled it, on the pre-rename compiler, and they are kept in
`std/fmt.vl`'s header rather than here** because that is the file a future reader will be
holding. (1) The builtin's domain is a strict subset, so **no program loses a capability** —
`toString(n)` over an i64 and `toString(1.5)` both refused before. (2) Builtins are not
`self`-first, so `n.toString()` refused (`member access '.toString' on non-object i32`); the
rename BUYS the UFCS spelling, and that is the actual user-facing win rather than a tidying.
(3) The one break: `toString(42)` compiled with NO import and now needs
`import { toString } from "std:fmt"`.

**That break ships once, deliberately, with a targeted refusal.** std has no deprecation
story, so the compiler pays instead: `typecheck.stdFmtMovedNote` appends the import line to
the undeclared-identifier message for BOTH retired spellings, and to the member-access
sentence on a scalar receiver, where the migrating spelling actually lands. This is the
`then`-removal precedent above — a spelling the language removed earns a refusal that names
its replacement, because the generic one strands a reader who has no reason to suspect a
rename. `toStr`'s note is the one with an expiry (it buys a release of muscle-memory);
`toString`'s should outlive it, since the builtin was import-free and its absence is the
surprising half.

**What was NOT done, and why.** The builtin's lowering is DELETED, not kept as a fast path
behind the std name. A hidden intrinsic that fires only for `i32` would make `n.toString()`
mean two different programs depending on the receiver's width, and the whole point of the
ruling is one meaning. The cost is real and recorded — `bench/strings/int-format` measured
the pure-VL renderer at 5.7x the builtin — but it is now a LIBRARY-QUALITY item on a path
with a name, which is a better place for it than a compiler special case nobody can profile
or improve in VL. And the three std modules that render a number inside an error message
(`utf8`, `fs`, `args`) IMPORT `std:fmt` rather than each keeping a private renderer: that
costs a `std:utf8` consumer 3,670 → 18,556 bytes with no cross-module DCE, and the
alternative is three copies of a decimal loop that must agree about i32 min forever. Same
ruling as `split`: one implementation beats smaller output, and DCE is the fix.

## `else` takes a block or an `if` — the brace is required (owner, 2026-09-01)

**"make brace on else required."** `else <stmt>` is removed. An `else` is followed by a brace
block or by another `if`, the Rust / Go rule — so `else print(2)`, `else x = 2`, and in value
position `const x = if c { 1 } else 2` are parse diagnostics rather than sugar.

This is the `then` removal's other half, and the argument is the same one. After `then` went,
every branch in the grammar took a brace block except this one, which still accepted a bare
statement — a second spelling of a form the grammar already had, kept alive by nothing but its
own history. The asymmetry was also load-bearing in the wrong direction: `if c print(1)` had
just become a diagnostic while `else print(1)` on the next line stayed silent, so the rule a
user inferred from the first message was contradicted by the second line of the same file.

**The cost was measured, not assumed, and it is not zero.** `compiler/` and `std/` write no
unbraced `else` — nor could they quietly acquire one, since `lint-self.sh` runs `vl fmt --check`
over both and fmt has always normalized the form to braced, which is also why every formatted
file in the tree is already compliant. The distilled corpus moved **0 of 7,564 cells** (2,061
representatives + 5,503 curated), which is what the generated-then-formatted pipeline predicts.
But `tests/` is excluded from fmt-check by construction — it is the deliberately-malformed
fixture corpus — and **six sites in five fixtures did write it**: `conditionals/
tail-if-else-value.vl` (two), `functions/recursion.vl`, `inference/hole-is-guard-alternative.vl`,
`inference/hole-is-guard-return-join.vl`, `soundness/hole-is-guard-return-join-reject.vl`, plus
`parser/then-removed.vl`, whose `else 8` was incidental to what that fixture pins. All migrated
mechanically, in place, line-count-preserving. A grep that reads only the fmt-checked half of
the tree reports zero here and is wrong by six.

**Old code is not stranded**, and the recovery is not a new one: the `else` arm now calls the
same `parseBracedBody` the other three bodies use, so an unbraced `else` costs exactly ONE
diagnostic — `` an `else` body requires braces: `else { … }` ``, anchored on the offending
statement's first token — and the parse continues with the statement taken as the arm. The
`startsStmt` gate comes with it, which makes `else` behave IDENTICALLY to its `if` twin on
every non-statement-start: `else }`, `else )` and an `else` at end of line now give the same
message, count and span shape as `if c }`, `if c )` and `if c` do (measured pairwise). The last
of those is a wording change on a path that already failed — `else` at end of line was never
legal, and used to read `expected an expression but found NEWLINE`.

**Two braced forms are deliberately untouched, and a rule spelled "the token after `else` must
be `{`" would have broken both.** `else if` is an `if` in the else slot, not a body, and stays
silent in statement and value position alike — it is 571 uses in the tree. And `else { a: 2 }`
in value position is an OBJECT LITERAL: it is braced, so the rule is satisfied, and which of the
two readings applies is `looksLikeObject`'s question, not the brace rule's. `vl fmt` renders it
as the unambiguous `else { { a: 2 } }`.

**fmt keeps no dead path from this.** It never had one specific to the sugar: an unbraced `else`
was printed by `bareBodyInline`, the general "render a one-statement Block inline" helper, which
braced blocks reach too (`if c { 1 } else { 2 }` in value position is the same call). fmt only
formats parse-clean files, so it simply stops seeing the unbraced input; nothing became
unreachable.

## `{}` completes an all-nullable record; a `{}` statement is an empty block and refused (owner, 2026-09-23)

**The ruling (D2223), as revised the same day to option (b).** A record literal may omit a
field whose type admits `null` (it completes to `null`), so `{}` is the literal that omits
every field. It is legal wherever the EXPECTED type is a record whose fields all admit `null`:
`type Cfg = { verbose: boolean | null, out: string | null }; const c: Cfg = {}` runs with both
fields null, and so do an argument, a return, a field, an element, a nullable or union
destination with such a member, a lambda whose expected return is such a record, and
`x ?? {}`. Into a union, `{}` is the FIRST member, in declaration order, whose fields all admit
`null` — the order the literal-to-union adoption already tries members in, so `const u: A | B
= {}` over two all-nullable records is an `A`; members with a required field are skipped, and
only when no member admits it is it refused, naming the first record member's required field.
The TYPE `{}` stays meaningful — a record
with no fields — and `type E = {}; const e: E = {}` runs. `{}` as a value is refused in two
cases, each in its own words: against a record with a required field ("`{}` leaves out `a`,
a required field of P; only a field whose type admits `null` may be omitted"), and where no
record type is expected at all (`const o = {}`, `{ inner: {} }`, `[{}]`, an inferred return:
"`{}` has no record type here to complete…"). A `{}` standing as a STATEMENT inside a block
(`if c { {} }`, a line of a function body) is refused as "an empty block does nothing; remove
it". As a block's LAST statement where a record value is expected (a function tail under a
declared return, an `if`/`match` arm value, a lambda body) it is still an empty block, but
removing it would change the value, so the message says so: "a `{}` here is an empty block;
to produce an empty record write `({})`". The empty BODY of
a construct (`if c {}`, `else {}`, `while`, `for`, `function f() {}`, `() => {}`, `=> {}`) is
unchanged.

**Why not refuse `{}` outright**, the first reading of the ruling: it would single out the
one record literal that omits everything, while the literal omitting all but one field is
legal. The rule is the omission rule, and `{}` is its limit case. An empty nested block, by
contrast, does nothing at all, so the statement reading earns no place.

**Where it lives.** The statement refusal is a lossless parser diagnostic; the parser lists
the node so the checker types it as the error type without a second message. The value
readings are the checker's: `assignableExpr`, the seam every binding, argument, return, field,
element and store delivery passes, marks a `{}` it delivers into a record (following parens,
`??`'s fallback, list elements and `if`/`match` value tails), and a tail `if` under a declared
return is marked where the body's tail is checked. The union adoptions try `assignableExpr`
once per member; those trials are speculative and only record, so the one verdict is the outer
delivery's, over every member. Only a `{}` that IS the delivered value is accepted as a union
member there; one inside a join (`s ?? {}`, `[{}, 42]`, an `if` arm) is marked and recorded,
and the join itself goes through the ordinary check, so its other parts cannot ride along. A `{}` no delivery reached is refused after the last body. A delivered `{}` records its record as both its type and its rep, since no struct
row has zero fields; the emitter's row resolver takes that record for a zero-field literal.

**Measured.** The distilled corpus moved **0 of 7,589 cells**; `std/`, `compiler/` and consumer
plumb write no bare `{}`, and every fixture and probe in the tree that wrote one — an empty
union arm, an omitted map field, a map-typed destination, the `{} | null` probes — keeps its
spelling and its outcome.

## ONE hole syntax, `\{expr}`, in BOTH quoted forms — the trigger lives in the escape namespace (owner, 2026-09-01, "OK do `\{`")

**`"v=\{x} done"` interpolates, and so does `` `v=\{x} done` ``.** Plain double-quoted strings
gained holes; backtick templates MIGRATED theirs from `${` to `\{` the same day, six days after
templates shipped. There is now one hole spelling, one desugar, one renderer and one refusal for
both literal forms — and `$` is an ordinary character again, with `\$` retired.

### Why the trigger is an ESCAPE and not a brace

The interesting choice was not *whether* plain strings interpolate but **what a bare `{` means
inside one**, and the two live answers in industry split exactly there:

* **Kotlin/Scala/Ruby/JS put the trigger in the TEXT namespace** (`$`, `#{`, `${`). Every literal
  that wants the trigger character as data has to escape it, forever, in every string ever
  written afterwards. The tax is small per literal and permanent in aggregate.
* **Swift puts it in the ESCAPE namespace** (`\(expr)`). A backslash inside a string literal was
  ALREADY the escape opener, and `\(` was already an error — so adding interpolation to plain
  strings cost Swift nothing at all, and `(` stayed data.

VL takes Swift's placement and the owner's brace spelling. **The zero tax is by CONSTRUCTION,
not by luck**: the trigger is a sequence that was already a hard error, so there is no string
whose meaning could change, and `{` stays data in every string forever. That property is worth
more than the sigil's shape, which is why the spelling being `\{` rather than `\(` costs nothing.

**Measured, and the measurement is smaller than the one the proposal carried.** On the tree this
landed against: **119 of 32,071** double-quoted VL string literals carry a literal `{` (10,312
`.vl` files; a literal-extracting scan, so comments, char literals and templates are excluded —
`grep` over lines would count all three). The figure
quoted while ruling was 4,821, which does not reproduce under any population that could be
constructed here (literals with `{` or `}`: 189; `{` occurrences inside literals: 121; literals
with `{` across `.vl`+`.ts`+`.rs`+`.md`+`.json`: 996). **The ruling does not depend on the
number** — a `{` trigger's tax is permanent and applies to every JSON, wasm-text and
format-specifier literal not yet written, while the escape-namespace tax is zero by construction
— but the number in the argument should be the one that reproduces, so it is recorded here as
119 with its population named.

**And `${` in a double-quoted string was already ZERO tree-wide**, so nothing rode on it either.

### The pre-1.0 licence, and why the template migration was cheap

Templates were six days old (#2188) and the ONLY `${` users in the tree were their own fixtures.
Migrating them cost one mechanical pass over eleven files. **A one-day-old feature is the
cheapest moment a break will ever be**, and holding two hole syntaxes — `${` in backticks, `\{`
in strings — to avoid it would have been the permanent cost: two spellings to learn, two to
document, two the grammars and the four textual module gates each have to scan for.

After the migration `${` is ordinary text in a template, and **no hint or lint marks it**. That
is a decision, not an omission: it does not become an error, it becomes a legal program, and
minting a diagnostic for a legal program to warn about a six-day-old spelling is speculative.
Measured before deciding — ZERO `${` remain in tree. `\$` is different and DOES get a targeted
sentence (``\$` is not an escape — write `$` (an interpolation hole is `\{…}`)`), because it
becomes an ERROR either way and the only question was the wording.

### One scanner, one escape decoder — the discipline the template entry claimed, now load-bearing

`scanQuoted` already served `"`, `'` and `` ` ``. It gains ONE predicate — `holes = quote is `"`
or `` ` `` `` — and the `\{` test sits in front of the escape arm, so `\{` never reaches
`decodeSimpleEscape` and `\\{` is an escaped backslash before an ordinary brace. **The `"` call
site gains the split-run arm the backtick call site already had**, and a fourth stack (`gTplQuote`)
records each open run's delimiter so the `}` arm resumes in the mode the run opened in and the
unterminated report names the literal the author actually opened. A holed string mints the same
`TEMPLATE_HEAD`/`MID`/`TAIL` kinds a template does, so **nothing past the lexer learned that a
second literal form exists** — the parser's desugar, the absolute binding, `binTpl`'s verbatim
reprint, the hole domain, the refusal and the nesting rules are all untouched code serving twice
the surface. Proved by byte identity rather than by reading: `print("v=\{x}")`,
`` print(`v=\{x}`) `` and the hand-written `import { toString } from "std:fmt"` +
`print("v=" + x.toString())` are all **17,089 bytes, one sha**.

The kinds keep their `TEMPLATE_` spelling and the module gate keeps the name `cliHasTplHole`.
Both now undersell what they cover, and both are kept deliberately: the gate is mirrored
character for character in three languages under a guard that anchors on the declaration, and the
kinds are a closed token vocabulary threaded through the parser, the semantic-token classifier
and the printer. Renaming buys a word and touches every mirror; the headers carry the contract
instead, and the guard's anchors now name the `"` arm explicitly so a gate that only scanned
backticks fails by name.

### What did NOT move: multiline

**A raw newline in a `"…"` string is still the end of the literal.** That is the one rule the two
grammars still disagree about, and it is the reason `tpl` survives as a separate predicate beside
`holes`. Only the TEXT parts are governed by it: a HOLE is expression context in both forms, so
`"v=\{\n x + 1\n}"` parses, exactly as the template spelling does.

## A template literal's stringifier is bound ABSOLUTELY, never by scope pickup (owner, 2026-09-01)

*(Spellings updated when the hole trigger moved to `\{` — see the entry above. Everything this
entry says about BINDING is unchanged, and it now covers `"v=\{x}"` too, which is the same
construct reached from a different delimiter.)*

**`` `v=\{x}` `` renders `x` through `std:fmt`'s integer/boolean renderer no matter what the
file imports, declares, or shadows.** A hole is not a call the user wrote and does not
resolve like one: the parser desugars it to a call naming `$tpl$render`, an identifier no
program can spell (`$` is not an identifier character), and the module merge rewrites that
onto the merged `toStr$mN` through an ordinary rename row.

**The rejected alternative is scope pickup** — resolving `toStr` in the user's scope, the way
UFCS resolves `x.toStr()`. It reads as the more "VL" answer, and it is wrong for one reason
that outweighs the consistency: *a string literal's meaning would then depend on the file's
import list.* Two files with identical source text and different imports would print different
things; deleting an unused-looking import would silently change a message; and a local
`function toStr(self: i32) { "USER" }` would hijack every template in the file without a word
from the compiler. Every surveyed language binds interpolation to a canonical protocol —
Rust's `format!` expands to absolute `::core::fmt` paths precisely so a `use` cannot reach it —
and `docs/constraints-design.md` §1 records the same answer from the other side: *bounds* may
be scope-relative, interpolation may not.

**Absolute binding is not free, and the price is an injected import.** Calling a std function
from lowered code requires that function to be IN the merged program, so `modScan` pushes a
BARE `std:fmt` edge — `impName` and `impLocal` both empty, the exact row a bare `import "…"`
produces — for any module holding a hole. That emptiness is the whole no-pollution mechanism:
`modBuildRename` mints a user-visible binding only for `impLocal != ""`, so the module is
fetched, ordered, parsed and merged by the machinery an author's own import uses while `toStr`
stays undeclared, a user-declared `toStr` still renames to its own `$mN`, and completion (which
filters on the entry's imports) never offers it. Verified by byte identity rather than by
reading: `` print(`v=\{x}`) `` compiles byte-identically to `import { toStr } from "std:fmt"` +
`print("v=" + x.toStr())`, and a module that already imports `toStr` and also interpolates is
byte-identical to its hand-written twin — one merge, not two.

**The bound name lives in ONE constant** (`TPL_RENDER_EXPORT` in `driver.vl`) because the owner
has already ruled that `toStr` is renamed to `toString` once the ambient builtin is killed
(ROADMAP § Ruled and sequenced). That rename is a one-line edit here.

### The hole domain at launch, and why `f64` is absent

`string`, plus whatever the RENDERER's declared parameter admits. A `string` hole is delivered
DIRECTLY, because the renderer does not accept one and widening it to would box every
interpolated string into a union to hand it straight back; everything else goes through the
renderer.

**The domain is not spelled in the compiler.** Both the admission test (`assignable(at,
expected)`) and the refusal's own SENTENCE are read off that parameter type, so the two cannot
disagree and neither can go stale. That is not a hypothetical: this was written against
`i32 | i64 | boolean`, serde Stage 0's `renderF64` widened the renderer to include `f64` days
later, and `` `v=\{1.5}` `` began printing `1.5` **with no template-side edit** — the fixture
that had pinned the f64 refusal flipped to pinning the widening instead. A hard-coded list is a
citation with a date on it; this one would already have been wrong.

Anything outside the domain gets a TEMPLATE-shaped refusal AT THE HOLE'S SPAN
(``an interpolation hole is `string` or i32 | i64 | boolean | f64 — this one is P``), never
`argument 1: expected …, got P`. The generic message would name a call the
author never wrote, over a parameter list they cannot see. The type-directed choice — deliver
directly, render, or refuse — is made at the ONE line in `checkCallNode` where the hole's type
first exists, so the in-domain path is byte-for-byte the path a hand-written `x.toStr()` takes
and no second lowering exists to disagree with it.

### Nesting is allowed; a backtick inside a hole's string needs no escape

Both fall out of the scanner rather than being added to it, which is why neither is refused.
A hole ends at the `}` at THAT hole's own brace depth, so a template inside a hole simply
pushes its own row on the stack — `` `a\{ `b\{x}c` }d` `` prints `ab1cd`. And a hole is
EXPRESSION context, so `"…"` inside one is scanned by the ordinary string scanner, where a
backtick is an ordinary character: `` `\{"nested ` backtick in string"}` `` needs no escape and
does not get one. Escaping it would have meant one grammar's delimiter reaching into another's
literal, which is the rule TS and JS also decline to make.

Only the template's own TEXT parts escape a delimiter, and there the one escape is ``\` ``
(`\$` was the second until the entry above moved the hole trigger into the escape namespace and
made `$` ordinary again). Every other escape is the string escape set, shared and unchanged — asserted as
such (`` `\t` == "\t" ``, `` `\u{1F600}` == "\u{1F600}" ``) rather than transcribed, and
implemented as a purely LEXICAL part→`"…"` rewrite so no second escape decoder exists to drift
from the lexer's.

### The cost that is recorded rather than fixed

A template whose holes are ALL strings still pulls `std:fmt` (and the `std:str` it imports):
17,120 bytes against 1,920. The renderer is merged but never CALLED — byte-identical to an
import-and-never-call control — so this is dead weight, not a wrong lowering (and at the
`-O3` rung binaryen's DCE erases it entirely: the string-hole template is 198 bytes against
200 for the `+` concat it replaces — the "dead weight" claim holds only at the `none` rung). It is
unavoidable *here* because the injection decision is made at TOKEN level: every host closes
the module graph from a textual scan before any lexing happens, so nothing at that moment
knows a hole's type. The fix is whole-program dead-code elimination, which `std/fmt.vl`'s own
header already names as the missing piece for the identical symptom (`import { toStr }` alone
costs 17,062 bytes where it used to cost 2,850 — that module's header dates and
breaks down the number). A template-specific module-drop would be a
second, narrower mechanism for the same problem.

## An unbraced body is RECOVERED, not cascaded — and the gate is `startsStmt`

**One mistake, one diagnostic, and the parse continues with a usable AST.** (owner directive,
2026-09-01)

`if` / `while` / `for` bodies require braces. An unbraced one used to cost TWO diagnostics and
sometimes three, because `expect("LBRACE")` diagnoses and deliberately does NOT consume a
non-sync token: `parseBlock` then read the rest of the file as the body and its `expectClose`
reported `expected `}` but found end of input` on a line nobody wrote. The second message is
pure cascade — it names a position derived from the first mistake — and in the `if c x = 1`
shape a third appeared, `expected an expression but found EQUAL`, because the mis-parse had
already consumed `x` as the body's first token. `parseBracedBody` takes the one statement as
the arm instead, and the arm is `mkBlock([stmt], -1)`, the same synthesized wrapper the `then`
refusal above and the `else <stmt>` sugar already build — so the checker, the printer and the
LSP see exactly the braced shape and nothing past the parser learns a body was recovered.

**Three things this deliberately does NOT do.**

*It does not recover a body that was never written.* The gate is `startsStmt`, so `if c }` and a
truncated `if c` keep the plain `expected `{``. Recovering there would mean inventing an arm out
of a closer: the parser would be guessing at intent rather than reading a mistake, and the arm
it invented would then be the thing later diagnostics were anchored against. Three members of
`startsStmt` (`(`, `[`, `-`) are unreachable from a body position — measured, one probe per
member — because the CONDITION's expression parse consumes them as a call, an index and a
subtraction. They stay listed: the predicate answers about statements, not about one caller's
precedence accident.

*It does not touch `else`.* An unbraced `else` branch is LEGAL syntax (`if c { 1 } else 2`
parses, runs, and `vl fmt` normalizes it to braced) and goes through the same
one-statement wrapper WITHOUT a diagnostic. Whether braces should be required there is a
language question, not a recovery question, and it is the owner's to rule on. **(Ruled the
next day — see `else` takes a block or an `if` above. The recovery substrate did not change;
only the legality did, and the `else` arm was routed through `parseBracedBody` unmodified.
This paragraph is kept as the record of the split: the recovery question and the language
question really were separable, and answering them in that order cost one call site.)**

*It does not make a later TYPE error appear.* **(SUPERSEDED the next day — see "A recovered
parse is TYPECHECKED" below. The measurement in this paragraph is what the ruling was made on,
so it is kept verbatim.)** `checkSrc`/`compileSrc`/`lintSrc` in
`compiler/driver.vl` all return at `P.diags.length > 0` — the checker never runs on a file that
had any parse diagnostic. So `if c print(1)` followed by `const n: i32 = "hi"` still reports
only the parse diagnostic. That gate predates this change, and **lifting it globally was tried
and MEASURED before being left alone**: running `checkProgram` anyway costs **5 corpus cases**,
every failure a PHANTOM type error the incomplete parse invented — `f(1 2)` becomes `wrong
number of arguments: expected 2, got 1`, a mis-parsed operator overload becomes `redeclared ==`,
and a `(1 +` truncation adds both `d is used before it is assigned` and `operator '+' is not
defined for i32 and void`. That is the same noise this change exists to remove, one tier down,
so the gate earns its keep as written.

What the experiment DOES show is that the gate is coarser than the question: it keys on "any
parse diagnostic", and an unbraced-body recovery is LOSSLESS — the arm is the statement the user
wrote, so its type errors would all be real. A finer gate would have to be armed by each
recovery SITE (this one is lossless; `expectClose`'s skip-to-closer drops tokens, which is what
produces all five phantoms above), not derived from the AST — `f(1 2)` parses to a hole-free
`f(1)` with no `ErrExpr` to detect. That is a design change with its own reach, and it is the
owner's call, not this change's.

Later PARSE errors do surface, which is what makes the recovery worth having: the arm is exactly
one statement, never a scan, so the cursor lands back on the statement boundary.

## A recovered parse IS typechecked — the gate quantifies over EVERY diagnostic

**Stage 1 of the lossless-recovery flag. `checkSrc`/`checkSrcSym`/`compileSrc`/`lintSrc`/
`lintGraph`/`modCompile` run the checker past parse diagnostics IFF EVERY parse diagnostic in
the file carries a per-diagnostic LOSSLESS flag; exactly one recovery site sets it. Emit never
proceeds past any parse diagnostic.** (owner ruling 2026-09-01, "seems straightforward"; #2217)

The paragraph above states the problem and refuses to solve it: the bail keys on *any* parse
diagnostic, and an unbraced-body recovery is provably lossless. The refusal was right about the
DANGER and wrong about the only available shape — it assumed the choice was between the bail and
lifting it. The third option is to make the diagnostic itself say which kind it is.

**The flag is a sparse index-keyed column beside `P.diags`** (`dgLossless` in `compiler/ast.vl`),
the same shape as the driver's `vcDg*` tokenless-diag table, and it is reset from the same
`vcDgReset` the seven pipeline entry points already call in lockstep with `P.diags = []`.
**Sparse and not dense on purpose**: a dense column would have to be pushed by every
`P.diags.push` in the tree, and the site that forgot would mis-key every later entry. Absent
means "not known to be lossless", which is the safe default and therefore the right answer for a
site that has never heard of the table. (The stale-entry direction is the dangerous one — the
LSP re-enters `checkSrc` per keystroke on one instance — which is why the reset lives in the
one home rather than at seven call sites.)

**Exactly one site sets it: `parseBracedBody`'s unbraced-body recovery** (#2115/#2165 — `if`,
`else if`, `while`, `for`, `else`). Its arm is handed to `parseStmt` exactly as a braced body
would have been, so no token is dropped and none invented; a type error read off that AST is
about the program the user wrote. `parseBlock`'s fall-through is NOT marked, because
`expectClose`'s skip-to-closer drops tokens. The `then`-removal recovery in `parseIf` is
arguably lossless too and is deliberately left unmarked — it was not in the ruled set, and it is
the cheapest stage-2 candidate. (Stage 2's FIRST conversion has since landed and split
`expectClose` in two — see the section below; the sentence above describes the site as stage 1
left it.)

**The quantifier is ALL, and that is what makes it safe by construction.** One lossy diagnostic
anywhere in the file restores the old bail for the whole file, so the five phantoms cannot
appear: they each need the checker to run on a file whose only diagnostics are lossy.

**EMIT is not gated on the flag and never proceeds past a parse diagnostic.** A recovered program
CHECKS; it does not BUILD. `vl build`/`vl run` keep rc 1, write no module, and print the same
parse message — the only difference is that the type errors found on the way now ride with it.
`formatSrc` also keeps the ANY reading, and for a different reason: `vl fmt -w` writes its output
back over the file, so printing a recovered AST would silently re-spell the mistake as the braced
form and erase the diagnostic with it.

**The five phantoms, re-derived rather than quoted** (the paragraph above names a `(1 +`
truncation that no corpus case has ever held — its two messages come from a hand probe, and the
count is the part that reproduced). Lifting the bail wholesale on 2026-09-01 fails exactly five
corpus cases, each inventing the message beside it:

| case | phantom |
| --- | --- |
| `parser/call-missing-comma-recovers.vl` | `wrong number of arguments: expected 2, got 1` — **RETIRED by stage 2's first conversion; four pins remain** |
| `functions/trailing-comma-illegal.vl` | `wrong number of arguments: expected 0, got 1` |
| `objects/error-equality-not-overloadable.vl` | `redeclared ==`, `redeclared !=` |
| `index/operator-unannotated-self.vl` | `cannot index non-array Box` |
| `parser/coalesce-logical-mix-error.vl` | `operator '&&' expects boolean operands` |

Each is pinned in `tests/vl_lossless_recovery_test.ts` by the message that must NOT appear, and
the suite was validated in BOTH directions — sabotage the gate to never block and two tests fail;
sabotage it to always block and five fail. The RESET has its own control and needs one: delete
`dgLosslessReset()` from `vcDgReset` and every gate stays green except the one test written for
it (`tests/lsp_lossless_recovery_wasm_test.ts`, "the flag column does not leak across checks on
one instance"), which then reports the real `wrong number of arguments` phantom on the second
check of a single wasm instance. Nothing else in the tree re-enters the driver twice with a
lossless file first, which is exactly the sequence an editor types. **Stage 2 converts the lossy skip sites one at a time,
each conversion making a recovery faithful and then deleting its pin deliberately.** Widening the
gate without making the recovery faithful is what the pins exist to stop.

**Ordering was not a decision this change had to make.** The driver's stream is parse-then-type
(`diagCount` reads `P.diags` before `T.diags`) and `vl run`/`vl build` print it that way; the
`vl check` report has stable-sorted every tier by `(line, col)` since long before this, so parse
and type diagnostics simply interleave by position with ties keeping stream order. The sink
already merged three sources; it now merges four.

Measured: distilled corpus **zero cells moved** (the corpus is parse-clean, so the gate is
unreachable from it), all eleven gates green, 349/349 filed witnesses as filed.

## A MISSING LIST SEPARATOR IS INSERTED, NEVER SKIPPED PAST

**Stage 2, first conversion. Inside a delimited list, a token that starts another ELEMENT where
a `,` belongs is diagnosed and the `,` is INSERTED — the list keeps every element the user
wrote. And `expectClose`'s skip-to-closer is now two events, not one: a scan that consumed
NOTHING inserted only the closer and is LOSSLESS; a scan that ate tokens on the way is not.**
(no new ruling needed — ROADMAP's stage-2 entry authorises the conversions; #2397)

`f(1 2)` was the phantom DECISIONS names first, and it was never an arity bug. The parser had no
separator arm at all: an element-starting token simply ended the list and fell through to
`expectClose`, whose bounded scan ran forward to the `)` — so the `2` was **deleted**, the call
re-parsed hole-free as `f(1)`, and `wrong number of arguments: expected 2, got 1` was a count
nobody had written. Skipping was the defect; the phantom was its symptom, and lifting the bail
would only have made the symptom visible.

**The insert is gated on the CALLER's element-start test, not on one global predicate**, because
"another element" is a different set per list: an expression for a call and an array literal
(`startsExprTok` — `startsStmt` minus the statement keywords, plus `if`), a field key
(IDENT/STRING) for an object literal, a parameter name (IDENT) for a parameter list. Four sites
are wired: `parseArgs`, `parseArrayLit`, `parseObjLit`, `parseParamList`.

**`{` is deliberately NOT an element start**, even though an object literal begins with one.
After a complete element a `{` is far more often a missing closer than a missing comma, and it is
already `expectClose`'s own scan bound — so `[{x: 1} {x: 2}]` keeps the lossy skip and keeps the
bail. That is the case `tests/lsp_lossless_recovery_wasm_test.ts` now uses as its LOSSY control,
having previously used `f(1 2)`: the conversion would otherwise have left that suite green with
its control no longer controlling anything.

**AND THE INSERT IS SAME-LINE ONLY — the guard is the whole difference between a faithful
recovery and a phantom, and the first cut of this change was the phantom.** Every list site skips
NEWLINEs before asking whether the list continues, because a list may legally span lines. Without
a guard that makes a missing CLOSER at end of line read as a missing COMMA, and the NEXT
STATEMENT becomes an element:

```
const xs = [1, 2      →  `expected `,` but found `print``, then
print(xs.length)         ``xs` is used before it is assigned` and
                         `list element expects a value, got void`
```

`expectClose` then reaches EOF having consumed nothing, marks the diagnostic LOSSLESS, and the
checker runs over a program nobody wrote — **the exact class the phantom pins exist to stop,
reintroduced by the change that retired one of them.** Master reports one diagnostic there
(`expected `]` but found `print``) and so does this, because a NEWLINE between the element and
the element-start token declines the insert. Measured on the built candidate against a pristine
master control, all three shapes byte-for-byte identical to master: `const xs = [1, 2` / `print(1`
/ `const a = { x: 1` each followed by a statement.

**THE PRICE IS REAL AND IS THE RIGHT ONE.** A missing comma at the end of a line inside a
MULTI-LINE list is no longer inserted, so it keeps the old lossy recovery and is not typechecked.
A closer that is missing and a separator that is missing are *indistinguishable* at a line end —
the tokens are identical — and guessing "separator" there is what invents a program. On ONE line
they are distinguishable, because a list that ends on that line has its closer there. The price
is a capability this change does not GAIN, not one it loses: the multi-line spelling behaves
exactly as master does. All four shapes are pinned in `tests/vl_lossless_recovery_test.ts`
(`NEWLINE_GATED`), each against MASTER'S OWN OUTPUT and each requiring a real type error placed
after the mistake to be ABSENT — the inverse of the positive cases, and the assertion that fails
if the gate is ever dropped. The pins were validated against the unguarded build, which produces
every forbidden message.

The guard reads the TOKEN STREAM rather than a flag threaded through the four callers:
`skipNewlines` leaves the NEWLINE it consumed at `P.pos - 1`, so "was a newline crossed" is
already recorded where it happened.

**The zero-skip half generalises the marker to all twenty `expectClose` call sites** without
touching any of them. The contract is unchanged — "the program the checker sees is the program
the user wrote, up to the inserted token" — and an inserted CLOSER satisfies it exactly as
`parseBracedBody`'s inserted braces do. `print(1` at end of line and a block whose `}` never
arrives are now typechecked; anything whose recovery ATE tokens still is not.

Measured on the built candidate, one program per spelling, each with a real type error placed
after the mistake so "no phantom" cannot be confused with "the checker never ran":

| spelling | diagnostic | checker ran | phantom |
| --- | --- | --- | --- |
| `f(1 2)` | ``expected `,` but found `2` `` | yes | none |
| `f(1 2 3)` (3 params) | two, one per gap | yes | none |
| `g(f(1 2), 3)` | ``expected `,` but found `2` `` | yes | none |
| `[1 2]` | ``expected `,` but found `2` `` | yes | none |
| `{ x: 1 y: 2 }` | ``expected `,` but found `y` `` | yes | none |
| `function f(a: i32 b: i32)` | ``expected `,` but found `b` `` | yes | none |
| `[{x: 1} {x: 2}]` | ``expected `]` but found `{` `` | **no — correctly still gated** | none |
| `const xs = [1, 2` + a statement | ``expected `]` but found `print` `` (master's own) | **no — the newline gate** | none |
| a multi-line list missing a comma | master's own two | **no — the price** | none |

**The strongest witness is the arity error that DOES fire.** `f(1 2 3)` against a two-parameter
`f` reports `wrong number of arguments: expected 2, got 3` — the phantom's own message with the
right number in it, which is what separates "the separator was inserted" from "the checker
happened not to run".

`vl fmt` is unaffected and must stay so: the comma goes into the TREE, not into the file. The
formatter keeps the ANY-diagnostic bail, refuses, and leaves the source byte-identical rather
than silently spelling the missing `,` in.

Measured: distilled corpus **zero cells moved**, all eleven gates green, three corpus fixtures
re-worded (the message changed from the closer's to the separator's) and one added
(`parser/call-missing-comma-typechecks.vl`). **Four phantom pins remain**; the next stage-2
conversion is the `then`-removal arm in `parseIf`.

## Which channel owns a NARROWED argument's type at a monomorphization pin

**The pin's own NAME owns it, and the checker's recorded type on the argument node is
consulted only to pick among that name's OWN members.** (D25, #1938)

Two channels answer "what type is this argument" during monomorphization, and they are
already both per-parameter columns of one instance:

* `pinned[j]` — the pin NAMES, from `monoArgTyName`, which reads the PARAMETER's declared
  annotation because mid-mono every `expr*` classifier is blind (`buildLocals` is post-mono);
* `pinTys[j]` — the ARGUMENT NODE's arena row, which knows the narrow.

The parameter slot and the body's binding column were built from the NAME; the RETURN
annotation's `substTyDeep` was built from the argument's ROW. Inside `if c is Circle` those
disagree — the annotation is still `Circle | null`, the checker has already typed the node
`Circle` — so `idg<T>(x: T): T` was minted `(param (ref null $uVarHeap[vi])) (result (ref
$uVarHeap[vi]))`. `vl check` rc 0, module refused at load.

### The measurement

A 187-cell grid over generic-call shapes (type parameter in the result vs not · `is` /
`!= null` / no narrow · nulvariant, plain variant, nulstruct, struct, nulreflist, reflist,
nulstring, string, nul-i32/f64, nul scalar list, nulmap, nullable closure, litunion,
nominal struct · direct / binding / nested / call-result / field-read / module-scope
delivery · generic returning `T`, returning a concrete type, two type parameters, a
forwarder), graded on `runs` · `loud check reject` · `loud emit reject` · `check-clean
invalid wasm` · `compiler trap` · `runs but wrong value`:

| | runs | loud check | loud emit | check-clean INVALID WASM | blockers (loud→silent) |
|---|---|---|---|---|---|
| master | 94 | 33 | 7 | **53** | — |
| (a) annotation owns it | 134 | 33 | 12 | **8** | 0 |
| (b) node type owns it | 98 | 33 | 10 | **46** | **6** |
| (c) shipped | **146** | 33 | 8 | **0** | 0 |

* **(b) is disqualified on the brief's own rule** — 6 cells moved from a loud outcome to a
  silent one, and 21 more from `runs` to invalid wasm. Its breakage is exactly where the row
  warned: a literal union's render SOFTENS to `string`, a nominal `P` renders `{x:i32}`, a
  closure renders an arrow where the pin needs a `$fnsig` marker, and a generic FORWARDER's
  leaf node still carries the ORIGINAL's `T`.
* **(a) is sound but leaves the result at a rep the checker does not believe in.** Its whole
  residue is the call RESULT's onward use: 8 silent cells at the boxed nullable scalars, and
  4 `runs` cells lost to a loud `field access but no struct type declared` because the
  instance returns `string | null` / `P[] | null` where the checker typed the expression
  `string` / `P[]`.
* **(c) is (a)'s consistency rung plus a GATED narrowing rung**, and it is what shipped.

### The ruling, in two rungs

1. **An instance is a function of its registry key.** The RESULT's substitution takes
   `letTyCol` — the same column the parameter slot and the body's bindings take — not
   `pinTys`. The registry is keyed on `pinned` alone, so sourcing the result from a column
   the key does not carry made the instance depend on something the key cannot see. That was
   an ORDER DEPENDENCE, not merely a wrong type: one program with two function declarations
   swapped moved between `runs` and check-clean invalid wasm, with identical call sites and
   an identical key.
2. **A narrowed argument's pin NAME is the narrowed spelling**, where the checker's recorded
   type renders a name that is a top-level MEMBER of the annotation's own union/nullable
   spelling AND that `monoAnnPinName` echoes back unchanged.

Rung 2 is the reason (c) beats (a), and the MEMBERSHIP gate is the reason it is not (b). The
justification for taking the narrow at all is `monoScalarAnnName`'s exact-name safety
property read at the CALL BOUNDARY: a pin becomes the instance's parameter annotation, so it
is safe exactly where a NON-generic function carrying that annotation already lowers the same
program. Measured, on the concrete twin of every rep in the grid — `function takeN(x: N): N`
called with a `W` value narrowed to `N` — **all ten run on master**, argument coercion
(`ref.as_non_null`, unbox) and result box included. Pinning `W` is equally legal as an
annotation and lands the RESULT off that path; pinning `N` lands the whole instance on it.

Where rung 2 declines (the nominal reps, whose render is structural), rung 1 alone keeps the
instance consistent — which is why the two rungs ship together and neither is redundant.

### What is deliberately NOT done

* **The narrowing is not decided by TYPE identity.** A `tySame`-based membership test would
  reach the nominal reps too (`{r:i32}` matching the `Circle` arm). It is not licenced: the
  grid has 0 silent cells and 0 regressions without it, and widening a rule past its measured
  need is the D-SHAPEFIELD precedent this repo keeps paying for.
* **`monoArgTyName` itself is unchanged**; the narrowing lives in a separate
  `monoArgPinName` that only `monoInstantiate` calls. `wasmEmit`'s `monoStaticIsResult` asks
  `monoArgTyName` about an `is` RECEIVER and const-folds on the answer — narrowing there
  would fold a guard the mono pass has no business deciding.
* **Five cells remain LOUD rather than running**: a narrowed `P[] | null` and a narrowed
  nullable closure whose generic RESULT is then indexed / called. Both are honest emit
  refusals (`field access receiver is not a struct`, `callee is not a function name`), both
  were check-clean invalid wasm before, and a loud floor beats a wrong instance.

## A REFUSAL the checker holds must ride the pin, and a deferred constraint belongs to ONE body

**A rule enforced at `vl check` and lost at monomorphization is not a rule — it is a rule
about spellings.** `checkBinary`'s equality arm asks two questions of the operands
(`isEquatable`, `eqCmpKindOfTy`); of a `T` they answer "equatable" and "OPAQUE", which is
correct about a type VARIABLE and useless about the instance. Nothing re-asked once the pin
was known, so `xs.indexOf(n)` over a `Circle[][]` was `vl check` rc 0 over a module the engine
refuses while the identical `a == b` was a clean checker error. (D35, #1946)

This is the third instance in three days of one shape — **information present at one layer and
silently dropped at the next** — after D25's "an instance is a function of its registry key"
and #1938's "a classifier's no-answer sentinel is not neutral when the caller has a default".
The transferable form: **when a checker rule consults a TYPE, ask what it answers for a type
VARIABLE, and whether anything asks again at the pin.** An answer that is merely *true* of a
`TyVar` is not an answer about the instance.

### Where the question is asked, and why not at emit

At the CALL SITE, through the deferred binary-op constraint (`noteBinCstr` /
`validateBinCstrs` / `binOpDefinedFor`) that already carried exactly this shape of question
from a generic body to its callers — its `==` arm asked only mutual compatibility, and now
asks both gates off one home (`eqRefusals`) that `checkBinary` also calls. The alternative was
a check inside `emit_mono`, which reaches the same programs; it was rejected because **`vl
check` is what an editor runs**, and a soundness rule that only the CLI's run path states is
invisible where the code is written. It also keeps ONE home: two places answering "is this
comparable" is the two-guesses shape the `eqCmpKindOfTy` header was written to end.

### The constraint list was a global keyed on a NAME, and that was already a defect

`substTyDeep` matches TyVars by name, so an unscoped constraint list makes every `<T>` in the
program one namespace. On master, `function addT<T>(a: T, b: T) { return a + b }` anywhere in
a file made `idT(c)` — a generic that adds nothing — report `operator '+' is not defined for
Circle and Circle`. **A false reject that predates this change, and the reason the equality
gate could not be stated without fixing it**: `indexOf`'s `self[i] == needle` would otherwise
have refused `xs.reverse()` over the same receiver.

Constraints now carry the DECLARATION that recorded them, and a call adjudicates only its own
callee's. A call site knows its callee to three degrees and each gets its own answer:

* a **declared** callee adjudicates its own body's constraints;
* a callee with **no declaration** consults everything, as before — but must not RE-RECORD.
  `validateBinCstrs` re-records a partially-substituted constraint under the hole it lands on,
  stamping the body it stands in as the new owner; with the whole list in scope, a HOF's inner
  `f(self[i], i)` re-recorded a sibling generic's `T == T` onto the HOF's own `T`, which is how
  `xs.mapIndexed(toI)` came to report `==` over an element type nothing in the program
  compares. **The re-deferral inherits the scoping bug of whatever it re-records**, so a fix
  that scopes only the direct read leaves the leak intact one hop away — and, symmetrically, a
  fix that scopes the read too far breaks something else (below);
* **no callee at all** — `genericFnAssignable` instantiates a function VALUE from its TYPE —
  consults everything, unchanged.

An owner-less constraint (module scope) always applies, so the scoping can only remove
cross-generic false rejects, never silence one that fires today.

### The callee's own DELIVERY is an axis, and holding it constant cost a round

The first draft scoped the unnamed callee to the ENCLOSING BODY, on the reasoning that a name
with no declaration is a closure parameter whose holes are the enclosing generic's own. **That
reasoning is persuasive and false**: it is also `const f = addT  f(c, c)`, where the holes are
`addT`'s, and the draft turned a loud `operator '+' is not defined for Circle and Circle` into
check-clean invalid wasm — a loud→silent move produced by the fix for loud→silent moves.

It survived a 1514-cell grid, because that grid crossed the NEEDLE's delivery and the
RECEIVER's delivery at five values each and spelled the callee `f(x)` in every cell.
**Enumerate the delivery of everything a call site names, not just the arguments.** The rule
that shipped withholds only the re-record from an unnamed callee, which is the narrower thing
the HOF case actually needed; the callee axis is now in the grid and in
`tests/cases/generics/error-deferred-constraint-true-positives.vl`.

### `validateBinCstrs` reached only the direct-call spelling

`xs.indexOf(nd)` never reached it. The same asymmetry the `u8[]`-meets-a-generic rule had, for
the same reason: **`self` arrives AHEAD of the argument loop the rule sits in.** Any rule
placed in that loop must be placed twice, and the UFCS half is now there.

### The measurement, and the one direction that needed defending

1712 cells, re-measured cell-for-cell after #1945 merged and identical in every column (T
binding × equatability of `T` over the rep vocabulary the grid enumerated × operation × route ×
needle delivery × receiver delivery × callee delivery × alias-vs-spelled-out). 225 moved, **0
genuine loud→silent**: 132 `check-clean invalid wasm → loud check reject`, 49 `loud emit → loud
check` (the same refusal one stage earlier), 18 `runs → loud check`, and 26 that LEFT a loud
outcome — every one of those the cross-generic false reject being removed, each with a master
diagnostic of `operator '+' is not defined for X and X` from a sibling generic the cell never
calls at that type, and each confirmed by deleting that sibling and re-running master.

The 18 are all `T = ("a"|"b")[]`, the cell D35 itself called its sharpest, and they are the
point rather than the cost. **A program that works because the emitter happens to hold a
comparison for one rep, while the checker refuses the identical comparison spelled out, is
relying on a coincidence one rep table away from changing.** The direct spelling has always
been `K[] isn't equatable`; the pin now says the same. `std/array.vl`'s ledger records this as
its first entry cleared by making a spelling LOUDER.

### The message goes in FRONT of the refusal, not behind it

The pin reports the direct spelling's sentence verbatim, so the two are greppable as one rule
— but the attribution is a PREFIX (`` `indexOf` compares its type parameter with `==` here: ``)
rather than the suffix the generic operator message uses. The reader is standing at
`xs.indexOf(n)`: they wrote no `==` and no `Circle[]`. The generic sentence can take
` (the call's argument types)` behind it because it ENDS on the two types; the equatability one
ends on a remedy clause (`— define a `==` operator for it`), and a suffix after that reads as
an instruction to define the operator *for the call's argument types*.

### What this does NOT reach, measured rather than assumed

* A NULLABLE `T` whose compare the checker ACCEPTS and correctly lowers — `string | null`,
  `i32[] | null` — is D35's MIRROR and is untouched: `eqCmpKindOfTy` answers `"nulstr"` /
  `"nullist"`, a compare core exists, the direct spelling runs and is right. There is no
  refusal to lose, so `eqRefusals` is correct to stay silent; the defect is that the PIN drops
  an acceptance. **D42**, 96 cells.
* **Whether the refusal being propagated is itself right.** For `T = ("a"|"b")[]` its first
  sentence says "a field is not value-comparable", and the field is `K` — `K == K` runs and is
  correct, as does `string[] == string[]`. So D35's close makes the pin state a refusal that is
  over-broad about its own reason, and the 18 cells it costs are not purely a caller's luck.
  **The fix is still the right call** — two spellings of one call answering with two severities
  is not a capability, and the silent answer was the permissive one — but the other half is
  filed as **D45** rather than absorbed into a sentence about coincidence.
* **The remedy clause it prints.** `— define a `==` operator for it` cannot be followed: a
  `function "=="` declaration parses, type-checks, and is silently discarded. **D46.** Left
  alone here on purpose: the clause lives in `eqRefusals`, the ONE home, so changing it changes
  both spellings, and choosing between "implement the dispatch" and "delete the clause" is a
  language-design call rather than a rider on this one.

### The axis a delivery grid cannot have: the SHAPE of the operand's type (D421)

**"Is the operand a hole" and "does the operand's type CONTAIN a hole" are different questions,
and every gate in the deferred-constraint machinery asked the first.** `tyIsHole` answers about
the type itself, so `function eqL<T>(a: T[], b: T[]) { return a == b }` — whose operand is a
`TyArray` OVER a hole — recorded no constraint at all. The pin had nothing to re-ask and the
whole apparatus above never ran: `eqL(circleList, circleList)` was `vl check` rc 0 over a module
the engine refuses, while the same comparison written out is loud and always has been.

**THE GRID THAT MISSED IT WAS THE RIGHT GRID FOR ITS QUESTION, and that is the transferable
part.** D35's 1,712 cells and D44's 741 vary the NEEDLE's delivery, the RECEIVER's delivery, the
CALLEE's delivery, alias-vs-spelled-out and the siblings — five axes about how the operand
ARRIVES. None of them is about what the operand's type IS, so all 2,453 cells hold it at `T`.
A delivery axis is not a shape axis, and a family whose mechanism is a predicate over the TYPE
is invisible to any number of delivery cells. The check that finds this cheaply is to ask, of
any rule keyed on a type predicate, "what does this predicate say about `T[]`, `T | null`,
`{ v: T }`, `(T) => T`" — four spellings, and two of them were defects.

**THE SAME WORD ONE LAYER DOWN.** D42 gave the emitter's `==` channel a `nodeTyIsTyVar` gate
for exactly this reason — a banked type that is a type VARIABLE is correct about the variable
and useless about the instance — and wrote it as IS, not CONTAINS. `a: T | null` is banked as
`T | null` inside the monomorphized instance for precisely the same reason, so the gate declined
to consult the second channel and the compare fell into the i32 tail. The rule is one sentence:
**wherever a predicate exists because a banked type may be about a type variable rather than
about the instance, it must ask CONTAINS.**

**A DEFERRAL IS ONLY SAFE ONCE SOMEBODY RE-ASKS.** `eqCmpKindOfArrayElem`'s array arm answered
`"none"` for a hole one hop down while the element arm one level up answers `""` for the same
`TyVar`, which is a false reject over `i32[][]`. Turning that `"none"` into `""` is one line and
is a LOUD→SILENT change when landed alone: measured, it takes a 468-cell grid's silent column
from 15 to 22, because the 9 cells whose element genuinely has no core leave their check reject
for check-clean invalid wasm (7) or a loud emit reject (2) with nothing standing behind them. On
top of the constraint widening the same line is a pure win. **Two rungs, one landing, and the
evidence is that the branch's moved set is a strict SUBSET of the union of the single-rung moved
sets — 25 against 34** — which is the arithmetic signature of a rung that is unsafe alone.

### `print`'s DOMAIN is a design rule; its container refusal was wearing a capability gap's words (D711/D712)

**`print` takes ONE value of `(i32 | i64 | f32 | f64 | boolean | string)` and that is the
DESIGN, not a codegen stage VL has yet to reach.** The refusal for an array / struct / map /
set / function value / union-of-those said `is type-valid but not yet supported by codegen`
on the stable `unsupported-lowering` channel; it is now a plain `tErr` in `toString`'s
words — `print expects one scalar or string value (…), got i32[] — print the elements or
fields individually`. `driver.builtinScan` and the message both render one
`typecheck.printDomainStr()`, so the domain the compiler advertises to LSP completion cannot
drift from the one it enforces.

**WHY THIS IS A RULING AND NOT A RELABEL, IN ONE MEASUREMENT.** Both refusal sites were
lifted and the corpus regraded: **19 cells move `loud check reject` → check-clean invalid
wasm and ZERO run.** Disassembled, the emitter falls through its ladder of positive rep
tests onto `call __print_i32__` with a `(ref $t)` on the stack — there is no partial
lowering to finish. What is missing is not a rep (a container's rep is an ordinary
`(ref $t)` the emitter already builds and reads) but a RENDERING the language has never
defined: separators, nesting, string quoting, a map's key order, what a closure prints as.
`print(1.5)` renders HOST-side (both hosts agree: `1e+21`, `Infinity`, `NaN`, shortest
round-trip) while a container must render guest-side through `__print_char__`, so
`print(x)` and `print([x])` would disagree on the same f64 unless Ryu is written in emitted
wasm — which `std:fmt`'s header and `std-design.md` D4 both decline from the other side.

**THE EARLIER VERDICT'S REASON 4 IS REFUTED, AND THAT ONE FALSE PREMISE IS WHY THIS DRIFTED.**
`destringify-types-program.md` ruled correctly that `print` does not learn to lower arrays,
but justified the channel with *"`print` has no declared type … so this cannot be an ordinary
assignability error — it has to be the same UNSUPPORTED-LOWERING admission"*. `toString` has
no declared type either and refuses out-of-domain arguments with a plain type error
(`toString expects an i32 or boolean, got string`). A settled design rule therefore spent
months counting against clause 2 on every scoreboard run, because the sentence conceded what
the ruling denied.

**THE SIBLING GATE KEEPS ITS CONCESSION, AND THE SPLIT IS THE POINT (D712).** `print` of a
BOXED VALUE UNION (`i32 | string`) is a real capability gap: every arm is already inside the
domain and `if v is i32 { print(v) }` runs today, so nothing about the output is undecided —
only the runtime tag dispatch is missing, and the emitter already performs that dispatch for
`is`. Grouping the two by their shared `print of …` prefix would have merged a design rule
with an implementable gap; the ablation separates them 19 / 0. General rule: **ask whether the
argument's MEMBERS are inside the domain. If they are, the refusal is a capability. If the
value has no members in the domain at all, the refusal is the domain.**

### PRINTABILITY is the fourth deferred capability, and the row's own prescription named the wrong LAYER (D401)

**`print` is a capability like `==` and `+`, and it was lost at the pin the same way.**
`tyPrintsAsRef` / `tyPrintsAsUnionBox` are asked of the printed value's type IN THE BODY,
where inside a generic it is a hole — `T` itself, or the `?elem.T` an `x[0]` read derives —
and a hole is neither a ref nor a box, so both floors answer FALSE and every generic `print`
is admitted. The emitter's print ladder is a run of POSITIVE tests ending in an unguarded
`call __print_i32__`, so the instance hands a `(ref $t)` to an `(i32) -> ()` import. Fixed as
the fourth table beside `binCstr*`, `argCstr*` and `escJoin*`, and it needed `tyHasHole`
rather than `tyIsHole` for the same reason D421 did.

**THE ROW SAID `monoInstantiate` AND THE SITE IS REACHABLE — the objection is not that it does
not work, it is which LAYER may state the rule.** D35's own ruling above already settled it
(*`vl check` is what an editor runs*), and D401 sharpens it into a criterion anyone can apply:
**when the whole content of a row is that two spellings ONE ANNOTATION apart disagree, the fix
has to land where they can be made ONE SENTENCE apart.** `monoInstantiate` can only say
`emitProgram:`; the concrete twin says `print of i32[] is type-valid but not yet supported by
codegen`, positioned. A pin constraint says the second with an attribution in front. A fix
that is loud in a different vocabulary from its own control is a fix that leaves the reader to
discover the relationship the row exists to state.

**THE GRID THAT FILED IT COULD ONLY SEE A THIRD OF IT, for the reason D421's could not see its
own shape.** D14's `lengrid.py` varies the OPERATION (`.length` vs `x[0]`) and holds the print
at the element read; it found 3 cells. Holding the operation at `print` and varying the
POSITION instead — the parameter itself, an element read, a field read, `.length` — finds 19,
of which 15 are the bare `print(x)` the row never mentions. **A grid's fixed coordinate is
where its blind spot is**, and the cheap check is to name the coordinate out loud before
believing a family's size.

**`tyPrintsAsRef`'s HEADER ASSERTED THE MISSING GATE.** It read *"nor a `TyVar` (a generic
body's `T` — monomorphization decides its rep at the call site, and the concrete argument is
gated there)"*. Nothing gated it there. A comment that names another site as the one holding
an invariant is a claim with a witness attached, and running it costs seconds.

### The seam is an AXIS of the deferred-constraint question, and holding it fixed hid four of them

**D551, D561 and D572 are one question asked at five places, and the first two grids fixed the
place.** `retgrid.py` varies the declared return type, the body shape, the argument type, the
call spelling and whether the result is printed — five axes, and the DESTINATION is a `return`
in every one of its 630 cells. Vary that coordinate instead and the same defect is at a local
declaration, a re-assignment, a struct field write and an array element write, on both sides of
the hole; `letgrid.py` finds 171 moving cells where `retgrid.py` finds none, because none of
them is a `return`. This is D401's lesson arriving a second time in the same family — **a grid's
fixed coordinate is where its blind spot is** — and it is worth stating separately because the
fixed coordinate here was not an obvious parameter at all. Nobody chose "the destination is a
return"; it was simply what the row that started the family happened to say.

**THE SHARP FORM: a deferred-constraint table answers for ONE seam, so ask what the OTHER seams
do with the same vacuous predicate.** `assignable(i32, T)` is vacuous wherever it is asked, and
by the time D572 landed there were six tables — `binCstr`, `argCstr`, `printCstr`, `escJoin`,
`retCstr`, `letCstr` — each covering one place a hole meets a concrete requirement. Two more are
filed (D581, D582) and both were found by *enumerating the destinations a value can reach*, not
by another sweep.

**AND A GATE INSIDE ONE TABLE HAD THE SAME SHAPE, WHICH IS WHY THE ABLATION EARNED ITS KEEP.**
`validateRetCstrs`' re-deferral — re-record a constraint whose hole substituted to another hole —
asked `tyHasHole(rg)`, the BODY side. That was the entire question when D551 recorded body-side
holes only. D561 widened the TABLE to the declared side and left the gate alone, so its widening
evaporated across one level of relay: `inner<T>` reached through `outer<U>` stayed check-clean
invalid wasm on D561's own landing, beside a one-call spelling that was already loud. **The grid
that owned that table could not see it**, because its `relay` axis puts the hole on the side that
already worked. The transferable check: **when a table is widened to a new side, every gate that
reads the table has to be re-asked about that side** — a widening is not one condition.

### An override whose lost cell prints the RIGHT value needs a different fourth term, and saying so is the honest move

**D561 exempted rather than overrode because its brand cell prints ten right values, and the
coincidence term is the one an override cannot argue around.** D572 met the same shape at the
same seam one node over — `d572o_brandlet_typar`, D561's branded accessor with the return
laundered through a hole-typed local — and it printed `1032`, which is right. It was OVERRIDDEN
anyway, and the difference is not a softer bar: **no capability is lost, only a second spelling
of a capability that remains.** `rowAt` still builds byte-identically through D561's own
exemption; corpus `cmp` is 0 DIFFER / 0 LOST where D561's widening cost two modules; and the
laundered spelling is precisely what D572's row was filed to warn is a relocation rather than a
repair. Exempting it would have doubled D571's residue — the forge reaching a local, a field and
an element as well as a return — and made the eventual `as A` landing bigger rather than smaller.

**The rule this leaves: when the lost cell's VALUE is right, do not stretch the coincidence term
to fit. State which term fails, and carry the override on a named replacement** — here, that the
capability survives, executably, on a line of a `keeps` fixture and in `d551/retgrid.py --price`.
An override argued on four terms where one plainly does not hold is how a bar stops meaning
anything.

## The `runs → not-runs` veto is overridable, and the override must be ARGUED IN THE ROW

**`CLAUDE.md` makes `runs → not-runs` the one condition the standing gate stops the world for,
and that is right: a program that worked and now does not is the failure a merge gate exists to
catch.** It is not, however, a proof that the program was *correct*. D426 is the worked
instance — four cells that ran only because `boolean | null` and a string litunion's `K | null`
happen to be bit-compatible with the i32 default an UNSUBSTITUTED `T | null` lowers to. The
emitted signature was for the wrong type in all four; the same source one binding over is
check-clean invalid wasm. Refusing them cost four accidental passes and bought 33 silent
miscompiles.

**THE OVERRIDE IS A CONJUNCTION, and all four terms have to hold:**

1. the lost cells run by **COINCIDENCE rather than by rule** — some accident of representation
   makes a wrong lowering happen to work, and the shape has instantiations where it does not;
2. the loss is **LOUD** — a positioned diagnostic, never a silent class. The direction the veto
   is really guarding is `runs → silently wrong`, and this is not that;
3. the price is **NAMED** — the exact cells in `distilled/named/`, so the trade is a number the
   next person can re-grade rather than a sentence they have to take on trust;
4. the reversal is **INSTRUMENTED** — the thing that would buy them back is identified, and a
   named set says when someone has landed it.

**AND IT MUST BE WRITTEN IN THE ROW, NOT INFERRED FROM A GREEN GATE.** In D426's case
`regress.py` does not fire at all, because the four cells were not in the derived corpus until
this landing put them there — so a reader grading the change by its gate output sees `0 runs
lost` and learns nothing. That is the failure mode this rule exists to prevent, in both
directions: **do not read "0 runs lost" as the only shippable outcome, and do not read this
override as licence.** A row that loses a running cell without arguing these four terms is a
row that has not finished measuring.

**THE ALTERNATIVE IS ALWAYS COSTED FIRST.** The narrower floor that keeps D426's four cells
exists and is one constructor smaller — and it leaves 12 of the 33 silent cells exactly as they
were, in exchange for a rule that reads *"reject a type parameter under a constructor, unless
the constructor is `| null` and the binding is one of two"*. A rule nobody can state at the next
site is not cheaper than the price it avoids.

## A parameter FLOOR is a question about the VALTYPE, so `T` under a `=>` is not the same as `T` under `[]` (D426)

**The emitter's parameter floor rejects a bare `T` at every argument rep and accepts `T[]`,
because every rung of its ladder asks about a CONSTRUCTOR — is this an array, a struct, a map,
a scalar — and each of them answers YES about a constructor over an unsubstituted type
parameter.** That is the same IS/CONTAINS confusion as D421's `noteBinCstr` and D422's
`nodeTyIsTyVar`, now at a third site; the reason it keeps recurring is that the narrow
predicate reads correctly at every one of them.

**BUT "CONTAINS" IS TOO WIDE HERE, AND THE GRID IS WHAT SAID SO.** The floor's question is
*does this annotation decide a wasm VALTYPE that the instance might not agree with*. A `T`
under a `TyFunc` does not: a closure parameter is the fat pointer at every instantiation. The
wide predicate turned **14 running cells into rejects** and every one of them was a `(T) => T`
parameter or its `T | null`-at-`boolean` cousin. **The distilled corpus and the corpus byte
comparison were both blind to it** — the change is byte-identical to master on all 1,942
buildable modules either way — so the only instrument that could see it was a grid built for
the family, which is the standing argument for building one before shipping a refusal.

**A REFUSAL WHOSE CELLS HAVE CONTROLS THAT RUN IS A FLOOR, NOT A CLOSE, and the difference has
to be written down or the next person reads the row as finished.** All 33 of D426's silent
cells have a control — the identical program with the lambda's annotation spelled at the
concrete type — that runs and prints the right answer. So what was lost is a LOWERING, and the
loud reject buys only that the loss is visible. The 33 are kept whole in `named/` precisely so
that the day per-pin lambda lifting lands they read `runs` and say so.

**A COINCIDENCE IS NOT A RULE, and pricing it is cheaper than protecting it.** `T | null` as a
lambda parameter runs at exactly two bindings, `boolean | null` and a string litunion's
`K | null`, because both rep as the plain i32 the unsubstituted default picks. All four inputs
of the niche compare agree with the direct spelling, so the programs are not wrong — they are
right for a reason nothing in the source states, and one binding away the identical source is
invalid wasm. Refusing them with the rest of the shape and NAMING the four cells is the
position; keeping them would mean the floor's rule is "reject `T` under a constructor unless
the constructor happens to be `| null` and the binding happens to be one of two", which is not
a rule anyone can hold in their head or check.

## Operator dispatch is decided at the REWRITE, so it may only ask questions the CHECKER has answered (D424)

**`drwWalk`'s `a op b` dispatch gated on `structIndexOfExpr(n.binLeft, ctx) >= 0`, which is a
question about the EMITTER'S LOCAL SLOT TABLE — and that table is filled by the emit pass this
rewrite runs ahead of.** Its `Ident` arm therefore answers for a PARAM, a module-declared
binding, a GLOBAL and a CAPTURE, and not for a plain function-body local. The consequence is a
capability that exists at four receiver deliveries and silently does not at the fifth:
`const a: V = { … }  a < b` inside a function body emitted `i32.lt_s` over two struct refs,
`vl check` rc 0, while the identical program at module scope runs.

**THE FIX IS A CHANNEL CHOICE, NOT A CLASSIFIER EXTENSION.** The self-fn branch needs one bit —
"is the left operand an object" — and the CHECKER already asked exactly that before resolving
the dispatch itself (`opSelfFnTy` runs under `if odsp is TyObj`). So it asks the checker's bank
(`nodeTyIsObj`) and the two stages agree by construction. The FIELD-closure branch needs the
struct table ROW to look a field up in and keeps `structIndexOfExpr`: widening it the same way
would be a claim the emitter cannot cash, and the two branches wanting different things is why
one gate could not serve both.

**THE GENERAL RULE, because this is the second time this shape has cost something.** A rewrite
that runs before a table is populated must not read that table as a PREDICATE. If the question
it needs was answered by an earlier stage, ask that stage; if it was not, the rewrite is in the
wrong place. `opIdxFnAtNode` — the `[]` operator's banked resolution, sitting eight lines below
this one in the same function — is the shape to copy when the checker's existing bank is not
enough.

**AND THE FIXTURE THAT WAS GREEN THROUGHOUT.** `tests/cases/objects/operator-self-method.vl` is
the tree's only operator-declaration fixture and every binding in it is a module global — one
of the four deliveries that worked. A single-position fixture over a feature whose lowering is
position-dependent is not coverage, which is the same finding #1995 records for D188's leaf
table and #1996 for the anonymous-row rung.

## A declaration nothing can reach is refused AT ITSELF, and the reject is DERIVED from the dispatch predicate rather than restated (D444/D445)

**The tree already refused two shapes of unreachable operator declaration and was silent about
two more, and the four had drifted into four different opinions about the same question.**
`parseFuncHead` refuses a quoted NON-operator name (`function "shout"`) because it "would let a
declaration take a name no reference could ever be written for"; the pass-1 hoist refuses a
mis-arity `"[]"` "so a malformed declaration is reported once, at itself, rather than at every
use site that fails to resolve"; `indexOpDeclName` refuses an un-annotated `self` because the
declaration name cannot be minted without it. D444 (any arity but 2 on a binary operator) and
D445 (a `"[]"` over a built-in indexable receiver) are the same sentence and were `vl check`
rc 0 with the built-in's answer coming back. **The ruling is that "no reference could ever be
written for it" is one rule with four sites, not four rules.**

### Which SEAM a gate belongs at is decided by what the predicate needs to read

**D444's gate is syntactic and D445's is not, and getting that backwards was the standing
belief.** D425's row records D46's parser home as unable to host a declaration-site reject
because "that arm has the NAME spelling and not the resolved type of `self`". That is exactly
right for the index operators — an ALIAS (`type Xs = i32[]`) and a NEWTYPE (`type Xs = new
i32[]`) are both swallowed and neither is spelled `i32[]`, and a generic `function
"[]"<T>(self: T[], i: i32)` is swallowed too — so D445 sits at the pass-1 hoist beside the
arity check, keyed on `hpt[0]`. It is exactly *wrong* for the unary case: arity is a property
of the token stream, `parseFuncTail` already holds the parameter list because
`indexOpDeclName` inspects it there, and no resolved type is involved. **So D444 was never
blocked behind D402 and D445 never could have been parser-resident.** Ask what the predicate
reads before deciding where it lives; "the other half of this family lives over there" is not
an argument.

### The reject must be the NEGATION of the dispatch gate, spelled by calling it

**D445's gate calls `tyBuiltinIndexable` — the same function `checkIndexNode` consults to
decide the swallow — rather than re-listing arrays, maps and strings.** The set refused is then
by construction the set the checker walks past, and the two cannot drift: a receiver added to
the swallow becomes refusable in the same edit. Re-listing would have produced a second opinion
about the same question, which is precisely the failure the four sites above had accumulated.

**It subtracts exactly the two arms the dispatch predicate answers `true` for out of CAUTION
rather than knowledge.** `tyBuiltinIndexable` returns true for an un-pinned hole and for the
error type because at a USE site the conservative answer is "leave it to the built-in arms". At
a DECLARATION site the polarity inverts: refusing must require *knowing* the declaration is
dead. A hole is a live receiver (`function "[]"<T>(self: T, i: i32)` dispatches for every
non-built-in receiver, measured) and an error type has already been reported at the annotation.
**A predicate reused across a polarity flip needs its caution arms named and removed, not
inherited.**

### A row's TITLE is not its population, and the grid is what says so

**D445 was filed as "a `"[]"` declaration over a non-object `self` is silently ignored" and a
gate written from that sentence would have condemned six working receivers.** Measured over 15
receivers, `i32`, `f64`, `i64`, `boolean`, `new i32` and the union `i32 | string` all dispatch
correctly and print the declaration's answer; only arrays, maps, strings and aliases/newtypes
over them are swallowed. The six are kept in `distilled/named/` as boundary cells for that
reason. The same round corrected the brief that scheduled the work, which read the row's "std
declares four index operators" as "std's four index operators are inert" — they are nominal
structs (`new { base, length }`), they dispatch, and the emitted module calls them
(`(return_call $26)` into `getI32`). **The row said std was a live CUSTOMER a gate must agree
with; that is a different sentence from "std is broken", and only running it separates them.**

**THE COMPRESSION IS THE FAILURE MODE, NOT THE ROW.** The row said `"[]"` is inert at
`self: i32[]` and `self: string` — built-in indexable receivers — and that the STRUCT control
dispatches. std's views are structs. Compressing that into "std ships four inert operators"
inverted which half of the row std was on, and then supplied the reason to prioritise the work.
A one-sentence summary of a row that distinguishes a population from its control cannot be
trusted to have kept the distinction: **re-derive the population from the row, and then run
it.** `tests/cases/std/buffer-view-bracket.vl` was already in the tree and prints
`1.5 2.5 7 9 3.25 11 6 4` — cross-module dispatch on the nominal brand, both spellings,
compound writes. The refutation cost one command.

**This was the second brief-level premise refuted the same day by an agent running the code
instead of reading about it**, which is the point worth keeping: a premise arrives with the
authority of whoever wrote it and none of the evidence, and the cheapest moment to test it is
before any work is scheduled on it.

### The runs-lost override, and what the boundary half of a named set is for

73 grid cells go `runs` -> loud check reject, and the four-term conjunction above holds: they
run by coincidence (each cell's own body says 99 and the program printed the built-in's
answer — the `check-clean silently wrong` class the census records ZERO of in 250,238 cells),
the loss is loud at the declaration's line, the price is named, and the reversal is
instrumented. **The instrumentation detail worth copying is the EXPECTATION.** Each named cell's
expected stdout is the DECLARATION's answer, never the built-in's, so the cell's grade answers
"did dispatch happen?" rather than "did the program run?". Two consequences follow, both
wanted: a price cell whose reject is ever lifted grades `runs but wrong value` — silent, and
reported — instead of quietly reading `runs`; and the eight D425-inert boundary cells baseline
as `runs but wrong value` rather than `runs`, so the day D425 lands its own gate they REPORT
instead of BLOCKING on eight runs-lost. The neighbouring `d425c*` set records the built-in's
answer and so baselines as `runs`; that is the older convention and this set deliberately
departs from it.

**36 of the 111 named cells did not move at all, and they are the more important half.** A
price set says what a candidate cost; only a boundary set says the candidate stopped where it
was supposed to. Here one comparison carries it: `d444_lt_a2_obj` grades `runs:true` (the
declaration's answer, dispatch) against `d444_lt_a2_i32` at `runs:false` (the native answer,
D425's inertness).

### The grid was wrong twice, and both times it looked fully populated

**Neither bug produced a gap, an error or an odd column. Each produced a complete table of
plausible verdicts answering a different question from the one asked** — which is the only
failure mode of a probe that a green-looking run cannot distinguish from success.

**(1) The use site was held constant while the declared operator varied.** The first generator
carried a per-RECEIVER use expression (`print(a - b)` for the struct row) and looped the
operator over `-`, `+`, `*`, `/`, `<`. The `<` cells declared `function <(self: V, other: V)`
and then measured `a - b`. All of them graded; none graded its own declaration. This is
#2001's `cell(): i32` wrapper one level out — there the harness's return type reported the
mismatch instead of the operator's, here the harness's operator did. **The tell is structural:
a cell's source should not require finding the operator in two places to read.**

**(2) The `<` body returned the answer the built-in already gives.** Every operand pair is
`7 <op> 1`, so native `<` is `false` — and the declaration returned `false` too. The two cells
that are the entire arity-2 dispatch/inertness discriminator, `d444_lt_a2_obj` (must dispatch)
and `d444_lt_a2_i32` (must not), both graded `runs:false`. Twelve cells were reporting a
measurement they could not have made. Changing the body to `true` is the whole fix, and it is
what turned the boundary half of the named set from decoration into evidence.

**BOTH BREAK ONE RULE: a cell's expected answer must differ from the answer it would give if
the thing under test did nothing.** That is why `grade()` records `runs:<stdout>` rather than a
bare `runs`, and why every cell's body disagrees with the built-in on its own operands — the
discipline D425's row already recorded costing its grid eight cells, applied one axis further
in. A grid that cannot fail is not a measurement, and neither of these announced itself.

### Stating that rule did not stop the next grid from breaking it; RUNNING it did

**The rule above was written down, and the very next grid over the same family broke it
again.** D471/D425's generator (`scripts/silent-sweep/d471/opdeclgrid.py`, since deleted) ordered its string
and literal-union operands ASCENDING while its numeric ones descended, so `"ab" < "cd"` is
natively `true` — and the `<` declarations returned `true`. Thirty-two cells could not have
distinguished dispatch from inertness. Nobody noticed while writing the table; the run did.

**The fix is to give every cell a DO-NOTHING CONTROL and compare against it, rather than
against a remembered native answer.** A control is the cell's program with the DECLARATION
DELETED and nothing else changed, so it IS, by construction, the answer the cell would give
if the thing under test did nothing. `--verify` then grades every control and FAILS on any
cell whose control answer equals its declaration answer. That turns the rule from a thing an
author must hold in mind while writing a table into a thing the instrument refuses to run
without — and it is what caught the 32.

**It also improves the grade itself.** With both answers in hand a cell reads `dispatch`
(printed the DECLARATION's answer), `inert` (printed its own CONTROL's answer), or `loud`,
instead of a `runs:<stdout>` a reader has to interpret. The `inert` verdict in particular is
no longer an inference: it is an observed equality with the program that has no declaration.

**The one shape the rule does not apply to, and why saying so matters.** Four of the pins in
that grid have NO operator site at all — they declare and never use — so cell and control
print the same thing by construction and differ only in whether the program compiles. Their
measurement is `accepted` vs `loud`, not a value comparison, so there is no answer for the
control to accidentally supply and `--verify` skips them. A blanket application of the rule
would have flagged the very cells that carry the most load: `d471_pin_inter` is the only cell
in 770 that can see the declaration gate by itself, and it is what pins the intersection
look-through against a future narrowing.


## A blocker that survives re-measurement can still be the wrong blocker

**D425 was left open twice on a sentence that was TRUE, and closing it required noticing the
sentence was about the wrong thing.** The filed blocker was *"`self` must be an object type"
is FALSE for `self: AB`* where `type AB = {a:i32} & {b:i32}` — because `AB` IS an object and
the site refuses to dispatch over it anyway. That was re-measured on both sides of #2004,
found live, and re-measured again on master `2f1f0621`, found live a third time. Every
re-measurement agreed, and every one of them was answering "does the SITE dispatch over an
intersection?" when the question the gate needed was "can the DECLARATION tell that `AB` is
an object?".

Those are different questions and they have different answers. `intersectTy` merges `{a}` and
`{b}` into a real `TyObj`. `declaredTyOfName` then wraps it: `singleAliasMemberTyIx`'s `TyObj`
arm is gated on `isPlainAliasRef`, false for an intersection's right-hand side, so the alias
stays an opaque one-member `TyUnion` — **deliberately, so the emitter can intern `AB` as a
named struct**, and the comment there says as much. The object is one field access away from
any code willing to look.

**The asymmetry is what makes the look-through safe at the declaration and unsafe at the
site.** At the declaration the predicate decides whether to REFUSE, so seeing through the box
can only accept more; a box it fails to see through costs a missing reject, never a false one.
At the site the same collapse would diverge from the emitter's `singleMemberAliasTyIx` twin,
which is the divergence `declaredTyOfName` is written to prevent — that is D402's row and it
is untouched. **Transferable: when a blocker keeps re-measuring live, check whether the probe
and the gate are asking the same question before inheriting the conclusion.** Three
re-measurements of a true sentence bought nothing; one look at what produced it closed the row.

**Runner-up predicate, recorded so nobody re-derives it.** The row's own measurement said the
silent class is "exactly a `self` type that has a native lowering for the operator", and
`binOpDefinedFor` is that predicate, already written and already documented as the single home
for "`checkBinary`'s accepted forms". It is the wrong POLARITY. Its stated default for an
operator it does not model is `true` ("no false reject"), which is safe when a `true` PERMITS
and unsafe when a `true` REFUSES: gating the reject on it refuses `function "^"(self: V,
other: V)` over a struct — which dispatches today — and says something false about `^` over
`string` besides. A shared predicate is only reusable in the direction its default was chosen
for.

**And asking what that default ANSWERS, rather than only whether it could be reused, found two
live defects** — filed as D492 and D493, both D35's sentence at operators D35's own fix does not
reach. `binOpDefinedFor` is what `validateBinCstrs` adjudicates a deferred hole constraint
through, so every `true` it returns is an ACCEPTANCE at a generic call site: `^` is unmodelled,
so `function g<T>(a: T, b: T) { a ^ b }` pinned at `string` is `vl check` rc 0 over a module the
engine refuses, while the identical body annotated `string` is a loud checker reject; and the
`%` arm, which does exist, asks only `isNumeric`, so `f64` remainder reaches
`emitProgram: operator '%' has no f64 form` where the direct spelling is a positioned
`operator '%' is integer-only`. **The transferable step is the cheap one: when a predicate is
rejected for reuse because of its default, spend the five minutes finding out what that default
is currently answering.** The reuse question was a dead end; the same reading of the same six
lines was not.


## An ACCEPTANCE must ride the pin too, and it does not ride the same channel a refusal does

**D35's rule — "a rule enforced at `vl check` and lost at monomorphization is a rule about
spellings" — has a mirror, and the mirror needs a different layer.** `xs.indexOf(nd)` at
`T = string | null` was `vl check` rc 0 over a module the engine refuses while the identical
`a == b` written directly ran and was correct. Same sentence as D35, opposite sign: not a
refusal the pin dropped, an ACCEPTANCE it dropped. (D42, #2217)

`binEqNulNiche` decides whether a `==` needs the null-guarded lowering, and it asked one
channel: the type the CHECKER banked on the operand node. `monoCloneBody` rebuilds only an
instance's STATEMENT SPINE and **shares every leaf expression**, so one `self[i] == needle`
node serves every instantiation of `indexOf<T>` and the type on it is `T` however the instance
was pinned. `eqCmpKindOfTy` answers `""` for a `TyVar`, which is correct about the type
variable and says nothing about `string | null`.

### Why the deferred constraint is the WRONG channel here

D35's fix rode `noteBinCstr` / `validateBinCstrs` and placed the gate at `vl check` **because
`vl check` is what an editor runs**. That reasoning is about a RULE. This row has no rule to
state — the checker is right to accept, `eqRefusals` is right to stay silent, and there is
nothing a call-site gate could say. What is missing is a LOWERING, and a lowering can only be
chosen where the instance exists, which is emit. **The transferable form: "state the rule at
the earliest layer that can see the instance" and "choose the lowering at the layer that emits
it" are the same principle, and they land in different files.** Checking whether the existing
channel fits before building one is the step, not assuming it does because the previous row's
did.

### The second channel was already written, and so was the precedent for asking it

The emitter's rep classifiers — `exprNullableString`, `exprNullableRefNiche`, `exprNulClosure`,
`exprNullableList`, `exprNulScalarListKind`, `exprNullableRefArray` — are `fnIx`-SCOPED, and a
monomorphized instance IS its own emitted function with its own parameter kinds, so they answer
per instance where the node cannot. `isNumRecvBaseName`, in the same file, has exactly this
two-channel shape for an `is` receiver and its header already says why: *gating on the node's
banked type alone cannot see an instance at all.* `binEqNulNiche` was a one-channel consumer
that predates it. **The `*OfTy` twin was written; the question was which caller had not asked.**

`eqCmpKindOfOperand` is the one home, and it is **gated on `nodeTyIsTyVar`, not on "the first
channel said nothing"**. `eqCmpKindOfTy` answers `""` for six different reasons and five of
them mean *the existing dispatch owns this rep and is already correct* (a literal, a literal
union, a value-union box, the two SENTINEL-repped nullables, the error hole). Only the type
variable means the question was never answered. A gate on the empty ANSWER rather than on its
REASON would have wrapped a null guard around compares that already null-test correctly — the
`fnAssignKindGuard` shape from #1938, where a "no answer" sentinel is not neutral.

### State the admission on the MECHANISM'S boundary, not on the grid's enumeration

The closing grid contained `string | null` and `i32[] | null`, and the first draft of every
paragraph about this change named those two. **The fix is `eqCmpKindOfNulInner`'s whole niche
family** — `string[] | null`, `boolean[] | null`, `i32[][] | null` and a nullable CLOSURE moved
with them, inline and through a declared alias, measured one file per cell on both compilers.
A grid enumerates CELLS; a fix has a BOUNDARY, and the boundary is stateable here because the
compiler already names it in one function.

The cost of getting this backwards is not symmetric. Naming two reps where five moved
UNDER-promises, which is the direction `std/array.vl`'s ledger has been wrong in exactly once
before and calls out as the one that "cost a caller a capability it already had". It also hides
a failure-kind fact: the two the grid ran were `check-clean invalid wasm`, and the `nulreflist`
and `nulclosure` cells were a check-clean runtime TRAP, so "all invalid wasm → runs" is true of
those sixteen cells and is not the family's shape.

**And the sixth token is a compound-claim trap.** A draft filed `Circle | null` beside
`i32 | null` as "a BOX and a struct-eq shape, not niches with compare cores" — false for the
first, and false against three readings of this change's own diff (`eqCmpKindOfNulInner` answers
`"nulstruct"`, `eqKindIsNulNiche` lists it, and the new second channel has an explicit
`nulstruct` arm). Two `Circle | null` bindings compared directly run and are correct; what
refuses the generic route is `emitProgram: ref valtype with no interned shape`, isolated by a
hand-written generic **containing no `==` at all** that fails identically and RUNS at
`T = Circle`. A nullable STRUCT cannot be a generic ARGUMENT and the compare is never reached.
**Two cells failing by two mechanisms were given one shared reason.** Both found by the
`std-api-reviewer` pass, which is the sixth consecutive time it has produced the closing
change's next correction on this module.

### Both consumers of the answer must get the channel, and the measurement says so

A `==` needs two decisions: whether there is a GUARD (`binEqNulNiche`) and which CORE goes
under it (`eqCoreKindOfBin`). A first cut wired the channel into the guard alone, and
`i32[] | null` then reached `emitNulNicheEq` with the core selection still answering -1: eight
`std:array` cells became a loud `emitProgram: `==` over this operand rep has no compare core`.
Silent → loud where silent → **runs** was the win, which is the failure this row's grading is
written to catch. Both read the one home now, which also keeps the frame-reservation scan
(`leqNoteBin`) in agreement with the emitter by construction, as its own header requires.

## A capability rule the pin states must be a rule SOMEBODY holds

D35's `==` gate re-asked a question the checker already answered. **`binOpDefinedFor`'s `+` arm
was doing something different and worse: stating a rule at the pin that existed at neither
spelling.** "Any two arrays are a list concat" is not what the emitter does — there is exactly
ONE concat core, `emitListConcatI`, the i32 backing — so `Circle[] + Circle[]` was
check-clean invalid wasm through a generic, and written directly it fell past the list arm into
the NUMERIC tail and emitted `i32.add` over two refs. (D44, #2217)

`concatRefusal` is the one home, read by `checkBinary`'s concat arm, by `binOpDefinedFor` and by
the emitter's floor (`binConcatHasNoLowering`, the `+` twin of `binEqHasNoLowering`). Three
things about it are worth keeping:

* **Its accept set is not the `==` one, and reusing that would have removed a capability.**
  `eqCmpKindOfArrayElem` answers "none" for a literal-union element, and
  `("a"|"b")[] + ("a"|"b")[]` concatenates correctly today. Two operators, two boundaries, two
  functions. The `boolean | null` / `i32 | null` pair makes the same point inside one type
  constructor: the first is the i32 sentinel 2 and concatenates, the second is a value-union
  BOX and does not, so "a nullable element" is not the axis.
* **It DEFAULTS TO ACCEPT**, which is `binOpDefinedFor`'s own stated convention. Every rep it
  refuses was RUN at both spellings first; a rep it has not measured keeps today's behaviour.
  An over-refusing capability rule removes something a caller has.
* **The pin's arm must mirror `checkBinary`'s ORDER, not just its answers.** `binOpDefinedFor`
  softened literal unions before its string test and `checkBinary` softens after both the
  string and array arms, so `T = "a"|"b"` was admitted at the pin and refused written out. Two
  functions computing "the same" predicate in a different order are two predicates.

### The false reject a capability rule widens, and the axis that hid it

Tightening `+` made a **pre-existing** leak fire in a new place: a call through a bound local
names no callee, so it adjudicates EVERY generic's constraints, and `substTyDeep` matches
TyVars by NAME. On master, `const g = idT  g(structList)` already reports `myIndexOf`'s `==`
refusal — a generic that compares nothing, refused for a comparison in a function it never
calls. That is #1946's rung 2 at the one callee delivery its fix could not reach. A local bound
to a bare Ident naming a declared function now NAMES that declaration (`fnAliasScopes`, a table
separate from `fnDeclScopes` because a function VALUE must keep its exact-arity gate), so
`const f = addT  f(c, c)` keeps its own true positive and only the cross-generic leak goes. A
closure PARAMETER has no initializer to resolve and is deliberately untouched.

**The 741-cell grid did not find it; a fixture did.** #1946 records that holding the CALLEE's
delivery constant cost it a round. This grid varied the callee's delivery at five values and
held something else constant: **every cell had ONE generic in the file.** A cross-generic leak
is invisible to a grid with no siblings. The transferable form is one level up from #1946's —
enumerate what the PROGRAM contains, not only what the call site says.

## `==` and `!=` are NOT overloadable, and the diagnostic that asked for one is retired with it

A `function "=="` declaration parsed, type-checked, and was silently discarded: `checkBinary`
returns on the equality arm before the operator-dispatch tail and `drwDispatchOp` excludes
`==`/`!=` at the emitter, so the structural compare ran and the program printed the answer the
declaration was written to change. Meanwhile `eqRefusals` ended its refusal with
`— define a `==` operator for it`. **A `vl check`-clean WRONG VALUE, with a diagnostic
prescribing the thing that produces it.** (D46, #2217)

**Rejected rather than implemented, and the deciding measurement is who the diagnostic's
customer is.** The clause fires on a CONTAINER — `K[]`, `Circle[]` — and a container's compare
recurses through `emitStructEqRec`, `emitListEqRCore` and `emitListEqSCore`, three cores with
no per-element dispatch hook, and through `isEquatable`, std's four `needle: T` exports and the
map key. Honouring the top-level struct case alone would leave the message still prescribing
something inert one container deep, and would create a NEW silent class: a user `==` that some
consumers honour and others do not. **A half-implemented dispatch is worse than none, because
the half that works is what makes the reader trust the half that does not.**

Two rules follow, and the second is the one that makes this a close rather than a move:

* the reject lives in the PARSER, at `parseFuncHead`, because that is where the symbol-token
  spelling (`function ==(…)`) and the quoted one (`function "=="(…)`) converge on one `name` —
  one home, four spellings with `!=`;
* **the diagnostic changed in the same commit.** `— define a `==` operator for it` became
  `— compare a projection whose components are value-comparable, and only one that no two
  distinct values share`. Leaving the old clause beside the new reject would be strictly worse
  than the state the row was filed against: a message recommending a declaration the compiler
  now refuses. **A prescription and its implementation are one change.**

**A REPLACEMENT PRESCRIPTION INHERITS THE ORIGINAL'S QUALIFIERS, and the first draft dropped
them along with the sentence's predicate.** `std/array.vl`'s ledger has one entry it calls its
worst-shaped — the only one that ever printed a WRONG ANSWER rather than a wrong claim — and it
is this remedy stated UNQUALIFIED ("project to a key and search that", where a first element is
not a key). A diagnostic that imports the unqualified half hands the defect to every caller, and
for `==` it is worse than for a search: two distinct values sharing a projection compare EQUAL
rather than merely being found at the wrong index. The same draft also ended on "…whose
components are" and stopped — **a sentence with no predicate that passed every gate**, because
`@error` matches a SUBSTRING and the fixture's directive stopped before the clause. One
directive now runs to the end of the sentence. **A message is a claim, so it needs a test that
reads all of it.**

Nothing in the tree declares a `==` or `!=` operator function, so the reject costs no
capability. The 12 grid cells it moves `runs → loud check` are an `i32` comparison beside an
inert declaration: the answer was right, and it was right only because the declaration did
nothing.

## A loud reject's BOUNDARY is where its family's silent cells sit — and a reject with a fixture is a PIN, not a defect (D402, D441, D442)

`type AB = {a:i32} & {b:i32}` makes `const c: {a:i32, b:i32}[] = [{a:1,b:2}]` a loud emit
reject, and the alias is never mentioned by the annotation that fails. Filed as D402, it looks
like an unexamined defect. It is not: `tests/cases/structs/struct-alias-union-inline-elem-array-floor.vl`
is an `@emit-error` fixture whose whole purpose is to keep the reject, written after a
destringify slice opened the gate once on a dual-run that read 1,029 agree / 0 disagree while
being blind to the pairing that matters. **A row that does not name its own pin invites a
re-lift**, so the first thing a closer grades is whether a fixture already answers the
question.

**The mechanism was recorded backwards, and the probe is what said so.** The row said the
element tables hold two rows for one layout. Folding the resolution into `checkArrName`'s own
failure message reads `row=AB via=bridge NOTDECL` at every rejecting cell: there is ONE row for
the layout — the dedup is the ingredient — and `shapeElemDeclaredStructIdx`'s trailing
`nameIsStructDecl` gate closes on it because a canonicalized object intersection is a
one-variant `UnionDecl`, not a `TypeDecl`. Five of nine probed cells never reach the reject at
all, which is the half a message alone cannot report.

**The lift candidate is measured clean on every population reachable without a full census, and
is still refused.** Corpus `cmp` byte-identical over 2,378 modules (0 DIFFER, 0 LOST); the
distilled corpus loses 0 `runs`, moves 0 classes `→ silent`, and turns **399 census cells** from
loud emit reject into `runs`; a 103-cell cell-matched grid moves 21 cells, all to `runs` with the
RIGHT answer, 0 lost and 0 → silent. The pin's stated harm — a shape-armed union routed into the
union-arm narrow machinery — does not reproduce, because with no declared twin the gate never
fires at all. **That is a real result and it is not a licence.** An emitter accept-set widening
over a gate with a fixture and a header owes its own `rep-fuzz-check.sh`, its own mono grid and
a re-derived census; folding it into a row-settling change is how the 1,029/0 dual-run got
written the first time. The measurement is banked as the named set
`d402-intersection-elem-gate` so the next attempt starts from it.

**The generalisable finding is where the silent cells were.** D402's reject reaches eight
positions and misses two; both misses run and both are correct. One step past the boundary,
with a SECOND declaration or a SECOND spelling in the same program, are two check-clean
invalid-wasm cells:

* **D441** — two intersection aliases of one layout, both as ref lists. The STRUCT table mints
  one row per alias NAME (`type 0`, `type 1`, identical layouts, distinct wasm heap types); the
  REF-LIST table dedups on LAYOUT and mints one array whose element is `(ref null 0)`. So
  `q[0].b` applies `struct.get 1 1` to a `(ref 0)`. **Two tables, two different keys, one
  program.**
* **D442** — an alias ref list assigned into a structurally-spelled field list, at exactly the
  struct-FIELD position D402's reject does not reach. Two ref-list wrappers for one layout and
  no coercion between two spellings the checker's own hint calls one type.

So: **grade a loud row's neighbourhood at the positions the reject does NOT reach.** That is
where a silent sibling can exist, and it is the only place it can.

**LANDED 2026-08-28 (#2004) — and this section got two things wrong.** The refusal above was
right about the *owed work* and wrong about the *reason*, and it is worth recording which is
which, because the second error would have survived indefinitely.

*One:* "the pin's stated harm does not reproduce, because with no declared twin the gate never
fires at all" — the cell is not an emit reject on either side. It RUNS, correctly, on base and
on the lift. The conclusion held and the sentence supporting it did not, which is exactly the
failure mode a measured close is supposed to prevent. What replaced it: a poison probe at the
gate fires on **3 of the 2,386** corpus modules that predate this change — the pin plus two
whose resolved row really is anonymous — and those two build BYTE-IDENTICALLY with the gate
lifted, so the reach is live and the answer does not move; a 10-cell grid of the protected
population moves nothing. **A pin
whose premise is refuted is a pin to retire with its evidence.** The fixture keeps its path and
its program, becomes `@run`, and carries the measurement in its header.

*Two:* D441 and D442 were filed as "not moved by the candidate" with an unbuilt price ("the
ref-list table keys on the ELEMENT ROW, which mints a second array type per alias and costs
module size"). Both were true of THAT candidate and neither was the fix. Their root is D402's
one gate over: `internShapeAs`'s D0 recorder banked the ALIAS name's arena type — a
one-variant `UnionDecl` — so `slotCanonId` returned the "never merged" -1, `buildStructTwins`
tests that key FIRST, and no struct-alias-union row had ever been compared against any other.
Recording the SHAPE's type instead closes D441, D442 AND D443, costs nothing on the corpus
(2,391 modules, 1,948 identical, 0 DIFFER, 0 LOST) and is the same degenerate `sTyIxOfNameTy`'s
generic-application arm was added for. **When a row's price is "unbuilt", the number to
distrust is the price, not the row.**

---

## A rung can score ZERO on every population you can derive and still be the reason the change is sound (D442)

The D441/D442/D443 fix is one line: record the shape's arena type at the row mint instead of the
alias name's. It ships with a second rung that closes no inventory row, moves no cell of the
distilled corpus, changes no corpus module's bytes, and would read as gold-plating in any diff.

It is what stops the one line being a miscompile. Two struct rows collapse to one wasm heap type
only when their field SEQUENCE matches, and `structFieldCodesEq` compares field CODES
positionally and never NAMES. `collectS`'s `TypeDecl` arm has canonicalised field order against
an existing same-fieldset row since `xfail-miscompile-permuted-struct-fields.vl`. `internShapeAs`
— the SECOND mint site, one layer down — never did, and **could not be caught doing it, because
its rows had never been eligible to merge in the first place.** The moment they were,
`type AB = {b:i32} & {a:i32}` beside a `{a:i32,b:i32}[]` field merged with `a` and `b` in
opposite slots and went from check-clean invalid wasm to check-clean **WRONG VALUES**.

Three things follow, and the third is the one that generalises.

* **A dormant gap is not a small gap.** The omission had zero observable consequence for as
  long as the guard above it declined, and full consequence the instant it stopped. Opening a
  merge, a dedup or an accept set means auditing every invariant the *closed* path was
  vacuously satisfying — the reordering rule was written down, tested and shipped, and still
  only covered one of two mint sites.
* **The grid found it and no derived population could have.** One cell of 151 — the permuted-arm
  crossing, which exists in that grid only because reversed arm order was an axis. The corpus is
  blind to it (nothing declares a permuted same-layout pair), and the distilled corpus is blind
  to it (the class did not exist to be collapsed). It is now kept whole at
  `distilled/named/d402_permuted_arm_field_alias.vl`, which is what `named/` is for.
* **Ablate for LOAD-BEARING, not for effect.** The eight-subset ablation table shows the rung
  changing nothing on every row and every graded population; read as an effect table it is
  deletable. Read as a *soundness* table — R1+R2 has a silent cell, R1+R2+R3 does not — it is
  mandatory. **A rung's ablation column is evidence about what it BUYS, never about whether it
  can come out.**

---

## An operator reject's PLACEMENT is a language decision, and its price is counted in DISPATCH GATES, not in gates (D425, D443, D444, D445)

`function "+"(self: i32, other: i32)` parses, type-checks and is silently ignored: `checkBinary`
reaches `opSelfFnTy` only under `if odsp is TyObj`, so a `self` that can never be an object is
unreachable by construction. That is D46's shape at the nine other operators, and D46's answer —
reject at the declaration — is the right shape. **What was wrong was the price**, and the row
now carries the corrected one rather than a patch.

**Three dispatch gates, three predicates.** A declaration-site reject has to be the negation of
the gate that would have reached it, and there are three of them with three different rules:
BINARY dispatch asks `T.tys[lt] is TyObj` at the site (and must keep accepting `self: T`, which
DISPATCHES at an object site, and the un-annotated `function +(self, b)` the tree's own fixture
uses); `"[]"` / `"[]="` resolve by the RECEIVER'S type through `opIdxBindGen`, a different rule
with `std/buffer.vl`'s four exports as live customers (D445 — the same inertness holds there,
and D425's price rested on a false "nothing in the tree declares one"); and UNARY has no
dispatch path at all — `checkUnaryNode` never looks and `opSelfFnTy` requires arity 2, so a
one-parameter declaration is inert at EVERY receiver while `compiler/lint.vl` records in its own
words that it dispatches (D444). **Three components disagreeing about whether a feature exists
is a price, not a detail.**

**The call site is the wrong layer, and a program says so.**
`function "+"(self: i32, other: i32): i32 { return self + other }` runs today, and its own body
is an i32 `+` site: the narrowest site-reject that catches this row refuses the declaration it
is complaining about, refuses every unrelated arithmetic site in the same program, and points at
a line that is not the bug. D46 put its reject in `parseFuncHead`; that home cannot host this
one, because the deciding input is the RESOLVED type of `self` and the parser has only its
spelling.

**And the binary predicate cannot be spelled honestly yet.** `type X = A & B` is invisible to
five of the nine object/struct gates measured against its plain-struct twin (D443), including
this one: `function "+"(self: AB, …)` over `AB` operands is `operator '+' is not defined for AB
and AB` while the structural spelling of the same shape dispatches. A declaration-site gate
saying "`self` must be an object type" would freeze a factually false sentence into the compiler
for a declaration that is entirely about an object. **D402's root is a prerequisite, not a
neighbour** — which is why D425 stays open with a price rather than closing with a patch, and
why D444 does not: its predicate is arity plus the operator name, both of which the parser
already has.


---

## A MIRROR is a claim about ORDER as well as about predicates (D492, D493)

`binOpDefinedFor`'s header has said, since it was written, that it "Mirrors `checkBinary`'s
accepted forms". For the integer-only family it mirrored neither the predicate nor the order,
and the two failures had different outcome classes — which is why D492 and D493 were two rows
and one edit.

**The predicate half.** `checkBinary` rejects `& | ^ << >> >>>` and `%` on a float operand in
one arm, under a comment beginning "BITWISE / SHIFT / REMAINDER are INTEGER-ONLY" and a 12-line
rationale for why float remainder cannot be lowered by the `a - trunc(a / b) * b` identity. The
pin's copy of that rule had `%` in the plain arithmetic arm asking `isNumeric` alone (true of
`f64`, D493) and had no arm at all for the six bitwise/shift names, which therefore fell to the
function's documented `true` tail (D492). **The rule was written twice and one copy was wrong.**
`binIntOnlyOp` and `binFloatOperandPair` now hold it once, read by `checkBinary`'s reject and by
the pin's mirror, so adding an operator to the family reaches both sites or neither.

**The blocker was the row's own false sentence, and it is the transferable part.** D492 refused
to take the fix because modelling `^` "means deciding what `^` IS … a statement about the
language a defect row should not make on its own". That sentence is what kept the row open, and
it was wrong: `checkBinary` had already decided, in writing, with a rationale. **When a row
declines a fix as a language question, check whether some other layer has already answered it —
a mirror that is out of date is not a design decision waiting to be made.** The cost of the
mistake was one PR, and the same mistake in the other direction (taking a real language question
in passing) would have been worse, so the check is the cheap half of the discipline rather than
an argument against caution.

**The ORDER half, which a predicate-only mirror gets wrong.** `checkBinary` reaches the
integer-only rule only AFTER its operator-dispatch arm, so an object receiver with a `^`
overload is decided there and never asks this question — and it lowers: a
`function "^"(self: V, other: V)` at a pinned hole prints its own answer today. A mirror that
copies the predicate and not the position is a FALSE REJECT for those programs, and the ablation
priced it at 2 grid cells — and that number is the NAIVE variant built and graded, not an
estimate off the table, which matters because the first estimate was 6. This is the second time
this exact shape has been recorded in this
one function: the `+` arm carries a comment explaining that it must read the UNSOFTENED types
because `checkBinary` softens AFTER its string and array arms (D44). **Two arms, same lesson —
mirroring a decision procedure means mirroring where in it the question is asked.**

`objOpDispatchTy` is that deferral, and its shape is deliberate. `checkBinary` asks
`opSelfFnTy`, which takes the right operand's NODE index, emits diagnostics and can re-enter
`checkNode` — none of which belongs in a pure predicate. So the deferral asks the same two
routes (a free `self`-function whose first parameter is named `self`, or an operator FIELD) from
TYPES ALONE, and stops before every condition that exists only to produce a diagnostic. That
makes it **deliberately the weaker question — "a dispatch is available", not "the dispatch
type-checks" — and the asymmetry is the whole justification**: a false TRUE leaves a cell exactly
as silent as it already was, a false FALSE is a check reject for a program that runs. When a
pure predicate has to approximate an impure one, approximate in the direction whose errors are
the ones you already have.

### #2007's runner-up predicate was right about the danger and wrong about the conclusion

The parent PR rejected `binOpDefinedFor` as D425's reject-gate because "gating the reject on it
refuses `function "^"(self: V, other: V)` over a struct — which dispatches today". That
observation is correct and it is exactly the veto this landing had to route around. What did not
follow is that the predicate was therefore unfixable: the polarity problem is a property of
using it as a REJECT gate for a different question, not of the predicate. Reading the same six
lines with the opposite question — what is this default currently ANSWERING? — produced D492 and
D493; measuring what a naive fix would cost produced `objOpDispatchTy`. **A predicate that is
wrong to reuse can still be wrong on its own terms, and those are two separate readings.**

### The census cannot see this family, and that is checkable rather than probable

`gencensus.vl` emits exactly ONE generic declaration across all 250,238 cells —
`function idg<T>(x: T): T { return x }` — and its body contains no binary operator. So no census
cell records a deferred constraint, none reaches `binOpDefinedFor`, and block D (9,000 cells,
graded on both compilers) and the distilled corpus (1,477 representatives) each moved zero cells
at this landing. **A zero from a population that structurally cannot contain the family is not
evidence of safety, and the difference is one `grep` away** — `grep -n "<T>" gencensus.vl` is one
line. Report the grep beside the zero; a reader who sees only the zero will read it as coverage.

### The price, and why the override holds

36 cells went `runs` → loud check reject: the bitwise and shift operators over `boolean` and over
a string literal union, through a type parameter. They ran on the REPRESENTATION rather than on a
rule — `true ^ false` printed `true` because the boolean rep is an i32, and `"b" ^ "a"` printed
`a` because the literal union rides two interning indices and `i32.xor` of them lands on a member
— while the direct spelling of every one of them has always been
`operator '^' is not defined for boolean and boolean`. There is no spelling in which a programmer
could have chosen this behaviour; it was reachable only by writing the operand type as a type
parameter. The override is `pingrid.py --price`, which asserts per cell that (a) it ran, (b) its
direct twin is loud, and (c) the twin's refusal names that operator — 36 of 36, and a cell whose
twin RUNS would be a veto rather than a price.

### A grid axis can hide a `runs` cell, and the absence looks identical to safety

The grid's cells come in two BODY shapes: `bind` writes the operator's result to an unused local
and returns a constant, `ret` returns the result. They were expected to be equivalent. They are
not: with an operator overload on the left operand, `bind` RUNS and prints the declaration's
answer while `ret` is check-clean invalid wasm. A one-shape grid would have reported the veto
cell as absent — with `ret` only it never appears, and with `bind` only the residue never does.
**When two spellings of "the same" program are available and cheap, run both; a grid reports a
missing axis as a clean column.**

## A check must FAIL when its population is empty

The do-nothing rule says a CELL's expected answer must differ from the answer it would give
if the thing under test did nothing. This is the same principle one level up: **a CHECK's own
result must differ from the result it would give if the check did nothing.**

Found 2026-08-29 by running `d492/pingrid.py --price` from a tree without its ledger:

    price cells: 0  seed build/vl-compiler.wasm
      (a) ran on the base seed            : 0 fail
      (b) direct twin is LOUD             : 0 fail
      (c) twin's refusal names the op     : 0 fail
    price: ... override holds

Zero cells, three zero-fail lines, "override holds", **exit 0**. A green result from a
population that does not exist, and nothing in the output says so. The realistic causes are
a partial checkout, a rebase that dropped the set, or a `git apply` that skipped it — none of
which announce themselves.

Both `--price` grids now exit 1 on an empty list with a message saying nothing was verified.
The two rules were violated in one day by authors who had each read the other one, which is
the argument for making both **executable** rather than documented: `d471/opdeclgrid.py
--verify` refused 32 of its own author's cells for breaking the do-nothing rule minutes after
they read it.

Related: a `--price` run against the POST-landing seed reports VETO rather than a false pass,
because term (a) legitimately fails once the cells are loud. That is the safe direction; the
check takes the BASE seed.

## No implicit container widening (owner ruling, 2026-09-23)

**A container of T never implicitly becomes a container of a wider U.** An `i32[]` delivered
where an `(i32 | null)[]`, an `(i32 | string)[]` or a nested `f64[][]` is declared, a `K[]` of a
literal union where a `string[]` is, and a map whose key or value would widen are programs the
language refuses, and the message says so: `i32[] is not (i32 | null)[]: a container never
widens implicitly … Build the source as `(i32 | null)[]`, or copy it with `.map((x): i32 | null => x)``.
The author writes the copy, or builds the container at the wide type from the start.

**Only a `readonly` list is covariant** (second ruling, same day). A MUTABLE wider list is
refused whether its element changes storage (`i32[]` into `f64[]`, which would be a hidden copy)
or keeps it (`C[]` into `(C | null)[]`, which would share the list and let a `null` reach the
`C[]`, D2161), and the refusal says so and names both fixes: declare the destination
`readonly (C | null)[]` for a read-only view, or copy with `.map((x): C | null => x)`. The
`.map` copy is offered for every element: a nullable union-arm element took it when D2193
closed, and a nullable-list element when D12901 did.

**A `readonly` destination keeps the converting copy for now.** `i32[]` into `readonly f64[]`
and `Circle[]` into `readonly Shape[]` still lower as the D965/D791 element-converting copy,
licensed where nothing writes the source, and every store position lowers it (push, indexed
store, map store, field store and global assignment, D2163), except under `| null` or nested in
another list, which the checker refuses until the copy is built there (D2196). A view that shares storage is the follow-up; it
would also close D2162, a `readonly` return the copy lets diverge from a later write.

**Inference is not widening, and the rule keys on each list's ORIGIN.** An un-annotated list
literal is BUILT at the type it flows into, so there is no narrower handle: a literal, or a
`const` bound to one, is exempt, while the lists INSIDE it are judged by their own expressions
(`const ls = [circles]` into `(C | null)[][]` is refused, since `circles` is annotated). A `let`
may be re-pointed at any list, so its initializer vouches for nothing. A generic call builds its
result only when its declared result names a type parameter and no existing list goes in,
directly or inside a map or record argument (`filled(2, { r: 1 })`, not `id(xs)`). One origin
is still taken on trust, a call of a function with no return annotation, which is too wide
(D2194). An UN-ANNOTATED PARAMETER is not a destination at all: each call specialises the
function at the argument's own type, so `function total(xs) { … }` runs over an `i32[]` and an
`f64[]` with no copy (`unannotated-list-param-no-widening-runs.vl`).

**Every fix a message prints builds, and a test applies each one.** The `readonly` fix names the
whole destination (`readonly (readonly (C | null)[])[]` for a nested list) and is offered only
when this checker accepts that spelling for this delivery; where no view builds — a copy under
`| null` or nested in another list (D2196), a written source — the message offers `.map`, or
"Build the source as `X`", X being the destination without its outer `readonly` and `| null`,
the type the source's own declaration can take. `tests/vl_widen_hint_test.ts` reads each
printed fix, applies it, runs it, and checks the element it delivers.

**Scope.** The walk goes through nullables, unions, nested lists, record fields and function
types. A map has no read-only view, so it refuses a list value or key whose element differs, and
a view of a union or nullable element reached from a mutable list, since a view stored back
through the wider map may itself view a narrower list; a list shared at its own element type
(`{[string]: string[]}` into `{[string]: readonly string[]}`) passes. A record value is shared,
not rebuilt, so a list field whose element differs is refused even into a `readonly` field
(D2100 is the rebuild that would lower it). A literal `const` whose contents are stored into
(`ls[0] = v`, `ls.push(v)`, `o.xs = v`) vouches for nothing and is judged at its own type. Out of
scope, each with its own owner: a record field widening with no list inside (`{x: i32}` into
`{x: i32 | string}`, D2100/D2160 and the record rule below), and a map value widening with no list
inside (`{[string]: C}` into `{[string]: C | null}`), which shares its entries and runs read-only
while a write through the wider map is refused by the record rule's map arm.

**What it cost, measured before landing.** The distilled corpus lost `runs` in exactly 8 cells
(`d773_readonly_*`, `d791_*`, `d822_*`, `d852_escape_*`), every one an annotated `Circle[]`
read as a mutable `Shape[]` through the retired copy. In `tests/cases` 31 fixtures moved: 26
respelled with `readonly` destinations (the copy machinery they pin now serves `readonly` only),
3 refusals reworded, and 2 that run unchanged once generic calls were exempted and D1798 closed.
No `std` module is affected. A first cut that refused inferred sources too cost 620 corpus
classes (12,170 census cells), all un-annotated literals, which is why inference stands aside.
Keying the exemption on each list's origin, and extending the walk to maps and record fields,
moved no further corpus cell. Over the 221 hand-written review probes of #3065 (two rounds),
19 programs that ran on master are refused, every one a MUTABLE wider list — shared (`C[]` into
`(C | null)[]`, 10) or copied (`i32[]` into `f64[]`/`i64[]`, `Circle[]` into `Shape[]`, 9) — at a
binding, argument, record field, nested list or mutated `const`; each message names a fix that
builds. In each, the list that widens is mutable at its own level (x2, `(readonly (C | null)[])[]`
from `C[][]`, is the one with a view inside: its OUTER list is mutable, and a view stored into it
reaches the `C[][]`).

A method call's receiver is `self`'s argument and gets the same verdict in every spelling —
`xs.f()`, `xs?.f()`, a generic `self`, and a receiver inside an un-annotated body, asked at
the call that pins it: `ks.join(",")` refuses exactly where `join(ks, ",")` does (D2165).

**Why a copy is not the answer.** VL lists alias: `const b: i32[] = a; b[0] = 9` is seen
through `a`, and so is a callee's store through its parameter. An implicit converting copy
breaks that silently — a callee's `xs[0] = 9.5` never reaches the caller's list, and nothing at
the call site says a copy was made. An implicit VIEW instead is unsound for writes (a `9.5`
stored into an `i32` list). A copy the author wrote is visible at the call site; one the
compiler inserted is not. `readonly T[]` (D1686/D1687) remains the one covariant spelling,
because a read-only view needs neither a copy nor a write check.

**What the first ruling changed, and what it did not.** The refusal the checker already gave
(every pair except the three numeric ones, and those three when written through) was worded as a
capability gap — "type-valid … but not yet supported by codegen … no element-converting copy
exists" — and counted by `goal-scoreboard.py` as a clause-2 concession. It is now a design
refusal and leaves that count. That is not the relabelling the next section warns against: the
rule comes from a ruling with a reason (aliasing), not from what the emitter happened to lower.
The 2026-09-23 grid (29 element pairs × 9 positions × read-only / write-through-the-wide-handle /
write-through-the-original, 765 cells) moved zero verdicts under the first ruling; the second
ruling, above, is the one that retired running programs, and it was priced first.

## Array covariance over ALIASING lists: what VL actually owes, priced (D411, D501, D661B, D741, D742)

**This is a language-design decision the compiler cannot make for itself, and it is the root of
the largest clause-2 cluster in the corpus.** The section exists so the decision can be taken
from the numbers rather than re-derived; every figure here was measured on `ca5fa21a`.

### The unsound pair

Two facts, each independently correct, and together the classic hole:

1. **VL lists ALIAS.** `const b: i32[] = a; b[0] = 99` prints `99` through `a`, and so does the
   same store made by a callee through its parameter.
2. **The checker admits COVARIANT array assignment.** `assignableGo`'s `TyArray` arm is
   `assignable(sTail.aElem, d.aElem)` (typecheck.vl:16480), with no mutability qualification.

So a `Circle[]` flows into a `Shape[]`, a store through the second handle puts a non-`Circle`
into the list, and a read through the first sees it. `vl check` returns 0 for all of it.

### Three faces of one hole, and only one of them is currently loud

| face | witness | today |
|---|---|---|
| the two destinations need different element STORAGE | D411/D501 | **loud emit reject** — 33 corpus cells, the largest clause-2 cluster |
| the two destinations are different unions sharing a BOX | D741 (`d741_w0_base`) | **check rc 0, then `wasm trap: cast failure`** |
| the source is ANNOTATED, so covariance applies directly | D661B | **check rc 0, invalid wasm** |
| the literal is EMPTY, so the element is pinned first-wins | D742 (`d741_o1_hole_k1_first`) | **check rc 0, invalid wasm** — and the OTHER order is a clean check reject |

The first row is loud only because the wasm validator happens to notice. It is not a design
rule the checker could state narrowly and correctly, and **D741 measured why**: over a
36-cell grid varying the two destinations' element types, the outcome is EXACTLY the storage
partition with zero deviations — `Shape[]` + `Other[]` (two unrelated declared unions,
`tySame` false) RUNS, `Circle[]` + `Shape[]` is refused. The separating predicate is "is the
element boxed", which is a representation fact. **Fourteen cells run with a differing element
type**, so no rule in the type system's vocabulary is co-extensive with today's behaviour.

### The four real answers, and what each costs

**(a) Array INVARIANCE.** Built twice — once for D661B, rebuilt from scratch on `ca5fa21a`.
Distilled corpus **617 behavioural classes / 14,309 census cells `runs` -> NOT-RUNS**; all 7 of
D411's single-destination controls lost; **203 of D661's 211** grid cells lost. Sound, and by a
wide margin the most expensive thing in this file.

**(b) Element-hole unification for un-annotated literals only.** This is the cheap-looking
option and it is not available. It already EXISTS for the empty literal — `constrainEmptyD`
(typecheck.vl:1537) pins `s.aElem = d.aElem` from the first destination and the second is then
checked against it — so the price of extending it to a non-empty literal is measured rather
than estimated: **exactly 10 running cells**, the differing-union pairs above. It is also
order-dependent and unsound in one direction today (D742), so extending it would propagate a
defect rather than a rule. And it is not a ninth deferred constraint table: all eight key on
`tyHasHole` -> `TyVar`, while an un-annotated list element is the unrelated `-1` open slot for
which `tyHasHole` is FALSE and `substTyDeep` a no-op, and their pin is the generic call site,
which a two-destination binding in a non-generic function never reaches.

**(c) A read-only view** (`readonly T[]`, or covariance permitted only where no store can
reach). This is the answer that keeps both facts and costs no running program, because every
cell that runs today stores through at most one handle. It is a real language feature: a second
array type, a variance rule that reads it, and a decision about what `.push` does to it.
Nothing has been built or priced. **Since built** as `readonly T[]` (D1686/D1687), and since 2026-09-23 the ONLY
covariant list spelling ("No implicit container widening", above).

**(d) Value semantics for list assignment** (copy on assign). Changes aliasing for programs
that run today, which is fact (1) above; D411's third enumerated option is the same observation
from the other side. It also has no answer for `const e = []; take_i(e); e.push(1); take_f(e)`,
which is why the element-widening copy probe refuses by hand.

### What the compiler should NOT do, and this is the trap

**Re-word the emit refusal into the checker.** It looks like a clause-2 close: the 33 cells
stop being `loud emit reject`. It is not one. The rule it would state is the storage partition
wearing type-shaped clothes; it closes only the face the validator can see, leaving D741's trap
and D661B's invalid module untouched; and because `goal-scoreboard.py` counts an emit reject
but scores a non-conceding CHECK message as neither, the cluster would leave the scoreboard
without a single program compiling any better. **That is strictly worse than leaving it at
emit**, where at least it is counted.

The standing instruction it violates is already in CLAUDE.md — "making a failure LOUD does not
move the goal", and clause 2's purpose of keeping "legal" from drifting to mean "whatever the
compiler accepts". A refusal relabelled as a design rule is exactly the drift.

### The tripwire

The deleted `scripts/silent-sweep/d741/gen741.py`'s 123 cells are in `distilled/named/`, 46 of them
running. Any future candidate for (a)–(d) re-grades against them in one command and has to say
which of the 46 it costs.

## Record depth covariance: the reads-only rule, field by field (D2060, 2026-09-22)

`assignable` admits `{x: i32}` where `{x: i32 | string}` is declared — depth subtyping — and
VL records alias exactly as lists do: the emitter hands the callee the caller's struct. So the
covariant-array hole above has a record twin, and a store of `"s"` through the wider handle
trapped `cast failure` at the caller's next `q.x + 1`. **No new semantics were chosen here.**
The rule is the owner's A9 reads-only rule, already governing lists: a covariant delivery is
legal exactly where nothing it reaches WRITES a widened slot.

**Since 2026-09-29 it governs only deliveries that share a storage.** An existing record whose
field is STORED differently at the destination is refused outright, written or not, and a fresh
one is built there ("Record covariance: only a fresh value widens", below).

* **What counts as a widened slot.** Every field path whose type differs between the delivered
  value and the destination (`.x`, `.inner.x`, `.xs[]`, a map's `[]`), including the slots of a
  union member the value can be narrowed to. A slot owned by a fresh literal is exempt — no
  other handle sees it — so `f({ x: 1 })` still runs when `f` writes `p.x`.
* **How a write is found.** From the delivery, through the checker's occurrence index
  (`cwIxBuild`, the list rule's own): a binding's every use, a parameter's body, a relay into a
  further call, a closure capture, a store into another place, a `for` element, a `map`/`filter`
  callback, a function-typed parameter (every argument its callers pass), a return (every call
  of the function, method spellings included), `??`, an `if` arm. A value an expression
  statement discards goes nowhere. A JOIN is a delivery: an operand narrower than the type a
  list literal, an `if` value, a `??` or an inferred return joins it into is checked as
  delivered there, and every delivery is decided after all bodies are checked. Writes a widened slot at any hop → refused at the delivery,
  naming the write (and its file, across modules). Flow- and context-insensitive, frame-keyed,
  like the list closure, and memoised per (binding, widened slots) so N deliveries to one
  parameter cost one walk of its uses.
* **Where it differs from the list rule, and why.** The list rule's third answer — "escapes
  through a form the closure does not model" — keeps the emitter's decline, because a list has
  a converting copy to fall back on. A record has none: the emitter aliases it, so the only
  non-silent answer to an unfollowable handle (a function-typed parameter, a consumer the index
  does not model) is the refusal. That is the price, and it is the D1686/D1687 shape: the list
  twin was settled by a `readonly T[]` spelling, and the owner has since ruled the record one —
  `{ readonly x }` bounds plus inferred read-only parameters (D-Q4 (c)). Filed as D2101, which
  that build closes. The unfollowable handles are now function values held outside a parameter
  (a list element, a record field) and chains past a depth limit of about a thousand calls.
* **Where it meets the container rule** ("No implicit container widening", above). A delivered
  list or map whose ELEMENT changes storage (`i32[]` into `f64[]`, a literal union into
  `string`, a record into a boxed union, or an element still a type variable) is copied or
  refused by the container rule, so no handle is shared and this rule stands aside. One that
  keeps its storage is shared — a list of records whose fields widen, and D2161's `C[]` into
  `(C | null)[]` — and this rule refuses a store the source's slot cannot hold. Since D2161's
  close the list rule refuses such a widening at the delivery unless the destination is
  `readonly`, so a shared list reaches this rule only as a view, whose own writes are refused.
* **What a delivered union is, and when a read ends the path.** A union (or nullable) source
  delivered into a record is one of its members, so each member the record accepts contributes
  its own widened slots. A read of a scalar out of the value holds no slot a store can reach, so
  the path ends there — `it.qty * 10` is not an escape. A `match` arm is its value like an `if`
  arm, a spread's elements stay at the same element slots, a rest parameter holds the packed
  list, and a value the checker typed as an error gives no verdict.
* **A value read back out of the source keeps the source's type.** Every store of anything else
  into a widened slot is refused, so the slot only ever holds its source type, and `p.a = p.b`
  (or `const t = p.a` then `p.b = t`) stores a value of that type. This is the one
  flow-sensitive fact the rule uses; a value from ANOTHER argument's widened field would need
  that argument's own type, which the rule does not track.
* **A write is judged by its value's static type.** Each widened slot carries the SOURCE's own
  type there; a store whose value type is assignable to it (`p.x = 5` into an `i32` source's
  widened `x`) cannot break the source's rep and runs. A store of a value typed wider than the
  source's slot — `"s"`, or a parameter typed `i32 | string` that happens to hold an `i32` — is
  refused. The analysis is flow-insensitive, so a write in an `if` arm the run never takes is
  refused too, and context-insensitive, so a function returning its parameter carries the
  widened slots to every caller's result; those are the static price, recorded rather than
  fixed. A value whose type is a type variable or an error type is unknown and refuses, and a
  type parameter on the SOURCE side counts as widened — except by parametricity: when the
  value entered a generic function at its only `T`-supplying parameter (`self: T[]`, and `T`
  elsewhere only as a function parameter's argument type), every `T` in the body is one of that
  slot's own values, so storing one back is a permutation (`sort`'s swaps) and runs. Every slot
  `T` stands in must carry one source type, and a slot that also holds other values (another
  list element, an earlier store) voids the argument.

## Default arguments v1: the expression is the DECLARATION's, the evaluation position is the CALL's (owner, 2026-09-01)

**"let's do A — schedule in defaults, then we can do tracking."** Default arguments ship as a
general feature and track-caller becomes their first customer, rather than a `CallerLoc` magic
TYPE fusing a general mechanism and one special case into a single rule. ROADMAP §Next's
track-caller row carries the survey that reached this: Swift, C++20 and C# all express the
callsite magic through default arguments plus one intrinsic, and only Rust hides it — at the
cost of attribute machinery and fn-pointer shims.

Trailing defaults, annotation-required, literal-only shipped earlier under B15a. **v1 completes
it**: a module-scope `const` and the `__callsite__` intrinsic join the admitted set, and UFCS
stops disagreeing with the plain spelling about arity.

### The semantics, in one sentence, because everything else follows from it

**A default expression comes from the DECLARATION and its names resolve THERE; only its
EVALUATION POSITION is the call site.**

Both halves are load-bearing and they pull in opposite directions, which is why the sentence
has to say both. Resolution at the declaration is what makes a dependency's
`join2(a, b, sep = SEP)` take *its* `SEP` when the entry module declares a different one —
otherwise a library's default would mean whatever the consumer happened to name a binding.
Evaluation at the call site is what makes `__callsite__` possible at all: a value that IS the
call's position cannot be computed at the declaration, and Swift/C++'s `#line` /
`source_location::current()` are the same trade.

**The three admitted forms are exactly the forms for which that sentence needs no machinery.**

* **A LITERAL** has no names, so there is nothing to resolve.
* **A MODULE-SCOPE `const`** has one name, resolved against the module frame
  (`isModuleScopeConst` — the module frame specifically, not the scope chain, so the callee's
  own parameters and locals cannot answer) and then MARKED
  (`ast.markDefaultGlobalRef`). The mark is the mechanism: the checker's `Ident` arm and the
  emitter's `emitIdentNode` both consult it before consulting the caller's locals, so a
  caller-local sharing the const's name cannot capture the substituted reference. Across
  modules the merge already gives it for free — `SEP` becomes `SEP$mN` and the entry's `SEP`
  is a different name — once the merge walks parameter defaults at all, which it did not
  before (`modRwFunc`).
* **`__callsite__`**, which is not an expression and is legal in no other position.

**`const` and not `let`, deliberately.** An immutable module binding has the same value at every
call site, so "evaluated at the declaration" and "evaluated at the call" cannot be told apart
and v1 owes no answer about which it meant. A `let` can change between two calls, which would
make the question real and answerable only by deciding something this feature is trying not to
decide. Everything else — a call, an allocation, a reference to an earlier parameter — stays
out for the reason B15a gave: it would have to be evaluated inside the callee, and a callee
that evaluates its own defaults must know which arguments were omitted, which is an ABI change
rather than sugar.

### The fixed-arity compatibility argument, unchanged and restated

Defaults are CALL-SITE SUGAR. A call omitting trailing arguments is normalized to the callee's
full arity before monomorphization and before signature collection, so the wasm signature always
carries every parameter, `fnSigKeyOf` keys off the DECLARATION's parameter list, the `$fnsig`
closure ABI never sees arity variance, and **no overload resolution enters the language**: a
k-argument call maps to exactly one function. A function VALUE therefore keeps its FULL
signature — `const kv = k; kv(1)` is an arity error, pinned — which is the same edge the
rejected `CallerLoc`-type design had, so the spelling choice cost nothing there.

### `__callsite__` is the ONE default whose node is minted per call site

Every other admitted form means the same thing at every call, so every other form SHARES one
arena node. `__callsite__` cannot, so `driver.csPreMintLocs` mints one
`{ file, line, col }` object literal per CALL and banks it; `ast.fillArgDefaults` substitutes
the banked node for the marker at both the checker's padding and the emitter's rewrite, keyed
on the same Call node so the two cannot disagree.

**It is a PRE-PASS, run at the top of every `checkProgram` caller, and that placement is the
whole design.** `nodeTyIx` is sized to the arena at `checkProgram` entry, so a node minted later
reads its type back as -1 forever — D969's recorded cost, and the reason `parseTemplate`
desugars in the PARSER rather than in a rewrite. Minting before the sizing puts these nodes
inside the checker's own numbering, so they are typed, collected and lowered by the ordinary
machinery and **nothing downstream knows the argument was synthesized**. The alternative
considered and rejected was cloning at `emit_rewrite` with a hand-carried type: it needs the
object literal's shape registration to survive a type the checker never computed, which is the
same class of blindness D969 named.

The pass is USAGE-GATED — a program declaring no `__callsite__` default mints nothing, banks
nothing, and emits byte-identical wasm. Measured: 2,045 corpus programs compile byte-for-byte
identically against a `git archive` control of the pre-change tree.

**The anchor is the CALLEE's own token** (`where` in `where(1)`, `f` in `x.f(1)`), which is what
Swift's `#line` and Rust's `Location::caller()` report for the same call. It is read through
`nodeToks`, NOT `fmt_util.tokIndexAt`: that binary search assumes `P.toks[i].start` ascends, and
the module merge APPENDS each module's tokens with that module's own offsets, so `start` restarts
at every boundary and the search silently misses — measured, every call in a module build fell
through to the fallback before this was fixed. `file` is the module KEY; a single-source compile
with no module table answers `""`, because nothing in that pipeline knows the entry's path.

**The TYPE is checked structurally at the declaration**, against
`{ file: string, line: i32, col: i32 }` — so the track-caller follow-up's
`type CallerLoc = { file: string, line: i32, col: i32 }` satisfies it with no compiler change,
and the compiler never learns the std name. Checking it at the declaration rather than only at
the call is what keeps a library's mistake out of a consumer's diagnostics.

### What a `__callsite__` call costs, disassembled

Unoptimized, one omitted `__callsite__` argument is a `struct.new` of two `i32.const`
immediates and a `global.get` of the interned file string, built in the CALLER's frame — so
the per-site cost is the allocation plus three constants, and the string is shared by every
site in the module. **At `-O3` it is nothing**: `wasm-opt --closed-world -O3 --gufa -O3`
inlines the callee, Heap2Local scalarizes the struct (it never escapes), and a two-call probe
folds to two `i32.const` and a 66-byte module. The ROADMAP row's estimate ("three
constant-folded scalars per opted-in call") is therefore right about the optimized build and
understated the unoptimized one by an allocation, which is the honest way round.

### UFCS took the arity RANGE, which B15a had left as a dispatch rule wearing other clothes

B15a shipped with `scale(5, 2)` taking the default and `5.scale(2)` refusing
(`member access '.scale' on non-object i32`), on the argument that the receiver-injecting
rewrite decides whether a member call is a method call AT ALL, so widening it changes DISPATCH.
That is true and it is not a reason to leave the two spellings disagreeing about the same call.
Both halves now read the declaration's range — `ufcsCallTy`'s gate in the checker and
`drwSelfFnOf`'s in the rewrite — so they cannot drift, and the emit-side fill runs after the
receiver is injected and needs no UFCS-specific arm.

**And putting the two halves side by side found that they had ALREADY drifted, on a different
axis.** `drwSelfFnOf` has always required the first parameter to be NAMED `self`;
`ufcsCallTy` asked only whether the receiver is assignable to parameter 0. So
`function pair(a: i32, b: i32)` made `5.pair(2)` `vl check`-clean and then
`emitProgram: callee is not a function name` at build — measured identical on the
pre-defaults compiler, so it is not this change's doing, but widening UFCS to the arity range
would have widened its reach to the defaulted spelling. The checker asks the `self` question
now (`declFirstParamIsSelf`).

**That is clause 2's second horn, not a capability gap relabelled.** UFCS in VL *is* the
`self`-function rule, so `5.pair(2)` is a program the DESIGN forbids — and an illegal program
is one the checker owed the diagnosis for. The refusal falls through to the caller's existing
member-access message, which names the receiver and the property the author wrote
(`member access '.pair' on non-object i32`), rather than an emitter sentence about callee
shape. Zero corpus movement, and no program that ran before stops running: reaching the
emitter's rewrite required the `self` name, which is exactly what the checker now requires.

### Two things the feature broke elsewhere, both found by running it

* **A module `const` named only by a default read as "Unused variable".** `lint.bindScan` never
  walked parameter defaults. It does now, and it walks them BEFORE binding the parameters —
  the order is the rule, not a convenience: a default's names resolve in the ENCLOSING scope,
  and scanning after the binds would attribute `function f(K: i32, b: i32 = K)`'s use to the
  parameter, which is the reading the checker refuses.
* **Top-level binding PROMOTION (G2c) became unsound for a const a default names.** The
  reachability analysis asks "is this NODE reached from the top-level region", and one shared
  default node sits in a top-level call (marked) and in a nested function's call (not marked,
  and invisible to a node-keyed scan) at once — so the binding was promoted to a start-function
  local and then read from a function body. `emitUserGlobalGet` caught it as a build error,
  which is the loud floor rather than the answer. `computeGlobalPromotion` now vetoes promotion
  for any const a default names, marked or not: the conservative side this analysis is built to
  fail towards, costing the promotion of exactly those consts.

### What v1 deliberately does not do

Function TYPES are unchanged — a default is a property of a DECLARATION, not of an arrow type,
so `(i32) => void` gains no optional-parameter spelling and an indirect call passes every
argument. Templates with literal-only holes are not admitted as defaults: `` `a${1}b` ``
desugars in the parser into a concatenation with a call to the renderer in it, so admitting it
would admit a CALL through the back door, and the whole literal rule exists to keep calls out.
And no default expression is evaluated more than the call sites that omit it — there is no
memoization question, because there is nothing to memoize.

## Track-caller: the LOCATION is a second LINE, and `CallerLoc` lives where its consumer does (2026-09-01)

> **THE ANCHOR MOVED THE NEXT DAY — read this entry as of 2026-09-01, not as of today.**
> §"A failed assertion is located at the MATCHER, not at `expect`" (below, BUILT in #2386)
> moved the `caller` parameter off `expect` and onto each MATCHER (`toEqual` / `toBeTrue` /
> `toBeFalse`), and the receipt no longer carries it. So everywhere this entry writes
> `expect(v, caller)` or "`expect` takes a trailing `caller`", today's spelling is
> `expect(v).toEqual(1, caller)` and "each matcher takes a trailing `caller`". Everything
> else here — the type's home, the structural check, the separate-LINE format, the
> last-line invariant, one-hop — is unchanged and still current. The banner is at the TOP
> because a superseded signature read as current fact is exactly the cost this file exists
> to stop paying.

Default arguments v1's first customer, and it needed no compiler change: `std:test` exports
`type CallerLoc = { file: string, line: i32, col: i32 }` and `expect` takes a trailing
`caller: CallerLoc = __callsite__` (as of this ruling; see the banner). Three choices were
open and each is answered here rather than left to read off the diff.

### The type's HOME, and why the structural check makes it reversible

**`std:test`, exported.** The alternatives were `std:fmt` (std's shared-helpers home), a new
module, and a `std:test`-local non-exported alias.

* **`std:fmt` is ruled out by a standing decision, not by taste.** `std/test.vl`'s header
  keeps this module's dependency surface at ZERO on the argument that it is the surface that
  reports failures in everything else, `std:fmt` included — a defect in fmt's renderer must
  not be able to corrupt the message that reports it. Putting `CallerLoc` there and importing
  it back would spend exactly that.
* **A new module is the speculative surface a version-locked std cannot take back.** One
  three-field alias with one consumer does not earn a module key, and a module key is the most
  permanent thing this repo mints.
* **Non-exported still COMPILES — and that is the problem.** It would be easy to write that
  the forwarding helper cannot be spelled without the export. It can: measured 2026-09-01, a
  user's own `type MyLoc = { file: string, line: i32, col: i32 }` in another module takes
  `__callsite__`, forwards into the assertion (`expect(v, caller)` then, `expect(v).toEqual(1,
  caller)` since #2386), and reports the caller exactly, with
  `CallerLoc` never imported. What the export buys is DISCOVERABILITY, not capability — the
  one-hop rule says a wrapper forwards its own `caller` explicitly, and leaving the type
  unexported would make every test helper re-spell three fields against an unwritten contract,
  which is precisely the "invisible rule about a type name" the defaults ruling rejected. That
  is an admission under D2's language-story clause and it should be claimed as exactly that,
  not as a necessity. (The refutable version of this paragraph survived one review draft; a
  claim that dies to a ten-second probe does not belong in the permanent record.)

**The structural check is what makes this reversible, and that is the load-bearing part.**
`__callsite__` is typed against `{ file: string, line: i32, col: i32 }` at the DECLARATION, so
the compiler never learns the std name and any identical alias satisfies it — measured both
ways on 2026-09-01: a user-declared `type L = { … }` takes `__callsite__`, and `std:test`'s
alias does. So if a second consumer ever wants a different home, an alias there is the SAME
type rather than a competing one. A wrong choice here is cheap in a way most std naming is not.

### The location is a separate LINE, and the assertion sentence is untouched

`vltFail` emits `"expected 7 to equal 8\n  at /p/f.test.vl:11:3"`, not
`"expected 7 to equal 8 at /p/f.test.vl:11:3"`. Both halves of that are decisions.

**Why a line and not a suffix: the sentence ends in a RENDERED OPERAND.** That operand is
arbitrary user text — `expect("at a.vl:1:1").toEqual("x")` renders it verbatim — so a machine
reader sniffing the tail of the sentence is parsing a field whose neighbours it does not
control, with no separator to search back from.

**But being on its own line is NOT what makes it readable, and the first draft of this entry
said it was.** A multi-line operand renders a fully ANCHORED forgery inside the sentence —
measured, `expect("x\n  at /forged/file.vl:99:99\n").toEqual("y")` produces two lines matching
the reader's own regex. The real invariant is **the location line is LAST**, which
`lsp/src/testDiscovery.ts` relies on (last match before the `--- captured output ---`
sentinel — the scan stops there because a program under test can print anything, that shape
included) and which **`std:test` owns**, because std is the end that chooses to append it. A
line added after the location — a hint, a structural diff — silently re-anchors every failure
in the editor, so std's header carries that prohibition at the emitting site rather than here.

**A joint invariant across two modules has to be written down at the end that can break it.**
That is the general form, and this one nearly shipped with its justification pointing at the
reader instead of the writer.

**Why the sentence is byte-identical to v2: every existing pin stays a PREFIX match.** The
runner suite's message assertions — the renderer-agreement i64-min pin included — needed no
edit at all; the change is additive to the report and additive to the tests. That is the
cheapest possible interaction with a fixture set the std:test v2 landing had to A/B twice.

### The render is LAZY, and the reason is the receipt's own rule read backwards

`std/test.vl`'s receipt computes `shown` EAGERLY, at `expect` time, because it is T-DEPENDENT
and every lazy spelling of a T-dependent render is one of the D941 family's miscompiles. That
argument does not extend to `caller`: it is a concrete `CallerLoc` at every instantiation, so
it is rendered only on the failure path. As of this ruling it was carried RAW in the receipt
and the pass path paid one struct copy; since #2386 the receipt does not hold it at all and
the pass path pays the matcher's own `struct.new` instead. The LAZY-render conclusion is
unchanged either way — it is the placement that moved, not the reasoning.

Measured, 2026-09-01: **+325 bytes** unoptimized on a one-assertion module (5,873 → 6,198),
**byte-identical at `-O3`** (596 both ways — Heap2Local scalarizes the struct, which reproduces
the `__callsite__` cost finding above through std), and **~11 ns per PASSING assertion**
(10M iterations, ~0.33 s → ~0.44 s) for the receipt copy plus the call site's `struct.new`.
Those ABSOLUTES are that day's program on that day's seed and do not compare with the
2026-09-02 pair in the matcher entry below; only the DELTAS do.

### The MATCHERS only — and it said `expect` only for one day

**Superseded 2026-09-02 by §"A failed assertion is located at the MATCHER, not at `expect`"
below, which is BUILT (#2386).** This section shipped saying `expect` was the one surface that
took `caller`; the parameter now lives on `toEqual` / `toBeTrue` / `toBeFalse` and `expect`
takes none. The sentence that follows is the part that survived unchanged, and the part that
did not is instructive: "one surface at a time" was right about `fail` and `it`, and wrong
about WHICH surface, because nobody asked which token an author wants to be sent to.

`fail(msg)` takes no location — its argument is the author's own sentence, not a rendered
assertion — and `it`/`describe` keep their signatures, because a registration site is not an
assertion site. One surface at a time; both are separate decisions to make on their own rather
than riders on this one, and the editor keeps its `it`-line fallback for exactly the failures
that carry no location by construction.

**The deferral costs nothing structurally, which is the point of having built defaults first.**
A trailing default is ADDITIVE, so `fail(msg, caller: CallerLoc = __callsite__)` can land later
without breaking a caller — the version-locked-std relief the defaults ruling was justified on,
collected here on its first surface. What the deferral does cost, and the header says so at
`fail`: the second line is a wire format an author can WRITE, and `fail("…\n  at /not/real.vl:1:1")`
reaches the editor as a location into a file that does not exist (measured). That is an argument
for closing the gap, not for distrusting the format — today an author who wants a located custom
assertion has no alternative to hand-building one.

## Serde on the wire: seven rulings, two of which reverse the same morning's decisions (owner, 2026-09-01)

A three-lens critique panel (consistency / cross-language / performance) attacked
`docs/serde-design.md` and its coordinator put seven decisions to the owner, who adopted every
recommendation as stated ("Recommendations all sound reasonable to me"). The arguments live in
`docs/internals/serde-critique-synthesis.md` §"Decisions that are the owner's" and the applied
form in `docs/serde-design.md`; what is recorded here is the *why*, per ruling, because none of
it is recoverable from a wire format's bytes.

### Unknown fields are REJECTED — and that is what makes untagged unions decidable (serde-design OQ-8)

Four sentences, all adopted: reject unknown fields; exact case-sensitive field matching; reject
duplicate keys; always emit `"f": null` for a `T | null` field rather than omitting it. Each is
a named Go v1 regret and Zig's default, and each is this repo's loud-over-silent preference
applied to the wire — the same argument that already made `NaN` an encode error rather than a
`null`.

**The non-obvious part is that reject-unknown is not a taste, it is a PREMISE of OQ-7.** Under
it, `{x} | {x,y}` is derivable — a document with `y` cannot be the `{x}` arm, because `y` would
be unknown there — so the required-key-set rule decides it. Under ignore-unknown the same two
arms are genuinely ambiguous, since every `{x,y}` document also matches `{x}`. Same VL type,
opposite answers. A serde design that leaves the field policy open has not answered its union
question either, which is why this became an OQ rather than a paragraph. The cost is
forward-compatibility on hand-edited configs; a program that wants it carries a
`{[string]: Json}` catch-all explicitly, in the type, where a reader can see it.

### `i64` goes on the wire as a JSON NUMBER, and the reason is NOT the RFC (OQ-9)

The doc had said "i64 as a decimal string" in three places, inherited from protobuf's canonical
JSON mapping. Reversed. VL's reader is **type-directed**: it knows the destination is an `i64`
before it reads a digit, so it parses exactly and never touches an f64 — the funnel that forces
strings elsewhere does not exist here. Two further reasons: `i64 | string` stays derivable under
the untagged rule (under the string rule every `i64` IS a string and no reader can tell the arms
apart), and a human writing a config writes `3`, not `"3"`. A JavaScript consumer loses precision
above 2^53 and is told so in the format's documentation, which is a true statement about
JavaScript rather than a tax on every VL program.

**The caveat is part of the decision.** The critic's supporting argument was that the f64 funnel
is "JavaScript's, not JSON's" and that VL should rule against I-JSON. *That was never verified* —
neither the critic nor the coordinator had web access, and the coordinator's recollection is that
RFC 7493 §2.2 says the opposite (64-bit integers SHOULD be strings, i.e. the interop profile
adopted the JS premise deliberately). **The ruling deliberately does not rest on the RFC in
either direction.** If I-JSON does endorse strings, nothing here changes and the status becomes
"VL is knowingly not I-JSON-conformant on this point" — a sentence the format docs should carry.
Recorded this way because a decision resting on an unchecked citation is the failure mode this
repo keeps paying for.

### Untagged distinguishability is FIRST TOKEN or REQUIRED KEY SET, not a general predicate (OQ-7)

"The deriver decides distinguishability statically" is right in shape and wrong in size: over
recursive types that predicate is tree-automaton intersection emptiness — decidable, but
unpredictable to a user and expensive to get right. The narrowed rule is one a user can hold in
their head, and it buys three things at once: **no backtracking** (the reader commits on the
first token, never O(arms × value) with a speculative parse per arm), streaming stays possible,
and the refusal can name the two arms and the token they share. It also admits the plan's own
migration idiom `deserialize<ConfigV1 | ConfigV2>` exactly when the versions differ in a required
key — which is the honest condition, because two versions differing only in an optional field
genuinely cannot be told apart. Two overlaps the doc's list had missed are now written down:
an open map arm overlaps EVERY object arm (its required key set is empty), and JSON's single
number type merges `i32 | f64`.

### The cycles ruling SPLIT: the compiler predicate is serde's, reference identity is the language's (§Cycles, OQ-11)

§Cycles priced its seen-set as "one hash-set insert per ref node". **There is no hash set** —
`Map`/`Set` keys are `string` or `i32` only, and WasmGC gives `ref.eq` while deriving no integer
from a reference — **and the static skip that would have made the cost moot does not exist in
the compiler either** (audited: no transitive ref-free predicate anywhere; `repTyScalarMask` is
the right template and the wrong question). The fallback a walk would get, a linear-scan
seen-set, measures 204 ms at 16,000 nodes — 70× the VLB encode it protects — and degrades
smoothly, so no small fixture would ever have shown it.

Ruled: **build the static acyclic-shape predicate** (transitively ref-free, or ref-bearing with
no back-edge in the type graph), keep a depth cap as the floor beneath it, and land a timing
probe (walk a ref-bearing shape at N and 4N, fail above 6×) *with* it — the shape of quadratic
this repo cannot see any other way.

**The split is the decision worth recording.** Whether VL wants reference identity as a keyable
concept — `Set<Node>`, `Map<Node, V>` — is a LANGUAGE question that serde surfaced and serde does
not get to answer; it costs an identity slot on every allocation or a linear probe on every
lookup, and both are decisions with reach far past a wire format. It is filed OPEN as OQ-11, and
stage 2 deliberately does not wait on it: the static predicate is sufficient for the shapes serde
walks, so a later "yes" makes the seen-set cheaper without making the predicate wrong.

### VLB's header carries an 8-byte shape fingerprint, and a version byte is not a substitute (OQ-10)

VLB is schema-implicit, so two builds that disagree about a shape do not fail — they silently
misread, which is bincode's known failure mode and the thing "same build only" was asking users
to guarantee by hand. Eight bytes of the recursive structural fingerprint OQ-2 already commits to
(so: existing machinery, one compare) turns that into a loud refusal.

Two constraints come from other languages' regrets and are part of the ruling. **Hash
wire-relevant structure ONLY** — Java's `serialVersionUID` moved on edits that could not affect
the bytes, users learned to pin it by hand, and the check died. **And the format-version byte
stays beside it, not instead of it** — MessagePack's 2013 `str`/`bin` split is the case: a
version says what the encoder's *rules* were and says nothing about whether this program's `Move`
is the encoder's `Move`. It weakens "same build only" as a slogan and strengthens it as a
guarantee, which is the trade taken everywhere else in this document.

### OQ-6 REVERSED: newtypes serialize transparently, because the refusal was anti-correlated with its hazard

The morning's posture was "refuse `new` types at the wire until a consumer opts in", on the
argument that a brand marks provenance and provenance does not survive a trip. Reversed the same
day. Measured from ONE std file: the refusal rejects `F32View`/`F32Base` — branded, and the brand
is the only reason it can see them — while accepting `Buf`, a plain alias for **the same raw
address**. The hazard belongs to the ADDRESS; the rule catches the spellings that told the truth
about themselves and waves through the one that did not. It also refuses the domain's centre
(`F32Base = new i32`), and a newtype-branded struct field runs today, so the refusal would remove
a working program from the wire — clause 2's shape exactly. Accepting is cheap to narrow later;
shipping a refusal into a version-locked std is not.

**What still needs a rule is the `Buf` observation, and it is kept as the open remainder**: a
plain alias over a linear-memory address encodes an integer that is meaningless in another
instance and nothing marks it. That wants a rule about ADDRESSES, not about brands.

### Stage 1 is a `Json` VALUE TREE, because the premise that forced a pull lexer was refuted

`std:json` v1 was scoped as an escaping writer + token-at-a-time pull lexer + per-type hand
codecs, on the design doc's fact 5: that a self-referential union cannot be built, so a value
tree was impossible. #2244 landed the `null` arm and the six-arm tree
`null | boolean | f64 | string | Json[] | { [string]: Json }` now renders and round-trips, with
two checker residues that have one-line workarounds (D1009, D1010). So the lexer was a
workaround for a wall that is gone, and v1 ships the tree plus a parser and a renderer instead.
Two consequences: `deserialize` becomes a two-phase read whose first phase is reusable, and
**stage 3 retires LESS** — the tree is the schemaless escape hatch by construction rather than a
leftover lexer, so what stage 3 adds is the derived one-step path beside a `std:json` that keeps
its own reason to exist.

## `std:json` ships NO accessor helper, because the decoder is an OPERATOR (owner, 2026-09-02)

`json-design.md` §6 q1 offered three helpers for walking a `Json` tree (none / `jsonGet` /
an RFC 6901 `jsonPointer`) and recommended the pointer. The owner declined the premise:
"why would it have to be one `is` test per level? why can't you do a complex, nested type
on the right hand side? I say get that working and then (a) is fine for now until we have
an actual consumer." Two facts made the question answerable rather than a taste call:

- **"One test per level" was never a rule.** `x is T` over a union is a TAG test: the
  checker asks whether `T` is a registered arm, the emitter compares the box tag. A struct
  on the right is refused ("not a variant of Json"); a REFINEMENT of an arm (`r is
  string[]`, `r is {[string]: string}`) is admitted by the assignability-based membership
  test and then answers **`false` unconditionally** — `["xyz"] is string[]` prints `false`,
  a check-clean silently-wrong answer (D1035). Nothing in the language decided that; it is
  the shape of a tag test applied where a shape walk is meant.
- **The walker helper and the typed decoder are the same customer.** Every consumer in
  reach (config readers, message payloads) can NAME its shape; a helper only serves the
  consumer that cannot, and none of those is in the tree. serde-design already commits to
  `deserialize` being a two-phase read (text → `Json` → shape); the ruling is that the
  second phase is spelled `doc is Cfg` / `doc as Cfg` — the operator the language has —
  rather than a `deserialize<T>` intrinsic, which OQ-1 (b) keeps for the BINARY source and
  for `serialize`, where no operator fits.

So: **(a) no helper in v1; the build item is deep `is` / `as` over `Json`** — a derived
per-`T` shape walk that BUILDS the `T`-repped value, inheriting the wire policies already
ruled (unknown key → no match, exact case, duplicate keys a parse error, `i64` a number,
union arms by first token / required key set). Four sub-rules carry recommendations and
await the owner (`docs/serde-design.md` §"Deep `is` / `as` over a `Json` value"): the
narrowed value is a COPY and `is` rebinds; `i32`/`i64` fields accept only an integral
in-range number (the same predicate as q2's exact `as`, ruled the same day); an absent key
reads as `null` for a `T | null` field (RULED the same day, next section — the
recommendation had been the opposite); `as` propagates a `JsonError { kind: "shape", path }`
rather than the useless remainder. A helper returns to the list the day a consumer that
cannot name its shape arrives, and not before — std has no deprecation story, so the
cheapest helper is the one never shipped.

### An ABSENT key matches a `T | null` field and reads as `null` — VL's map read already says so (serde-design S3, owner, 2026-09-02)

The sub-rule as drafted said the opposite: absent ≠ present `null`, the read-side mirror
of decision A (the writer always emits `"f": null`), on the argument that `{x} | {x, y}` is
only decidable when absence is a fact. The owner asked three questions — is `doc` a struct
or a map, could an absent key match `null`, and does VL have optional-key semantics at all —
and the measured answers reversed the recommendation before the ruling was made:

- **`doc`'s object level is the MAP `{[string]: Json}`; the target is a STRUCT.** Absence is
  a fact of the source; a VL struct has no absent field and no `field?: T` syntax exists —
  `T | null` is the language's one spelling of "maybe not there". So the only question is
  whether the walk PRESERVES the difference (refuse) or COERCES it (absent → `null`); a
  struct cannot hold it either way.
- **VL's own map read is already absent → `null`.** `const m: {[string]: i32} = Map();
  m["a"] = 0; m["zz"] == null` prints `true` on the current seed, with the stored `0` under
  `"a"` reading as `0` (#1899/#1901 made a miss distinguishable from a stored zero). A shape
  walk that refused the absent key would be STRICTER than reading the same map by hand,
  which is the argument that decided it.
- **Nothing a struct could have expressed is lost.** The consumer that needs "absent vs.
  explicit null" still has the map (`doc["host"]`); the round trip canonicalises only the
  JSON text (`{}` → `{"host": null}`, the VL value identical). The cost — a producer that
  forgot a nullable field reads as `null` rather than failing `is` — is the cost `m[k]`
  already carries.

**Ruling.** A missing key matches a field typed `T | null` and the field reads `null`. A
missing NON-nullable field is not a match. A `T | null` field is therefore NOT a required
key, so OQ-7's required-key-set rule refuses `{x: i32} | {x: i32, y: i32 | null}` as
ambiguous at the `is` site, naming both arms — the OQ-7 ruling's own sentence ("two
versions differing only in an optional field genuinely cannot be told apart") was already
this rule. Decision A on the WRITE side stands: total writer, lenient reader, and the
asymmetry is the chosen one. Grading list, with the un-annotated spelling of each (an
annotation pins a rep the walk must not depend on): `{"port": 1} is Cfg` → `true` and
`cfg.host == null`; `{"port": 1, "host": null}` → `true`; `{"host": "x"}` → `false`; the
two-arm union above refused at the checker.

## Deep `is` over a `Json` value is a SHAPE WALK plus a conversion, and its walker is generated VL (2026-09-02)

**Standing.** `r is T` where `r`'s type is a JSON-shaped union and `T` is not one of its
arms is a RUNTIME SHAPE WALK, not a tag test. `docs/serde-design.md` §"Deep `is` / `as` over
a `Json` value" is the design; **S1, S2 and S3 stand as built, S4 (the `as` trio) is the
remainder**. S1: the arm binds one converted COPY, so mutating it never writes back to the
tree — a `{[string]: Json}` map and a `Cfg` struct are different wasm reps, so the arm
cannot be a view, and narrowing already changes rep silently for a value-union arm. S2: an
integer target matches iff the value is integral and in range, and it is not a second
definition — the walk asks `v as? i32`, so it IS §"Numeric `as` to an INTEGER target is
exact-or-fail under the trio". S3 (RULED by the owner): an ABSENT key matches a `T | null`
field as `null`, because the source's object level is a MAP and VL's own map read already
says absent is `null`; a walk that refused it would be stricter than reading the map by hand.

**Why the walker is GENERATED VL SOURCE rather than emitted wasm.** The walk must BUILD
every target rep — a `string[]`, a struct, a `{[string]: i32}` map — and the emitter already
knows how to build each of those out of ordinary VL. Generating the walk as source (one
`__vlJsonIs_<k>` + `__vlJsonGet_<k>` pair per distinct target, parsed into the same arena and
appended to the program root) means the arm's binding is an ORDINARY local of the target
type, so no delivery position needs wiring and `wasmEmit.vl` learns no new rep. That is
D965's rule satisfied by construction rather than by a nine-cell matrix. The cost is a
second parse and a second check, paid ONLY by a program that has a deep `is` — a program
without one emits byte-identical wasm.

**Why a PAIR and not one function returning `T | null`.** The arm would then bind a nullable
narrowed to non-null, and `.push` is a delivery that drops the non-null recovery for exactly
that value (D1197, check-clean invalid wasm; eight other positions run). The pair costs a
second walk and owes nothing to a standing defect. When D1197 closes, the pair collapses to
one function and a RECURSIVE target (D1198) becomes expressible.

## Numeric `as` to an INTEGER target is exact-or-fail under the trio; a float target rounds; nothing ships in std (owner, 2026-09-02)

**Ruling.** `x as T` with a numeric operand and an INTEGER target (`i32`, `i64`) succeeds
iff the value is exactly representable in `T`, and otherwise FAILS the way the trio fails
everywhere else: bare `as` propagates `null` (the enclosing function must return `| null`,
else the checker refuses and names `as!` / `as?`), `as?` yields `null` typed `T | null`,
`as!` traps. Concretely: `f64 → i32` / `f64 → i64` succeed iff the value is integral and in
range (NaN, ±Inf, a fraction and an overflow all fail); `i64 → i32` iff in range (no wrap);
`i32 → i64` / `i32 → f64` are lossless and cannot fail (`as?` on one is a hint). A FLOAT
target (`f64 → f32`, `i64 → f64`, `i32 → f32`) ROUNDS and never fails — rounding to the
nearest representable float is the conversion, not a loss of the value's meaning. Loss is
SPELLED where it happens: `trunc(d) as! i32`, `floor(d) as! i32`, `nearest(d) as! i32`,
where `trunc`/`floor`/`ceil`/`nearest` are the existing `f64 → f64` intrinsics and the
`as!` can then fail only on range (the emitter drops the integrality compare; see
"An integral operand's cast tests only the range"). **No `asExactI32` / `asExactI64` ships in `std:fmt`** — that name
would have been `as?` spelled as a function, a std API bent around the ignored-suffix gap
(D1041), which is exactly what the 2026-09-01 "design is not bounded by the seed" rule
forbids.

**What it answers.** `json-design.md` §6 q2 in full: (1) the helper — none; a consumer reads
`p as? i32` / `p as! i32` (and, once deep `is`/`as` lands, an `i32` field under a shape
walk uses this same predicate — serde-design S2). (2) `f64 as i32` out of range — neither
trap-by-default, saturate nor wrap: it is a FAILURE the trio spells, so the three-way fork
the 2026-08-02 ROADMAP entry and `open-rulings.md` §`f64-as-i32-out-of-range` held open is
dissolved rather than picked. (3) The silently ignored `as?` / `as!` suffix on a numeric
cast becomes the build item.

**Why this and not truncation.** The owner asked whether `as` erroring instead of
truncating is normal and good design, and whether `trunc(d) as i32` costs more than the one
instruction. The survey: C and Go truncate, out of range undefined (C) or
implementation-defined (Go); Java, Kotlin and Rust `as` truncate and saturate, NaN to 0,
with `TryFrom` as Rust's checked spelling; Swift `Int(d)` and Zig `@intFromFloat` truncate and TRAP out of range, and
Swift adds `Int(exactly:)` for the check; Python's `int(x)` truncates but RAISES on NaN and
inf; Ada rounds and raises `Constraint_Error`; Julia's `Int(3.9)` is an `InexactError` and
the loss is spelled `trunc(Int, x)` / `floor(Int, x)`. Every language that made truncation
the default has an exact variant bolted on beside it; Julia is the one whose default is the
exact one, and its rule is the one adopted. The reason it fits VL rather than Rust: VL has a
propagating cast operator with three spellings and the "you get a `T`" invariant, so an
inexact conversion already has a home for its failure — the same place a union `as` puts
its remainder. Rust's `as` is total because Rust's `?` is a separate operator that `as`
cannot reach.

**Cost.** Performance: `trunc(d) as! i32` is the single instruction today's `d as i32`
emits (peephole; the operand is integral by construction so the exactness compare is
dead), and the general `d as! i32` is the conversion plus a compare, cheap and what a
correct Rust `try_from` pays. **CORRECTION, from building it (2026-09-02): the compare is
`trunc(d) == d` plus a range test, NOT the round-trip `trunc_sat` + convert-back + `eq`
this paragraph and D1041 both named.** The round trip is exact for `f64 → i32` — every i32
is an exact f64 — and UNSOUND for the other three float pairs, because the convert-back
ROUNDS: `9223372036854775808.0 as? i64` saturates to `i64::MAX`, converts back to exactly
`2^63`, and compares EQUAL to the operand, admitting a value the target cannot hold. One
shape that is right at all five pairs (`f64 → i32/i64`, `f32 → i32/i64`, `i64 → i32`) beats
a cheaper shape that is right at one and has to be remembered at the other four. The bounds
are `i32.const`/`i64.const` fed through `f64.convert_*`/`f32.convert_*` rather than spelled
as float literals, which keeps the emitter's decimal→IEEE parser off the soundness path and
makes the ENGINE's own rounding the fact the comparison is built on (`convert(i32::MAX)` is
exact in f64 so that bound is `<=`; it rounds UP in the other three, so those are `<`).
Binary size: the `as!` trap's source-located reason is per-SITE `__print_char__` code in the
cold branch — measured +226 bytes at `-O` on `bench/arrays/binsearch` for one cast, the same
trade Rust makes for `unwrap`'s panic location. A module-tail helper taking `(line, col)`
would cut it to about ten bytes a site if that ever matters. Do not lean on binaryen for the fold: its float folds are NaN-conservative and will
not remove the compare on their own. Migration: the tree's `as` sites are `as!` in intent
today (they were written under "traps on NaN / out of range"), so the migration is a
suffix per site — **`compiler/` 2, `std/` 15, `tests/cases` 167** (vl-de's
comment-and-string-aware count, landed as #2355 the same day and `cmp`-byte-identical; the
first figure quoted here, 67/21/230, was a bare grep and **70 of its 87 compiler+std hits
were prose inside `//` comments** — a count of casts is a count of CODE spans, not lines) —
and it lands FIRST, byte-identical, because the current seed accepts and ignores the
suffix; the semantics land second. **One live behaviour change to write down:** a bare
numeric `as` TRAPS today in three of its five failure modes (NaN, ±Inf, `f64` overflow) and
is silent in the other two (fraction truncates, `i64 → i32` wraps). After the migration no
site in the tree spells a bare `as`, but a USER function that returns `| null` and holds a
bare `f64 as i32` changes meaning from trap to propagated `null` for those three modes;
every other bare `as` becomes a check error naming the suffix, which is loud. After #2355
the tree spells no bare numeric `as` at all, so the price is documented rather than paid. `error-handling-design.md` §"The unified `as` principle" said
"Numeric casts do NOT propagate"; its stated reason (a propagated raw `f64` would infect the
signature and carries no information) argued against propagating the OPERAND, and this
ruling propagates `null`, which is the trio's remainder for a single-cause failure and
infects nothing but the `| null` the signature already owes. That paragraph is revised in
place with a pointer here.

**Grading list.** D1041 (`3.9 as? i32` prints `3`); the ten-row table on that row; D965's
delivery matrix for the `T | null` result of `as?`; `std/fmt.vl` `parseI32`'s comment,
which documents `as i32` as "an unchecked wrapping truncation on this compiler" and is
false the day this lands.

## `%` over floats is the truncated remainder (Rust / JavaScript / C fmod) (owner, 2026-09-04)

**Ruling.** "`%` can follow Rust/JS." `a % b` over `f64` (and `f32`) has the value of
`a - b * trunc(a / b)` and takes the sign of the DIVIDEND — the TRUNCATED remainder, which is
what Rust's `f64::rem`, JavaScript's `%` and C's `fmod` all compute. The IEEE corners follow
from that definition: `x % 0.0` is NaN, `inf % b` is NaN, `a % inf` is `a`, and `-0.0 % 1.0`
is `-0.0`. `%` therefore leaves the integer-only family (`& | ^ << >> >>>`, which are about
BIT PATTERNS a float does not have) and joins the ordinary numeric lattice, so the operand
pairs it accepts and the ones it refuses are now exactly `+`'s.

**The rejected alternative is Python's `%`, which is FLOORED**: `-5.5 % 2.0` is `0.5` there
and `-1.5` here, and `math.fmod` is Python's spelling of this one. Floored `%` composes better
with `//` and is what a "clock arithmetic" reader expects, but VL's `/` over integers already
truncates toward zero, so a floored `%` would make `a == b * (a / b) + a % b` false for a
negative dividend — the identity is the reason to match the divide, and the divide is Rust's.
A caller who wants the non-negative answer writes `((a % b) + b) % b`; a caller who wants the
truncated one has no such rewrite, which settles which is the primitive.

**Why the refusal stood until now, and why the reason did not survive its own restatement.**
Wasm has no `f64.rem` instruction, and the earlier ruling refused float `%` rather than lower
it through the `a - b * trunc(a / b)` identity EVALUATED, which is a genuinely bad idea: it is
off by an ulp past 2^53, loses a `-0.0` dividend's sign, answers NaN for an infinite divisor,
and overflows at the top of the range. That argument is correct about the identity and says
nothing about the operation. The lowering that ships is the standard scaled
repeated-subtraction fmod (`__f64_rem__`, one helper per module): double `|b|` to the largest
`|b| * 2^k <= |a|`, then halve back down subtracting where it fits. Doubling and halving move
only the exponent and every subtraction lands in Sterbenz's range, so no rounding enters and
the result is the exact remainder — measured against Python's `math.fmod` on 20 vectors
including `1e308 % 3` and ten seeded random pairs, 20 of 20 identical. `f32` rides the same
helper: an f32 is exact in f64 and the remainder of two f32-representable values is itself
f32-representable, so promote / call / demote loses nothing.

**Cost.** One module-tail function (~180 bytes), emitted only for a module that has a float
`%`; the seed grew 1,613 bytes (+0.08%) across this landing, most of it the reservation pass
and the checker arms rather than the helper. An integer `%` is unchanged, byte for byte.

**Grading list.** D1586 and D493 (the type-parameter pin, which the checker's mirror admits
because the direct spelling does); `tests/cases/arith/float-remainder.vl`,
`float-remainder-f32.vl`, `error-float-remainder-mixes.vl` (whose `+` control is what proves
the refused pairs are the lattice's rule and not `%`'s); `docs/guide/operators.md`.

## `x as u8` is the i64 → i32 narrowing with a byte-sized domain (owner, 2026-09-04)

**Ruling.** "`x as u8` is fine, but it should follow the same logic as downscaling i64 to
i32." `u8` is a STORAGE type — there is no `u8` local, parameter, return, field or map value,
and that does not change — but `x as u8` is a real cast all the same: it narrows a number into
**0..255**, exactly-or-fails, under the same trio every other numeric cast obeys. `x as! u8`
traps with `as! u8 at L:C: not exact`, `x as? u8` yields `i32 | null`, and a bare `x as u8`
propagates the `null` out of the enclosing function (and refuses at module scope, naming the
other two). The RESULT is an `i32` in 0..255, so `bytes.push(x as! u8)` is the consumer's
spelling and `const b = x as? u8` has type `i32 | null`.

Every numeric source can fail it, `i32` included — 300 is a perfectly good `i32` and not a
byte — which makes it the one pair in the cast family with no float and no width change in it.
A float source must be integral as well as in range, exactly as for `i32`: `3.9 as! u8` traps,
`200.0 as! u8` is 200.

**The rejected alternative is low-byte TRUNCATION**, i.e. `x as u8` meaning `x & 0xff`. That
is what the STORE does, and it is why the cast was previously refused with "there is nothing
to write" (D1583): if the cast means what the store means, it adds nothing. The ruling reads
the request the other way round — an author writing `as u8` is asking for the CHECK the store
does not do — and that reading is what makes the cast worth having. VL already spells lossy
truncation two ways (`bytes.push(v)` and `v & 0xff`); it had no way to say "this was supposed
to be a byte".

**The implicit store still truncates, and whether it SHOULD require the cast is not decided
here.** `bytes.push(300)` keeps the low byte and stores 44; `bytes.push(-1)` stores 255. Only
an out-of-range non-negative LITERAL is refused, because a hand-written `300` silently becoming
`44` is a typo the compiler can see. Making the store demand `as! u8` would be a separate
ruling with a migration cost this one does not pay, and the two facts are now stated next to
each other in `docs/guide/collections-design.md` §"What you write TODAY" so a reader meets
them together.

**Two names for one cast, and they must not be merged.** `x as u8` records `i32` on the node,
because `i32` is what it produces; the `u8` SPELLING is the only thing left carrying the
domain. The REP target decides the conversion opcode and the `i32 | null` box row `as?`
registers, the DOMAIN decides the range test and the `as!` message. Collapsing them either
loses the range or registers a `u8|null` box that nothing builds — which is why the canon pass
that rewrites `n.asTy` to the primitive spelling leaves `u8` alone, and why the emitter's
`trunc(d) as! i32` peephole declined the `u8` domain (its premise was that the conversion
instruction enforces the range, and `i32.trunc_f64_s` enforces i32's range, not 0..255; the
range test that replaced it in SP-056 tests the domain's).

**Grading list.** D1587, and D1583 which it supersedes; the 60-cell trio grid on that row;
`tests/cases/numerics/as-cast-u8-trio.vl`, `as-cast-u8-trap-range.vl`,
`as-cast-u8-trap-fraction.vl`, `error-as-cast-u8-refusals.vl`; `error-u8-storage-only.vl`,
which pins that the ANNOTATION position is untouched.

## A subsumed literal arm COLLAPSES: `string | "err"` is `string`, through aliases and through a union's arms; `x is <literal>` is a value test everywhere (owner, 2026-09-02)

**Ruling.** A union is a SET of values, and an arm that adds no values adds no arm. A literal
whose base type is already an arm — `string | "err"`, `i32 | 3` — is subsumed and the type is
the base. Subsumption is decided PER ARM, AFTER FLATTENING and THROUGH ALIASES, so where the
subsuming arm came from does not matter: `type Name = string` gives `Name | "err"` = `Name`;
`Json | "err"` flattens to `null | … | string | … | "err"` and is `Json`; and the mirror image,
a litunion beside its base (`Kind | string`, `Kind = "a" | "b"`), is `string`. Nothing
collapses that adds a value: `Kind | "err"` is the three-atom litunion `"a" | "b" | "err"`, and
`i32 | "err"` is a genuine two-arm box. `x is <literal>` is a VALUE test — it means
`x == <literal>` with narrowing — over a collapsed base, over a litunion atom and over a
value-union arm alike, which is what the language already does everywhere the spelling
builds today (`const s: string = "err"; const c: R = s; c is "err"` prints `true` over
`type R = string | "err"`). Two hints, neither blocking: at a WRITTEN spelling whose arm is
subsumed (`"err"` is subsumed by `string` — the arm carries nothing; a distinguishable
failure is `| null` or a struct arm), and at an `is <literal>` whose operand collapsed
(`r` is `string`; this is a value test and cannot tell a failure from data). No hint at a
generic instantiation (`orErr<Json>`): the caller did not write it and the author cannot
avoid it; the second hint fires exactly where the loss bites.

**What it answers.** `json-design.md` §6 q3 in full, and D1024's language question. It is
the same fold the language already applies to `Json | null` (D1021, #2312: `null` is an arm
of `Json`, so the composition is `Json`), stated once for every arm kind. The consequence
for `std:json` is the one the module already lives by: for a `Json`, NEITHER `| null` NOR
`| "err"` can be a failure arm, because both are data a document can hold — a struct arm
(`JsonError`) is the one thing a `Json` cannot be, and that is why it exists.

**Why collapse and not the two alternatives.** (b) A DISTINGUISHABLE literal arm — a value
returned as the literal tagged differently from the same value returned as a `string` — gives
a free poor-man's `Result` for generics and nothing else: two equalities diverge (`is`
false while `==` true — the opposite of today's measured behaviour), a value acquires an
identity by which arm it flowed through, every such union pays a box where the collapse
pays none, no structural literal-typed language does it (TypeScript, Flow and mypy all fold
`"err" | string` to `string`), and it is precisely the nominal-by-erasure thing the checker
already refuses for `string | Err` with `type Err = new string` ("same runtime
representation, so `is` cannot tell them apart"). (c) REFUSING the spelling is loud and
inert-free, but `T | "err"` at `T = string` then errors at an instantiation the author never
wrote — TypeScript's reason for folding silently — and avoiding that needs "refuse when
written, collapse when instantiated", two rules for one type.

**Build note.** The collapse lives in CANON — the type becomes a non-union, or a smaller
union — never as a dedupe of a built member set: box tags are POSITIONAL (the union
member-set ABI), and D1024's "dedupe the atom after widening" was the wrong layer. Grading
list: D1024 (prints `err`), the six-row spelling table on its row, `is "err"` as a value
test at every spelling in that table, both hints. **Split off, not this ruling's:** the
generic-instantiated union `T | "err"` / `T | E` at a scalar `T` refuses `no recorded
members` — measured 2026-09-02 to be about MONO-MINTED unions and not about the literal
(D1042).

**Note added 2026-09-02 (D1048), and it sharpens "the collapse lives in CANON" rather than
contradicting it: THERE ARE TWO PRODUCERS OF A UNION'S TYPE AND THE COLLAPSE HAS TO LIVE IN
BOTH.** The ruling's bare-literal half shipped as D1024 with the collapse at type
construction (`unionDropSubsumedArms`, reached by all three union-construction sites). The
MIRROR half — a litunion beside its base, `Kind | string` is `string` — needed the same drop
a second time, on the annotation SPELLING (`canonDropSubsumedParts` in `canonEmitNameTs`'s
union arm), because canon PRESERVES a string-litunion member (`litUnionPreserve`, and
`mixedUnionLitAliasRegroup` for the inline spelling) where the arena drops it. Each half alone
is a `runs → not-runs` veto, measured in both directions on two running fixtures; canon's half
alone additionally answers `x is Kind` a silent TRUE for a non-member. The bare-literal half
needed no canon change only because canon's `TyLit` arm already softens to the base and its
atom dedup collapses `string|string` — the two producers agreed there BY ACCIDENT. So the
build note's rule is right and incomplete as written: **a type-level collapse must move the
arena AND canon, or they agree about the TYPE and disagree about the REP.**

**Note added 2026-09-02 (#2404): BOTH HINTS ARE BUILT, and the second one needs a bank because
THE COLLAPSE IS INVISIBLE IN ITS OWN RESULT.** The first hint arrived free, exactly as ruled —
`string | "err"` now infers as `string`, so the existing redundant-annotation hint fires at the
written spelling with no new code. The second could not be derived that way, and the reason is
worth writing down: after the collapse `r` IS a `string` — the canonical arena singleton, the
canon spelling `string` — so the arena, the canon render and the message all agree with a
`string` nobody wrote a union for. A rule reading the TYPE at the `is` site would fire on every
legitimate `s is "err"` in the language. **How "collapsed" is recorded:** the annotation route
banks the arena index it collapsed TO (`collapsedTy`, a third bank on `unkTyPart`'s wire —
cleared by the outermost `tsToTy`/`nameToTy` frame, restored across `resolveAnnotTs`'s name memo
like `annotPart`); the DECLARATION route banks the alias NAME (`collapsedAliases`), which
`declaredTyOfName` re-banks at every later `: R`, so `type R = string | "err"` reaches
`function f(): R` through the one door every declared-type reference comes through. A `let`,
a parameter and a declared RETURN each compare their OWN resolved type against the bank —
so `(string | "err")[]` marks nothing — and an un-annotated `const r = f(…)` inherits the mark
from the callee's decl node. Marks are depth-tagged sparse rows dropped by `popScope`, paired
with `lookupDepth` at the read, which is what makes an inner plain `const r: string` shadowing
an outer collapsed `r` silent without recording anything itself. The generic-instantiation
decline is STRUCTURAL rather than a special case: substitution mints its collapsed union on the
third route (`substTyDeep`), which banks nothing, so `orErr<Json>` cannot reach the hint. The
diagnostic is a non-blocking `hint` under the code `collapsed-arm-value-test`, fires only for a
LITERAL check type (`is null` / `is string` / `is Circle` still discriminate), and changes no
codegen — 18 programs graded against a pristine `origin/master` seed emit byte-identical wasm.

## `is A` over same-shape struct arms is a DISCRIMINANT-VALUE test: a literal-typed field is a type that is also a value, and membership is decided by the value (owner, 2026-09-02)

> **Amended by D3870 (owner ruling C, 2026-10-08) and D3885 (owner ruling A, 2026-10-10).**
> The principle stands: `is` asks whether the VALUE is a member of the type, and a
> literal-typed field is decided by its value. What falls is the fallback to the tag, that
> is, to the declaration a value was built under. Records are structural, so two same-shape
> record types are one type and no tag records a value's declared name. The refusal of a
> same-shape pair with no distinguishing literal field (`{v: i32} | {v: boolean}`), called a
> design rule below, has no live ruling now. It is pending owner question Q4
> (`docs/spec/OPEN-QUESTIONS.md`).

**Ruling.** Two struct arms that share a field-name set and differ only in a literal-typed
field — `type Circle = { kind: "circle", r: f64 }` / `type Square = { kind: "square", r: f64 }`
— are a legal union, and `s is Circle` is true iff the value's tag names the shared shape AND
its discriminant is a member of `Circle`'s literal set: `s is Circle` ≡ `s.kind == "circle"`,
narrowing to `Circle`. Generalised, `is A` tests membership in every field where `A`'s type is
a literal set — the literal-field slice of the deep-`is` shape walk (json-design §6 q1). It is
the rule `docs/guide/unions.md` already promised ("a union whose members share a shape needs an
explicit discriminant field") and the rule TypeScript users arrive with; `s.kind == "circle"`
narrowing already computes the same arm set today, so the two spellings agree by construction.
Overlapping literal sets (`"x" | "y"` vs `"y" | "z"`) are LEGAL and answer truthfully — a value
with `kind: "y"` is a member of both, as structural typing says, and `else` narrows to `B`
minus `A`. A same-shape pair with NO distinguishing literal field (`{v: i32} | {v: boolean}`)
is refused by the CHECKER, not the emitter: "arms `A` and `B` share a field-name set and no
literal-typed field distinguishes them — add a discriminant field". That refusal is a DESIGN
rule (the guide's sentence), so the checker owes it; today it is an emit reject.

The owner's framing, kept because it is the reason the rule reads the way it does: *"circle"
and "square" are types that are also values, so it's blurry. They are structurally the same
shape but logically different.* One principle now covers q1, q3 and this row — **`is` asks
whether the VALUE is a member of the type: by tag when the tag can answer, by value when it
cannot, and refused only when neither can.**

**Representation is the compiler's, not the ruling's.** The owner is "not against (nor for)"
giving each named type its own heap type — "b vs c is an internal decision". So the emitter may
lower this as one heap type + one tag + a `struct.get`-and-compare on the `i32` sentinel (no rep
change; the recommended route), or as distinct heap types, PROVIDED the answer stays the value's:
a `{ kind: "circle", r: 1.0 }` built under no name at all is a `Circle`, and a `Square` value
widened through `Circle | Square` and back is still a `Square`. A rep that made `is` depend on
which NAME a value was built under would be nominal typing by the back door and is not what was
ruled. The litunion rep cliff is the known cost of the distinct-heap-type route (a struct's heap
type would depend on inferred literal sets and force copies at widening sites); it is why the
recommendation is the value compare.

**What it changes, measured 2026-09-02 (seed c4f03200).** The TS idiom itself — same field
names, singleton literals — is today an EMIT REJECT ("union `Circle|Square` cannot be
discriminated — same field names but different field types") even with no `is` in the program,
so the idiom is unwritable; two-member disjoint sets (`"x"|"y"` vs `"p"|"q"`, D1023's filed
shape) answer `true`/`true` and take the wrong arm silently; overlapping sets likewise; only
different field NAMES run. The guard (`variantFieldTysEq` in `emit_collect.vl`) parts singleton
literals on its identity column but folds multi-member sets into "one variant" — that column is
where the row's mechanism lives, and it is not the tag (`is` over struct arms is a tag compare on
the field-name signature, not a `ref.test`; the row's first filing said `ref.test` and was
wrong about the instrument, not the outcome).

**Build.** (1) collect pass: a same-signature pair that differs in a literal-typed field is
legal — one tag, one layout; (2) `is A` over such arms adds the membership compare(s) after the
tag test (an `i32` atom compare per literal field; the peephole for a singleton set is one
`i32.eq`); (3) the checker refuses the no-discriminant pair with the sentence above and the emit
reject becomes an unreachable floor; (4) `==`-narrowing and `is`-narrowing over the same union
must agree at every spelling — grade both. Grading list: D1023's filed witness (prints `a` then
`b`), the six-row table in its RULED paragraph, `is` and `==` narrowing side by side on the
Circle/Square idiom, the overlapping-set case answering `true`/`true` for `"y"` and
`true`/`false` for `"x"`, and the `{v: i32} | {v: boolean}` pair refusing at CHECK.

**BUILT 2026-09-02 (#2365), as the four steps, and the recommended rep cost no rep change.**
Three things the build settled that the ruling deliberately left open, kept because each was a
question someone will ask again:

* **The compare works on ONE layout because atom ids are interned globally by literal VALUE.**
  `internAtom` is a single module-global map keyed by the literal's text, so `"y"` is the same
  `i32` in `type KA = "x" | "y"` (position 1) and `type KC = "y" | "z"` (position 0) — measured
  on a disassembly. Had the ids been per-type positions, a value compare would have needed
  atoms interned per BASE type first, which IS a rep change. Note also that a literal set has
  two reps and only one is a sentinel: an inline `kind: "x" | "y"` is a `(ref $string)` holding
  the member's own characters, a registered ALIAS the interned atom. The compare is therefore
  picked off the field's STORAGE, which is what makes the answer independent of spelling.
* **The membership test must be a GUARD, not a conjunct.** Both operands of an `i32.and`
  evaluate, so conjoining membership onto the tag test ran the discriminant read — a
  `ref.cast` to this arm's heap type — on values of every other arm. A two-arm union hides
  this completely (both arms share the shape, so the cast always succeeds); it takes a THIRD
  arm with different field names to see it. Lowered as `if (result i32) … else 0`.
* **A shared tag with two heap types is not a representation.** Tags key on the field-NAME
  signature, so these arms always shared one; `buildVariantTwins` keys on a canon id that
  PRESERVES each arm's literal set, so they did not share a heap type — and the box is built
  under whichever row the field-name match hits first, so the other arm's `ref.cast` trapped.
  Admitting the pair without folding it reproduced the filed bug from the other side. One
  predicate now answers for both callers so they cannot drift.

**Residue: the two litunion reps in one union (D1050) — CLOSED 2026-09-02, see the section
below.** `{kind: K1} | {kind: "x" | "y"}` is legal by this ruling and refused, because an
interned atom and a string ref share no layout. The refusal was worded to concede the program
is type-valid rather than to claim the field types differ, which is what kept it visible; it
is now reached only by the two shapes that have no atom rep at all. The interim std rule is
retired: a std error struct no longer NEEDS a unique field name, since a unique `kind` literal
now discriminates. `JsonError.path` stays for the information it carries, not for
discrimination.

## A MIXED-SPELLING VARIANT FIELD CARRIES THE ATOM

*Decided 2026-09-02 while closing D1050. The question the ruling above left open: when two arms
of one discriminated union spell their literal discriminant differently — a named literal-union
ALIAS in one, an inline set in the other — which of the two litunion representations does the
shared field carry?*

**THE ATOM, and the reason is that its consumers are already built.** A string literal set has
two reps and `nodeTyIsLitUnionAlias` is the seam: a registered alias is the interned `i32`
atom, an inline `"x" | "y"` a `(ref $string)`. Either could in principle be the shared one. The
atom side already has all four sites a unification needs — `emitDiscrimFieldEq`'s code-0 arm
compares interned ids, `emitVariantStruct`'s `variantFieldIsLitUnion` arm interns the member
literal at CONSTRUCTION, `exprIsLitAtom`'s variant and struct member arms claim the READ off
the same field code, and `emitAtomToStr` widens it back at every string boundary — so the
conversion costs no new lowering. Unifying on the STRING side would need all four written from
scratch for the arm whose type is the alias, and would then give that alias a rep the rest of
the module does not use for it.

**THE UNIFICATION IS SCOPED TO THE ARMS OF A MIXED PAIR, NOT TO THE TREE.** This was the
question that made D1023 stop: "closing it means unifying the two litunion reps", the litunion
rep cliff, with corpus-wide byte effects. That framing assumed the unification had to be
GLOBAL. It does not — `unifyMixedLitRepArms` moves the two rows a mixed pair actually has, and
the distilled corpus moved **0 classes of 255,504 cells** while the candidate compiler emits
master's own source byte-identically. The whole-tree unification remains unbuilt and is not
required for this ruling.

**BOTH TABLES MOVE OR NEITHER DOES.** The VARIANT row is what the union box is built and cast
through; the arm's DECLARED STRUCT row is what `variantStructHeapTwinAt` merges it with and
what a `const s: B = { … }` outside the union builds. Rewriting only the first gives one
declaration two heap types, and any value crossing between them is a module the engine refuses.
The arena sidecar (`*FieldElemTyIx`) moves with the code for the same reason one rung out: the
read classifiers are code-0-**plus**-`tyIsLitUnion(ety)`, so a promoted row without its sidecar
entry stores an atom that every reader calls a plain `i32` and `print` emits the raw interned
id.

**THE BOUND WAS "BOTH ARMS ARE ATOM MATERIAL", and both pairs it refused are now built
(D1460, D1461, 2026-09-03). Each of the two reasons this section gave for them was wrong,
in a different way, and both were wrong about the SAME thing — reading a rep question off
a spelling.**

*`{kind: K1} | {kind: "a"}` — "a BARE single literal is not a litunion to the read
classifier".* True of `tyIsLitUnion`, and the MEMBER COUNT was never the rep's question. The
alias spelling of that same one-member set — `type KC = "a"` — is a one-member `TyUnion`, codes
0, and emits the interned id today; only the arena SHAPE differed. `tyIsLitUnionOrLit` (which
already existed, for `emitStrToAtom`'s one-member narrowing) is the predicate that asks what
the rep needs, and the read classifiers follow it on the rows the promotion makes.

*`{kind: K1} | {kind: string}` — "the STRING side needs the mirror of every atom consumer
written from scratch".* Three of the four were already built and the fourth is not a mirror.
A declared INLINE set beside the same base is two code-3 rows, discriminable as laid out, and
runs — so DEMOTING the alias arm's row to code 3 lands it exactly where a declared inline row
sits, and the code-3 construct, `is` compare and read serve it unchanged. The widen is not what
was missing: the field's read is already a string, and it is the ATOM-typed destinations that
convert, through `strReppedLitUnionAt` -> `emitStrToAtom` — one hook in `emitExpr`, built for
the flattened/inline litunion family and blind to how the value got its string rep.

**AND THE ALIAS DOES NOT GET A REP THE MODULE DOES NOT USE FOR IT**, which was this section's
stated objection to the string direction. Only the FIELD moves. In the demoted pair's own
module `K1` is still the atom at every parameter, list element and map value; the disassembly
shows one shared `(struct (field (mut (ref <the string struct>))) (field (mut f64)))` beside a
`(func (param i32) (result i32))` for `takesK(k: K1): K1`, with a real narrow tower between
them. Measured over 144 ordered discriminant-spelling pairs: 42 -> 50 `runs`, 8 -> 0 emit
refusals, no check refusal moved.

**What is left at that site is a FLOOR, and its message says so.** It used to concede a
capability and prescribe "spell both arms the same way" — an edit that fixed neither program
it was shown to. The refusal beside it (arms nothing tells apart) was retired by Q4 (c); its fixture,
`same-field-names-i32-vs-boolean.vl`, now runs.

**THE ADMISSION AND THE ACTION ARE ONE PREDICATE ASKED TWICE.** `assignTags` runs at the end of
`collectU`, one pass before the struct table exists, so it cannot do the re-lay; it admits on
`variantLitRepUnifiable`, which is the acting pass's own applicability test.
`variantLitDiscriminable` keeps asking the strict "agree as laid out" question because
`buildVariantTwins` runs after the unification and must see the FINAL layout. Both are arms of
one walk (`variantLitPairKind`) — the same discipline the ruling above already imposed on
`assignTags` and `buildVariantTwins`, one seam further along.

**Amendment (owner, 2026-09-02): a literal set beside its own base is legal.**
`type A = { kind: "x" | "y" }` beside `type B = { kind: string }` in one union is a LEGAL
discriminated pair: `v is A` ≡ `v.kind ∈ {"x","y"}`, `v is B` is true for every value of the
shared shape (B's set is the whole base), and `else` after `is A` narrows to B. It is the
overlapping-set case with one set being the base, and the ruling's principle line — *`is` asks
whether the VALUE is a member of the type: by tag when the tag can answer, by value when it
cannot* — already covers it. **The "treat a pair as distinguishable only where BOTH arms carry
a literal set of the SAME base type" sentence above is superseded for this pair**: one arm
carrying a set and the other carrying that set's BASE is enough. Unchanged either way: a pair
where NEITHER arm carries a set (`{v: i32} | {v: boolean}`) still refuses at CHECK, and a pair
whose field BASE TYPES differ (`{v: i32} | {v: "a" | "b"}`) is a different question this
amendment does not reach. The lowering follows the asymmetry — a membership compare is emitted
only for the arm that HAS a set, so `is B` stays the bare tag test — and that asymmetry is what
makes the `"z"` value (a B that is not an A) the cell which actually grades the rule.
Fixture: `tests/cases/unions/discriminant-value-is-set-beside-base.vl`, both spellings
(annotated and inferred), both directions, both bases. The ALIAS arm of the same pair is
`tests/cases/unions/discriminant-set-beside-base-alias-arm.vl` (D1461), and the one-member
arm is `tests/cases/unions/discriminant-mixed-litunion-bare-literal-arm.vl` (D1460).

## A `type` declared in a function body is legal and lexically scoped, may name the enclosing function's type parameters, and is refused loudly until built (owner, 2026-09-02)

The owner asked whether `type` inside a function body is legal. It was neither legal nor
refused: the parser admits it (`parseStmt` is shared between module and block scope), the
checker registers type names only from the module-level walk, and the declaration is silently
dropped — so one mechanism wore THREE faces (D1045): `unknown type 'P'` at the use, a
check-clean `unsupported statement in body` emit reject when the name is never used, and a
local `type P` that silently resolves to a MODULE-scope `P` of a different shape. The
precedent already in the language decided it: a nested NAMED `function` in the same position
runs today, and a declaration form that is legal in a body for functions and not for types is
a rule nobody would write on purpose.

**Ruled: legal, and lexically scoped to the block.** Every form the module-scope grammar
admits is admitted in a body, because `parseTypeDecl` is one production and the ruling is
about WHERE it may stand, not which arms:

| form | in a body | note |
| --- | --- | --- |
| struct `type P = { x: i32, y: i32 }` | legal | the filed witness |
| union / literal union `type R = A \| B`, `type K = "a" \| "b"` | legal | usable in `is` inside the body |
| recursive `type N = { next: N \| null }` | legal | self-reference resolves in the local scope |
| generic alias `type Pair<A> = { a: A, b: A }` | legal | instantiated where used, as at module scope |
| nominal `type Id = new i32` | legal | see the escape sub-ruling |

The name shadows an outer one for the rest of the block — the shadowing spelling in D1045's
table is the case the build is graded on, because it is the one that is WRONG today rather
than merely refused. Nothing about the type's REP changes: a local struct is the same
structural shape it would be at module scope, and two local declarations of the same shape in
two functions are the same type, exactly as two module-scope ones are.

**And a local type may name the enclosing function's type parameters.** The owner's second
question. `type P = { a: T }` inside `f<T>` is legal and is substituted per instance the way
every other node of the body is — the monomorphizer already lifts an arrow lambda that names
`T` (D426, closed 2026-08-30), and a local type is the same obligation on a different node
kind. Measuring the precedent found that the NAMED-function spelling of D426's own witness
still refuses at emit while the lambda runs (D1046); it is filed beside D1045 rather than
under D426 because the rule the owner agreed to — a body-scoped declaration sees the
signature's type parameters — is the one rule all three node kinds owe, and the build closes
them together.

**Two sub-rulings. The first is the owner's (2026-09-02, shown the example and answering
"seems like it should obviously be an error"); the second is vl-b7's recommendation and
stands unless the owner objects.**

* **A local NOMINAL type does not escape through an inferred return type — ERROR.** `type Id
  = new i32` inside `fresh` and `return Id(7)` with no return annotation would infer a type
  that no caller can NAME — the checker refuses it at the return, as it does any unnameable
  inferred type: `` return type `Id` is declared inside `fresh` and no caller can name it;
  annotate the return or move `Id` to module scope ``. A local STRUCTURAL type escapes freely
  as its shape, because the shape is the type and the caller can spell it. The asymmetry is
  the whole point of `new`: nominality is a name, and a name that goes out of scope takes the
  nominal identity with it.
* **Nothing else escapes either, and nothing needs a rule for it.** A local type used only
  in a local binding, argument, or `is` never reaches a signature, so the question of what a
  caller sees does not arise.

**Interim, shipped first: the DECLARATION refused loudly.** Until scoping was built, the
checker's body walk rejected a `TypeDecl` where it stood with `` a `type` declaration is
module-scope only for now (D1045 — ruled legal, not yet built); move `P` to module scope ``,
at the declaration's line, on every spelling — so the three faces collapsed into one message
that named the rule and the row. This was clause-2 hygiene, not progress on `runs`, and it was
scheduled that way: the loud refusal was small and landed ahead; the scoping build was the
ROADMAP item. Measured 2026-09-02 on seed 42604b65; witnesses under D1045 and D1046.

**BUILT (#2391), 2026-09-02 — and the build settled three things the ruling left open.**
The interim is removed with it.

*Where the name is resolved: the MODULE MERGE'S mechanism, one scope in.* The ruling said
"lexically scoped" and left the resolution open; a scope CHAIN in the checker was the obvious
reading and is the wrong one, because a type name in this compiler is answered by more than
one producer — the checker's `cUserTypes`, canon's rendered spelling, and the emitter's
per-name tables — and a checker-only chain would have them agreeing about the TYPE and
disagreeing about the REP. The merge already faced the identical problem (two modules may each
declare a `Pair`) and answered it by RENAMING: `typecheck.tyToStr`'s header says in so many
words that `Pair$m1` and `Pair` are different types to the tables that hold them. Two FUNCTIONS
may each declare a `P`, so the same answer serves — the parser mints a body-scoped declaration
under a unique name (`P` → `P$b7`), spells every reference in its lexical extent at that name,
and HOISTS the declaration node into `progStmts`. The hoist is what makes the rest free, and
it was measured rather than assumed: the checker's passes 0a–0d and every emitter registry
build (`collectS`, `collectU`, `gaeCollectDecls`, `resolveFlatLayouts`, …) read
`root.progStmts` and only `root.progStmts`. `demangleMsg` strips `$b<digits>` beside
`$m<digits>`, so nothing user-facing changes. **In the PARSER**, because recursive descent is
lexical by construction — "the rest of this block" and "the enclosing function's type
parameters" are both already on its stack — and because `parseTypeAtom`'s IDENT arm is the ONE
substitution site every type-position name in the language reaches, which makes the coverage a
property of the grammar rather than of a list of positions.

*Type-parameter capture is a GENERIC ALIAS, and only of the parameters actually mentioned.*
`type P = { a: T }` inside `f<T>` is minted `type P$b7<T> = { a: T }` and referred to as
`P$b7<T>`, so the per-instance substitution is the one the language already performs for a
module-scope `Pair<A>` applied at a type parameter — measured to run at two pins before the
build started, which is what made this a reuse rather than a new mechanism. Capturing every
live parameter unconditionally was tried and refused on a measurement: a local `type Id = new
i32` in a generic body would become a GENERIC newtype, which pass 0a does not support, so the
declaration would silently stop being nominal. The capture set is therefore decided by a
bounded token lookahead over the rest of the declaration — the answer is needed BEFORE the
body is parsed, because a recursive `type N = { next: N | null }` spells its own name while
the body is being read and must carry the same arguments every other reference does.

*What the ruling got wrong, and the residue it did not name.* **(a)** The ruling's sentence
"nothing about the type's REP changes … two local declarations of the same shape in two
functions are the same type" is true of ASSIGNABILITY and had to be checked for the REP; it
holds, because two same-shaped module-scope declarations under different names are already
mutually assignable and share a heap type (measured before the build). **(b)** D1046 was
UNDER-FILED as a loud emit reject: two further spellings of a nested named function naming
`T` — a return-only `T`, and a fully concrete signature capturing a `T`-typed local — were
`vl check`-clean INVALID WASM, which no narrowing of `checkParams`' message could have
reached, since that floor reads parameters only. **(c)** A residue the ruling's table does not
cover: a RECURSIVE local type inside a GENERIC function that mentions the type parameter
becomes a recursive generic alias and inherits the pre-existing module-scope refusal
`recursive generic type … is not supported — its expansion has no finite type name`. The
module-scope spelling refuses identically, so the local spelling inherits the gap rather than
introducing one. Residue (c) is closed by D3328 (2026-11-14): the local and the module-scope spellings both build and run, no longer refused (`generics/recursive-local-type-in-generic-fn.vl`). **(d)** The build also had to reach `vl fmt`, which the ruling never
mentions: the formatter prints an `Ident`, an `is` check-type and an `as` target from the NODE
rather than the source span, so a parser-side rename leaks into a file `vl fmt -w` writes
back — `TV$b1.size`, `11 as Id$b1`, neither of which re-parses. Demangled at those three
prints, with the scan given one home in the zero-import leaf (`tyname.demangleSpelling`).

## A failed assertion is located at the MATCHER, not at `expect` (owner, 2026-09-02) — BUILT (#2386)

The owner asked why a failure's location points at `expect` rather than at `toEqual`. Because
the track-caller ruling above anchored on `expect` by an UN-CONSULTED design choice: `expect`
was the only surface that took `caller`, and its `__callsite__` naturally reports the `expect`
token. The header at `std/test.vl` says so, and no one asked which token an author wants.

**Ruled: the matcher.** The failure is the matcher's — `toEqual` is the thing that decided
`false` — and on a multi-line spelling

```vl
expect(build(cfg))
  .toEqual(want)
```

the `expect` line is the setup and the `.toEqual` line is the assertion; Jest and Vitest
report the matcher's line for the same reason. When this was ruled that spelling did not
parse (`expected an expression but found DOT`, measured 2026-09-02) and the ruling said only
the COLUMN would move; the leading-dot continuation shipped the same day (#2382), so **the
LINE moves too** and the multi-line case the ruling exists for is live.

**How it landed (#2386).** Each matcher — `toEqual`, `toBeTrue`, `toBeFalse`, and `not`'s
continuation, which IS one of those three — takes a trailing
`caller: CallerLoc = __callsite__`, and the receipt drops the `caller` it carried from
`expect`. That is the one-hop rule applied one hop later: the matcher is the surface that
reports, so it is the surface that asks. `not()` itself takes NO caller and needs none — it
decides nothing, so the matcher after it is the one that reports, measured. std-side only, no
compiler work: `__callsite__` as a defaulted trailing parameter of a UFCS `self`-function
already anchors on the METHOD token at both spellings.

**The forwarding surface moved with the anchor, and that was the one open choice.** The
ruling's text said the receipt drops `expect`'s `caller`; it did not say whether `expect(v,
caller)` should survive as a forwarding surface. It did not. Two places to hand in ONE location
need a precedence rule between them — an `expect` caller versus a matcher caller — and the
only available answers are bad ones: a forwarded `expect(v, caller)` silently losing to the
matcher's own filled default is worse than not offering it. The one-hop pattern is now
`expect(v).toEqual(1, caller)`, which is one hop, still explicit, and still ordinary code.

**Measured on the built change, 2026-09-02.** A one-line `expect(x).toEqual(y)` at column 5
reports **column 15**; `expect(x).not().toEqual(y)` reports the final `toEqual`; the
two-line spelling reports the `.toEqual` LINE; `toEqual(expect(3), 4)` reports its own
`toEqual` rather than the nested `expect`; a helper forwarding its own `caller` reports the
helper's caller, and one that does not reports its own matcher in its own file; a passing
assertion renders no location. **The ruling's "column 14" above was off by one** — that is the
DOT's column, and the anchor is the method-name token after it. The arithmetic slipped in the
prose, not in the compiler.

**Cost, re-measured the way the track-caller entry above sets:** ten million passing
`expect(7).toEqual(7)` run 0.42–0.43 s anchored at `expect` and 0.41–0.45 s anchored at the
matcher, i.e. inside the noise — one `struct.new` either way, just at a different call. Size
went DOWN 10 bytes unoptimized on a one-assertion module (6,353 → 6,343: the receipt lost a
field and `not` lost a copy) and is byte-identical at `-O3` (`cmp`, 416 bytes both ways).

The editor's location line (`testDiscovery.ts`) is unchanged as a WIRE FORMAT — only its doc
comment moved, because it named the `expect` token as the anchor and that is now false.

**`std-api-reviewer`: approve-with-changes, and every finding was documentation.** Two are
worth recording here because they change the entry above. First, the strongest argument for
dropping `expect`'s `caller` is not the one the header first made: "no honest answer for
which wins" reads as taste, when in fact the obvious precedence rule (*an explicitly passed
`expect` caller beats a default-filled matcher caller*) is **UNWRITABLE** under defaults v1 —
a default is filled at the CALL, in the caller's frame, so a callee cannot tell a supplied
argument from an omitted one, which is §"Default arguments v1"'s own ABI finding read one
consumer later. Second, the review caught that this entry's supersession banner sat 80 lines
below the heading of the ruling it supersedes, so a reader grepping `CallerLoc` landed on the
old signature as current fact — the repo's own "claims about the tree" failure, committed by
the PR that created the staleness. The banner is now the first thing under that heading. Two
further corrections it forced: the two SIZE paragraphs quote absolutes from different
seed-days and different programs, so only their DELTAS compare (they read as a 30%
regression otherwise), and the `wasm-opt --closed-world -O3 --gufa -O3` command this file
recorded **refuses this tree's output** without `--all-features`.

**It was blocked by a compiler defect, found while measuring the move — closed the same day.**
A UFCS call that OMITS a defaulted tail argument was refused `no field 'toEqual' on
Expectation` in any module build that merges a `self`-function-bearing module — which
`std:test` is, so EVERY test file. The direct spelling and the supplied-argument spelling ran.
Filed as D1044 with an eight-row ablation and closed by #2371 (the merge's UFCS registry
matched the DECLARED parameter count exactly where its consumers match an arity range).
**That defect was the whole of the compiler-side cost**: with it closed the move is a std
diff and nothing else — every matcher call in every test file is a UFCS call omitting a
defaulted tail argument, so D1044 was not a blocker beside the feature, it was the feature's
only mechanism failing.

## A leading `.` on a new line continues the chain (owner, 2026-09-02)

**Ruling.** A NEWLINE followed by `.` or `?.` continues the postfix chain of the expression
before it:

```vl
expect(build(cfg))
  .toEqual(want)

items
  .filter(keep)
  ?.first()
```

The owner's framing: *"for long chains, allowing the `.` on the next line is basically required
or we have to deal with long lines."* Long chains are otherwise one line or nothing.

**Why it is free here, and the exact rule.** VL's NEWLINE is a real token, and no legal
statement starts with `.` or `?.` — `.5` is already a parse error at the DOT (lexer.vl, the
NUMBER arm) and there is no other leading-dot form — so the rule reinterprets ONLY programs
that are parse errors today; no existing program changes meaning. That is the same argument
JS, Swift, Kotlin, Rust and Ruby rely on (Go cannot, because its semicolon rule fires at the
trailing paren). The rule is deliberately tight, and these three edges are part of it:

* **`(` and `[` do NOT continue.** A line starting with `(` is a legal parenthesised
  statement today and a line starting with `[` a legal array-literal statement; admitting
  either as a continuation is the classic ASI hazard and would change existing programs.
* **Leading-dot is the ONLY form.** Go-style trailing-dot (`expect(x).` ⏎ `toEqual(y)`) also
  fails today (`expect("IDENT")` meets NEWLINE) and stays refused: two spellings of one thing
  is exactly what `fmt` would then have to canonicalise.
* **Comment lines between links work for free** — the lexer consumes `// …` up to the newline,
  so a commented-out link is just NEWLINE tokens.

**The formatter is the real half of the build (vl-b7's recommendation, standing unless the
owner objects).** `format.vl` is AST-driven and prints member chains inline, so without a
chain-break policy `vl fmt -w` re-joins the lines and `lint-self.sh`'s `fmt --check` makes the
form unusable in this repo. The policy is the deterministic one the formatter already uses for
lists — **fit-or-break**: a chain that fits within `fmtWidth` prints inline; one that does not
prints one `.link(args)` per line, indented one level, from the first link. `expect(x).toEqual(y)`
fits and stays on one line; a long builder chain breaks. No author-break preservation: the
formatter's output is a function of the tree and the width, as everywhere else.

**Build.** Parser: in `parsePostfix`'s loop (`parser.vl`), on NEWLINE peek past the run of
newlines and continue iff the next kind is `DOT` / `QUESTION_DOT` — a few lines. Formatter:
the fit-or-break chain layout. Fixtures: a leading-dot chain across 2 and 3+ links, one with a
comment line between links, `?.` as a continuation, a line starting with `(` and one starting
with `[` still parsing as their own statements, and `fmt` round-tripping both a fitting and a
breaking chain. The LSP is untouched (no new token kinds). A consequence for the matcher ruling
above: with the matcher on its own line the failure's LINE moves, not just its column — which
is the case where anchoring at `expect` would have sent an author to the wrong line.

## Newlines inside brackets are whitespace before a binary operator (D1581, 2026-09-04)

**Ruling.** Inside an open `(`, `[` or object-literal `{`, a NEWLINE run that leads to a BINARY
OPERATOR is whitespace, so a continuation line may LEAD with the operator:

```vl
const ok = (a == 1
  || b == 2)
```

The trailing-operator spelling (`a == 1 ||` ⏎ `b == 2`) already worked, so the expression form
was available — just not the one most style guides prefer. glean's JASS front end (VL-031) is a
run of `||` per precedence test and hit it on the first one.

**Why it is free, and exactly how far it goes.** This is the leading-dot ruling's argument one
construct over: inside a bracket there is no statement the newline could be ending, so nothing
legal is reinterpreted. Measured rather than assumed — a newline is NOT a separator in any
bracketed list (`takeSep` refuses to insert a comma across one), so `[1` ⏎ `2]` and `{a: 1` ⏎
`b: 2}` are parse errors today and stay parse errors; the only tokens that are both binary
operators and expression starters are `-` and `+`, and a line leading with either inside a
bracket is a parse error today too. Three edges are part of the rule:

* **STATEMENT LEVEL IS UNCHANGED.** `a` ⏎ `-b` is still two statements (G8's soft-boundary
  ruling), and a leading `||` with no left operand is still a parse error. The gate is a parser
  bracket depth, and `parseBlock` RESETS it to zero — a `{ … }` inside a call argument holds
  statements exactly as the top level does, so a lambda body nested in a call is not affected.
* **Look before consuming.** The cursor moves only once the next real token is known to be an
  operator. A newline run leading to a closer or to another element is left in place, because
  `takeSep` reads that newline off `P.pos - 1` to refuse a cross-line missing-comma insert —
  consuming it unconditionally would turn a missing closer at end of line back into a missing
  comma that swallows the next statement.
* **`vl fmt` normalises it, and that is fine.** The formatter prints operators in ONE
  position whatever the author wrote (leading since 2026-09-24, see "`vl fmt` puts a broken
  chain's operator at the start of the line" below); what the gate requires is that both
  spellings parse and that fmt's output re-parses and means the same thing
  (`tests/vl_paren_newline_test.ts`). Author-break preservation stays out, exactly as in the
  leading-dot ruling.

## A line beginning with a token that cannot start an expression continues the previous expression (2026-09-04)

**Ruling** (owner, on glean's VL-031, whose bracketed half had shipped the same day as D1581
above; the owner's word on the general form was "B"). When a statement's expression has ended
at a newline and the next line's first token is one that can NEVER begin an expression, the
parser continues the expression instead of ending the statement — at statement level, not only
inside brackets:

```vl
const ok = a == 1
  || b == 2
const big = n
  > 3
```

**The continuing set is DERIVED from `binPrec`, so it cannot drift.** Every entry in the
parser's binary-operator table joins a line except `-`: `|| && ?? == != < <= > >= + * / %`, the
bitwise and shift operators `| & ^ << >> >>>`, and — by the same derivation, since none of them
can begin an expression either — `=` and every compound form (`+= -= *= /= %= &= |= ^= <<= >>= >>>=`). Member access (`.`,
`?.`) already joined at every depth; `is` and the four `as` casts join here for the first time.
A `|>` pipe, if one is ever added, would join for the same reason.

**Why unary minus is EXCLUDED** *(amended 2026-10-05: a `-` followed by a space or tab now
continues — see "A line-leading `-` continues only when whitespace follows it" below)*. `{ f()` ⏎ `-x }` is a legal block today meaning "call `f`, and
the block's value is `-x`". Joining would silently turn it into `f() - x` — a value change with
no diagnostic — so a leading-minus line stays a statement, and a program that wants subtraction
puts the operator at the end of the previous line or in parentheses, as today. Swift, Kotlin, Go
and Ruby all keep a leading minus a new statement for the same reason. `!`, `(`, `[`, `{`, an
identifier and a literal are excluded on the same test: each can begin a statement.

**`as` needed a narrower rule than the ruling's sentence, because `as` IS an identifier.** It is
a contextual keyword and lexes as a plain `IDENT`, so `let as = 6` ⏎ `as = 12` is a legal
reassignment — and the first candidate broke exactly that, losing
`tests/cases/lexer/soft-keywords-as-identifiers.vl` and `-as-function-names.vl`. A line-leading
`as` therefore joins only ahead of a NAMED cast target (an `IDENT` after the optional `? ! %`
suffix); on its own line it is unchanged. `is` needs no such guard — it is a reserved keyword
with its own token kind. `!is` does not join: its first token is `!`, which can begin an
expression.

**Nothing else changes meaning, measured rather than asserted.** Every remaining member of the
set is a parse error at line start on the previous compiler. The proof is a byte-identity sweep
of the whole fixture corpus across the two seeds: **2,404 modules identical, 0 differing, 0
lost**, with the only additions the new cases; the distilled corpus moved **0 of 7,564 cells**;
glean's 115 files check identically on both.

**Scope, blank lines and comments.** The scan is "the next token past the run of NEWLINEs",
which is the leading-dot rule's own code path (`afterNewlines`), so a blank line or a comment
line between the operand and its operator costs nothing — comments are trivia and never reach
the token stream. Precedence is untouched: the operator is handed to the same climber, so
`a` ⏎ `|| b` ⏎ `&& c` groups as `a || (b && c)`, exactly as the one-line spelling does. `vl fmt`
normalises the layout away and that stays fine — the third ruling on this axis to say so, after
the leading dot and D1581.


## A line-leading `-` continues only when whitespace follows it (D3698, 2026-10-05)

**Ruling** (owner, on sunpa SP-040; amends the 2026-09-04 ruling above, which excluded `-`
outright). A line whose first token is `-` FOLLOWED BY A SPACE OR TAB is a binary minus and
continues the previous expression, like every other continuing operator. A `-` touching its
operand stays a new statement:

```vl
const w = a * 3.0
  - b * 3.5        // one expression: a * 3.0 - b * 3.5

function f(): i32 {
  g()
  return -x               // two statements: the block's value is -x
}
```

sunpa's camera wrote the first form, computed `a * 3.0`, and discarded the second line in
silence; #3383's lint named it after the fact. The spaced form is how every style guide and
`vl fmt` itself write a broken subtraction, so it now means what it looks like.

**Why `{ f()` ⏎ `-x }` still holds.** The 2026-09-04 reason for the exclusion is unchanged: a
`-x` line is a legal statement, and a block's last one is its value. The spacing keeps both
readings: nobody writes a negation as `- x`, and nobody writes a broken subtraction as `-x`.

**The survey.** JavaScript and Lua continue on a leading `-` unconditionally (JS's ASI has no
rule for it, Lua has no statement terminator), which is the `{ f() ⏎ -x }` hazard. Swift and
Scala 3 decide by spacing, as here: Swift treats an operator with whitespace on both sides as
binary and one touching its operand as prefix, and Scala 3 continues a line on a leading
infix operator only when whitespace follows it. F# decides by indentation (an offside
operator continues). Go, Kotlin, Ruby and Python start a new statement and make the author
put the operator at the end of the line or open a bracket.

**The exact rule.** The test is the next TOKEN, not a character: the `-` continues when the
following token is on the same line and does not start right after it. The lexer skips only
spaces and tabs between tokens on a line, so that gap is horizontal whitespace. A `-` at the
end of its line (followed by a newline, or by a comment and then a newline) does NOT count as
spaced and keeps its old reading — "space or tab" was chosen over "any whitespace" so that a
lone `-` cannot join three lines. Compound tokens are unaffected by construction: `-=` already
continued (it cannot begin an expression), `--` is the decrement and no binary operator, VL
has no `->`, and `-1` lexes as `-` then `1`, so `- 1` continues and `-1` does not. One more
exception, at every depth: a line that reads as a negative integer match pattern followed by
`=>` (`-1 =>`, `- 1 | 2 =>`) is the next arm, never a subtraction from the previous arm's
body, since no continued expression can be followed by `=>` there (D3699, which was already a
parse error inside brackets). The pattern run may break after an or-pattern's `|`, as
`parseMatch` allows.

`- b` continues across blank lines and comment-only lines, like the other leading operators:
the scan is the same `afterNewlines` run.

**Inside brackets nothing changes.** The 2026-09-04 text said a leading `-` inside a bracket
was a parse error; that was out of date — D1581's bracket gate already let `-` continue there,
spaced or not, because no statement can end inside a bracket. Both spellings keep continuing.

**The cost is whitespace significance**, which VL otherwise does not have between tokens
on a line. It is confined to one token at one position (the first token of a line, outside
brackets), and the two readings differ only where the space makes the author's intent
visible. `vl fmt` now leads EVERY broken chain with its operator, `-` included, always as
`- b` (the 2026-09-24 trailing exception is retired), and prints a negated negation as
`-(-x)` rather than `- -x`, which at the start of a statement would now continue the line
above.

**Measured.** Every `.vl` file and `vl` code block in this repo and the consumers' sources
(sunpa/src, plumb/src, glean) was scanned for a line-leading `-`. 0 spaced lines outside
brackets existed before this change (the one in sunpa, `terrain.vl`, sits inside a `(`), so
no existing program changes meaning; the tight `-x` lines (919 in the repo, 104 sunpa, 53
plumb, 8 glean) parse as before by construction.

## `vl fmt` puts a broken chain's operator at the start of the line (2026-09-24)

**Ruling** (owner). When `vl fmt` breaks a binary-operator chain that does not fit the width,
the operator LEADS each continuation line — the rustfmt / black / PEP 8 convention — one
operand per line as before:

```vl
const s = hex(ld32(g), 8)
  + "-"
  + hex(ld32(g + 4), 4)
```

Only the operator moves. Which chains break, the flattening by precedence, and the
indentation are unchanged, and so is the forced-paren form of an over-wide `if`/`while`
condition, whose operands now lead with `&&` / `||` inside the parens.

**A chain holding a `-` link keeps every operator trailing.** *(Retired 2026-10-05 by D3698:
a spaced `- b` now continues at every depth, so a `-` chain leads like any other.)* The ruling above excludes `-`
from the line-continuing set: outside brackets `a` ⏎ `- b` is two statements, and at a
binding it is a silent value change (`const v = a` then a discarded `-b`), not an error.
The formatter does not track bracket depth, so it cannot know when a leading `-` would be
safe; trailing is correct everywhere, and keeping the WHOLE chain trailing rather than only
the `-` link avoids a chain that mixes both placements. The forced-paren condition is the
one place the depth is known — the formatter wrote the `(` — so its operands always lead.

Every other operator was graded leading-vs-trailing in fifteen positions (both bindings,
assignment, `return`, a bare tail value, a call argument on its own line and inline, an
array element, an object field, a lambda expression body and block body, a condition, the
forced-paren condition, a parenthesised expression): all agree. (A string `+` in an object
field is check-clean invalid wasm in BOTH spellings — D2305, a defect of the field, not of the
break.) The reformat that landed the ruling was whitespace-only by construction and was
proven so by a byte-identical seed.

## One name may not bind two IMPORTS, and the test is on the resolved DECLARATION (D1120, 2026-09-02)

`import { area } from "./a"` beside `import { area } from "./b"` is refused —
`Duplicate binding "area": … imports it from both "./a" and "./b"` — at the SECOND
import's name token, in the wording `modCheckDupBindings` already uses for a declaration
colliding with an import. The two halves of the duplicate rule were split for no reason:
import-vs-declaration was diagnosed and import-vs-import was not.

**Ambiguity, not redundancy, is what is refused.** The test is `modMergedTargetOf` — the
resolved merged target, the exact key `modBuildRename` pushes — not the specifier text. So
the same name imported twice from the same module, or through a re-export chain landing on
the same declaration, is redundant and still RUNS; only two DIFFERENT declarations under one
name are refused. Pinned both ways:
`tests/cases/modules/duplicate-import-same-declaration/` and
`tests/cases/modules/err-duplicate-binding/` (since receiver overloading, O1, two functions whose first parameters differ in kind coexist: `tests/cases/modules/overload-record-receivers/`).

**Why it is a rule and not a lint: the meaning was reader-dependent.** The merge's rename map
held two rows under one key and its readers disagreed about which won — `modRenamed` (VALUE
references) took the FIRST, `modRwTsName`/`modTypeRenamed` (TYPE positions) took the LAST. So
`tag` resolved to one module and `Tag` to the other in the same program, decided by which pass
asked. That is not a program whose behaviour a warning can make correct.

**The price, measured: exactly one corpus case, repo-wide.**
`tests/cases/modules/duplicate-import-first-vs-last/` was the only pre-existing program that
imported a local name from two specifiers (every other duplicate-local import in the tree —
126 of them, all in `compiler/*.vl` — repeats ONE specifier, which stays legal). That case
existed to pin the FIRST/LAST disagreement, "declared rather than fixed" in its own words,
because nothing had ruled on the shape that produces it. It is now an `@error` pin.

**A consequence to state rather than discover.** A duplicate rename key is now unreachable by
any compiling program — import-vs-import is this rule, import-vs-declaration is
`modCheckDupBindings`, and the injected template row's `from` is a name no program can spell.
`modRenameFirstBySid` and `modRenameLastBySid` are therefore no longer separated by any
witness, and collapsing them would redden nothing. They are kept: a collapse now needs its own
argument, since the case that used to supply the counter-example cannot.

**ADDENDUM (owner, 2026-09-02): the error is confirmed, and the REDUNDANT half now LINTS.**
Shown the diagnostic the same day it landed, the owner's words were "that's a good error" —
so the rule above stands as filed. On the half it deliberately leaves running, the ruling was
**"imports from the same source twice should lint"**: `duplicate-import`, a `warning` reading
`` Duplicate import `area` from "./a" (remove one) ``, anchored at the SECOND occurrence's
name token — the same anchor `unused-import` uses, so the LSP's remove-import quick-fix
serves it with a one-line dispatch change. Redundant is not ambiguous, and it is not silent
either.

**The lint keys on the SPECIFIER TEXT where the error keys on the resolved DECLARATION, and
that difference is the whole design.** The error asks "do these two bindings mean different
things?", which only the merged target can answer. The lint asks "did you write the same
specifier twice?", which is a question about the source and which a per-file, parse-only pass
can answer at all — `lint.vl` has no module graph and runs on every keystroke. Requiring all
THREE parts to agree (source text, imported name, local binding) is what keeps the two rules
from overlapping: `import { area as a } from "./a"` beside `import { box as a } from "./a"`
agrees on source and local but not on name, and is the ERROR's domain — measured, it reports
`Duplicate binding "a": … imports it from both "./a" and "./a" — rename one`, naming one
specifier twice because it is one specifier, which is correct and stays as it is.

**A RE-EXPORT CHAIN LANDING ON ONE DECLARATION IS NEITHER, AND THAT WAS THE CHEAP ANSWER.**
`import { area } from "./a"` beside `import { area } from "./b"` where `b.vl` re-exports
`area` from `./a` reaches one declaration through two specifiers. Measured 2026-09-02: no
error, no warning, prints `10`. The owner ruled an error there would be fine but is not worth
analysis that is not free — and keying the lint on the text is what makes leaving it legal
free, since `"./a"` is not `"./b"` and there is nothing to compare. Pinned as a program that
must keep RUNNING: `tests/cases/modules/duplicate-import-reexport-chain/`.

**THE PRICE, RE-MEASURED BY THE COMPILER: 122, AND THEY WERE FOUR WHOLE REDUNDANT BLOCKS.**
`vl check` over `compiler/` and `std/` in DIRECTORY mode — each file its own entry, so nothing
is counted once per importer, which the single-file mode does and which turns 122 into 989 —
found **122 hits, 0 in std**, every one inside a second `import { … } from "./ast"` statement
whose every specifier the first already carried: `format.vl` 32, `lint.vl` 26, `typecheck.vl`
35, `wasmEmit.vl` 29. Four block deletions, no specifier moved, the emitted compiler unchanged
in behaviour. The compiler's own source is now `duplicate-import`-clean, which is the standing
condition `scripts/lint-self.sh` enforces from here.

**The "126" above did not reproduce, and the three-part key is NOT the explanation.** A
by-hand scan of the same tree keyed on (source, LOCAL) alone — the two-part reading the
sentence describes — also returns 122, so the four are not specifiers the narrower key
excludes; they are a number nothing here re-derives. Left standing as filed rather than
silently corrected, because the count is not what that paragraph is for and the discrepancy is
the more useful thing to record: **122 is the number a tool produced from the tree on
2026-09-02, and it is the one to re-derive rather than quote.**

**A SECOND WARNING ON ONE MISTAKE IS A BUG, AND MAKING DUPLICATES VISIBLE EXPOSED ONE.**
Binding-keyed use tracking resolves an occurrence to the INNERMOST binding, so with a value
import written twice the SECOND binding absorbed every use and the FIRST read `Unused import`
— on a line whose name is referenced two lines down. `unusedImports` now skips a binding that
a LATER import binding of the same name shadows: two import bindings of one local name are
the same declaration in any program that compiles (this rule refuses the other case), so the
twin's use is this one's use, and where the name really is unused the LAST binding still
reports it once. One mistake, one diagnostic, at the specifier the fix should delete.

**AND THE NAME-KEYED UFCS FALLBACK IS GONE (D1191, 2026-09-02).** The rule above is about two
imports binding one name; this is the same table's other end. The merge's plain→mangled alias
map was keyed by NAME and global to the whole program, so a row banked by ANY module's
`b.hidden()` answered every other module's `b.hidden()` — and an UN-EXPORTED `self`-function
became callable from a file that never imported it, while the direct spelling `hidden(b)`
stayed `undeclared identifier` two lines away. D1120 built the per-call-site table for the
ambiguity case and left the fallback serving callers that should get nothing.

Measured before deleting rather than guarded: with an instrumented seed counting every reader
whose fallback CHANGED the answer, over `tests/cases` + `std/` (2,684 programs) and the
compiler's own 26-module source through check AND emit, the member-call reader hit it **0
times** and the generic-bound reader (`witnessOf`) **3 times, all in one file, on a name that
file imports**. So the map is deleted and the merge's own per-module scope replaces it:
`ufcsScope*`, one row per (module, plain name) the module binds to a `self`-function, walked
out of the rename map `modBuildRename` already computes. `ufcsAliasAtSite` = the site's row
else the CALLER's module scope; `witnessOf` = the PIN's. Nothing about UFCS is name-keyed
across modules any more, which is what makes "a UFCS candidate must be in the caller's scope"
a property of the resolver rather than of which module the walk visited first.

## An else-less `if` used as a VALUE is `T | null` in every position (owner, 2026-09-02) — D1086, BUILT

**Ruling.** An `if` expression with no `else` has the value of its arm when the condition
holds and `null` otherwise, so its type is `T | null` — at a binding, in return position, as
a `??` operand, as an argument, everywhere a value is consumed. In STATEMENT position it stays
`void`, as today. The checker must give ONE answer: today it types `const x = if c { "hi" }`
as `string | null` and accepts it, but calls the same expression `void` in return position
(`return if c { "hi" }` → `return type mismatch: expected string | null, got void`) and as
a `??` left operand. Those cannot both be right, and the value answer is the one the
language already implements at the position people write first.

**Why this and not "an else-less `if` is never a value".** The alternative (Kotlin's rule:
require `else` to use `if` as an expression, loud check error otherwise) is tighter, but it
takes away a spelling that RUNS today at bindings — a `runs → not-runs` change over the
tree — and it contradicts the Elixir model this language follows for `if` (`if cond, do: x`
is `nil` when the condition fails). `T | null` is what the binding position already means;
the ruling makes the other positions agree with it.

**BUILT (D1086, [inventory](docs/internals/inventory/D1086.md)).** The checker
rule is ONE line, not a position table: `checkIfStmtNode` returns `thenTy | null` whenever
the then arm carries a value, and the statement half needs no gate because a statement arm's
`thenTy` is already `void`. The emitter's synthesized else arm is the rep's own null at the
four value-`if` sinks, written by `fbRefNullOfKind` — `fbValtypeNullable`'s value twin, arm
for arm over `VKind`, so a cell's declaration and its null cannot name different heap types.
The 2×12 scope × rep grid grades **48 of 48** running at both the annotated and the
un-annotated spelling (it was 14 of 48 when the build started, not the filed 6 of 24 — the
row's table had gone stale under an unrelated merge), and the position matrix grades 20 of
21. The residue is [D1250](docs/internals/inventory/D1250.md): `??` over an
if-expression written IN PLACE, which refuses at the explicit-`else` spelling too and is a
`??` defect this ruling only made reachable.

## UFCS is never implicit: the compiler resolves `x.f(…)` only against names IN SCOPE; the LSP surfaces the import (owner, 2026-09-02)

**Ruling.** `expect(1).toEqual(3)` needs `toEqual` imported, and that stays the rule. The
compiler does NOT look into the module that defines the receiver's type for an exported
`f(self: T, …)` — a type-directed fallback was proposed and declined as "potentially buggy;
for now we don't need it". What changes is the TOOLING: the LSP must be able to find the
free function — completion after `expect(x).` offers `toEqual` from `std:test` and inserts
the import; the `no field 'toEqual' on Expectation<i32>` diagnostic (D1230) gets a quick-fix
that adds the name to the existing import from that module — and the compiler's diagnostic
names the missing import rather than blaming the receiver (D1230's fix, compile-goal track).

**Why.** Implicit resolution adds a second name-resolution source the reader cannot see in
the file (a name from an un-imported module becomes callable), and every such rule is a
place for two answers to disagree. The papercut is real — one assertion needs two imports —
but it is an EDITOR problem: the editor knows the receiver's type and the module that
exports its methods, and can write the import for the author. Revisit only if the explicit
rule proves unworkable in practice.

**Build.** Tooling track (vl-b7): (1) completion — after `.` on a receiver whose type comes
from module M, list M's exported functions whose first parameter accepts the receiver, with
an `additionalTextEdit` that adds the name to an existing `import { … } from M` or inserts
one; (2) code action on the D1230 diagnostic — `Import \`toEqual\` from "std:test"`; (3) the
same for a user module in the workspace graph, not only `std:`. Compile-goal track (vl-07):
D1230's diagnostic text and a stable diagnostic code carrying module + name, so the quick-fix
keys on the code rather than parsing the sentence.

**BUILT 2026-09-02 — BOTH HALVES.** The three tooling items ship, and so does the
compile-goal half: the refusal names the missing import and carries the quick-fix's whole
answer in machine form, so the code action never parses the sentence. The fallback on the old
message shape is therefore retired. ONE diagnostic lists every candidate module, so the
quick-fix emits one code action per candidate rather than answering N squiggles on one token.
Specifiers are spelled the way the file can write them TODAY: the file's own import text where
it already imports the module, and the bare `std:` key where it does not. A RELATIVE module
the file does not import is deliberately NOT offered — its key is a normalized path, and
reconstructing a specifier relative to the entry is `..`-arithmetic that can name a different
module.

Three things the build settled that the ruling could not have known:

* **The candidate set is the CHECKER's, not the host's.** `Expectation<i32>` fits
  `self: Expectation<T>`, and nothing the host holds — a rendered type string — can decide
  that. So the LSP gained one query, `ufcsCandidatesAt`, which asks `declFirstParamIsSelf` +
  `assignable` of every declared `self`-function: literally the pair `ufcsCallTy` applies to a
  written call, so the offered set cannot advertise a call the checker would then refuse.
  Nothing about type matching moved into TypeScript.
* **Reaching an UN-IMPORTED module needs a NAMED import, not a bare one.** `import "std:str"`
  resolves the specifier and merges NOTHING — measured, and the scan comes back empty. One
  ALIASED named specifier (`import { trim as __vlUfcsProbe0 } from "std:str"`) merges the whole
  module while binding a name that cannot collide with the author's, and the declaration's own
  name — what the scan reports — is untouched by the alias. Eleven std modules cost ~20 ms.
* **A MODULE KEY IS NOT A SPECIFIER.** The checker reports `/proj/shapes.vl`; the import
  statement spells `./shapes`. Writing the key would have produced a wrong edit rather than a
  missing one, and only the workspace-module test caught it — `std:` keys ARE their specifiers,
  so every std case passed either way. `importSpecifierForKey` is the inverse of
  `resolveImportSpecifier`, and prefers a spelling the file already uses over any it derives.

**AND THE NEAR MISS IS ITS OWN SENTENCE (D1570, 2026-09-03).** D1230 answers when the name is
NOT in scope. The complementary case — the name is right there, and the UFCS rule turned it
down anyway — kept `no field 'f' on T` until glean hit it (VL-021): a first parameter named
`c` rather than `self`, and the reader goes hunting for a field the type will never have. The
`self`-name rule is unchanged and is the design; what was wrong is that `checkCallNode` learned
which gate refused and threw the answer away. `ufcs-not-method` now carries it, with `reason`
(`self-name` / `arity` / `receiver`) and the parameter's own line and column, so a rename
quick-fix needs no second search and no consumer parses the sentence. D1230 keeps precedence:
"import it" is the more actionable answer wherever it applies.

Two capabilities fell out of the second one and are worth naming, because neither was asked
for. A CALL receiver — `expect(1).`, the papercut's own shape — now completes at all: the
field scan STRIPS the trailing `.` and re-resolves the receiver as a BINDING, which only works
for a bare identifier, while the UFCS probe APPENDS a property and keeps a real member access.
And the same appended-property trick is what lets the quick-fix ask about
`expect(1 + 2).toEqual(3)` without repairing anything: the diagnostic points AT the member, and
the receiver is that access's object, whatever expression it is.

### A diagnostic code is a bare CATEGORY; its payload rides `data` — 2026-09-02

The first build of the answer above had nowhere to put it. The diagnostic ABI had ONE string
channel (`diagCodeLen`/`diagCodeByte`, `TDiag.tcode`), so the payload was packed into the code:

    ufcs-not-imported;member=toEqual;modules=std:test;recv=Expectation<i32>

`;`-separated, fixed order, `,` between specifiers, `recv=` last because a rendered type was
the one field that could contain those characters. It worked, and the shape of what it cost is
the point. **Every consumer owed a `diagCategory(code)` cut at the first `;` before it could
compare a code at all** — an `===` against `ufcs-not-imported` silently stops matching the day
a payload is added, which is exactly what happened. The framing lived in the values: `recv=`
had to be LAST, `modules=` needed specifiers that hold no `,`, and each new field was another
character some value must never contain. The code stopped being a category and became a
one-off grammar that only its own writer and reader understood.

**So the ABI grew the channel it was missing.** `TDiag` carries `tdata`, exported as
`diagDataLen`/`diagDataByte` beside the code pair, and `CODE_UFCS_NOT_IMPORTED` is the bare
word again. The payload is netstrings — `<byte-length> ":" <bytes> ","` — read as alternating
KEY and VALUE:

    6:member,7:toEqual,7:modules,8:std:test,4:recv,16:Expectation<i32>,

The length is authoritative, so a value may hold ANY byte — `;`, `,`, a `"` from a
string-literal type member, a newline — with nothing escaped and no field order to preserve.
**A REPEATED KEY IS A LIST**, which is how `modules` carries every candidate: there is no
`,`-joined value to re-split, so a specifier holding a separator cannot merge two modules into
one. And the length is a UTF-8 BYTE count, not a JS `.length`, which is why the TS decoder
(`compiler/diagnostics.ts` `decodeDiagData`) takes bytes: `{a: i32, tag: "a;b,c|d" | "éè"}` is
31 characters and 33 bytes, and a reader that sliced the decoded string would be two bytes
wrong on a real type name.

Three decisions inside that are worth keeping:

* **`diagCategory` STAYS, and nothing depends on it.** It is a tolerant reader against the
  next packed code, kept because the mistake is cheap to make again — not a fallback anything
  calls.
* **A malformed payload decodes to `{}`, never a partial read.** This is a channel between two
  halves of one toolchain, so disagreement means a seed/host mismatch; a quick-fix acting on
  the readable prefix would write an import from a module the compiler never named.
* **The quick-fix stopped asking the checker anything.** It used to re-run `ufcsCandidatesAt`
  per lightbulb and convert module KEYS back to specifiers in the host. The compiler decided
  both at the raise, so `onCodeAction` is now synchronous.

`--json` deliberately carries neither the code nor the payload for a COMPILE diagnostic
(`compiler/cli.vl`, unchanged): the payload is an editor's answer, and the fix is an edit no
batch reporter performs. Adding it would store a field nothing reads.

**PARTLY SUPERSEDED 2026-09-07 — type-bound UFCS (design #3001, `docs/internals/type-bound-ufcs-design.md`).**
The type-directed fallback declined above was RECONSIDERED and adopted, but only where it is
unambiguous by construction: `x.f(…)` on a value whose type is NAMED resolves `f` in that
type's OWN declaring module before refusing, so `buf.storeI32(…)` on a `Buf` from `std:buffer`
now works with no import. Coherence is the orphan rule — only the type's declaring module is
consulted (never a third module that merely imported the type to write `f(self: T)`), so there
is exactly one place to look and no second answer to disagree with; the objection above
(a name from an un-imported module becoming callable) does not arise, because the module is the
one the value's type already came from. The reach is EXPORTS only — a foreign call sees a
module's public surface, never an un-exported method (the D1191 boundary, held cross-module).
So the "import it" suggestion (D1230) is superseded for the home-module case and stands for its
remainder: an orphan method, a non-nominal receiver (string), and an absent name. The explicit
rule is unchanged for writing an ANNOTATION or CONSTRUCTING a value — this is only about calling
a method on a value already in hand.

**Refined 2026-09-22 (D1984; owner ruling, option (a)) — a scope binding steps aside only on a
NEWTYPE receiver, by declared names.** A same-named `self`-function in the caller's scope still
wins, except when the receiver is `new`-branded (`F32x4`) and that function's `self` is
ANNOTATED with a concrete type not naming the receiver's newtype (a local `dot(self: V2)` beside
`v.dot(w)`); then the receiver's home module is asked. Structural receivers never step past the
scope binding, an un-annotated `self` never does, and a generic `self: T` keeps the call. The
test reads only declared type names, never structural assignability or body demands: a first cut
that asked whether `self` ACCEPTED the receiver let a field added to a library type, or an edit
to an un-annotated body, silently move a compiling call between the caller's function and the
library's. Rationale: D's anti-hijacking principle — a declaration elsewhere must never silently
change which function a call binds to — and the nominal keying Rust and Lean give dot-resolution.
Since a newtype is assignable to no other declared type, the steps-aside case was always a check
error, so only errors become resolutions. This is what makes an unsuffixed std method name
(`v.lane(i)`) safe beside a caller's own `lane(self: string)`. Where the caller binds the name
and still cannot reach the module's method, D1230's sentence proposes an ALIASED import
(`area as areaBox`, or the next free suffix), since the plain one would collide.

## String building is a LOWERING, not a spelling the user has to know (owner direction, 2026-09-03)

The owner's direction is "optimize string building at the compiler level, without the user
having to use an actual builder pattern". Two lowerings answer it, and each is EXACT — it
fires only where its condition is proven, and every other program keeps the bytes it had.

**N-ary concat.** A maximal string `+` chain lowers to ONE sized allocation plus one
`array.copy` per part, instead of one `__str_concat__` call per `+`. The chain is flattened
by `exprIsStrConcat` — the same predicate that routes `+` to the string lowering — so the
walk and the dispatch cannot disagree about where the chain ends. EXACTNESS: parts are
evaluated left to right, exactly once, before any is stashed, which is the nested-op
discipline §G6 already imposes; a non-string operand keeps whatever render step it had; a
parenthesised sub-chain is a `Paren` node and is not interior, so it keeps its own lowering.
A program with no chain and no accumulator is byte-identical: 2,184 of 2,792 `tests/cases`
modules, all 107 that moved carrying one, 501 refusing under both seeds.

Two options were NOT taken. A variadic `__str_concat_n__` through a scratch table would
need a second allocation for the parts array and an `(array (ref $str))` heap type in every
chain-bearing module; the inline form pays ~46 bytes per part of code instead (the seed
moves 1.83 MB -> 1.97 MB) and allocates exactly once. Ropes (Part D's option C) change the
string REP for every program to fix a pattern a static analysis can see in most of them, so
they stay the owner's held option rather than this PR's.

**The fuse stays INLINE, and the helper was BUILT before being refused (2026-09-03).** The
paragraph above declined a variadic `__str_concat_n__` on the cost of its CARRIER — a parts
array to allocate, an `(array (ref $str))` heap type to mint. That is a reason about one
helper SHAPE, and the best shape has neither cost, so the best shape was implemented and
measured: a FIXED-ARITY family `__str_cat3__` … `__str_cat8__`, one function per arity,
minted under `aUsed`, its body the same emitter the unroll uses. A site's parts are already
on the wasm stack in left-to-right order, which is a call's operand order, so a site is `n`
evaluations plus a `call`. A third arm covered arities 5..8 only, leaving 3 and 4 inline.
All three reached their own self-compilation fixpoint at `a94037b0` and moved 0 of 7,564
distilled-corpus cells.

THE RULE'S FIRST TERM ALREADY DECIDES, SO THE SEED-SIZE TIE-BREAKER NEVER APPLIES. A
`vl check --codegen` sweep of all 2,792 `tests/cases` programs, three arms pinned to a core
each and run SIMULTANEOUSLY so the box is common-mode, puts INLINE first in **all four
rounds** (helper +0.8 / +1.6 / +1.1 / +0.5%); the one-big-program L2 self-compile is a dead
heat (0.997 min, 1.007 median of six). Nothing on the compile side favours the helper.

AND THE RUNTIME PRICE IS A FIXED CALL, DECAYING EXACTLY LIKE ONE: over 100,000,000 chains,
**+10.7% at arity 3, +6.2% at arity 5, +2.4% at arity 8**. The CONTROLS are what make those
readable — at arity 15 no arm's window applies and at arity 3 the hybrid is inline, so those
cells duplicate the inline arm's own code and read 0.983 / 0.987 / 0.983, a **±2% floor** —
and the two treated arms agree wherever both fire (arity 5: 1.071 / 1.062). **85.0% of the
compiler's own 652 fused chains are arity 5 or below**, which is exactly where the call
costs the most. An earlier UNPINNED run had put the arity-3 penalty at +11.9% and then, on a
loaded box, at "inside the noise"; only the pinned design with its own control settled it.

THE 121 KB THE HELPER SAVES (2,043,139 → 1,922,054, −5.93%; the 5..8 window reads 1,994,687)
IS ALSO WORTH LESS THAN IT LOOKS. Since #2451 warms both engine tags, the warm `.cwasm` path
is what every `vl` in a native step pays, and it reads **0.01 s in both arms**. The one
size-sensitive path left is the cold Cranelift compile — 11.14 → 10.66 s user, −4.3%, which
#2451 removed ~33 of per step — and Deno's `new WebAssembly.Module` + `Instance`, 4.4 → 4.2
ms. Against that the family's six functions are **+1,669 B on every string-using module at
the default rung**, chain or no chain: +88% on a two-part-concat module, +2.6% on
`std/json.vl`, +6.3% on `std/fmt.vl`. (`wasm-opt` does not outline the repeated copy
sequence — at `-O3` the helper arm is still 0.2–1.0% smaller — but it does delete an unused
family, so that fixed cost is a default-rung cost only.)

THE VARIANT THAT COULD CHANGE THIS IS NAMED AND NOT BUILT: mint the family PER ARITY and
only where a chain of that arity exists, from a syntactic pre-scan in `collectA`. That
restores byte-identity for a chainless module and keeps the seed win, at the cost of a
whole-arena pass and a `scan-budget` entry, for a saving now worth ≈1 s of CPU a native
step. Numbers, loads, controls and the arity histogram:
`docs/internals/perf-opportunities-2026-09.md` §D7.

**The loop-local accumulator.** `let s = ""` then `s = s + piece` inside a loop appends IN
PLACE into slack the binding's own grow path allocated (capacity doubling), instead of
allocating an exact-fit backing and copying the prefix per step. **The buffer IS the
string's own backing** — no separate builder local and no materialisation step, so `s` is a
valid `string` at every instant and a read, an alias, a `.slice`, a `break`, a `return` or a
nested loop inside the accumulating loop needs no special case and disqualifies nothing.

EXACTNESS is one invariant: `s` may only ever hold a string LITERAL, a fresh concat result,
or a buffer this binding allocated. Literals are exact-fit by construction (`collectStrPool`
gives every one its own `array.new_fixed`) and so is every concat result, so the first append
after either always grows — a backing with slack is therefore always ours, and every view
taken of `s` satisfies `start + len <= s.len` while the append writes only past it. The
analysis enforces the invariant with four conditions: the binding is a function LOCAL
declared exactly once, as a mutable `let` whose initialiser is a string literal (annotated
`string` or not); every assignment to it is `s = s + <parts>` or `s = <literal>`; no part of
an append mentions it (which is what makes evaluating the parts before reading `s`
unobservable); and no nested function mentions it. At least one self-append must be inside a
loop, so a straight-line `s = s + x` keeps the bytes it had.

A module GLOBAL accumulator appended at top level is the same proof over the whole module
(#2920, `strAccScanStart`).

**The site-cached append: every other place, proven at run time (D2625, 2026-09-26).** The
binding proof cannot reach a field (`o.s = o.s + x`), a list cell, a map value
(`m[k] = (m[k] ?? "") + x`), a global appended inside a function, a parameter, or a PREPEND
(`s = x + s`) — each of those copied its whole prefix per append, 10–20 s for 160,000 appends.
A static proof for them would have to see every write to the place anywhere in the program:
struct copies, list `.slice`s, map values, generic std code. So these take a RUNTIME rule
instead. Each `p = p + parts` or `p = parts + p` inside a loop owns two function locals: `SB`,
the buffer that site allocated last, and `SE`, its frontier (for a prepend, the lowest start).
The invariant is that no view into `SB` extends past `SE` (starts before it): `SB` was fresh
when the site made it, only this site in this frame ever writes it, and it writes only
beyond the frontier and moves the frontier with it. So a value `v` may be extended in place
exactly when `v.backing == SB` (`ref.eq`) and `v`'s edge is `SE`; every other value — an
alias of an older snapshot, a string shared with another place, one a part's call appended to
meanwhile — copies into a fresh buffer that becomes `SB`. No aliasing argument is needed, so
the rule applies to any place, and a stale answer can only cost a copy.

EXACTNESS: the parts, the place's own read included, are evaluated exactly as the copying
lowering evaluates them, left to right and once; only the allocation differs, so the
evaluation order and every printed value are the copying lowering's (an aliasing grid over
every shape and a 40-seed randomized mix of appends, prepends, snapshots, restores and shared
strings agree with the copying compiler line for line). A miss allocates
EXACT-FIT, `len + added`, and a full hit doubles: a loop pays one extra copy on its first hit
and stays linear, and a one-off append keeps no slack. Slack on a miss is RETAINED memory,
not garbage — a first cut that gave a miss `len + 2*added + 16` made one append to each of
1M objects 148 -> 295 MB and 0.06 -> 0.17 s (review of #3192). The binding proof still wins where it applies —
its lowering has no test — so a proven local keeps its bytes.

A site outside any loop, reached from a caller's loop, keeps `SB` and `SE` in two module
globals instead (D2669, 2026-11-16), when its place outlives the call (a module binding, or a
field or element reached from a parameter or one). A frame-local pair would start empty on
every call. A fresh local's site would miss every call anyway, so it keeps no globals. The
pair is minted while the body is emitted, as the body-minted synthetic globals are, so no site
count is needed before the global section. The invariant is unchanged, since it never depended
on frame lifetime, only on one site owning its buffer: a recursive or re-entrant call that
extends the buffer moves `SE`, so the outer call's value misses and copies. RETENTION: a
global pair holds its site's last buffer for the life of the module, where a local pair dies
with the frame. A miss replaces it, so the bound is one buffer per such site, at most twice
the longest string that site built (a hit doubles). Of the compiler's 127 sites outside a loop,
1 has a place that outlives the call; the corpus has 166 such sites over 61 programs before
that filter.

One shape stays quadratic, filed rather than guessed at: one site cycling over several strings
(D2670 — one cached buffer per site). Ropes stay the owner's held option.

**Why not a separate buffer with a materialisation point** (Part D's option B as written).
It needs two extra locals, a loop-entry hook, a materialisation at every loop EXIT including
`break` and an early `return`, and a rule for nested loops — and its buffer has slack at
materialisation anyway, so it either copies once more or lands in the same place this does.
The in-place form is strictly smaller and strictly more general.


## The `vl-src` section rides `--names`, and is never in the default build (2026-09-07)

A trap frame is an offset plus a name-section string (`0x118 - vl!boom@3`), and a name-section
string can only be per FUNCTION — so the `@3` is where `boom` was DECLARED. The `vl-src` custom
section is the join that turns the offset into the line the trapping INSTRUCTION came from
(ROADMAP row 22): one row per body and per statement, `[from, to)` over the module's own bytes,
carrying the line and column its source anchor sits on.

**It is emitted only under `--names`, and the reason is measured, not aesthetic.** The section
is one row per statement, and a statement is not cheap to describe: on the compiler itself it is
**94,285 rows and 986,835 bytes — 27.7% of a 3,558,376-byte `--names` build**. Ten bytes a row is
already close to the floor for five ULEBs, so the row COUNT is the size, and the row count is
the program. Carrying that in every artifact to serve a failure that most runs never have is the
wrong default.

Under the `--names` gate the default path pays **zero** — the shipped seed is built without
`--names` and carries no `vl-src` section at all, checked by decoding it — and the whole feature
costs the seed **+1,257 bytes** of compiler code (2,345,385 → 2,346,642). Every golden and every fixpoint is byte-identical to a build
without the feature, which is the same property the name section itself was given.

**The gate is shared with the name section on purpose.** A line with no function name beside it
is not a legible frame — the host prints ``at lib.vl:6:3  in `boom$m1` `` and the name half comes
from the name section — so a build that wanted one without the other would get half a backtrace.
One flag, one answer.

**A host that does not read it loses nothing.** The section is a custom section: the engine
ignores it, the module validates and runs identically, and a host with no reader prints exactly
the backtrace it printed before. That is what makes it safe to emit from the one emitter that
three hosts share.

## The seed's size is a per-landing number, gated at +3% (2026-09-03)

`build/vl-compiler.wasm` is the compiler's codegen of its own source, so it prices every
emitter change in bytes — and it was measured only when somebody went looking. The reported
move is **1,834,521 → 1,996,118 (+8.8%)** across four landings on 2026-09-03 (#2448, #2449,
#2450, #2452), found because a peer asked rather than because anything reported it. The
endpoint is confirmed here — the fixpoint ladder at `ff4b5f04` prints 1,996,118 — and the
starting figure is as reported, not re-derived.

`scripts/seed-size.vl` makes it a gated number, in the shape the since-retired `scripts/comment-budget.py`
already proved: a committed baseline, `--check` in `scripts/gate.sh` and in ci-native, and
`--write-baseline` in the SAME PR as the change that earned the growth. A jump then names its
own landing instead of being attributed weeks later.

**It is WRITTEN IN VL**, ported from the Python that first carried it — the dogfooding lane's
first orchestrator script, so the ratchet is compiled by the very seed it measures. Two
consequences worth writing down rather than discovering. The row now needs the built binary and
a working seed where a `stat` and a `json.load` needed neither, which is why it sits after the
build in both callers and cannot report when the seed itself is broken. And the port is graded
by having RUN BESIDE the Python, output for output, with the three places they could not agree
named and asserted in `tests/vl_seed_size_test.ts` — the one-decimal percentage's rounding
of an exact tie (`std:fmt`'s `toFixed` breaks it away from zero, the Python's `+.1f` to even),
the tool its own regressed message names, and the stream a loud failure uses (VL has no stderr
sink). The stderr gap has a ruling pending in `open-rulings.md` §D; the precision gap was
ruled 2026-10-03 and `pctStr` now calls `toFixed`.

### Why +3%, and why it does not block on shrinkage

The bar is deliberately loose. What this gate defends is *nobody noticed* — not a byte budget —
and a gate that reds on ordinary work is a gate people delete. 3% is wide enough that a normal
landing passes in silence and narrow enough that the run which prompted this would have had to
say something.

What makes a loose per-landing bar bite anyway is that the growth it measures is **cumulative**:
the baseline moves only when a human runs `--write-baseline`, so an unattended series of
landings faces 3% TOTAL, not 3% each. That is the property worth having — it is exactly the
four-landing drift that went unreported.

Shrinkage prints and passes, and so does growth under the bar. A size TARGET is a different
instrument with a different failure mode: it would make a legitimate feature look like a
regression, and it would give a shrink the same ceremony as a jump. The only event this gate
owes an alarm for is unexplained growth.

### The reading is the FIXPOINT's, and one rung short measures the previous compiler

A single `refresh-compiler.sh` off a stale seed compiles current source with the OLD compiler,
so its byte count describes that compiler's codegen, not this one's. Measured at `ff4b5f04` on
2026-09-03: one rung gave **1,842,901** bytes and the fixpoint **1,996,118** — 8.3% apart at
one commit, which is larger than the bar itself. So ci-native runs `--check` immediately after
`--prove-fixpoint`, and that reading is the deciding one; `gate.sh`'s row grades whatever seed
is on disk and is informational when the local seed is one rung short.

**THE INVARIANT: size only a fixpoint-converged seed — `--prove-fixpoint`, or two passes that
agree.** A second instance was measured on a different branch the same day: ONE
`refresh-compiler.sh` pass off a stale seed read **1,844,776** bytes, and two further passes
converged at **1,997,993** — an under-report of ~150 KB, or 7.7%. The failure mode is not a
near miss but a SIGN ERROR: anyone sizing the seed at that first rung would have reported the
compiler had SHRUNK by 7.5% against the 1,996,118 baseline, and a gate that only alarms on
growth would have passed it in silence. One rung is not a small sample of the right number; it
is the right measurement of a different artifact.

**The baseline moved to 2,043,139 at `a94037b0`, and the +2.4% it absorbs is NOT one
landing's.** It was earned between `ff4b5f04` and `a94037b0` — the clause-1 branch read
1,997,993, the `as` trio 2,001,850, #2467 2,037,320, #2468 2,039,920 — so the rewrite is
bookkeeping for a series, not a price this ruling paid. It is recorded here because the
n-ary unroll's share of those bytes is now a DECIDED cost (see the string-building section:
the helper that would have removed ~121 KB of them was built, measured and refused), and a
ratchet carrying a stale baseline reds on the next landing for reasons that are not its own.

### The published seed is binaryen `-O` without inlining; the ratchets read the fixpoint (2026-11-10)

`seed-latest` is the proven fixpoint through `wasm-opt --no-inline=* -O` (`scripts/optimize-seed.sh`,
from `publish-seed.yml`). The release binaries embed it and the playground runs it. It ships only
when it compiles the compiler back to the fixpoint byte for byte and the corpus oracle passes on
it. Measured on 4 cores: 6,601,413 → 5,098,108 bytes, L2 guest fuel 81.6G → 72.6G, self-build
wall 23.0 → 21.5 s. The refresh does NOT take the step: wasm-opt costs 8.6 s wall and 28 s CPU,
and one self-build saves about 1.5 s. So `build/vl-compiler.wasm`, the CI seed cache and every
ratchet here (`seed-size`, `self-compile-time`, `plumb-shape-cost`, `late-demands`) keep the
unoptimized fixpoint, and the fetched seed's first refresh lands back on it. Inlining is off
because plain `-O` (`vl build -O`'s rung too) roughly doubles the V8 stack the seed needs: the
fixpoint compiles `tests/cases/expressions/long-operator-chain.vl` in 600 KB, the inlined seed
needs over 984 KB (V8's default), and the oracle failed it plus three later cells that shared
the overflowed instance. `--no-inline=*` gives back that stack for about 1.5G of the fuel.

## An unbounded `<T>` is an ENTIRELY OPEN HOLE, and its refusal is the hole's sentence (owner, 2026-09-03) — D1431, BUILT

> VL's banner feature is inference. An explicit generic `T` should function the same as an
> inferred generic (hole). If `T` is not clarified, it is treated as an entirely open hole.
> The error message shouldn't be passive aggressive.

Why this over the alternative that was live for two days — an unbounded `<T>` is STRICT and a
member use demands a bound. That reading is defensible on its own terms (a generic body is
checked once, so `x.n` needs a type the declaration supplies) and it is what the compiler did.
It is wrong for VL because the language already answers the question for the OTHER spelling of
the same generic: `function g(x) { x.tag() }` infers the demand, refuses a bad argument at the
call, and compiles. Two spellings of one program giving different verdicts is not strictness,
it is an inconsistency the author cannot predict — and the fix an author reaches for is
deleting the `<T>`, which silently changes what the program means.

**A bound stays strictly stronger, which is why the ruling costs OQ-5 nothing.** `<T: B>` is a
PROMISE the body is held to: it uses only what B grants, its errors name a contract rather than
a shape, and it documents the parameter. What changed is that not writing one is no longer a
refusal — the parameter is then open, exactly as an un-annotated one is.

**The message half is the part worth stating separately.** The refusal that had to go was not
wrong, it was addressed to the wrong reader: *"`T` is a type parameter with no bound, and a
parameter's members come from its bound. Declare one: `<T: { tag: … }>`"* explains a concept
and prescribes an edit, to an author whose program was legal. What survives is the refusal an
ARGUMENT earns — `argument 1: expected {tag: _}, got {r: f64}` — which states expected and got
at the call and nothing else. The standing rule it makes concrete: **a diagnostic reports the
disagreement it found; it does not teach the feature.**

**Implementation note, because one part is not obvious.** The demand rides the deferred
`memCstr` table rather than the hole-shape table. `holeShape*` is keyed by hole NAME, unique
per parameter for an inference hole (`?g.0`) and NOT unique for a declared one — two functions
may both spell theirs `T`, and a shared key would let one generic's demand refuse the other's
calls. `docs/constraints-design.md` §7.7 is the record.

**And the ruling applies to what an open hole may be SOLVED to, not only to what it may be
asked for — D1520.** The un-annotated-parameter solve took the first concrete destination a
hole flowed into, and a multi-arm UNION destination is not one: `assignable` admits a hole
against `i32 | Err` because ANY arm would do, so adopting the whole union states something the
position never said. `function tryParse(x): i32 | Err { if x > 5 { … }; x * 2 }` then refused
its own `x > 5` — a diagnostic upstream of the return that caused the pin, which is what made
it unreadable. A union destination defers to the call, exactly as a member read does. A
LITERAL union (`"a" | "b"`, `0 | 1`) is the exception and stays solvable: one rep, one base,
one answer.
## Evaluation order is SOURCE order, for every expression list in the language (2026-09-03) — D1510, BUILT

**Argument lists, list literals, map stores, struct-literal initialisers, union-arm initialisers
and binary / n-ary operands all evaluate left to right in the order they are WRITTEN, whatever
order the emitted code stores or constructs them in.** A lowering that must deliver values in
some other order — a layout, a fused copy, a rewritten call — evaluates them into scratch
locals first and then delivers; it does not reorder the evaluation.

**The rule is stated at the level of expression lists on purpose.** It was reached from ONE
construct: [D1510](docs/internals/inventory/D1510.md), where a struct literal ran its
initialisers in LAYOUT order — fields sorted by name (D622) — because `struct.new` takes its
operands that way and the emitter evaluated each one at the moment it pushed it. Writing the
ruling as "struct literal initialisers evaluate in source order" would answer that construct
and leave the next one open, and there is no shortage of next ones: every lowering in this
compiler that fuses, sorts, or re-associates an operand list is a candidate. A rule stated at
the one construct that broke is how the next construct breaks.

**Why this and not "the order is unspecified".** C and C++ left argument order unspecified and
spent thirty years on the consequences; the languages VL reads like — JavaScript, Python, Rust,
Go, Swift — all guarantee left to right, and a VL author writing `{ a: c.readU8(), b:
c.readU8() }` is entitled to the reading their eye gives it. The cost of the guarantee is
bounded and measured: an out-of-order literal whose initialisers are all effect-free keeps the
push-in-place lowering byte for byte, so only the literals that can actually observe the
difference pay for it. Across `compiler/*.vl` and `std/*.vl` that is **14 of 82** out-of-order
literals, and 272 bytes of seed.

**A TRAP is not an effect for this purpose.** Two effect-free operands that both trap die at one
of the two either way; nothing observable is lost, and buying an ordering guarantee for trap
messages would put every literal on the scratch path. What the rule protects is a WRITE and a
CALL — the two things another initialiser can see.

**The soundness direction of the gate is fail-CLOSED.** `exprEffectFree` (`emit_base.vl`) is a
whitelist over literals, identifier reads, places and arithmetic; every kind it does not name —
a call, a lambda, a `MatchExpr`, every statement kind — answers "possibly effectful" and puts
its literal on the scratch path. A kind nobody has classified is never silently reordered.

## A user module's Cranelift compile is cached, behind a digest the host checks (2026-09-22) — lane L5

Every `vl run` Cranelift-compiled the module it ran, every time: 0.33–0.5 s on plumb's
~100 KB modules, the whole fixed cost of the many short tool invocations plumb makes
(`docs/internals/perf-decoder-gap-2026-09.md` §6, L5). The seed's own compile has been cached
since the start; the modules it emits now are too, in `modules/` under the same user cache
directory, keyed `<sha256(wasm)>-<engine tag>.cwasm`. The tag is the one the seed's cache
uses — wasmtime's `precompile_compatibility_hash`, which covers the wasmtime version, the target
and every compile-relevant `Config` setting. Because the GC heap size is part of it, `vl run`
(64 MiB) and `vl test` (8 MiB) get separate entries; no other setting needed its own handling.

Measured on this box (load 15–20), median of 7, cold is `VL_NO_CACHE=1`:

| run | cold wall / CPU ms | warm wall / CPU ms |
| --- | --- | --- |
| plumb `decode-bench` prebuilt `db.wasm`, `0` passes | 425 / 724 | **24 / 24** |
| the same, `1` pass | 1,340 / 1,617 | 940 / 940 |
| `vl run tools/decode-bench.vl … 0` (compile from source) | 506 / 799 | 128 / 127 |
| `vl run hello.wasm` | 6.8 / 19.8 | 1.1 / 0.9 |
| `vl run hello.vl` | 12.0 / 25.5 | 5.5 / 5.2 |
| distilled corpus (`regress.py`, JOBS=6, load 60–160) | 50.7 s wall, 248 CPU-s | 23.7 s wall, 133 CPU-s |

A miss costs nothing measurable over no cache at all for the two programs timed that way
(hello 6.8 → 7.1 ms, `db.wasm` 449 → 427 ms, both inside the noise): serializing, hashing and
writing are small beside Cranelift. For the corpus the question is a whole run from an EMPTY
cache against one with the cache off, interleaved twice: **227 and 235 CPU-s empty against 262
and 269 off** (wall 33.3 / 42.1 s against 46.6 / 72.5 s, load 27–98). An empty-cache run is
cheaper, not dearer, because the corpus repeats modules — its cold run writes 3,648 entries
(104 MB) for more cells than that, and the repeats hit inside the run. An entry is about 13×
its wasm (1.33 MB for `db.wasm`, 20 KB for hello).

**Why `deserialize` is sound here.** wasmtime documents `Module::deserialize` as unsafe: its
input is "only lightly validated", arbitrary bytes "can trivially be used to execute arbitrary
code", and calling it is safe only on "the exact output of [`Module::serialize`] (unmodified)".
Its version and configuration check makes a *foreign-version* file fail safely; it does not
detect a *damaged* one. The seed's cache relies on the file's path alone, which is fine for a
handful of files beside the seed; a directory holding thousands of entries, written by
concurrent, interrupted and differently-versioned `vl` processes, earns more. So each entry is
an envelope — magic, SHA-256 of the wasm, the engine tag, SHA-256 of the artifact, the
artifact's length, then the artifact — and the host reads the whole file into memory and checks
every field before calling `deserialize` on the bytes it just hashed. What reaches wasmtime is
therefore byte-for-byte what `Module::serialize` produced for *this* wasm under *this* engine
configuration. That rules out truncation, bit rot, a torn write and a file renamed from another
key. `deserialize` (bytes) is used rather than `deserialize_file` (mmap) on purpose: the checked
bytes and the loaded bytes are the same buffer, so nothing can change them between the check and
the load. A collision needs SHA-256 to break.

**The digest is not a MAC, so the argument has a precondition: nobody but the user can write
the directory.** A writer who can put a file there can recompute the digests and forge an entry,
and a forged entry reaching `deserialize` is code execution. For the user themself that is no
new power (they could replace the `vl` binary). For anyone else it would be. So the host trusts
a cache directory only when it is owned by the process's effective uid and has no group or
world write bit (`private_cache_dir`), checked at BOTH levels the module cache uses — the cache
root, whose owner could swap `modules/` out, and `modules/` itself — and creates what it
creates with mode 0700. A directory that fails is not used at all: the module compiles as if
uncached (`VL_CACHE_TRACE` says `rejected (unsafe dir)`), and the embedded seed's cache, which
lives in the same root and is loaded by `deserialize_file` on its path alone, is skipped with a
stderr note naming the directory and the fix. This matters because the root is configurable: a
`$VL_CACHE_DIR` or `$XDG_CACHE_HOME` under `/tmp` that another local user created first would
otherwise be accepted by `create_dir_all` without a word. The check does not reach ancestors
above the root (a root inside another user's writable directory can still be renamed away
between check and use); `~/.cache` and a sticky `/tmp` are not such ancestors. A dir that an
older `vl` created under `umask 002` is group-writable and is refused until `chmod go-w`. On
Windows no check is made: the default `%LOCALAPPDATA%` is per-user, and a `%VL_CACHE_DIR%`
pointed somewhere shared is the user's own choice. The on-disk seed's sidecar beside
`build/vl-compiler.wasm` is not covered and need not be: whoever can write beside the seed can
rewrite the seed, which is the compiler.

**Bounded, least-recently-used, soft.** After a miss writes an entry, the host prunes
`modules/` back to `$VL_CACHE_MAX_MB` (default 512) by deleting the entries with the oldest
mtimes, never the one it just wrote, and removes temp files older than an hour. A hit refreshes
its entry's mtime, at most once a minute. The pass stats every entry, so it runs at most once a
minute (a `.last-prune` stamp): a corpus run misses thousands of times a minute, and a per-miss
scan would put a directory walk on every one of them. The bound is therefore soft — a burst can
overshoot it until the next pass — which is the right trade for a cache. Writes are temp file +
`rename`, so concurrent runs see a whole old file or a whole new one; sixteen concurrent cold
runs of one module all ran correctly and left one entry.

**Opt-out is an environment variable, not a flag**, because every `vl` flag is parsed in the
guest (`compiler/cli.vl`) and the host's engine setup happens before any guest runs; `$VL_GC`
is the same shape. `VL_NO_CACHE=1` covers only user modules: turning the seed's cache off
would make every invocation recompile the compiler, which nobody switching off a module cache
is asking for. `VL_CACHE_TRACE=1` exists so a test can prove a hit without timing anything
(`tests/vl_module_cache_test.ts`).

**Not wasmtime's built-in cache** (`Config::cache`, compiled in by default). It keys on
SHA-256 and compresses, but a hit is checked only for decompressing (zstd) before it reaches
`deserialize`, it prunes on a background worker whose timing is not ours, and it would be a
second cache directory, with its own config file, beside the one `vl` already documents.

## The host's dependencies build at opt-level 3; the host crate stays at 1 (2026-09-22)

`scripts/vl-host` shipped with `[profile.release] opt-level = 1` from its first commit (#275),
with no recorded reason, and that setting reached every dependency — wasmtime, Cranelift and
the GC collector. Those are not the thin OS shim the crate is: they run every guest and compile
every module, so the collector's copy loop and Cranelift itself ran at O1. The decoder-gap
investigation (#3022, lane L2) measured it; this change is
`[profile.release.package."*"] opt-level = 3`, deps only.

Measured on this box, one A/B pair interleaved per iteration (so contention lands on both arms),
median CPU seconds (user+sys), readings taken at load ≤ 15 unless marked:

| workload | O1 deps | O3 deps | Δ |
| --- | --- | --- | --- |
| plumb `decode-bench` `1` (decode, default GC heap) | 3.96 | 2.87 | −27.5% |
| plumb `decode-bench` `0` (per-run fixed cost: Cranelift of the guest) | 0.78 | 0.64 | −18.0% |
| seed Cranelift compile, no `.cwasm` sidecar (first run per content key) | 17.8 | 14.0 | −21.5% (load ~80) |
| self-compile `vl build compiler/entry.vl`, warm sidecar | 5.45 | 5.27 | −3.4% (a second reading −8.4% at load ~80) |
| `vl run hello.vl`, warm sidecar | 0.029 | 0.025 | −16% (11 samples; wall 14 → 12 ms) |
| release binary size | 25,878,456 B | 22,285,344 B | −13.9% |

The self-compile barely moves, and that is expected rather than disappointing: a warm run executes
the seed's CRANELIFT OUTPUT, which the host's opt level does not touch — only the collector and
libcalls get faster. What moves is everything Rust: the GC (decode) and Cranelift (every
uncached compile, including each user program `vl run` builds).

**The host crate stays at 1 on purpose.** It is the only unit a dev loop or CI rebuilds without
a manifest change — `ci-embed-seed` recompiles it on every run because `build.rs` tracks the
seed — so its compile time is paid often, and nothing hot lives in it.

**The price is build CPU, and it was smaller than predicted.** #3022 recorded +35% for a cold
build (1m03 → 1m25, one reading on a loaded box). Four cold readings here did not reproduce a
wall-clock cost: at `-j8`, 106.7 s / 120.0 s at O1 against 108.9 s / 107.0 s at O3 (user CPU
604 / 597 → 669 / 654, +10%); at `-j4`, closer to a CI runner, 184.7 s against 133.7 s with
user CPU 501 against 495 — the O1 run met a load spike, so read that pair as "no measurable
difference", not as a speed-up. A cold build is dominated by a few large crates on the critical
path either way. CI pays it only on a cache miss: every `vl-bin-*` and `cargo-*` key already
hashes `Cargo.toml`, so this change is one clean miss, then warm. The distributed binary
(`scripts/build-binary.sh`, `release.yml`) builds the same `--release` profile and gets the
change too.

## Small modules compile on one rayon thread (2026-10-23)

wasmtime validates and compiles a module's function bodies with `into_par_iter` on rayon's
global pool, one pool thread per CPU. A module of a few functions gives that pool almost no
work, and the woken threads spin before they sleep. A distilled-corpus cell is about 5 KB, so
every grading worker paid that spin on every cell: on a quiet box, sys time was 12.5 of the
`distilled corpus` row's 45 CPU-s. #4563 measured this first, by running the grader's workers
under `RAYON_NUM_THREADS=1`.

The host now does it for every caller. `by_module_size` (`scripts/vl-host/src/main.rs`) runs
each `Module::new` and `Module::validate` of a module up to `SERIAL_COMPILE_MAX_BYTES` (64 KiB)
inside a one-thread pool owned by the calling thread. `ThreadPool::install` makes that pool the
current one, so wasmtime's `into_par_iter` stays on that one thread. Larger modules keep the
global pool. These include the compiler seed (5.7 MB), its self-compile output, and consumer
programs. An explicit `$RAYON_NUM_THREADS` turns the split off: that setting then sizes the
global pool for every module.

**Why not `Config::parallel_compilation(false)`.** It is a setting of the ENGINE, and one engine
serves modules of every size. The seed engine validates a 5 KB cell and also compiles the 5.7 MB
compiler on a sidecar miss. `vl run --batch`'s run engine compiles whatever the batch holds. So a
per-module choice needs a per-call pool, not a per-engine flag.

**The threshold is where the parallel wall gain outgrows the spin.** Measured on uncached
`vl run <module>.wasm` (`VL_NO_CACHE=1`), 20 runs per arm, 3 interleaved rounds, at load about
20. Each cell is per-run wall / CPU seconds:

| module bytes | global pool | one thread |
| --- | --- | --- |
| 4,902 (corpus cell) | 0.018 / 0.028 | 0.023 / 0.018 |
| 10,583 | 0.017 / 0.060 | 0.040 / 0.041 |
| 26,941 | 0.030 / 0.103 | 0.113 / 0.076 |
| 35,670 | 0.038 / 0.139 | 0.096 / 0.102 |
| 120,739 | 0.175 / 0.477 | 0.403 / 0.419 |
| 278,952 (single run) | 0.32 / 1.02 | 0.76 / 0.83 |
| 603,654 (diderven `game.vl`, single run) | 1.38 / 2.80 | 2.39 / 2.53 |

One thread always costs less CPU, but above a few tens of KB it costs several times the wall.
That matters to a person waiting on `vl run` with a cold cache. 64 KiB covers the corpus cells
and nearly every `tests/cases` program. The wall cost at that boundary is under 0.1 s, and only
when the module cache misses.

**What it bought** (interleaved A/B against the same tree's host, identical output in every pair):

| workload | before CPU-s | after CPU-s | wall before → after |
| --- | --- | --- | --- |
| `distilled corpus` row, warm cache, load 3–4 (medians of 3) | 45.1 | 33.3 | 9.5 → 11.3 (bimodal 8.5/11.4 in both arms) |
| the same, cold cell cache, load 3–4 | 138.0 | 88.9 | 15.9 → 28.5 |
| `filed witnesses` row, `WITNESS_CACHE=0`, load 5–10 (medians of 3) | 90.4 | 81.6 | 43.2 → 41.5 |
| `vl test src` in ~/diderven, warm and cold | no change | no change | its test modules are over the threshold |
| ci-native (`selfhost_native_*` + `vl_*`), 2 rounds each | 790–857 | 703–857 | noise; nothing measurable |
| L2 self-compile `vl build compiler/entry.vl` (medians of 3) | 18.1 | 18.8 | 19.95 → 19.84, byte-identical seed |

On the distilled row the host change matches `RAYON_NUM_THREADS=1` (33.4 CPU-s in the same
rounds), so #4563's environment setting adds nothing on top of it. A cold cell cache on an idle
box loses wall, because four workers each compiling serially leave cores idle that the global pool
used to fill. In the gate, rows compete for CPU, so the gate does not see that wall loss.

## The seed's identity is memoised by its stat (2026-10-23)

Every `vl` process names the seed's `.cwasm` sidecar by the seed's content key
(`<seed>.<key>.<engine tag>.cwasm`). Until this change it got that key by reading the whole
5.7 MB seed and hashing it, on every start, before deserializing a sidecar that does not need
the bytes at all. On a tiny `vl check`, that read and hash was about 4.8 of 19 ms of CPU
(`VL_PROFILE`-style CPU marks, 30 runs, load about 21). The read alone was 3.5 ms in `strace`,
copying the file into a fresh anonymous mapping.

`seed_identity` (`scripts/vl-host/src/main.rs`) now reads `<seed>.key` first. It is one line:
the seed's device, inode, size, mtime and ctime (with nanoseconds), then the content key and
the seed's SHA-256. When every stat field matches the file as it is now, the process takes the
key and the SHA-256 from the memo and never opens the seed. The SHA-256 is `compiler_hash`'s
answer, so the compile cache keys off the same identity the sidecar was chosen by. Any
mismatch, a missing or malformed memo, or a non-Unix host takes the old read-and-hash path,
which then rewrites the memo.

**Why stat, and why ctime.** A write to the file moves its ctime, and no user call can set
ctime back, so restoring the mtime (`touch -d`) does not hide an edit. A rename-over or a copy
gives a new inode. A memo copied along with its seed (`cp -p`) records the old inode. So a memo
can go stale only by no longer matching. The one gap is a write landing in the same timestamp
tick as the stat that made the memo, the problem git calls "racy clean". It is closed the way
git closes it: a memo is written only when the read began at least two seconds after the
seed's last ctime, and the stat after the read equals the one before it. A seed that was just
rebuilt therefore pays the read for two seconds, then stops paying it.

**Why the bytes are still checked when they are read.** The memo is believed when the stat
matches. If the sidecar is then missing or will not deserialize, the host reads the seed to
compile it, and checks that the bytes' key is the one the memo named. If it is not, the file
changed between the stat and the read, and `compiler_hash` may already have answered for the
old bytes. So the run stops loudly ("changed while this run was loading it") and deletes the
memo, and the next run recovers. Without the check, a forged or torn memo would compile the
new bytes into a sidecar named for other bytes.

**Why not drop the content key for a stat key.** The sidecars stay content-keyed, so a
byte-identical seed copied between worktrees or restored by CI still hits its sidecars (see
the sidecar comment in `load_compiler_module`). The memo only skips the hashing; it does not
change what the cache is keyed by.

**What it bought.** Interleaved, against the same tree's host built with the same profile,
task-clock:

| workload | before | after |
| --- | --- | --- |
| tiny `vl check`, 200 runs per arm in 10 rounds, load 8–16 | 16.12 ms | 11.83 ms |
| tiny `vl run`, the same | 15.77 ms | 12.70 ms |
| `filed witnesses` row, `WITNESS_CACHE=0`, 1,012 `vl` processes, 3 pairs, load 4–14 | 91.0 CPU-s (median) | 84.9 |
| `ci-native` row, 4,021 `vl` processes, 5 pairs, load 8–28 | 745.9 CPU-s (median) | 729.7 |

On both rows the gain is about the process count times the 3–4 ms saved per process, and on
ci-native it is within the row's run-to-run spread. Per-process fixed cost is a small share of
these rows: 4,021 × about 16 ms is under a tenth of ci-native's CPU. What is left of a tiny
process is mostly wasmtime deserializing the sidecar (about 8.7 ms, most of it hashing the
module's types into the engine's type registry), which the host does not control.

## An unchanged `vl run` is served by the compile cache; the user module keeps Cranelift's default tier (2026-10-23)

**The compile tier: measured, nothing adopted.** A user module is compiled by Cranelift at its
default optimisation level. Three cheaper tiers were measured over generated programs of 1k,
4k, 16k and 64k lines, the compute-heavy `bench/` programs and four real programs. Each run
used a fresh `VL_CACHE_DIR`, so the module compiled every time. Load was 5–18.

| program | wasm | default: compile / wall | `OptLevel::None` | Pulley |
| --- | --- | --- | --- | --- |
| generated, 1k lines | 30 KB | 0.057–0.071 / 0.108–0.127 s | 0.046–0.051 / 0.102–0.117 | 0.067–0.074 / 0.117–0.133 |
| generated, 4k | 123 KB | 0.033–0.035 / 0.22–0.26 | 0.027–0.031 / 0.22–0.25 | 0.039–0.042 / 0.26–0.28 |
| generated, 16k | 500 KB | 0.105–0.242 / 0.81–1.09 | 0.069–0.086 / 0.79–1.11 | 0.167–0.179 / 0.87–0.92 |
| generated, 64k | 2.06 MB | 0.41–0.54 / 2.86–3.53 | 0.25–0.32 / 2.75–3.24 | 1.59–1.85 / 4.1–7.2 |
| `bench/algorithms/nbody` (wall) | | 2.81, 5.59 | 7.80, 6.69 | |
| `bench/algorithms/spectralnorm` | | 2.49, 2.40 | 3.28, 5.64 | |
| `bench/collections/map-string` | | 0.99, 1.01 | 1.20, 1.20 | |
| `bench/recursion/fib` | | 0.86–0.88 | 0.87 | 12.73 |
| `scripts/goal-scoreboard.vl` | | 0.64–0.65 | 0.80–0.81 | |
| `scripts/inventory/ls.vl -- --status open` | | 0.54–0.56 | 0.65–0.66 | |
| diderven `src/tools/synergysim.vl`, 213 KB source | | 0.78 | 0.76–0.78 | |

Every tier printed the same output. Winch cannot compile these modules at all: wasmtime 49
refuses it with `the wasm_function_references feature is not supported on this compiler
configuration`, and every VL module is WasmGC. Pulley needs `wasm_threads` and `shared_memory`
turned off, compiles more slowly than Cranelift, and runs `fib` about 15x slower.
`OptLevel::None` saves 0.1–0.25 s only on the largest generated modules. On real programs it
saves nothing, it costs real scripts 15–25%, and it runs `nbody` and `spectralnorm` up to 2.5x
slower. The compile it would make cheaper is already cached by the module cache (§"A user
module's Cranelift compile is cached"), so for a re-run it buys nothing. `vl build` and the
seed's engine were not part of the measurement.

**What an unchanged re-run paid was the check and the emit.** The module cache skips the
Cranelift compile, but the seed still loaded, read every module and checked and emitted the
whole program on every `vl run foo.vl`. So `vl run` of a source file is now a compile-cache
action, kind `run` (`run_cache_action`, `compile_and_run`, `scripts/vl-host/src/main.rs`).
Like every other kind it is opt-in under `VL_COMPILE_CACHE=1`, because turning the cache on by
default is the owner's decision and is being trialled separately. `VL_NO_COMPILE_CACHE`, the
bypass variables, `VL_COMPILE_CACHE_VERIFY` and the 4 GB prune all apply unchanged.

**What the key covers.** The manifest key holds the kind, the host's build id and the keyed
environment, as for every kind. The parts are:

* the seed's SHA-256 (`compiler_hash`, from #4584's stat memo);
* the entry path, the name-section mode and the link options;
* the VL root and the cwd;
* the entry's bytes.

The transcript holds every module the compiler asked for, `std:` included, with the hash of
each reply. The stored result is the emitted wasm. The run engine is not part of the key,
because the module cache keys the compile of those bytes by its own engine tag. Colour is not
part of the key either: only a compile that succeeded is stored, and a successful `vl run`
compile prints nothing, so there is no output to replay. A failed compile, and a module the
engine refuses, store nothing and print their diagnostics on every run.

**A miss compiles the module once.** Before storing, `serve` asks whether the emitted bytes are
a valid module. For `run` that check is the run's own `user_module` compile, and the module it
produces is kept for the run, so a miss compiles the module exactly once (a second compile
would show as a second `module cache` trace line). On a hit the module comes from the module
cache, so the run does no check, no emit and no Cranelift compile.

**A damaged result is rejected loudly and recompiled.** A result whose envelope does not verify
was already never served. It now traces `rejected (corrupt result)` before the miss, for every
kind. The cold compile's store then overwrites the entry.

**What it bought.** Wall time of an unchanged re-run with the module cache warm, three runs
each, load 14–17:

| program | cache off | `run` hit |
| --- | --- | --- |
| generated, 1k lines | 0.053–0.063 s | 0.004–0.005 s |
| generated, 16k | 0.762–0.771 | 0.008–0.009 |
| generated, 64k | 2.955–3.005 | 0.024–0.028 |
| diderven `src/tools/lint.vl`, no arguments | 0.256–0.268 | 0.133–0.146 |
| diderven `src/tools/synergysim.vl` | 0.461–0.476 | 0.045–0.052 |
| `scripts/goal-scoreboard.vl` | 0.713–0.746 | 0.553–0.556 (one outlier at 3.28) |
| `scripts/inventory/ls.vl -- --status open` | 0.673–0.703 | 0.466–0.478 |

A miss costs what an uncached run costs. Whatever is left on a hit is the program's own work.
`tests/vl_run_cache_test.ts` holds the contract. Three planted defects red it: dropping the
entry's bytes from the key, dropping the cwd, and compiling the module twice on a miss.

## std ships inside the binary; a pin is one file; development overrides are explicit and announced (owner question 2026-09-03) — D1573/D1574, BUILT

The owner asked whether `vl` should distribute with std baked in. It should, and the reason is
that both halves of the question had already failed in the field on the same day, silently, at
the first external consumer:

* **D1573 (glean VL-022)** — `~/vl/dist/vl` embeds a seed built from master, and the host
  resolved `std:` by walking the EXE's ancestors, so it read `~/vl/std` from a checkout **37+
  commits behind**. std is version-locked to the compiler; nothing compared them and nothing
  warned. (VL-007 is the same defect from the other side: a `dist/vl` copied anywhere else
  resolved no std at all.)
* **D1574 (glean VL-006)** — `dist/vl seed | wc -c` read **1,832,652** inside `~/vl` (a
  CWD-relative `./build/vl-compiler.wasm`) and **2,046,575** from `~/glean` (the embedded
  seed). One binary, two compilers, chosen by `cd`.

**The ruling.** std is generated into the binary; a distribution build pairs only with the
copies it carries; the on-disk copies are DEVELOPMENT overrides, which are explicit and
announced; and the release binary never consults the current directory for a seed. Resolution
is `$VL_STD` → a development tree's `std/` → embedded, and `--compiler` → `$VL_COMPILER_WASM`
→ a development tree's `build/vl-compiler.wasm` → embedded, with a **DISTRIBUTION build
(`--features embed-seed`) taking neither development rung**. The full table is
`docs/internals/cli-design.md` §"Where a `vl` binary finds std and its seed".

**Why the `embed-seed` feature is also the distribution marker, rather than a second flag.**
The feature bakes the ~2 MB seed in, and a binary carrying its own compiler IS the shipped
artifact rather than a checkout's build output — so one condition decides both "carry your
own" and "do not read the filesystem", and there is no `embed-std`-without-`embed-seed`
configuration to reason about. std itself is embedded UNCONDITIONALLY (109 KB against a
~27 MB binary): the development binary then has the same `vl std` surface, the same last
resort, and the round-trip test runs in every gate rather than only in `ci-embed-seed`.

**Why a checked-in generated Rust source, not a build script.** `build.rs` reading `../../std`
would be fresh by construction — and would make every std edit need a cargo rebuild before the
gates could grade it, which is a toolchain tax on the people who edit std most. So
`scripts/gen-std.ts` writes `scripts/vl-host/src/std_embedded.rs` in the same invocation, from
the same walk, that writes the editor's `std/embedded.ts`: ONE generator, so the CLI and the
editor cannot disagree about std, and `tests/std_embedded_test.ts` fails on either being stale
with no binary and no seed in the loop. A development build reads the tree anyway, so a stale
BINARY is harmless there; `ci-embed-seed` builds fresh and diffs `vl std --dump` against
`std/`, which is where the end-to-end byte-identity is actually gated.

**Why the announcement is distribution-only.** On a released `vl` an on-disk std is the
exception and the silence was the defect, so `$VL_STD` and `$VL_COMPILER_WASM` each print one
stderr line. A development build IS the exception — `$VL_STD` is how `scripts/gate.sh` pins
the tree under test on every invocation — so it announces nothing and answers the question in
`vl --version` instead, which now names the seed, the std, the digest of each, the rung each
came from, and the commit the binary was built from.

**What a consumer does now.** Copy one file. `vl std --dump <dir>` writes the sources out if
they are wanted for reading or editing, `vl std --hash`/`--list` say what is in there, and
`$VL_STD` is for hacking on std. A `std/` left beside an old two-file pin is ignored, and is
told once that it is being ignored — going silently inert is the same failure mode reversed.
## A VALUE may take a builtin type name; the TYPE keeps it (D1571, 2026-09-03)

**Ruling, read off the tree rather than invented.** VL keeps the value and type namespaces
apart. `type Circle` beside `function Circle` is legal in one file, `type Circle` beside
`const Circle` is legal, and a module exporting BOTH is legal — the importer spells `Circle`
as a type and calls `Circle(3)` on the next line. `export function u8(x: i32): i32` is
therefore legal too, and `u8[]` in the importer is the storage type, not a mistake.

**What was wrong was the merge, not the export.** `modBuildRename` mints one rename row per
top-level declaration and per import, and the type-position rewrite reads that one map. For a
user name it cannot go wrong — a type and a value of one name mint the same `Circle$mN`
target, so the two readings agree by construction. A BUILTIN name has no declaration and so no
row of its own, which left the VALUE row as the only answer: `import { u8 }` rewrote every
`u8[]` in the importer to `u8$m1[]` and the checker said `unknown type 'u8' within 'u8[]'`
about a name that had never left the primitive. glean lost a five-program bisect to it
(VL-015) and worked around it by renaming the export.

**The rule, narrowly.** A BUILTIN type name is renamed in TYPE position only by a row a `type`
declaration minted (`modTyRenamedSeg`, `modBuiltinTyTargets`); every other segment keeps the
last-row rule byte for byte. Registering on the merged TARGET is what lets an import row carry
no kind of its own — it renames onto the dep's own `u8$mN`, which the dep's row registered
when its map was built, dependency-first.

**Why not REFUSE the export instead.** That was the other option on the desk, and it is the
right shape for a language whose namespaces are ONE — it is not this one. Refusing would also
have cost a program that runs today: an exported `type u8` still shadows the storage type
across the merge, and a rule spelled "a builtin name is never renamed" deletes it. The `type`
side already HAS its reservation rule ("a `type` declaration may not take the built-in type
name `f64`"), which is what makes the value side's freedom coherent rather than an oversight:
the name means the primitive in every annotation, and a value binding cannot change that.

**Still open, and deliberately not closed here.** The same rename lets an exported
`type f64 = { x: i32 }` DODGE that reservation rule — it refuses in its own file and runs
across an import. It runs and prints correctly today, so closing it is a `runs → not-runs` and
an owner ruling rather than a defect fix (recorded in `docs/internals/inventory/D1571.md`).

**RULED, 2026-09-04 ("agreed"): the TYPE side loses it, in every module (D1585).** A user type
named after a built-in type is refused at its DECLARATION — exported or not, entry module or
dependency — so the importer's use never arises. Nothing above changes: the VALUE side keeps
its freedom, and the `type` side's reservation rule is what makes that coherent; what changes
is that the reservation is now enforced where the merge cannot get in front of it, in
`modCompile`'s pre-rename window, sharing `tErrBuiltinTyDecl` with the single-file screen so
the two faces cannot drift. The price is paid knowingly and is bounded by the shape: an
exported `type u8` and an exported `type f64` stop running, the distilled corpus moves zero
cells, and `u8` joins the reserved set in the single-file face too — the checker's predicate
and the merge's had been two copies that disagreed about exactly that name. The paragraph
above ("Why not REFUSE the export instead") argued from the cost, and the owner accepted the
cost: a user type that shadows `i32` / `f64` / `u8` has no upside and confuses at a distance.

## A CONSTANT range that cannot run is refused; a computed one still runs zero times (D1588, 2026-09-04)

**The report.** glean's GF(2) Gaussian elimination was written high-bit-down —
`for bit in 31 to 0 { … }` — and the loop never ran. The solver answered "no preimage" for
every input, including one it had built by applying the very map it was inverting; a
self-check is the only reason anybody found out. `vl run` printed nothing, `vl check` exited
0, and the wrong answer was confident (`~/glean/docs/vl-issues.md` §VL-038).

**The rule.** When `from`, `to` and the step are ALL compile-time constants and the direction
contradicts the step, the range is refused at the `to` token: `from > to` with a positive or
defaulted step, `from < to` with a negative one, or a step of 0. Equal bounds run once in
either direction and are not touched. The descending spelling that already worked
(`3 to 0 step -1`) is what the message names, so the fix is in the sentence.

**Why an ERROR and not a warning.** The TS core warned here (`range is empty and never
iterates`, retired with that compiler and never ported), and a warning is exactly what this
reporter would not have seen: `vl run` prints none, and `vl check` exits 0 on one. A rule that
only fires in a command the author was not running is a rule that does not fire.

**Why the runtime is UNTOUCHED, and this is the load-bearing half.** A non-constant
wrong-order range still runs zero times, silently. `for i in lo to hi` with `hi < lo` is how
"iterate a possibly-empty span" is spelled in every language with an inclusive range, and both
alternatives are worse: a trap breaks the idiom at runtime, and a compile-time refusal cannot
even be stated (the bounds are not known). Only what is knowable is refused.

**Why LITERALS and not a folder.** The checker keeps no constant-VALUE scope — `constScopes`
records which names are `const`, not what they hold — so `const hi = 0` is not folded and its
range still runs zero times silently. Building a folder for one rule would give the checker a
notion of "constant" wider than the emitter's (whose own range-step fold is a `NumLit` or a
unary minus over one) with nothing else reading it. The fold peels parens and both signs,
which is a superset only in spellings the emitter already refuses LOUDLY, so no program moves
from a refusal to silence. Widening this to a real folder is a later, separate decision.

**One category for both halves.** `step 0` and a contradicting direction ride the same
`range-never-runs` code, because they are one rule — a constant range descriptor that cannot
complete as written — and an editor wants one lightbulb, not two matches. The payload carries
`from`/`to`/`step`, `from`/`to` absent when a bound is not constant (only the `step 0` arm
raises without them). The name is imprecise for the zero-step case, which never *advances*
rather than never *running*; that was accepted over splitting one rule across two codes. The
`step 0` diagnostic is anchored at the STEP and the direction one at the `to` keyword — each
caret sits on what the sentence tells the reader to change.

## `until` is the exclusive range twin; `to` stays inclusive (owner ruling, 2026-09-07 — veldt ask)

**The decision.** `for v in <from> until <to> [step <s>]` is the half-open range: it exits on
`v < to`, so `for i in 0 until 4` binds `0,1,2,3` and `for i in 0 until a.length` walks every
index of `a` with no `- 1` and no out-of-range read. `to` is unchanged and still inclusive.
`until` is a soft keyword — contextual like `to`/`step`, so `const until = 5` still binds an
ordinary name. Ratifies `docs/internals/range-semantics-design.md` (option A with `until`).

**Why not flip `to`.** `to` reads INCLUSIVE in English — Pascal/BASIC/Ruby's `1 to 10` includes
10 — so making it exclusive would be syntax lying about its own word. But the dominant use of a
numeric range is index iteration, which wants the half-open `[0, n)` (length `n`, clean empty
range; Dijkstra EWD831). Every inclusive-keyword language that later took iteration seriously
(Kotlin `until`/`..<`, Swift `..<`, Nim, Ruby) ADDED an exclusive form rather than flipping the
keyword; VL copies Kotlin's exact spelling. The root-cause reflex is still element iteration
(`for x in a`) or value+index — a numeric range over `.length` is the last resort, and `until`
is for genuine computed half-open spans (veldt's `0 to N - 1` voxel loops become `0 until N`).

**The constant-range rule chosen.** The empty half-open range is LEGAL: `for i in 0 until 0`
compiles and runs zero times — the natural empty-collection case, so it is never refused. The
D1588 direction rule applies otherwise UNCHANGED: a constant `until` whose step contradicts its
direction (a positive step with `from > to`, e.g. `5 until 2`) is refused, spelled with the
keyword the author wrote. The predicate is literally identical to `to`'s — inclusive `to`
already accepts `from == to` (it runs once) and exclusive `until` accepts it (it runs zero
times), so only the message wording changed, not the boundary.

**The residual footgun gets a lint.** A `warning`-tier `range-inclusive-length` flags
`for i in <lo> to <expr>.length` / `.count` — an inclusive `to` bounded by a length member,
which reads one past the last index — and suggests `until`. It fires only on a DIRECT member
bound: `to xs.length - 1` (the hand correction) and any `until` range are left alone.

## `match` over an integer scrutinee (2026-09-03) — D1572, BUILT

**A `match` whose scrutinee is `i32` or `i64` dispatches on integer LITERALS, and its `_` arm
is MANDATORY.** Asked for by the language's first external consumer as VL-020: its decoders
switch on integer tags, and before this a 105-way command-id dispatch had to be an if-chain or
a table filled by 105 assignments at module init. This is a ruling the owner can overturn.

**The surface, in full.**

```vl
match tag {
  0x10 => 14          // an integer literal of the scrutinee's type
  0x12 | 0x13 => 30   // `match`'s existing or-group, not new pattern syntax
  -1 => 99            // negative literals are patterns
  _ => 0              // REQUIRED
}
```

* **Scrutinee**: `i32` or `i64` — and an UN-ANNOTATED one, which is neither. An un-annotated
  parameter's type is a hole, so nothing can be decided from the scrutinee at all; there the
  ARMS choose the vocabulary (all-integer-literal arms, at least one), and each arm DEFERS the
  same `==` constraint the hand-written `if id == 0x10` twin defers, for the call that pins the
  parameter to adjudicate. `match` neither invents an annotation the author did not write nor
  loses the refusal the twin already gives: `len("a")` reports
  `argument 1: operator '==' is not defined for string and i32` either way. This half is not a
  nicety — the consumer's own VL-020 probe annotates nothing. Nothing else joins them. `u8`
  cannot, because it is a STORAGE
  type that no local, parameter, return, field or map value may hold — there is no `u8` value
  to be the scrutinee of. `f64`/`f32` are refused deliberately: dispatching on `==` over a
  float is a trap rather than a feature, and no language worth copying encourages it. `string`
  is a real future ask and is NOT decided here. A numeric literal UNION (`type N = 0 | 1 | 2`)
  is unchanged and still refused at the scrutinee — its arms would need a literal `is`, which
  has no rep — so this ruling admits the OPEN integer types and not the closed literal sets.
* **Arms** are integer literals *of the scrutinee's type*, decided by ordinary assignability:
  an `i32` literal reaches an `i64` scrutinee by the widening lattice, and neither an
  out-of-`i32`-range literal nor a float reaches an `i32` one. Any radix the lexer accepts is
  an arm, and `0x10` and `16` are the SAME arm — duplicates are decided on the literal's
  64-bit value, not on its lexeme.
* **Bodies and the value form follow the existing `match` rules exactly** — statement form and
  expression form, a bare expression or a block whose tail is its value, the expression form's
  type the join of the arms, and D1086's `T | null` rule where an arm is `null`.
* **Duplicate arms are a check error**, at the pattern, as they are for the other two
  vocabularies.

**THE WILDCARD IS MANDATORY, and that is the whole exhaustiveness story.** For a union,
exhaustiveness means naming every member of a closed set, and `_` is allowed but never
required. An `i32` has 2^32 values: there is no arm list that could stand in for the default,
so exhaustiveness here IS the wildcard and a `match` without one is
``non-exhaustive match — an integer `match` needs a `_` arm``. The alternative — letting an
integer `match` fall through to void — would make the one property that distinguishes `match`
from an if-chain untrue for the scrutinee kind most likely to grow a case later.

**An arm AFTER the `_` is a hard error**, and for a sharper reason than deadness.
`matchElseArmOf` makes the wildcard arm the desugared chain's bare `else`, so a later arm would
be tested FIRST — allowing it would silently REORDER the program against the first-match-wins
rule this construct promises. Refusing is the only reading that keeps the promise.

**Lowering: the compare chain, and no `br_table`.** `desugarMatchAt` already turns a
non-`IsExpr` pattern into `scrut == pat`, so an integer `match` rewrites in place to the
if/else chain of `i32.eq`/`i64.eq` compares a hand-written if-chain produces, node for node —
no emitter path of its own, and the exhaustive-last-arm rule still means n arms emit n−1 tests.
A `br_table` over a dense non-negative arm set is a constant-factor win on top and is NOT built
here: the emitter has no general jump-table helper (its one `br_table` is a hand-written
three-way niche print), so building one is a codegen project with its own grid, not a rider on
a surface decision. It stays where the design doc already had it, as
`docs/internals/match-design.md`'s phasing item 5.

**Superseded for the dense case (2026-09-22, plumb PL-001):** the chain stays the DESUGAR, and
the emitter now lowers the chain an integer `match` built to one `br_table` when its literal
set is dense. The surface, exhaustiveness and first-match semantics are unchanged; the rule and
what stays a chain are `match-design.md` §"A dense integer match is a `br_table`".

**Out of scope, and why.** RANGE patterns (`0..9 => …`) are a separate surface decision: a
range needs its own grammar, an ordering rule at the type tier, and an overlap check that is
not the equality check duplicates use — three decisions that should be taken together and with
a concrete need, not smuggled in beside an equality dispatch. GUARDS (`pat if cond`) are
likewise unchanged and remain item 4 of the same phasing. What is NOT out of scope, and is
worth naming because the brief for this work assumed otherwise: the `|` OR-GROUP is not new
pattern syntax. It is `match`'s arm separator, shipped in phase 1 and already the spelling a
literal union uses (`"b" | "c" => 2`); it applies to integer literals for the same reason, and
refusing it here would have meant writing code to break a general feature at one scrutinee
kind. The consumer's own example uses it.

## `as%` is the wrap cast, the fourth member of the `as` family (owner, 2026-09-04)

**"Let's do as% I guess."** `x as% T` wraps `x` to the target width. It never fails, so it has
no null, no trap and no propagation — the three sad paths the exact family is built around are
all absent, and what is left is one conversion opcode:

| source → target | meaning |
| --- | --- |
| `i64 as% i32` | the low 32 bits, two's complement (`i32.wrap_i64`) |
| `i32 as% u8`, `i64 as% u8` | the low 8 bits (an `i32` in 0..255 — `u8` is the domain, as in `as! u8`) |
| `i32 as% i64` | sign-extend, same as `as`; allowed so the family is total over the integer pairs |
| `i32 as% i32`, `i64 as% i64` | identity |
| a float on either side | refused at check, naming `as!` / `as?` |
| a non-numeric operand | refused at check, in the words the exact casts already use |

**Why it was needed.** Every numeric cast is exact-or-fail under the 2026-09-02 ruling, so the
one spelling that looks like "reinterpret these 32 bits" was the one that could not: the
language's first external consumer filed it twice. `~/glean/docs/vl-issues.md` §VL-023 —
`0xEEEEEEEE` is typed `i64` and `const x: i32 = 0xFFFFFFFF` is a lossy-conversion error, so a
Storm hash seed, an MPQ block flag or a CRC polynomial has no spelling. §VL-044 — `f(0xb81a1aaa
as! i32)` compiles and traps, and the workaround in three separate tools was a hand-written
`parseHex32` shift-and-or loop. Both rows name `as% i32` as the fix they want.

**Why a suffix and not a function.** The alternative was an intrinsic (`lo32(x)`, or an
`i32bits` twin of `f32bits`). Declined: the operation is a CAST — it takes a target type, it
composes with the same precedence, and the family already teaches that the suffix is where the
failure mode is spelled. A fourth suffix costs one parser arm and one emitter arm; a builtin
costs a name in the global scope forever, and would have needed a second one the day someone
wanted `u8`.

**Why the checker FOLDS a literal operand.** `0xb81a1aaa as% i32` is the constant −1206248790,
not a runtime `i64.const` plus a wrap. The bit-pattern use is a CONSTANT use — a mask, a seed, a
polynomial — so the fold is what makes the feature answer the request rather than approximate
it. The fold is a `NumLit` peel, the same one the range-step fold uses, not a constant folder.

**Not implemented here, and still open: a hex literal is a bit pattern.** The other declined
alternative was to let a hex literal with 32 significant digits infer `i32` where one is
required, which VL-023 also asks for. That is a rule about LITERAL TYPING, it interacts with
`i64` inference everywhere and not just at a cast, and it is still under discussion — `as%`
does not settle it and does not depend on it.

**Why `%` cannot collide with the remainder operator.** The suffix is read only directly after
the `as` keyword, and `as` is read only directly after a postfix operand — so a `%` that opens a
binary operator always has a left operand and a `%` that spells the cast never does. `as` stays
a contextual keyword, so a binding may still be named `as` and take an ordinary remainder.
`tests/cases/numerics/as-pct-precedence.vl` is the fixture that pins both readings.

## A `boolean` is never a number; `as` converts it (owner ruling (C), 2026-09-29) — D3218

**The A7 coercion is retired.** Since #152 a `boolean`-typed VALUE was accepted wherever the
destination was exactly `i32` (binding, argument, return, field, element, store, push, map
value) and, through the `u8` arm's source set, a `u8` element, as `1`/`0`; a bare `true`/`false`
literal was refused. It was the one implicit crossing between the two scalar families, and a
boolean that silently becomes a count is the confusion a type exists to catch — the value/literal
asymmetry it needed is how D2628 and D3218 were filed as silently-wrong defects against a
designed rule. Now every position refuses a `boolean` into a number, and the refusal names
the fix: ``… got boolean — a `boolean` is not a number; convert it with `b as i32` `` (a brand
destination names the brand, `b as A1`, and a `u8` cell names `u8`). Two positions that never
checked the value against its destination at all still let a boolean through, as they let any
mismatched scalar through: a `??` operand at a generic pin (D3252) and a spread element (D3253).

**`as` from `boolean`, and the targets it takes.** `b as N` gives 1 or 0 for EVERY numeric
target — `i32` and `u8` read the boolean's own i32 (no instruction), `i64` sign-extends,
`f32`/`f64` convert. That is the rule the rest of `as` already follows: the family is closed
over the numeric scalars, and restricting a boolean source to `i32`/`u8` would make
`b as f64` the one numeric pair a user must spell through a second cast. The conversion is
EXACT, so under the exact-or-fail ruling it cannot fail: `as!` never traps, `as?` is the bare
number (not `N | null`), and bare `as` propagates nothing — the same answer `i32 as? f64`
gives. A literal converts as a value does (`true as i32` is `1`). A type parameter pinned at
`boolean` converts at the pin exactly as the direct spelling does; before the ruling it was a
pin "at no number" and missed (D2791), which would now disagree with its direct twin.

**What stays refused.** `as%` over a `boolean` — the wrap cast names a width to keep the low
bits of, and a boolean has none, so it refuses and names `as` (at the direct spelling and at a
pin, in one sentence). The reverse, a number into a `boolean`, has no implicit form and no
`as` either: which numbers are `true` is a question with more than one answer (`!= 0`, `== 1`),
so the comparison is written out.

**Price, measured.** 194 distilled-corpus cells moved `runs` → `loud check reject`, every one in
a grid built to exercise A7 (`d591` 86, `d581` 28, `d551` 24, `d591t` 22, `d572` 16, `d532x` 8,
`d581o` 4, `d582s` 4, `d572o` 2), each refusing in words that name `boolean` against a number;
62 more already-refused cells gained the note. Nothing in `compiler/`, `std/` or `scripts/`
relied on it (the fixpoint holds), nor did plumb. The fixtures that pinned A7 were migrated to
the `as` spelling, and `tests/cases/types/boolean-to-i32-container-reject.vl` and
`tests/cases/generics/boolean-into-number-at-pin-reject.vl` pin the refusal at every position.

## The union box's TAG is the only sound discriminator; `ref.test` is not a substitute (2026-09-07) — ROADMAP row 16, closed as DESIGN

`emitIs` over a boxed union compares the box's tag, and ROADMAP row 16 asked whether WasmGC's
`ref.test` on the arm's heap type should replace it — `grep -rn "ref\.test" compiler/*.vl` finds
0 hits. Three measurements close it as DESIGN.

**Two structurally identical arms are ONE WasmGC type.** `type A = { a: i32 }` and
`type C = { a: i32 }` in one union emit a single `(struct (field (mut i32)))`, so
`ref.test (ref $1)` answers `true` for both. The tag exists precisely because the arms may
alias, and no cast-based test can replace it there.

**Where there is no box there is no tag compare.** The nullable-ref niche (`A | null`) lowers to
`(ref null $A)` and `is A` is `ref.is_null` + `i32.eqz`, with the narrowed read taking
`ref.as_non_null` rather than `ref.cast`. A type test would be strictly more work than the null
test it replaced, so the niche — the row's own candidate — has nothing to gain.

**Where the arms ARE distinct, `ref.test` is a wash.** The same function assembled by hand at the
same three types is **79 bytes with the tag compare and 79 bytes with `ref.test`**, and the
narrowed read's `ref.cast` follows either way, so the type is checked twice in both.

What would be a win is `br_on_cast_fail`, which tests and binds in one instruction and drops the
second check — **74 bytes** on the same function, and available only where the arms are all
distinct. That is filed as D1895, with the arms-alias analysis named as the work a close owes
before it owes a lowering.

## Float→int out-of-range casts keep the trio; saturation is a std helper, not a fifth operator (owner, 2026-09-07)

Confirmed unchanged against `dist/vl`: `2.5 as! i32` traps (`as! i32 at 1:15: not exact`),
`2.5 as? i32` is `null` — the exact-or-fail trio (`Numeric `as` to an INTEGER target is
exact-or-fail under the trio`, above) already covers this correctly. **Ruling: saturation
(clamp-to-range) does not get a fifth `as` spelling.** The operator surface stays at four
(`as`, `as?`, `as!`, `as%`), each one meaning; a "clamp" policy is ordinary code, not a failure
mode the cast grammar needs to spell, and will live in `std:math` alongside the transcendentals
(`docs/internals/std-math-design.md`) rather than in `std:num`, which does not exist. `as%`
stays integer-width-only, confirmed live: a float operand is refused naming the exact family.
Full verification and rationale: `docs/internals/numeric-determinism-rulings.md` §2.

## Integer overflow wraps by default; `MIN / -1` still traps (owner, 2026-09-07)

`+`/`-`/`*` on `i32`/`i64` wrap on overflow — confirmed live (`INT32_MAX + 1` is `INT32_MIN`,
`INT64_MAX + 1` is `INT64_MIN`, `INT32_MAX * 2` is `-2`) — matching the wasm instructions VL
emits directly (no trapping form exists) and systems-language convention (Rust release mode, C
unsigned overflow). **The behavior does not change; it was undocumented while the cast
operators right beside it are documented as loud, and that is fixed in `docs/guide/operators.md`
this same PR.** `/` and `%` are not part of this rule: they already trap on a zero divisor, and
— verified, and previously undocumented — on `i32.MIN / -1` / `i64.MIN / -1`, the one input pair
whose quotient does not fit back in the source width (`i32.div_s`/`i64.div_s` have no wrapping
form). Checked/saturating arithmetic helpers for callers who need to detect or clamp an overflow
are a `std:math` build item, not a change to the default. Full verification:
`docs/internals/numeric-determinism-rulings.md` §3.

## Standard-op NaN determinism is a MEASURED engineering commitment, not a spec guarantee — relaxed SIMD is the one opt-in exception (owner, 2026-09-07)

**Determinism — the same `.wasm` produces the same bits on every host — is a first-class VL
guarantee for all standard numeric operations.** `docs/internals/simd-design.md` §A4 and
`docs/serde-design.md` OQ-3 previously read as disagreeing about whether that extends to a
computed NaN's bit pattern: §A4's framing treated only relaxed SIMD as non-deterministic; OQ-3
correctly notes the wasm SPEC also permits an implementation-defined NaN payload for a freshly-
produced NaN from a standard (non-relaxed) op, then measures — on wasmtime and V8, VL's two
target engines — that they agree today (re-confirmed on `dist/vl`, 2026-09-07:
`f64bits(0.0/0.0)` and `f64bits(0.0 - (0.0/0.0))` both print `-2251799813685248`). **Ruled: VL's
guarantee for standard ops is this measurement, re-verified as the host matrix grows — not a
claim that the wasm spec mandates it.** Relaxed SIMD is not a bigger dose of the same hazard: it
changes actual finite results by hardware (FMA rounding), with no observed convergence the way
NaN bit patterns have, which is why it alone stays a separately-gated, opt-in tier
(`simd-design.md` §A4/§D/§O6) rather than something treated as deterministic-in-practice.
`simd-design.md` §A4 and `serde-design.md` OQ-3 both carry a reconciling note pointing here; full
rationale and the measurement table: `docs/internals/numeric-determinism-rulings.md` §4.

## Linear memory is a layout contract: a unit owns only its heap window (owner, 2026-09-22) — plumb PL-003(a)

**The old model was implicit: one module owns its linear memory from address 0.** Every VL
program DEFINED and EXPORTED its memory, and `std:buffer`'s allocator started its bump pointer
at a hard-coded 1024 and grew the memory on demand. Nothing else in a VL module touches linear
memory — there is no data section, strings and lists are GC objects, and the compiler keeps no
shadow stack — so the allocator was the whole of VL's claim on the address space, and it
claimed all of it. **Separate compilation broke that.** plumb links ~150 separately compiled
units with `wasm-merge` over ONE host-owned memory holding a 221 MB guest image at a fixed base;
a unit that defines its own memory cannot share one, and two units that each allocate `Buf`s
both start at 1024 and hand out the SAME address (measured: unit B's first `Buffer(16)` is unit
A's, and overwrites it).

**Ruled: a unit owns only its heap window `[base, limit)`, and nothing outside it.**

- **`vl build --import-memory`** takes the memory as `(import "env" "memory" (memory 1))` —
  wasm-ld's `--import-memory` spelling and name, min 1 page, no max, unshared — instead of
  defining it. **It is NOT re-exported**: the host already holds the memory it supplied, and
  N units each exporting `memory` is a FATAL `wasm-merge` name conflict (measured). Fixed name,
  no `=<module>.<field>` override — nothing has asked for another, and it can be added without
  breaking this spelling. A module that touches no linear memory has none to import; the flag
  changes none of its bytes. `vl run` refuses the flag (exit 2): it has no memory to supply.
- **The window is two immutable i32 globals**, the shape of wasm-ld's `__heap_base`, read by the
  intrinsics `__heap_base__()` / `__heap_limit__()`. `std:buffer` starts its bump pointer at the
  base, and a `Buffer` whose end would pass the limit TRAPS rather than growing into memory the
  host owns; growth stays on demand inside the window. Defaults reproduce the old behaviour
  exactly — base 1024, limit 2^31-8 (the largest 8-aligned i32 — the allocator's pre-existing 2 GiB overflow cap) — so a
  single-module build is unchanged in behaviour.
- **The flags set them: `--heap-base=<n>` / `--heap-limit=<n>`** (decimal or `0x`; the base a
  nonzero multiple of 8, the limit a multiple of 8 at least the base). **Chosen over IMPORTED globals**, because
  a window is per UNIT and an import is per NAME: under `wasm-merge`, N units importing
  `env.__heap_base` would all receive the same value, so disjoint windows would need a unique
  import name per unit and a host that knows them all. Baked into each unit's own global, the
  window travels with the unit and the linker needs to know nothing. An imported spelling can be
  added later beside this one if a host wants to place windows at load time.
- **A code-only unit carries NO layout at all**: the globals exist only in a module that reads
  one (in practice, one that imports `std:buffer`, directly or through `std:fs`), there is no
  data section anywhere, and a unit of raw loads and stores over guest addresses is pure code
  over the imported memory (pinned: no memory, global or data section).

**What the contract does not cover yet**: a unit that pokes raw addresses through the bare
intrinsics (`__store_i32__`) is trusted, as before — that is how a transliterated unit works on
guest memory.

**Linking to ONE memory is a recipe, not a VL mechanism.** Merged naively, `wasm-merge` keeps each
unit's `env.memory` import as its own memory index — N memories bound to one object, which
needs multi-memory. `wasm-merge` resolves an import against the input module whose NAME matches,
so the recipe adds a provider named `env` that re-exports a single import:
`(module (import "host" "memory" (memory 1)) (export "memory" (memory 0)))`, linked as
`wasm-merge env.wasm env u0.wasm u0 u1.wasm u1 …`. Every unit's `env.memory` collapses onto that
one memory, imported by the result as `host.memory`, and it validates without multi-memory. Two
caveats: the provider cannot itself import `env.memory` (it would resolve against itself), and
the merged module re-exports `memory` from the provider. The layout flags are parsed strictly —
a misspelled, space-separated, valued or repeated layout flag exits 2 — because falling back to
the default window silently puts a unit's heap at 1024, which may be inside the host's image.
A `vl link` command wrapping the recipe is a separate follow-up. Pinned by
`tests/vl_import_memory_test.ts`, including the two-unit collision, its fix, and the recipe's one
memory.

## A shared memory is a build flag: `--shared-memory=<pages>` (owner, 2026-09-24) — plumb's parallel guest threads

**The ask:** plumb runs each guest thread in its own Web Worker over ONE memory, so the module must
take a memory that several instances share. **Approved as a raw, opt-in feature, and only that**:
VL gains no threading model and no shared GC objects. Only LINEAR memory is shared; each instance
keeps its own GC heap and globals. `std:buffer`'s bump pointer is the one exception, and it lives
in the shared memory itself (§"std:buffer's allocator over a shared memory", below).

- **`vl build --shared-memory=<pages>`** declares the one memory shared — limits flag `0x03`, min 1
  page as today, max `<pages>` (1..65536). A shared memory must declare a max, so the ceiling is
  chosen at build time and is part of the module's contract with its host (webcraft A5's answer
  2).
- **With `--import-memory` the IMPORT is shared; without it the module DEFINES and exports a
  shared memory.** Defining was chosen over refusing because it is the one shape `vl run` can
  execute (it owns the memory it creates and supplies no imports), so the host path is testable,
  and because a single instance exporting a SharedArrayBuffer-backed memory is itself useful: a
  JS render thread can read it and a grow never detaches its views. Several instances sharing
  one memory still need `--import-memory`, since each instance of a module that defines its
  memory gets its own.
- **Every instance may allocate from `std:buffer` over a shared memory** (LIFTED 2026-09-24; it
  shipped as "at most ONE instance may"). The bump pointer was a per-instance mutable global over
  a heap window fixed at build time, so every instance of one module handed out the SAME
  addresses, and `--heap-base` could not separate them — it is baked per BUILD. A shared build
  now keeps the pointer in the memory and claims with a compare-and-swap, so instances never
  overlap; the next section has the protocol. Top-level code still runs once PER INSTANCE, so a
  module-scope `Buffer(...)` allocates once in each. VL emits no data segments, so instantiating
  a later instance writes nothing into the shared memory. The build-time warning that named the
  hazard is gone.
- **A per-build flag, never an emitter default** (webcraft A5's answer 3): the seed uses linear
  memory itself. A default build is byte-identical; a module that touches no linear memory has
  no memory to share and the flag changes none of its bytes.
- **Growth is bounded by the max and fails the way it always did.** `memory.grow` past the max
  answers -1; `std:buffer`'s `Buffer` then traps, as it does for any refused growth, rather than
  handing out a `Buf` with no memory behind it. The only grow in the compiler's output is the
  `__memory_grow__` intrinsic, so there is no other path to audit.
- **binaryen gets `--enable-threads` on every build** (`-O`, `-O3`, `--wat`), from the
  shared `BINARYEN_FEATURES`: the atomics lane (#3121) put it there, and it changes no bytes of
  a module with no atomic and no shared memory (`simd-design.md` §G1 "Atomics"). A shared
  build needs nothing further from binaryen. **The `vl` host enables wasmtime's
  `shared_memory` on the user-program engine unconditionally**: wasmtime reads the flag only when
  it creates a shared memory (not in codegen, not in the engine's compatibility hash), and the
  threads proposal it needs is already on by default, so a module without a shared memory pays
  nothing. `wasm_threads(true)` is set beside it for the reader, and is a no-op: `threads` is a
  default wasmtime feature, which already turns the proposal on.

Atomics are a separate lane; wrappers over the raw intrinsics are queued in `ROADMAP.md`, each
through the std review. Pinned by `tests/vl_shared_memory_test.ts`, which runs one module in two
Workers over one `WebAssembly.Memory({ shared: true })`.

## A memory's size is a build flag: `--initial-memory=<size>`, `--max-memory=<size>` (owner, 2026-10-03) — sunpa SP-011

**The ask:** a `Buffer()` that grows the memory mid-frame detaches every typed-array view a JS
host holds of it, so sunpa's draw list read `undefined` after a culling pass allocated. The
owner chose the answer every other wasm toolchain gives (Emscripten `-sINITIAL_MEMORY`,
Rust/Zig `--initial-memory`, AssemblyScript `--initialMemory`) over a `std:buffer` API
(`reserve`, `memoryEpoch`): a build flag, plus a cost-guide note (D3560).

- **Sizes are bytes or `KiB`/`MiB`/`GiB`, a whole number of 64 KiB pages, refused rather than
  rounded.** Every other layout flag is parsed strictly and exits 2 on a value it cannot take,
  and a silently rounded size would be a different contract from the one the build line names.
  The refusal names the next page multiple. Zero and anything past 4 GiB (65536 pages; VL
  emits no memory64) are refused.
- **`--max-memory` and `--shared-memory` conflict, they do not alias.** Both declare the max,
  and `--shared-memory` takes pages where `--max-memory` takes bytes, so accepting both would
  mean ruling which wins. A shared build keeps `--shared-memory=<pages>` as its one max;
  `--initial-memory` combines with it, and with `--max-memory`, as long as it is at most the
  max.
- **The flags shape the declaration only.** Imported (`--import-memory`) or defined, the
  limits carry the same min and max; a module that touches no linear memory has none and the
  flags change nothing. `std:buffer` needs no change: it grows only when an allocation passes
  `memory.size`, so a memory that starts large enough never grows. `--max-memory` caps growth
  the way `--shared-memory` does, and a `Buffer()` past it traps.
- **`vl run` takes both**, like `--shared-memory`, because they change the memory's type and not
  who supplies it. Pinned by `tests/vl_initial_memory_test.ts`, whose control shows the default
  one-page memory detaching a view under V8.

## std:buffer's allocator over a shared memory (owner direction, 2026-09-24) — every instance allocates, none overlap

**The ask:** the first std-level lane over the raw shared-memory and atomics layer. Several
instances of one module (plumb's guest threads, each a Web Worker) share one memory, and each
must be able to call `Buffer` without landing on another's live allocation.

- **The pointer lives in the memory, at the heap base.** Over a shared memory the window's first
  8 bytes are an `i64` header: the bytes handed out (low word) and where the TOP RUN began (high
  word), both counted from `heap base + 8`, where the first `Buf` now starts. Zero-filled memory
  is the header's starting state, so there is no initialisation to race: no first-use
  `cmpxchg`, no instance that could reset a pointer another has already moved.
- **`Buffer` claims with one 64-bit `cmpxchg`, in a retry loop.** It reads the header, computes
  `[base, next)`, and swaps the header only if nobody moved it. A `fetch_add` was rejected: it
  cannot refuse, so a request past the heap limit or the max would still move the shared pointer,
  and every later request from every instance — including small ones that fit — would then fail
  too.
- **It grows BEFORE it claims.** The loop makes `[0, next)` addressable, re-reads the header, and
  claims only a range that already has memory behind it; a refused growth traps with the pointer
  untouched, so another instance's smaller request is still served. `memory.grow` on a shared
  memory is atomic, but its delta is relative, so the loop treats a failure by asking the size
  again: unchanged means the max refused it, changed means another instance grew it. **The size
  it asks is `memory.grow(0)`, not `memory.size`**: in V8 an instance's `memory.size` can lag
  another instance's growth (the near-max race test trapped with room left while the loop re-read
  `memory.size`), and `memory.grow(0)` reads the memory itself. No lock: a lock would make
  growth exact, but a Worker terminated inside it would hang every other instance forever. The
  cost is that two instances growing at once can each add their delta; it never passes the max,
  and the pages are handed out by the same pointer later.
- **`bufferRelease` reclaims only an instance's own run at the top.** Each instance remembers
  where its latest `Buf` ended (the per-instance `bumpOff`, repurposed); a claim that starts
  there continues the header's run, any other starts a new one. A release rewinds only when the
  header's top is where this instance's latest `Buf` ended and the mark is inside the run, so
  every byte it reclaims was this instance's. Otherwise it reclaims nothing — a leak, not a
  corruption, since a mark taken before another instance allocated cannot be honoured without
  freeing that instance's live `Buf`. **A shared release traps only on a mark below the first
  `Buf` or off an 8-byte boundary** — never on a mark past the pointer, which an unshared build
  does trap on. Over a shared memory that mark is legitimate: another instance's release can
  rewind the pointer below a mark this instance took, and the release that follows is correct
  code. It shipped trapping there (`m0 = B.mark(); B.alloc(32); m = A.mark(); B.release(m0);
  A.alloc(8); A.release(m)` hit `unreachable` with one thread and no race; the #3123 review
  found it, and an adversarial stress with mark/release Workers beside allocating ones trapped
  in round 0 of 5 of 5 runs). It now keeps everything, the same conservative answer as the
  other refusals. The protocol's overlap safety was model-checked before it was written:
  300,000 random interleavings of 1–4 instances found no overlap, and two one-line weakenings
  each produced one within a second. That model treated the past-the-pointer mark as a no-op,
  which is why it could not see the trap.
- **The switch is `__memory_shared__()`, a STD-INTERNAL build-time `boolean` intrinsic, and the
  compiler FOLDS it.** It exists for `std:buffer`. **Ruled 2026-09-24, option (a): reserved to
  std.** A call from outside std — a module whose resolved key does not start with `std:`, never
  a filesystem path, so a user file living under a directory named `std/` does not qualify — is
  refused by the checker (D2355): `'__memory_shared__' is internal to std; build-dependent code
  is not a user feature yet`. Conditional compilation for user programs is deferred (ROADMAP.md,
  "Ruled and sequenced") until a designed build-configuration surface exists, if one is ever
  needed. An else-less `if __memory_shared__() { … }` is decided by the first emit pass
  (`foldMemShared`): a shared build keeps the body as a bare block, any other build drops the
  statement before anything else reads the tree. Only a call the checker resolved to the
  intrinsic folds (`memSharedCalls`); a parameter spelled `__memory_shared__` stays an ordinary
  call, and every other use of the intrinsic lowers to an `i32.const`. Both arms are type-checked on every build, and
  one source file carries both allocators. A default build is byte-identical to the build before
  this lane — 498 of 498 buildable programs (every `bench/` program and every test importing
  `std:buffer` or `std:fs`, each at the default, `-O` and `--import-memory`) — which is why the
  shared code is inline in the three exports: an unused private function or a `const` still costs
  every build a function or a global. The alternative, the emitter writing a different allocator
  when shared, was rejected: the concurrency code would be hand-emitted wasm nobody reviews as
  VL, and std's text would no longer say what runs.
- **Units sharing a window share its header.** Two separately built units with the same heap
  base coordinate through the one header rather than colliding, so `vl build --import-memory
  --shared-memory` no longer warns; the unshared `--import-memory` warning is unchanged.
- **What it does not do:** no free list, no per-instance arena, no wait/notify. A shared
  `Buffer` costs one `memory.size`, one atomic load and one `cmpxchg` when nothing contends and
  nothing grows.

Pinned by `tests/vl_shared_memory_test.ts`: B's first `Buffer` follows A's and A's stamps
survive; 2, 3 and 4 Workers each make 10,000 `Buf`s at once with none overlapping, every stamp
intact and the `Buf`s tiling the heap exactly; 4 Workers race to fill a 6-page memory in thirty
rounds and each traps only once nothing more fits, with nothing claimed past the max; release
keeps another instance's `Buf` and reclaims an instance's own; a release to a mark another
instance rewound below does not trap (the review's one-thread witness); and two Workers running
nested mark/release loops beside two allocating Workers, five rounds, never trap, corrupt a word
or overlap. Controls: replacing the `cmpxchg` with a plain store fails the stress test in 6 of
6 runs; trapping on any refused grow fails the race test in 3 of 4; restoring the trap on a
mark past the pointer fails both release tests in 3 of 3.

## Globals cross the wasm boundary: `extern let` imports one, the entry's `export let` exports one (owner, 2026-09-22) — plumb PL-003(b)

**The ask:** plumb links ~150 separately compiled units that all touch the x86 register file.
Kept in linear memory, every register access is a load or store at a fixed address; kept in wasm
GLOBALS, it is a `global.get`/`global.set` the engine can keep in a register. That needs a unit to
import a mutable global another unit (or the embedder) owns, and a unit to export one.

**Ruled, and the points settled while building it:**

- **`extern let rax: i64` imports a mutable global, `extern const k: i32` an immutable one**, from
  the `extern` module — the namespace `extern function` already uses, so one host object serves
  both, and one name cannot be both a function and a global (refused: a host object holds one
  value per key). The brief's "env" was read as "the same module name as `extern function`",
  which is `extern`; `env` stays the memory's.
- **It is a `LetDecl`, not a new binding kind.** An `extern function` mints no node; an `extern
  let` mints an ordinary module `let`/`const` with no initializer, recorded in a manifest beside
  the function one. So name lookup, the module merge's per-module rename, `export extern let`,
  assignment, `const` (a write to an `extern const` is the ordinary `const` refusal), closures and
  every reader of a module global serve it unchanged; the only new lowering is the index. Imported
  globals precede every defined one in wasm's index space, so they take 0..n-1, one per NAME
  across the module graph, and the string pool and the defined cells move up by n.
- **Every access is on the import itself.** No snapshot is taken anywhere: a closure reads the
  global (module globals are never captured), a function reads it after any call, and the
  top-level promotion that turns a module `let` into a start-function local never applies to one
  (it has no initializer). Nothing narrows across a call because nothing narrows a scalar.
- **Scalars only — `externScalarTy`'s set (`i32`, `i64`, `f32`, `f64`, `boolean` as `i32`).** A GC
  ref cannot cross to a browser host, the same argument as for an extern's parameters.
- **A type is required and an initializer is refused**, both at parse time: there is nothing to
  infer from, and the value belongs to whoever exports the global. Definite assignment treats an
  extern global as assigned.
- **Two declarations of one name must agree on type AND mutability**, reported at the declaration
  that disagrees — the extern link rule, one level over. The engine agrees: an `extern let` linked
  to an immutable export is a `LinkError` (pinned).
- **`export let` becomes a wasm global export only in the ENTRY module**, the rule `export
  function` already follows — the driver stages the entry's `export`-marked declarations (and its
  re-exports) as the ABI, and a dependency's `export let` stays what it always was, a VL-level
  export between modules. Only a binding whose CHECKED type is one of the scalars is published; a
  string or struct binding keeps its VL meaning and publishes nothing, rather than being refused,
  because refusing would break every entry module that exports a non-scalar constant today. An
  `export const` with a constant initializer is exported immutable (so `extern const` links to
  it); one whose initializer runs in the start function is necessarily a mutable cell and is
  exported mutable. A published binding is never promoted to a start-function local.
- **Multi-unit linking goes through a generated facade, not a per-extern import module (owner,
  2026-09-22).** Every extern name is imported from `extern`, so with three or more units no
  single unit can take that name under `wasm-merge`. An `extern … from "module"` clause was
  considered and DEFERRED: it would be permanent syntax serving one generated-code consumer, and
  it can be added later without breaking anything written today. Instead a generated facade
  named `extern` imports each name from its defining unit and re-exports it, merged with
  `--rename-export-conflicts` (`cli-design.md`, "the facade recipe"). Measured for globals too: an
  imported MUTABLE global re-exported through the facade resolves to the defining unit's own
  global, with no `extern` import left and every access a direct `global.get`/`global.set`.
- **`vl run` supplies a global only from `--extern NAME=VALUE`, and otherwise refuses at load**,
  naming the global and the flag. Supplying zero-initialized globals was the alternative and was
  declined: the program would read a value nobody set, which is exactly what the contract exists
  to prevent. The flag keeps that contract, since the value is one the caller wrote (owner ruling
  2026-09-26, plumb PL-046, [D2636](docs/internals/inventory/D2636.md)); the refusal is per
  DECLARATION, and narrowing it to globals the program actually reads is a ROADMAP item. The
  spelling `--extern` (owner ruling 2026-09-26, over `--define`/`-D` and `--define-global`) matches
  the keyword the program declares the global with. A `boolean` crosses as an i32, so the host
  cannot tell one from its import; the compiler writes a `vl-extern-bool` custom section naming
  them, only when one exists, and the host refuses any value but `true`/`false`/`1`/`0` for
  those. The alternative, a boolean-specific import name, would have changed the ABI every other
  host links against.

Pinned by `tests/vl_extern_global_test.ts` (sections, a host `WebAssembly.Global` written from both
sides, V8 and `wasm-merge` + `-O3` links, the mutability `LinkError`, the `vl run` refusal) and the
`tests/cases/extern/global-*` / `error-global-*` fixtures.

## A call that never returns ends a path, through a `never` type — and only a declared one (owner, 2026-09-22) — D1972, plumb PL-007 follow-up

**Ruled: `__trap__()` / `__trap__("reason")`, and a call to any function whose declared return
type is `never`, END A PATH** — for post-guard narrowing, definite assignment, the
unreachable-code lint and the emitter alike, because all four read the one rule
`stmtAlwaysExits` (D1970), which gains one arm: an expression statement whose call's type is
`never`. The checker marks such a call from its type (`callNever`, beside `callRestPacked`), so an
imported or aliased `never` function counts; the parse-only lint pass, which runs no checker,
marks calls by name to `__trap__` and to this file's `: never` declarations, dropping any name
the file also binds as a parameter, local or other function (a shadowing callback returns).

- **`never` is the bottom type it already was** (assignable to everything, nothing but itself
  assignable to it), now SPELLABLE — but only as a function's declared return type. As a
  parameter, field or binding annotation it names no values, and is refused as such.
- **A `: never` body must end every path in a never-returning call**; falling off the end is
  "`fail` is declared `never` but can return", and a `return` of anything but another never
  call is refused. `while true` does not count yet (D1973's rule is the one to extend).
- **Value position:** the join drops `never`, so `if c { 1 } else { fail("x") }` is `i32`; the
  emitter follows every never-typed call with `unreachable`, whose polymorphic stack satisfies
  any blocktype. A `: never` function lowers with no result, like `void` — and so does a never
  RESULT inside a function TYPE, wherever the emitter spells one (closure signatures, list
  elements, a generic pinned by a never function), since the reps have no `never`.
- **A `never` value is not stored:** an un-annotated binding, an object field and a list element
  initialised by one are refused (the slot would take a type no value has, and was invalid wasm
  when bound). An annotated binding, an argument and a `return` accept one — nothing arrives.

**Inference: `never` is never inferred; the annotation is required.** An un-annotated function
that only traps keeps inferring `void`, exactly as before, and a call to it is an ordinary
statement. A never-returning tail contributes nothing to an inferred return (`if c { return 1 }
fail("x")` infers `i32`). Reasons: inferring `never` would silently change the TYPE of existing
functions — `std:test`'s private `vltAbort` is one — and an exported function's return type is
API surface that should not flip because its body happens to trap today; TypeScript draws the
same line for function declarations. The distilled corpus could not measure the alternative (it
holds no `__trap__` cell), so the conservative reading was taken rather than a measured one.
`__trap__` itself needed no annotation: its type is the intrinsic's.

## Getters: declared, nominal-only, read-only, with a checked body (owner, 2026-09-22) — BUILT

**The rulings are `docs/internals/property-access-design.md` §F, each taken as recommended.**
F1(b): a getter is a declaration, `get x(self: T): R`, not a parenless call of any zero-argument
method (D3b would have decided B14's `c.area` question by accident). F2(a): a getter never
participates in a structural type — a record type in VL is a WasmGC layout, a write permission
and a narrowing place, and a getter is none of the three (§C; TypeScript's #13347 is the hole
the other answer opens). F7: no setters. F8(a): the body contract is CHECKED — loop-free,
recursion-free (cycles through other getters included), allocation-free, effect-free, calling
only intrinsics and other getters — and it will only ever be relaxed. F9(a): the result and
every local must have a non-boxing representation, decided from types before emission. F5
(`{ readonly x: T }` bounds) and F6 (`readonly` fields) are ruled and not built.

**What the build decided, and why:**

- **A getter is found through its receiver's TYPE, never by name.** It is minted under
  `<Recv>.<prop>`, which no source spelling can reach, and registered by its resolved `self`
  type. So an import cannot bring one in and a local `x` cannot shadow `.x` — the D1984 collision
  type-bound methods still have is impossible by construction.
- **Only a `new` brand has getters, and only its declaring module declares them** (the orphan rule
  of #3003/#3005, read from the `$mN` merge suffix both names carry). **A field or a built-in
  member wins**, so a getter it would shadow is a declaration error rather than dead code.
- **Cross-module reads need `export get`**, the D1191 boundary methods keep. The parser records
  the keyword per declaration, since it drops `export` everywhere else.
- **The result type is required.** It is what the F9 type rule checks, and requiring it keeps a
  getter that reads another getter from needing return inference.
- **The read is rewritten into a call at the end of checking**, not in the emitter, so every emit
  pass sees an ordinary call and `exprEffectFree`'s "a member read is a load" stays true. During
  checking the read stays a `Member`, banked as a getter site; the site is never a narrowing place.
  Measured: the rewrite is byte-identical to the direct call and the UFCS call at `-O0`, `-O` and
  `-O3`, and a field-read getter is byte-identical to the field read at `-O`/`-O3`
  (`tests/vl_getter_codegen_test.ts`); source evaluation order holds
  (`tests/cases/getters/getter-eval-order.vl`).
- **`?.` does not read a getter.** `?.` reads a declared struct field and already refuses a
  built-in `.length`; a getter is refused the same way, by name, with the narrowing that works.
- **The contract walk is one `_`-less ladder over every AST kind** at the end of checking, plus a
  reachability check over the getter-to-getter edges it records. The intrinsics a getter may call
  are an exact list of names (loads, lane and vector arithmetic, the heap-window reads,
  `__trap__`), refused when any program binding carries the name; stores, memory growth, prints
  and host calls are refused. Locals are block-scoped in the walk, so a block's `let counter`
  never exempts the module `let counter` after the block.
- **Operators that hide a loop are refused** (review of #3031): comparisons over string, list,
  map or struct operands, a map index, list `+`. Literal-union comparisons (a tag `i32.eq`) and
  null tests stay; f64 `%` stays, its `__f64_rem__` loops bounded by the float format.
  Linear-memory `__load_*` reads are allowed on purpose: the flat-row getter is one.
- **A getter may not share its name with a method of its receiver** — a built-in method of the
  representation or a same-module `self`-function over the same type — so `v.x` and `v.x()`
  never mean two things, which keeps B14's bound-method `c.area` open.
- **The minted name is `Recv.prop`**, which is also what a trap backtrace prints. The rewrite
  bumps the arena epoch, because it changes the tree in place and the parse bank's replay would
  otherwise hand lint a tree whose callee rows were popped.

## The compiler's collector is picked by the size of the entry file (2026-09-22) — plumb PL-002 follow-up

*Superseded 2026-10-07: the default is now copying at every size, see "The compiler's collector is copying by default" below.*

`vl build` and `vl run` used to compile under wasmtime's NULL collector always. It never frees,
so a compile's peak memory is every byte the compiler ever allocated, and the GC heap's 32-bit
index caps that at 4 GiB, a ~15.6 MB source. plumb compiles 1.16 GB of generated VL in 551 units
(p50 2.0 MB, max 8.7 MB) in parallel, and memory per unit is its bottleneck.

**The rule** (`compile_engine`, `scripts/vl-host/src/main.rs`): when the ENTRY FILE is under
**1.5 MiB**, null; at or above it, the **copying** collector with a **256 MiB** first heap
(384 MiB until 2026-09-24; see "Why 256 MiB" below). Imports do not count.
`$VL_COMPILE_GC=auto|null|copying` overrides it; an unknown value is refused.
`$VL_COMPILE_GC_HEAP` overrides the first heap, in the `$VL_GC_HEAP` syntax.
`$VL_COMPILE_GC_TRACE=1` names the choice on stderr, which `tests/vl_compile_gc_test.ts` pins
at the threshold byte.

Measured with deps at opt-level 3 (#3025), null and copying interleaved per pair so contention
lands on both, median CPU (user+sys), peak RSS (`/usr/bin/time`), box load 20–150:

| input | source | null CPU / RSS | copying CPU / RSS | CPU | RSS |
| --- | --- | --- | --- | --- | --- |
| plumb `chunk_95` (`--import-memory`) | 2.05 MB | 4.84 s / 629 MB | 5.53 s / 416 MB | +14% | −34% |
| plumb `chunk_5` | 2.07 MB | 8.24 s / 702 MB | 9.75 s / 417 MB | +18% | −41% |
| synth `s200` | 2.3 MB | 2.84 s / 607 MB | 3.37 s / 415 MB | +19% | −32% |
| synth `s130` | 1.5 MB | 1.41 s / 423 MB | 1.56 s / 414 MB | +11% | −2% |
| synth `s870` | 10.1 MB | 12.2 s / 2,534 MB | 14.0 s / 1,577 MB | +14% | −38% |
| synth `s1300` | 15.1 MB | 15.3 s / 3,988 MB | 18.2 s / 3,119 MB | +19% | −22% |
| synth `s1500` | 17.4 MB | **traps**, `allocation size too large` (exit 70) | 34.8 s / 3,122 MB | — | — |
| self-compile `compiler/entry.vl` | 5.9 KB entry, 6.5 MB graph | 5.43 s / 1,146 MB | 8.65 s / 800 MB | +59% | −30% |
| `s20` / hello | 0.23 MB / 15 B | 0.25 s / 90 MB, 0.01 s / 29 MB | same CPU, 111 MB / 29 MB | 0 | +23% / 0 |

The synth inputs are plumb's own generator (`vl-probes/synth/gen.vl <F> 20 10`).

**Why a threshold and not copying always.** Copying costs +11–19% CPU at every size where it
saves memory, and saves none below ~1.5 MB: its first heap is a floor of ~415 MB once a compile
allocates more than one 192 MiB semispace, which is where null's footprint crosses it (`s130`).
The self-compile is +59% under copying and the gate runs it many times; its entry file is small,
so `auto` picks null, and every self-compile script (`native-fixpoint.sh`,
`self-compile-time.sh`, `refresh-compiler.sh`, `survey-profile.sh`) also exports
`VL_COMPILE_GC=null`, so a change to the threshold cannot move the fixpoint's collector. (The +59% and the pin are
both superseded: those scripts now source `scripts/self-compile-gc.sh`, copying from a 2 GiB heap,
which costs the self-compile no CPU — "The self-compile runs under copying from a 2 GiB heap"
below.) The threshold reads the ENTRY file only, because the host loads imports on
demand and cannot sum them first. A small entry importing large modules therefore stays null;
`VL_COMPILE_GC=copying` is the escape.

**Why a 384 MiB first heap.** From 0, wasmtime's copying heap grows by doubling and collects
first whenever the predicted use is under HALF the capacity. That is a semispace heap's whole
usable half, so near each size it collects again and again while reclaiming almost nothing
(logged: 9 back-to-back collections at 256 MiB with 127 MiB live). The first heap skips the small
sizes: `s20` went from 0.43 s to 0.24 s, the same as null. 384 = 3 × 128 puts the sizes at 384,
768, 1,536 and 3,072 MiB. A plumb 2 MB unit's live set is 135–155 MiB, so it fits the first
size and never grows. The value is part of the engine configuration, so each distinct value is
a separate `.cwasm` sidecar and a fresh Cranelift compile of the seed. There is therefore ONE
value, and `refresh-compiler.sh` warms its sidecar with the other two.

**Why 256 MiB (2026-09-24, D2317–D2319).** The first heap follows the live set, so it moved
only once the live set shrank. A heap census (drop each whole-program global after a compile,
force a collection, read the bytes that left) split `chunk_662`'s 143 MiB and found three
releasable parts: the module token cache a one-shot build never reads again (D2317), one
string per token where 93% of lexemes are four bytes or fewer and repeat (D2318), and
node-indexed side columns that are nearly all `-1` plus an index kept past its passes (D2319).
After them the live set at the last collection is 79 MiB on `chunk_662` and 98 MiB on
`chunk_466`. Compile only (`--names --import-memory`), median of 3, box load 5–15:

| first heap | `chunk_662` CPU / RSS | `chunk_466` CPU / RSS |
| --- | --- | --- |
| 160 MiB | 1.64 s / 355 MB (grows) | 1.80 s / 358 MB (grows) |
| 192 MiB | 1.66 s / 227 MB | 2.20 s / 230 MB |
| 224 MiB | 1.42 s / 259 MB | 1.91 s / 262 MB |
| **256 MiB** | **1.34 s / 291 MB** | **1.74 s / 294 MB** |
| 288 MiB | 1.33 s / 323 MB | 1.65 s / 326 MB |
| 384 MiB | 1.38 s / 419 MB | 1.60 s / 422 MB |

256 MiB is the knee for the median 2 MB unit: no CPU against 384 MiB, 128 MB less RSS. The
4.8 MB unit pays 9% of its compile. Below it the collections re-copy a live set that fills
most of a semispace (wasmtime's growth rule, `perf/gc-heap-policy-2026-09.md` §1), and at
160 MiB the heap doubles. The threshold stays 1.5 MiB: a 1.06 MB unit under copying at
192 MiB is 226 MB against null's 330 MB but +13% CPU, and plumb has one unit in that range.

**Why not the alternatives.**
* *DRC (refcount)*: `s200`, 2.8 s under null, had run 47,169 collections in 10 minutes when
  it was stopped.
* *Null, retrying once under copying on `allocation size too large`* (the backstop for a small
  entry file over a large import graph). Declined, for three reasons. The failed attempt has
  already paid its peak before the retry starts, up to 4 GiB and ~15 s at the heap cap, and that
  peak is what plumb schedules its parallelism against. The same trap is also the only symptom
  of a real single-object cap in the compiler (D1975, [D1976](docs/internals/inventory/D1976.md)),
  and wasmtime reports both as `AllocationTooLarge`, so the host cannot tell them apart. A retry
  would hide those defects behind a slower build: D1976's witness would stop trapping and hit
  [D2092](docs/internals/inventory/D2092.md) instead. Instead, a compiler trap on this error
  under null ends with a note naming `VL_COMPILE_GC=copying`, which `tests/vl_compile_gc_test.ts`
  pins on D1976's own witness.
* *A bigger or 64-bit GC heap*: wasmtime 47 has neither. `VMGcRef` is a `u32`, the heap's memory
  type is `IndexType::I32`, and `grow_gc_heap` saturates at `1 << 32`. `gc_heap_reservation` is
  virtual address space only; it does not raise the cap. Under copying the cap is a 2 GiB
  semispace, so the largest source that builds is ~29 MB (#3013) instead of ~15.6 MB.
* *Capping the heap with a `ResourceLimiter`*: a denied growth fails the allocation. wasmtime
  does not fall back to a smaller growth step.

**A side effect: D1976's first witness moved.** It was one 3.2 MB file and trapped on the null
collector's 64 MiB cap for one object (an `i32[]` output buffer past 2^23 slots). As an entry
file of 1.5 MiB or more it now compiles under copying, which has no such cap, and running it
costs Cranelift 127 s and 25 GB for the 9.6 MB module (earlyoom killed it in the first gate run).
The row now grades a two-file witness whose entry file is small, so it keeps the null collector
and still traps, in 0.4 s. A one-file literal of the same length under copying reaches wasmtime's
7,654,321-byte function-body limit instead, which is its own row,
[D2092](docs/internals/inventory/D2092.md).

**plumb's "under 1 GB for a 10–20 MB unit" is not reachable with a collector choice.** The live
set is the floor, and it is ~59 bytes per source byte: 592 MiB at 10 MB. `vl check`, which stops
after the type checker, already holds ~500 MiB of it, so the front end's tables account for
~85% of the peak and emit adds the rest. A semispace heap needs twice the live set, so a 10 MB
unit needs ~1.2 GiB of heap at the least. Reaching 1 GB at 10–20 MB needs the live set cut
~3×, to ~20 B/byte. In order of expected yield, which is a prediction until a heap census
splits the live set by structure: (1) release what the front end no longer needs
before emit starts (the token stream, the source's code points, per-statement parse
scratch), since ~85% of the peak is already live when checking ends; (2) store the AST and the
type tables as parallel `i32[]` columns, not one GC struct per node, because every object pays
a header; (3) have emit write bytes straight to the output buffer, not into intermediate lists.
Today's policy puts plumb's REAL units (2 MB) at ~417 MB, which fits. (2026-09-24: the census
this paragraph asked for now exists, `profiling-the-compiler.md` §"Measured 2026-09-24, second
pass"; after D2317–D2319 the units sit at ~291 MB, and `P.nodes` plus `P.toks` are two thirds
of what is left.)

## The compiler's collector is copying by default (2026-10-07) — lane GC, sunpa build memory

**Supersedes the entry-file threshold above.** `vl build` and `vl run` compile under the
copying collector from a 256 MiB first heap at EVERY entry-file size (`compile_engine`,
`scripts/vl-host/src/main.rs`). `$VL_COMPILE_GC=null|copying` stay as overrides (`auto` is
copying), `$VL_COMPILE_GC_HEAP` still sets the first heap. The self-compile scripts pinned null until
2026-10-15 and now pin copying from a 2 GiB heap (the section after this one).

**Why.** The threshold read the ENTRY file, so sunpa's `game.vl` — a 260 KB entry over a 2 MB
module graph — compiled under null and held every byte the compiler allocated: 2.4 GB peak per
build, and sunpa runs up to five builds at once, so memory set its slot cap. The +11–19% CPU
that justified null below 1.5 MiB did not reproduce on this workload once the seed's sidecar is
warm: null's cost is faulting in 2.4 GB of fresh pages, which copying, re-using one semispace
pair, does not pay. One quiet run per cell unless noted, load 2–6, warm sidecars, wall / peak
RSS (the vl process's `VmHWM`) / collections (`VL_GC_STATS=1`), all on master's seed:

| input | null (master default) | copying 256 MiB (new default) | 512 MiB | 768 MiB | 1 GiB |
| --- | --- | --- | --- | --- | --- |
| sunpa `game.vl`, plain (3 interleaved) | 20.6–23.2 s / 2,440 MiB / 0 | 19.9–20.1 s / 563 MiB / 61 | 19.3 s / 564 / 28 | 19.8 s / 820 / 11 | 20.8 s / 1,075 / 7 |
| sunpa `game.vl`, `-O3` (its `build:vl`) | 50.4 s / 2,435 MiB / 0 | 50.0 s / 559 MiB / 61 | 50.1 s / 559 / 28 | — | 50.1 s / 1,071 / 7 |
| self-compile `compiler/entry.vl` (2 interleaved) | 8.4–9.1 s / 2,341 MiB / 0 | 9.7 s / 1,071 MiB / 26 | 10.0 s / 1,072 / 22 | 13.6 s / 815 / 42 | 9.3 s / 1,071 / 12 |
| `print("hello")` | 0.02 s / 37 MiB | 0.02 s / 38 MiB | 0.02 s / 37 MiB | — | — |

All of them emit the same bytes: sunpa's module and source map (plain and `-O3`) and the
self-compile, which is the seed itself (`--prove-fixpoint` holds).

**Why 256 MiB and not a bigger first heap.** wasmtime 47's copying heap collects whenever the
last live size is under half its capacity (`should_collect_first`) and only otherwise doubles,
and it never returns a semispace's pages, so the peak RSS is the heap's size, not the live set's.
A first heap just above twice the live set collects over and over while reclaiming little: 384
MiB on sunpa (192 MiB live, 192 MiB semispace) ran 138 collections at 25.0 s, 768 MiB on the
self-compile (367 MiB live) 42 at 13.6 s. 256 MiB doubles past that band on both inputs, costs
the most collections but the least memory, and keeps the engine configuration — and so the seed's
`.cwasm` sidecar — that `refresh-compiler.sh` already warms. Each distinct value is a fresh
Cranelift compile of the seed (~9 s, ~1.9 GB peak, once per host binary).

The self-compile's own collector is the next section's: it was pinned null here and is no
longer.

**Declined.**
* *A null start that switches to copying when the heap nears a size.* Impossible mid-instance:
  the collector is an `Engine` setting, compiled into the seed's code (object headers, barriers,
  the allocation path). Switching means restarting the compile, which pays the failed attempt's
  peak first — the retry the section above declined.
* *DRC (deferred reference counting).* sunpa `game.vl` plain had not finished at 600 s (null:
  24 s); killed.
* *A size threshold on the module graph instead of the entry file.* Not needed once copying is
  no slower; the host also cannot sum imports before it compiles.

**Rows that moved.** D2771, D2780 and D3407 filed a compiler trap that was the null heap filling
with garbage; under copying their witnesses build in 8–10 s at about 300 MB, and the trap is
closed while the exponential cost in their titles stays open.

## The self-compile runs under copying from a 2 GiB heap (2026-10-15) — D4942

**The rule.** Every script that compiles the compiler (`refresh-compiler.sh`,
`native-fixpoint.sh`, `self-compile-time.sh`, `survey-profile.sh`) sources
`scripts/self-compile-gc.sh`, which exports `VL_COMPILE_GC=copying` and
`VL_COMPILE_GC_HEAP=2G`. CI's seed, publish and fuzz jobs reach the self-compile only through
those scripts. `self-compile-time.sh` also reads the copying heap's peak live set
(`VL_GC_STATS=1`) and fails past 75% of the 2 GiB that is the most a copying heap can hold live.

**Why null had to go.** Under null the 4 GiB heap cap is a cap on TOTAL allocation, not on what
is live, and the self-compile's total grows with every merge. Each commit's own fixpoint seed
compiling itself, `VL_COMPILE_GC=null`, `[alloc] guest`:

| commit (date) | allocated | of 4 GiB | guest fuel |
| --- | ---: | ---: | ---: |
| `deeedb5a8` (10-07) | 2,166,890,496 | 50.5% | 60.61e9 |
| `1af9fe52f` (10-08) | 2,041,344,000 | 47.5% | 58.07e9 |
| `cbda47ace` (10-13) | 3,167,567,872 | 73.7% | 71.53e9 |
| `d3a1d199e` (10-14) | 3,445,157,888 | 80.2% | 78.67e9 |
| `56035e845` (10-15) | 3,487,502,336 | 81.2% | 79.69e9 |
| `479bffedb` (10-15) | 3,645,943,808 | 84.9% | 89.57e9 |

That is +478 MB over the last 200 merges and ~650 MB of headroom left. #3863 (3,542,106,112 B)
plus ONE appended generic declaration was enough: it builds and reaches its fixpoint under
copying, and the null self-compile traps `wasm trap: allocation size too large`. A cliff that one
ordinary declaration falls off is not headroom.

**Why copying costs nothing here now.** The section above measured null ~10% faster on the
self-compile; that reading was the 256 MiB default, and does not hold at 2 GiB. On `479bffedb`,
four rounds in rotated order on a loaded box (load 15–70), CPU = user+sys, all four
configurations emitting the same 5,782,219 bytes:

| configuration | CPU per round (s) | peak RSS | collections | peak live |
| --- | --- | ---: | ---: | ---: |
| null | 19.1 / 17.1 / 19.3 / 28.1 | 3,912 MB | 0 | — |
| copying 256 MiB (the default) | 20.4 / 25.1 / 30.0 / 40.8 | 1,114 MB | 62 | 484,078 KiB |
| copying 1 GiB | 17.7 / 22.1 / 29.7 / 36.0 | 1,114 MB | 44 | — |
| copying 2 GiB | 15.5 / 18.1 / 19.1 / 28.3 | 2,163 MB | 6 | 476,784 KiB |

The 256 MiB default doubles to a 512 MiB semispace and stops there, with a ~480 MB live set
inside it — the bad band the section above describes, re-collecting 62 times. 2 GiB starts past
it: six collections, CPU level with null, 45% less RSS.

**Why this removes the cliff rather than moving it.** A copying heap's limit is the live set
against a 2 GiB semispace (half the 4 GiB cap), and the live set is 477 MB — about 4x headroom,
and growth in garbage costs collections, not a trap. That is what the tripwire watches: a live
set nearing the cap is a compiler that keeps too much alive across phases, and no collector
setting fixes it.

**What did not move.** Guest fuel is the same under either collector (89,567,007,365 on
`479bffedb`), so `scripts/self-compile-baseline.json` stands. Fixpoint bytes are identical. The
2 GiB setting is its own engine configuration, so the seed gets one more `.cwasm` sidecar, which
`refresh-compiler.sh`'s sanity run warms.

**Declined.**
* *(b) keep null, add a headroom failure and an allocation ratchet.* The ratchet would fire on
  ordinary growth every few hundred merges and the only response to it is this change; null's
  cap stays a cap on everything ever allocated.
* *Free the compiler's tables between phases.* Worth doing for the live set, but cannot help
  null, which never frees.
* *Copying from the 256 MiB default.* Fixes the cliff but re-collects 62 times, +20–45% CPU.

## `wasm-opt` runs on at most four threads (2026-09-24) — plumb compile perf, D2311

**The rule** (`optimize_in_place`, `scripts/vl-host/src/main.rs`): every `wasm-opt` the host
spawns for `-O`/`-O3` gets `BINARYEN_CORES=min(4, cores)`, unless the caller's environment
already sets `BINARYEN_CORES`, which then wins. Binaryen's own default is one worker per core.

**Why.** plumb builds hundreds of units side by side and pays for CPU seconds and memory, not
for one unit's wall clock, and binaryen's extra workers mostly spin. Measured on the escape
step's output of three plumb units, `-g --always-inline-max-function-size 8 -O`, binaryen 133,
24 cores, box load ~5:

| unit | threads | wall | user CPU | peak RSS |
| --- | ---: | ---: | ---: | ---: |
| `chunk_550` (0.43 MB) | 24 / 4 / 1 | 0.13 / 0.16 / 0.48 s | 0.71 / 0.50 / 0.48 s | 33 / 29 / 27 MB |
| `chunk_662` (2.0 MB) | 24 / 4 / 1 | 0.32 / 0.54 / 1.90 s | 2.88 / 1.92 / 1.93 s | 80 / 55 / 51 MB |
| `chunk_466` (4.8 MB) | 24 / 4 / 1 | 2.61 / 2.78 / 3.95 s | 4.61 / 4.16 / 3.99 s | 249 / 162 / 101 MB |

Four threads cost the CPU of one and keep most of the wall-clock gain; the output is
byte-identical at every thread count. A single interactive build of a large unit pays ~0.2 s of
wall at `chunk_662`'s size, which `BINARYEN_CORES=24` buys back.

**The same change set** stops asking the seed for `vl-src` under `-O` (the host stripped it
anyway) and drops the compiler's `Store` before the first `wasm-opt`, so a unit's GC heap is
not resident while binaryen runs: process-tree peak RSS 663 → 420 MB on `chunk_466`.

## `-O3` keeps hot callees out of run-once code (2026-09-22) — lane L8

**The defect.** V8 compiles every wasm function with its baseline compiler (Liftoff) first and
swaps in TurboFan only at the function's NEXT call: there is no on-stack replacement for wasm.
Code that runs once therefore runs as baseline code for the whole program. The start function
runs once, and so does a `main()` that top-level code calls once. Unoptimized, a hot callee in
such code's loop — plumb's `decode`, called 7M times from the top-level loop of
`tools/decode-bench.vl` — is its own function, called many times, and tiers up. Binaryen inlines
every single-caller function into its caller, so `-O`/`-O3` moved `decode`'s body into the start
function and pinned it to Liftoff (`docs/internals/perf-decoder-gap-2026-09.md` §4, lane L8).
Cranelift has one tier, so wasmtime never showed it; plumb ships to browsers, where it is the
common case.

**The rule.** Before calling `wasm-opt`, the host has the compiler (`optRungScan` in
`compiler/opt_scan.vl`) read the emitted module's call graph, and
passes `--no-inline=<name>` for every function that:

1. is called directly from inside a `loop` of RUN-ONCE code — the start function, plus, to a
   fixpoint, every function that is not exported or referenced and whose every direct call site
   is in run-once code outside any loop;
2. has no direct caller outside run-once code, since `--no-inline` is per callee and marking a
   function that hot code also calls would cost that caller its inlining; and
3. is not a tiny loop-free leaf (at most 160 body bytes, no loop, no call to a defined function):
   inlining one of those costs next to nothing on the baseline tier and is what lets a small
   producer's allocation melt at its use (`tests/fixtures/opt-melt/*` keep every count).

Both rungs, since `-O` inlines single-caller functions too. A module the reader cannot parse
gets no marks, which is the old behaviour. Nothing changes in the emitter or the module ABI.

**Measured** on plumb's `decode-bench` (war3.exe, 6,964,856 instructions), CPU seconds, median of
5 interleaved runs, load ~20. V8 is node 24 and deno 2.9 through a runner that exports the start
function as `main` (JS cannot serve the fs imports during instantiation); wasmtime is `vl run`.

| build | node (V8) | deno (V8) | wasmtime |
| --- | --- | --- | --- |
| unoptimized | 0.58 | 0.53 | 0.88 |
| `-O`, before → after | 0.84 → **0.64** | 0.81 → **0.61** | 0.84 → 0.86 |
| `-O3`, before → after | 0.83 → **0.65** | 0.82 → **0.62** | 0.86 → 0.80 |
| `-O3`, the loop inside `main()`, before → after | 0.85 → **0.63** | 0.82 → **0.63** | 0.77 → 0.80 |

The bench suite: 7 of 46 programs change shape, the rest are byte-identical at both rungs. Timed
interleaved at `-O3`: V8 `algorithms/nbody` 4.31 → 2.36 s, `arrays/binsearch` 1.70 → 1.42 s,
`strings/int-format` 5.02 → 3.68 s, the other four flat. wasmtime is flat within noise on six
and pays on one: `strings/int-format` min 4.78 → 5.14 s (+7%), because `toString`, called 30M
times from `main`'s loop, is now a call rather than inlined. That is the price, and it is taken
on purpose: the same change is 1.36× the other way on V8, and the browser is the target `-O3`
exists for.

**The larger price is the view kernels** (`bench/buffer-view-bounds/`, buffer-design.md §M9).
Each is a kernel called per trip from a run-once `main()`. The old `-O3` collapsed the kernel into
the driver, which is what let four one-view kernels melt their descriptor — and made all eighteen
1.4–4x SLOWER under V8 than the unoptimized module. Now V8 is back within 1.4x of the unoptimized
module on every kernel (level with it on most), and under wasmtime those four lose the melt (1.4–1.7x slower: `scale-view`
0.24 → 0.38 s) while three that never melted gain 1.8–2x (`axpy-view` 0.98 → 0.54 s). The melt
is not lost for good: emit-time scalar replacement of a descriptor (lane L4) or a kernel spelled
over hoisted accessors (§M8) does not depend on the driver absorbing its kernel. If the owner
would rather keep wasmtime's melt, the narrower rule is to skip any callee that takes a GC
reference parameter: that keeps `decode` and `toString` fixed and leaves every view kernel and
`binsearch` as slow on V8 as before.

**What was rejected.**
* *Emit top-level code as a `$main` the start function calls, and mark `$main` no-inline* (the
  lane's first idea). `$main` is called once too; the callee is inlined into `$main` instead, and
  V8 measured 1.34–1.42 s against 1.57–1.59 s (one run, load 58) — most of the loss kept. The
  problem is inlining INTO run-once code, not the start function as such.
* *Export `_start` instead of using the start section.* Same reason, plus an ABI change for every
  host.
* *A code-annotation hint.* Binaryen 130 parses and preserves `@metadata.code.inline`, but its
  inliner ignores it: a single-caller call marked `"\00"` (never) was inlined anyway, and a
  two-caller function marked `"\7f"` (always) was not.
* *`--one-caller-inline-max-function-size`.* It fixes the decoder (V8 0.69–0.71 s) but applies to
  every caller, including hot ones, so it trades a targeted fix for a global loss of inlining.

**What remains.** On V8, the unoptimized decoder (0.53–0.58 s) still beats `-O3` (0.62–0.65 s).
Every hot loop is now out of run-once code, so that gap is somewhere else — plausibly `decode`
itself, which absorbs its helpers into one 4,400-line function. SpiderMonkey and JavaScriptCore
were not measured: neither is installed here (bun 1.0's JSC predates WasmGC).

## `-O` inlines the helpers a per-call struct is passed to, and the default build does not (2026-09-23) — lane L4

**The defect.** plumb's decoder allocates its state `D` once per instruction and hands it to six
small helpers (`byte(d)`, `readImm(d, n)`, `sizeOf(sel, d, w)`, `memOperand(d, ins)`, ...).
binaryen's `--heap2local` turns a `struct.new` into locals only when the allocation never leaves
its function, and a call is a way out, so `D` stayed on the heap at every rung: master's `-O` and
`-O3` both leave its `struct.new` in place, because binaryen's size heuristics inline `byte` but
not `memOperand` or `finish`, and one un-inlined helper is enough to pin it.

**The rule.** Before either rung, the host (`escape_inline_marks` in
`scripts/vl-host/src/main.rs`) reads the module with `wasmparser` and chooses the callees that:

1. take a parameter of a struct type that no struct field, array element, global or table can
   hold, and that takes no part in subtyping — a value no heap location can hold can leave its
   function only through a call or a return, which is what makes it per-call state;
2. are called from a function that allocates that type, or from a chosen callee that takes it
   (a fixpoint, so `memOperand` → `byte` is followed);
3. are at most 320 body bytes (`ESCAPE_INLINE_MAX_BYTES`), in no call cycle (a strongly
   connected component of the direct call graph with more than one member, or a self-call),
   and neither run-once code nor called from it, so the step never undoes lane L8;
4. hand the struct type they take to no function that is not chosen — the struct would escape
   there anyway, so inlining them buys nothing.

Two bounds keep the step's growth in proportion: a chosen callee with its own chosen callees
inlined may be at most 4,096 bytes (`ESCAPE_INLINE_EXPANDED_BYTES`), and a module whose chosen
callees would grow the code by more than 64 KiB plus half its size gets no step.

**A call cycle is never chosen.** The first version excluded only a function that calls itself.
Mutually recursive helpers that take the struct were all chosen, and binaryen, told to inline
them at any size, unrolled the cycle to its iteration limit while the struct stayed live across
the recursion: a 12-helper cycle (1.7 KB of source) grew from 1,520 to 1,448,761 bytes and took
55 s at `-O`, and `tests/fixtures/opt-escape/cycle-helpers.vl`'s 4-helper cycle grew from 457
to 376,477 bytes. The escape test now bounds that fixture's module at twice the plain build.

**One `--no-inline` pass, not one per function.** Binaryen runs each `--no-inline=<pattern>` as
its own pass over every function, so marking all but the chosen few cost `marks × functions`:
7,999 marks on 8,000 functions took 1.95 s native and 5.2 s with the npm build (measured in
review). The host
instead renames the step's input — `L4c.<index>` for a chosen callee, `L4n.<index>` for every
other function — and passes the one pattern `--no-inline=L4n.*` with `-g`, then gives every
function back its own name (or none) before the rung runs. Without `-g` binaryen drops the name
section, so the step refuses a result whose functions lost their markers rather than hand the
rung a module with no way back to its names; `tests/selfhost_native_release_escape_test.ts` reads
the step's output (`$VL_OPT_ESCAPE_DUMP`) and checks a `--names` build keeps them. On a generated 8,000-function program `-O` costs
3.24 s native against master's 3.42 s and the first version's 4.38 s (npm: 4.10, 3.56, 6.46).

The rung then runs as before on the result, with the run-once marks re-read off that result
(inlining renumbers functions). Which allocations actually leave the heap is still binaryen's
escape analysis; the host decides only what is worth inlining for it. A module with no chosen
callee skips the step and builds byte-identically: the compiler at both rungs and all 86
programs under `bench/`.

**Measured** on plumb's `decode-bench` (war3.exe, 6,964,856 instructions per pass), CPU seconds per
pass, median of 9 interleaved rounds of 3 passes, load 2–5, binaryen 133. V8 is node 24 through a
runner that exports the start function as `main`; wasmtime is `vl run` on the prebuilt module.
Build is the optimiser's CPU on top of the plain build's 0.08 s.

| build | wasmtime | V8 | build (s CPU) | size (bytes) |
| --- | --- | --- | --- | --- |
| unoptimized | 0.646 | 0.433 | 0.08 | 106,870 |
| `-O`, master → this | 0.594 → **0.514** (−14%) | 0.459 → **0.429** (−6%) | +0.46 → +0.54 | 70,874 → 71,694 |
| `-O3`, master → this | 0.573 → **0.516** (−10%) | 0.461 → **0.439** (−5%) | +0.74 → +0.81 | 63,290 → 63,700 |

`D`'s `struct.new` is gone at both rungs. On V8 this also closes the gap L8 left: `-O`/`-O3` now
run the decoder as fast as the unoptimized module does (0.97–0.99×) instead of 4–5% slower.
`tests/selfhost_native_release_escape_test.ts` pins the shape against a no-step control, and
pins output on identity, aliasing and escaping fixtures.

**Why not the default build.** Every way to get this effect without `-O` was measured on the
same benchmark (ratios to the unoptimized module, same rounds):

| candidate | wasmtime | V8 | build cost | verdict |
| --- | --- | --- | --- | --- |
| (a) a binaryen pipeline in every build: the targeted inlining + `--heap2local` | 0.85–0.88 | 0.93 | +0.13 s CPU native (+160% of this unit's build), +1.0 s with the npm binaryen | binaryen is optional (`vl build` runs without it), the result changes by machine, and it invalidates the `vl-src` rows a trap uses to name its source line |
| (a′) the same inlining without `--heap2local` | 0.92–0.93 | 0.99–1.01 | +0.12 s | same objections |
| (b) emit-time inlining of those helpers, estimated by (a′) | ≈ 0.93 | ≈ 1.00 | none measurable | the only default-path route; a feature in the emitter (a callee's frame, locals and returns inside a caller's), and without scalar replacement it stops at (a′) |
| (c) wasmtime's own inliner (`Inlining::Yes`) | 0.96–1.02 | — | +22% Cranelift CPU on a cold cache (cached after) | drops inlined frames from a trap's backtrace, so `vl run` loses the "vl source frames" lines; −3.3% geomean over `bench/` (i32/i64 accumulators −40%) but ≈0 here, even with the size threshold raised to 200,000 |

So a default-path L4 is emit-time work: (b), plus scalar replacement of the struct itself. B1
("lean on binaryen's Heap2Local rather than hand-rolling SROA") and H4 ("loses Heap2Local
scalarization until `wasm-opt` runs") already name the tension: the native default path never
runs `wasm-opt`. Revisiting B1 for that path is a larger lane than this one, and its measured
ceiling on this benchmark is (a)'s row.

**Resolved (owner, 2026-09-23): `vl build --names -O` keeps function names.** Neither rung
used to pass `-g` to `wasm-opt`, so binaryen dropped the name section the build asked for
(`tests/fixtures/opt-runonce/main-wrapper.vl` at `--names -O` disassembled to `$0`, `$1`, and a
trap printed `<wasm function 32>`). Under `--names` each rung's run now leads with `-g`; binaryen
keeps a surviving function's name through inlining, so a trap names the frame it trapped in (an
inlined callee's work reports as its caller). Without `--names` the argv is the rung's own and
the output is byte-identical: all 86 `bench/` programs, `compiler/entry.vl` and plumb's
`decode-bench`, at the plain build, `-O` and `-O3`.

**The `vl-src` rows are dropped from an optimized build.** They are offsets into the EMITTER's
bytes, and binaryen keeps an unknown custom section with or without `-g` while rewriting every
body under it — so master's `--names -O` already carried them, stale, and a trap printed a wrong
source line (a 700-line program trapping at line 692 read `at 488:5` at `-O`, `at 419:5` at
`-O3`). The host strips the section before the first `wasm-opt` run. Remapping the rows through
binaryen (a source map) is the way to get lines back. `vl build --source-map` now does that
(§"`--source-map` is its own flag, and the map is a side channel", D3561).

**Price, `--names` over the same rung without it** (bytes, all of it the name section): the 86
`bench/` programs +8,837 at `-O` (+9.6%, median +58 per program, range 43–453) and +6,790 at
`-O3` (+12.2%); `decode-bench` 71,694 → 73,189 (+2.1%) at `-O`, 63,700 → 64,890 (+1.9%) at
`-O3`; the compiler 2,147,049 → 2,303,347 (+7.3%) at `-O`, 2,091,456 → 2,241,043 (+7.2%) at `-O3`.
Asked for by the flag, and paid only by builds that ask. `tests/selfhost_native_release_escape_test.ts`
pins names, no `vl-src`, and a named trap frame at both rungs, and no name section without the
flag.

**What was rejected.**
* *Raising binaryen's inline sizes globally* (`-aimfs 60`/`400`). `-aimfs 400` scalarises `D`
  but doubles the module (106,870 → 224,725 bytes) and is 3–6% SLOWER on V8; `-aimfs 60` leaves
  `D` on the heap.
* *`--inlining-optimizing`* instead of `--inlining`: slower to build (1.9 s CPU with the npm
  binaryen) and V8 1.03–1.21×.
* *A pipeline ending in `--vacuum`.* binaryen 130 writes `--heap2local --vacuum` in one run as a
  module wasmtime and V8 both reject ("uninitialized non-defaultable local"); the same two passes
  in two runs are valid. The step avoids it by running the rung's own pipeline, and the host
  still validates every module it writes.
* *An inline hint* (`@metadata.code.inline`): binaryen 133 still ignores it, as L8 found for 130.

## `-O` inlines a small record's producer (2026-09-29) — plumb PL-057/058, owner ruling (B)

**The ruling.** No tuple syntax: a SMALL record returned from a call that does not escape at the
caller is the compiler's to lower without a `struct.new`. The ruling names wasm multi-value
results as the lowering and asked for the cheaper route to be tried first.

**The defect (D3261).** plumb's squad returns a five-field `Quat` from `slerp`, which has three
callers and is binaryen size ~20, over the `-O` rung's always-inline 16. It stayed a call, and a
`return` is a way out of `--heap2local`'s escape analysis, so every call allocated: 100M squads
took 1.77–2.05 s and 270 MB under `vl run` at `-O` (1.76–1.91 s at `-O3`), against 0.57–0.70 s
and 8 MB for plumb's module-globals workaround.

**The rule.** The L4 escape step (`optEscapeChoose`, `compiler/opt_escape.vl`; the host's `escape_inline_choice` until L10 R3) already inlined the callees a
per-call struct is PASSED to. It now also chooses a callee that RETURNS one, on the same bounds
(320 body bytes, no call cycle, the expanded and growth bounds), when:

1. the result is a struct type no field, element, global or table can hold, that takes no part
   in subtyping, and that has at most 8 fields (`ESCAPE_RECORD_MAX_FIELDS`), each a number or a
   reference to a struct — a record, not a list or string wrapper;
2. the callee allocates it, or gets it from a chosen producer (`wrap(k) = mk(k + 1)`);
3. at some caller it stays: that caller hands it to no function that is not chosen and returns
   it only if that caller is itself a chosen taker or a producer found useful. That is a least
   fixpoint, computed by a worklist from callers down to callees, so a chain of producers whose
   top leaks has no useful member and is not copied into every caller.

"Held" now also covers a type some `ref.test`/`ref.cast`/`br_on_cast` targets. A union box
stores its payload in an `anyref` field that names no struct type, so the field scan missed it,
and a producer whose only callers box the result was inlined for no melt (+13–18% bytes, one
module 382 → 886, in review). Getting a record back out of a box needs a cast, so the cast is
the tell.

Producers are found by a worklist up from the ones that allocate, and the choice runs in two
rounds — the second without the producers the first found futile, which drops the takers only
they had made worth choosing. The first version restarted the whole choice after each futile
producer, one per restart on a chain: 20,000 chained producers built in 25 s against master's
3.2 s. It is now 3.1 s, and 3,000 / 10,000 / 20,000-producer chains build byte-identically to
master in the same time.

A caller holding a chosen producer's record counts as allocating it, so a helper it is passed
to (`score(r)`) is chosen by the existing rule. And any tiny loop-free callee (at most
`RUN_ONCE_INLINE_LEAF_BYTES`, no call to a defined function) may be chosen although run-once code
calls it — a producer or a struct-TAKING helper alike — as `optRungScan` already
leaves such a leaf inlinable: its per-call work is too small for V8's baseline tier to matter,
and the top-level loop is where a benchmark calls it.

**Why not the multi-value ABI first.** Inlining gets plumb's shape all the way: the record
version now beats the globals one, because the fields become locals where the workaround pays a
`global.set`/`global.get` per field. The ABI remains the route for what inlining cannot reach —
a producer over the bound (D3262) and a record type some other call site lets escape (D3263,
since `--no-inline` is per callee and the escape test is per wasm type).

**Measured** (100M squads, `-O`, one core, 5 interleaved rounds, load 3–5; wasmtime is `vl run`,
V8 is node 24.11.1 instantiating the module):

| build | wasmtime user s | RSS | V8 CPU s |
| --- | --- | --- | --- |
| record, master `-O` | 1.77–2.05 | 270–278 MB | 0.99–1.29 |
| record, this `-O` | **0.36–0.50** | 8–17 MB | **0.46–0.48** |
| globals `-O` (unchanged, byte-identical) | 0.57–0.70 | 8–16 MB | 0.65–0.79 |
| record, master `-O3` | 1.76–1.91 | 270–278 MB | 0.75–0.82 |
| record, this `-O3` | **0.36–0.37** | 8–16 MB | **0.47–0.49** |

`slerp`'s `struct.new` is gone from both rungs' output (wasm-dis), and the module is 5,942 →
5,893 bytes. A 126-program grid (1–8 fields of mixed f32/i32/f64/boolean and a nested record ×
reads, read-then-escape, stored in a global, passed, returned on, rewritten, called from the
top-level loop × a producer under and over the inline bound) prints the unoptimized build's
output at both rungs, and its record allocations left fall from 206 to 161 of 252 modules: 122
over the bound (D3262), 36 whose record type is stored somewhere (D3263), and 3 nested records'
inner struct at `-O` only, which `-O3`'s second `--heap2local` melts. Byte-identical: all 90 `bench/` programs at both
rungs, `plumb-shape-cost.py`'s two units, and the glob version. A second, 260-program grid from
review (1/3/8/9 fields with and without a nested record × six producer shapes × seven uses ×
seven ways to store the record, one or three callers, exported or not) prints the plain output
at both rungs, with fewer allocation sites in 8 modules and more in none. The compiler at `-O` grows
+0.16% in the same time, and still self-compiles to the seed byte for byte. Without the
field-shape bound, `std:fmt`'s `bnCopy` (an `i64[]` wrapper) was chosen and `map-string` grew
8,395 → 12,165 bytes for no melt; the bound is what keeps a list wrapper out.
`tests/fixtures/opt-escape/record-result.vl` in `tests/selfhost_native_release_escape_test.ts`
pins the melt against the rung's own passes as control.

## `-O` returns a small record's fields as multi-value (2026-10-04) — sunpa, owner ruling (B), D3625

**The defect.** sunpa's fight view made about 2,000 records a frame (12.9 minor GCs a second
against a target under one), from one-line vector and quaternion helpers (`origin`, `qnorm`,
`unit`, `qaxis`, `quatOf`, `cross`, `qrot`, `qmul`, `nlerp`) whose callers read the result
field by field and drop it. The escape step above could not reach them: a module global
(`UP`) and record fields (`Skeleton.rootRotation`, `TwoBone.hinge`) hold both types, so the
per-type test refused every producer (D3263), and where it did inline, a producer with two
results (`unit`) merged them, which `--heap2local` cannot melt (D3625's witness, and D3598).

**The rule.** The step the ruling names, at the call boundary, as a step before the
escape step (`compiler/opt_multivalue.vl` since R5 of the `-O` port; the host's `multivalue.rs` until then). A record is a struct type of 1 to 8 fields,
each `i32`/`i64`/`f32`/`f64`, that no `struct.set` (or atomic write) anywhere in the module
can reach (by type and subtyping component since D3630, below). A producer returns a non-null reference to one; a function gets
a twin per `(field parameters, fields result)` pair a call site asks for. A call calls a twin
when its result reaches only `struct.get`s, a field-only local (every set from a producer, a
`struct.new` or another such local, every get a field use), a field-only parameter of another
call, or, inside a result twin, the exit. A returned `struct.new` is deleted, since its fields
are already on the stack in order; any other returned value is read field by field at the
exit. Everything else keeps the struct: a store, a capture, `==`, a cast, an ordinary
argument, a function value. Chains pass fields through: `qnorm(qmul(qnorm(a), b))` makes no
record at all.

**Why it is sound.** With no write to the shape anywhere, a record cannot change after it is
made, so reading its fields at the call reads what each later `struct.get` would; a value
that reaches only `struct.get`s has no observable identity; and a producer's result is
non-null, so no trap moves. A local whose type is nullable is scalarized only when its first
use is a set in the function's own frame. A function that can leave with its result other
than by `return`/`br`/its end (`br_if`, `br_table`, `br_on_*`, `try`, an indirect tail call,
or a tail call to such a function) gets no result twin. Producers, field-only parameters and
locals are greatest fixpoints, so recursion and mutual recursion are covered.

**Why a host step, not the emitter.** The decision is per call site and needs the call's
operand-stack flow, which wasmparser's validator gives exactly (each op's arity names what it
consumes); in the emitter it would be a new pass over every construct that can deliver a
record. The escape step is already a host step on the same module, and an `-O` build is where
binaryen runs anyway. A `--source-map` build (sunpa's) keeps its map: every row is moved with
the op it names, and a twin gets a copy of its function's rows.

**The bound is eight fields, measured.** The brief asked for four. Past the return registers
each field is a store and a load through a return area, which still beats the allocation:
one producer called from three sites in a hot loop, `-O3`, step off → on, V8 2,000 frames and
wasmtime 4M calls:

| fields | V8 ms | wasmtime user s |
| --- | --- | --- |
| 4 | 45.3 → 11.8 | 0.10 → 0.03 |
| 5 | 48.3 → 15.4 | 0.17 → 0.03 |
| 6 | 47.5 → 20.4 | 0.15 → 0.04 |
| 8 | 69.7 → 25.8 | 0.16 → 0.05 |

Eight is also the size `ESCAPE_RECORD_MAX_FIELDS` already gives this ruling, and plumb's
`Quat` (five fields) is inside it, so D3262 and D3263 close with this. A 4x4 matrix (16) is
out of scope.

**Measured.** sunpa's frame rebuilt over its own `src/pose.vl` and `src/ik.vl` (30 bones: a clip
layer per bone, four `twoBone` limbs, a `fabrik` tail, an aim chain, the per-bone reads of a
draw list), `-O3`, step off → on: **866 → 44 allocations a frame** (the 44 are `fabrik`'s `V3[]`,
which does hold its records); V8 19.4 → 15.1 ms per 2,000 frames and 1,342 → 87 scavenges per
40,000; wasmtime 0.55 → 0.43 s wall per 30,000 frames; the module 17,026 → 18,210 bytes. D3598's
loop: 34 → 5.2 ms per 10M iterations on V8, the hand-scalarized speed.

Correctness: a 1,050-program grid (2-9 fields of every scalar type × seven producer shapes ×
five positions × every use, with and without a field write) prints the unoptimized output at
both rungs, and its non-escaping family's dynamic allocations fall 14,378 → 4,633 at `-O3` with
none rising (what is left: top-level bindings, which are module globals; closures; the
nine-field control). All 3,443 `@run` corpus cases and `bench/` mains at both rungs: the step
rewrote 181, every one prints the plain output; the 48 `bench/` mains and both
`plumb-shape-cost.py` units are untouched and byte-identical (the step costs them 0 ms). The
compiler at `-O`: the step takes 102 ms on its 4 MB, rewrites it, and the result self-compiles
to the seed byte for byte. `--enable-multivalue` is byte-neutral on the compiler at both
rungs. `tests/selfhost_native_release_multivalue_test.ts` pins sunpa's shapes (against a step-off
control), escapes, recursion and the bound; `tests/vl_addr2line_test.ts` a trap inside a twin.

**A write is charged by type index, not shape, when the indices cannot alias (D3630).** Shape
and "outside subtyping" were both proxies for "no write can reach this value". After
re-pinning, sunpa's `V3` still got no twin, for two reasons. First, its in-place 3×f64 records
share V3's shape. Second, the emitter's width subtyping (D622) makes `V3` a subtype of any
`{ x, y }` record in the program. VL emits every struct type into one rec group, and there
distinct indices are distinct wasm types, so the step now asserts that and charges a write to
the written type's subtyping component. A subtype's value stands where its supertype is
expected, so a write through either reaches both. A module whose struct types span several
groups keeps the shape rule. `$VL_MV_EXPLAIN=1` prints each type's and producer's verdict,
for consumers to find their own disqualifier.

## `-O` takes a record argument apart up to 64 fields, and an `if` that chooses a record (2026-10-06) — sunpa, D3754, D3766, D3767

**Arguments get their own bound.** The eight-field bound above was set for results, where each
field past the return registers goes through a return area. A parameter has no such area: its
fields are ordinary arguments. A record ARGUMENT is now 1 to 64 fields (`MV_ARG_MAX_FIELDS`),
each a number or a reference, and a result keeps eight numeric fields. A reference field is
passed on as the reference, so identity holds; the never-written rule is unchanged, so its
value cannot change while it is read early. A twin takes at most 128 parameters
(`MV_TWIN_MAX_PARAMS`; V8 accepts 1,000), bounded per function when its field-only
parameters are chosen, so no call site can widen a twin past it. The step validates its own
output and keeps the input when that fails: a bad rewrite costs an optimization, not a build.

**The bound is where the gain falls off, measured.** An N-field `f64` record built per call at
two sites and passed to a callee too large to inline that reads every field, 6M calls, `-O3`,
step off → on: V8 1.48x at 8 fields, 1.61x at 16, 1.70x at 24, 1.67x at 32, 1.50x at 48, 1.55x
at 64, then 1.41x at 96 and 1.29x at 128; wasmtime 1.97x at 8 and 16, 2.03x at 32, 1.80x at
64, 1.77x at 96, 1.61x at 128. It never reverses, but past 64 each step costs more than it
saves relative to the allocation, and sunpa's widest record (36 fields) is well inside. A
callee reading 5 of the fields gains at every width, since binaryen drops unread parameters.

**A reference field to a struct nothing writes keeps its record whole for a small callee.**
A value union's box is `{ tag, payload }`, the payload a box of its own. Passed to a callee of
at most `ESCAPE_INLINE_MAX_BYTES`, the escape step inlines it and `--heap2local` removes both
boxes; taken apart here, the payload box would still be made. The first cut missed this and
sunpa's sound table made 12,800 more boxes through a `toString` twin that was no longer
inlined. For a larger callee both are allocated without the step, so taking it apart still
saves one.

**An `if` that chooses a record leaves its fields (D3766).** sunpa's IK passes
`if pb < 0 { sk.rootRotation } else { quatOf(g[pb]) }` to a field-only parameter, and its legs
choose `if d0.z < d1.z { d1 } else { d0 }`. The step followed a record from its maker to its
use and an `if`'s `end` was neither, so the producer arm allocated. A non-null single-record
`if` that no branch targets is now a merge: when its value reaches a field use, its block type
becomes multi-value and each arm leaves fields (a twin call, a deleted `struct.new`, a
scalarized local's slots, or a stored record read at the arm's end). Reading early is sound
for the reason every twin is: nothing writes the type.

**A local handed to a result twin's fallback is a field use (D3767).** `unit(v, fallback)`
returns `fallback` unchanged, a field use only in its result twin. A local passed there at a
call whose own result is held as fields always reaches that twin, so it is held as fields too.

**Measured on sunpa** `f81a945` under `feet-test` (10,938 frames), `-O3`, master → this:
**413.4 → 396.5 `struct.new` a frame**: `qnorm.mv` 3.85 → 0, `cylAlong` 26.4 → 17.6, `unit.mv`
10.9 → 9.1, the anim `Item` 1 → 0. Feet and gait outputs are byte-identical. What it did not
reach is filed: the game-side `Item` is written elsewhere (D3765, a decision on fresh
arguments), a stored record read whole (D3753) and a cache list (D3752).

## `-O` stores a never-written small record inline in its parent (2026-10-05) — sunpa SP-039, D3678

**The defect.** A store into a record field (`j.rot = qnorm(…)`) kept a fresh `Q` box per
store, and the multi-value step above cannot remove it: a store is not a field use. Slice S1
of `docs/internals/inline-records-design.md`.

**The rule.** A host step before the multi-value step (`scripts/vl-host/src/inline.rs`, since deleted)
replaces a struct field of record type `V` with `V`'s fields when nothing can tell a shared
box from a copy: `V` is never written (the multi-value step's charge, D3630), no `ref.eq` or
`extern.convert_any` can see it, it is a leaf of the subtyping order, and no value crossing
the module boundary can reach it (every type reachable from an import, export, exposed table
or tag, through fields, elements and signatures; a reachable abstract `any`/`eq`/`struct`
refuses every record some op hands to such a place, as a union box's payload). Following
fields is the conservative default the design review asked for: a JS host cannot read a
struct's fields, and sunpa pays for it (below). The owner ruled it out as the default the
same day (next paragraph). A parent must be made by `struct.new` (not `new_default`), in a
function body or in a global's initializer whose record operand is itself a `struct.new` (D3679).
It is never made atomically, must not cross the boundary itself, and must
lay the field out as its sub- and supertypes do. Every store must be non-null by type; a
nullable record local that validates as non-null is declared so first.

**Why a cost rule, not just a soundness rule.** A read that needs the whole record re-boxes,
which allocates where sharing the box did not: sunpa's `Skeleton.rootRotation` is stored once
and read whole every frame. So a field is inlined only when every read is free — field-read,
held in a once-set local that is only field-read, or passed to a parameter the multi-value
step takes as fields. That makes the step never add an allocation, at the price of D3680 (a
whole read returned to a field-reading caller is free too, and not yet counted so).
`$VL_INLINE_REBOX=1` lifts the rule so a grid can grade the re-box path.

**Why the host and not the emitter.** The design's table: one module rewrite against ~500
emitter field sites, and a failure mode of "the input is kept" against check-clean invalid
wasm. Validation does not catch a shifted index that still type-checks, so every fixture
grades by output, and the step was swept over the 4,514 `tests/cases` programs (104 changed
by default, 119 with the cost rule lifted, at the store and at the spill path: all agree).

**Measured.** sunpa's feet check (8,394 posed characters), output identical: `Q` boxes
78,441 → 53,275 (9.3 → 6.3 per character). `V3` stays at 106,805 under the default rule,
because the export `animationReady` returns a record with a `V3` field to JS; with
`$VL_INLINE_BOUNDARY=direct` it falls to 89,937 (12.7 → 10.7).

**The boundary is the signature (owner ruling 2026-10-05, §6 Q2; D3718).** A record's layout
is not part of a module's boundary. Only a type a boundary signature names keeps its layout
and identity, because a JS host can hold that object but cannot read a struct's fields; a
record nested in one (a field, a list element, a union box's payload) may be inlined. A
value handed to an `any`/`eq`/`struct` place is still refused while such a reference crosses
a signature, since JS may then hold that very object. The conservative rule stays available
as `vl build --stable-layout`, for a unit linked wasm to wasm or read field by field (the
owner's (C), "unless C is easy": it was, the step already had the mode). The env knob is
retired, since a flag is the supported spelling and two would drift. sunpa's feet check on
`ce4e1c3`: `V3` 106,981 → 90,113, feet and gait output identical, and the
`--stable-layout` module equals master's byte for byte apart from its map's file name.

**Lists too: slice S2 (2026-10-05; D3681).** A `V[]` of such a record, its fields one number
type, is flattened to one array of those numbers at `n` times the length
(`scripts/vl-host/src/flat.rs`, since deleted, run on S1's output; inline-records-design.md §7). Map value
lists share the backing type and go with it. A list made by `filled(n, v)` (`array.new`) stays
boxed: its slots share one box, so flat it would be `n` copies of the fields, `n` times the
memory, past V8's array-length cap at `filled(40000000, q)` (review of the S2 PR). Three
choices worth keeping:
* **Every index is clamped, not trusted.** `i * n` wraps for an `i` the original would have
  trapped on, and a wrapped index can land in bounds, reading a wrong element where the boxed
  list trapped. So `x` becomes `select(x * n, -n, x <u ⌊(2^32 - n)/n⌋ + 1)`. VL's own indices
  are already bounded by the list's length, but the step cannot see that from wasm, and the
  select costs 13–16% of a flat read (D3720).
* **The cost rule is S1's plus a read budget.** No read may add an allocation, and reads may
  come to at most six whole elements per store site: on V8 a store saves what 6.5 flat element
  reads cost over boxed ones (wasmtime 70). Iterate-only over a flat list is 1.6x slower on V8,
  so a list filled once and read every frame regresses, and the static count cannot tell
  (D3720). One whole read anywhere keeps every list of that record boxed (D3719).
* **A nullable local is proved non-null by dataflow, for S1 too.** VL declares many record
  locals `(ref null V)` because they are set in a nested block, and validating a tightened
  local fails there. A forward pass over each body (a loop starts without the locals any set
  inside it may null) shows which reads hold no null; a store casts such a read with
  `ref.as_non_null`, which never traps. A `(V | null)[]` still stores real nulls and stays boxed.

sunpa `ce4e1c3`'s feet check: `Q` boxes 601,198 → 37,120, feet and gait output byte-identical.
Graded by output at `-O`/`-O3`, default, re-box-forced and spill-forced, over the `flat-*`
fixtures and every `tests/cases` program the step touches.

## `-O` inlines leaf helpers (2026-09-23) — plumb PL-027

**The defect.** Binaryen inlines a function with several callers only when its size is at most
`--always-inline-max-function-size`, which is 2 at `-O`; `-O3` also inlines a "lightweight"
function (no loop, no call) up to 20. Transliterated code reaches registers and guest memory
through helpers a handful of instructions long — `rg(i) = __load_i64__(CTX + i * 8)` (binaryen
size 6), `sr(i, v)` (7), `st8(a, v)` (5 instructions, which binaryen measures at 4 or less) — so at `-O`
every use stayed a call: 14,906 calls in plumb's
`chunk_543`, 3,993 to `sr` and 3,966 to `rg`, and 13.6% of plumb's V8 profile. V8's own wasm
inliner does not rescue them in a function that large. `-O3` inlined them all, at +14% size and
+10% build time over `-O` in plumb's measurement.

**The rule.** The `-O` rung passes `--always-inline-max-function-size 8` ahead of `-O`
(`OPT_PASSES` in `compiler/opt_scan.vl`). `-O3` is unchanged. The run-once marks of lane
L8 still apply, because `--no-inline` wins over the size. A function of size 8 or less has no loop
and is well under L8's 160-byte leaf bound, so L8 marks one only when it calls a defined function,
and then the mark keeps it out of run-once code as before. The L4 escape step is separate and runs
first, as before. `tests/fixtures/opt-leaf/leaf-helpers.vl` shows both at once: its helpers inline
into `step`, and `step`, called from the top-level loop, stays out of the start function.
`-O3` keeps binaryen's always-inline size of 2 and inlines leaves through its size-20
"lightweight" rule instead, which excludes a function that makes a call; so a size-3-to-8
function that calls another is inlined at `-O` and not at `-O3`. On `chunk_543` `-O3` still
leaves fewer calls (2,640 against 2,684).

**Measured.** binaryen 133, load 6–20. Sizes in bytes; calls counted in a `--names` build's
disassembly; optimiser CPU is `wasm-opt` alone on the plain module, median of 3.

| `-O` with size | `chunk_543` bytes | its calls | its optimiser CPU | compiler bytes | compiler optimiser CPU | 86 `bench/` bytes (changed) |
| --- | --- | --- | --- | --- | --- | --- |
| 2 (was) | 327,007 | 14,906 | 2.64 s | 2,147,110 | 23.3 s | 91,746 |
| 4 | 331,260 | 11,081 | 2.83 s | 2,148,813 | 24.3 s | 91,679 (7) |
| 6 | 353,240 | 6,722 | 3.10 s | 2,154,140 | 25.0 s | 91,629 (11) |
| 7 | 373,151 | 2,684 | — | 2,160,289 | — | 91,629 (11) |
| **8** | **373,151** | **2,684** | **3.25 s** | **2,167,299** | **25.9 s** | **91,629 (11)** |
| 12 | 373,961 | 2,646 | — | 2,195,206 | — | 91,629 (11) |
| `-O3` | 373,978 | 2,640 | 4.64 s | 2,091,517 | 43.5 s | 55,858 |

Runtime, CPU seconds, median of 5 interleaved rounds. V8 is node 24 through a runner that exports
the start function as `main`; wasmtime is `vl run` on the prebuilt module. plumb's units import
the rest of the game and cannot run alone, so `leafbig` is a generated stand-in: one function of
500 transliterated-style blocks (4,000 helper calls) called 100,000 times from a loop.

| program | engine | size 2 (was) | 4 | 6 | **8** | `-O3` |
| --- | --- | --- | --- | --- | --- | --- |
| `leafbig` | V8 | 0.88 | 0.52 | 0.26 | **0.14** | 0.15 |
| `leafbig` | wasmtime | 0.63 | 0.32 | 0.20 | **0.06** | 0.06 |
| `decode-bench`, 3 passes | V8 | 1.33 | 1.34 | 1.30 | 1.35 | 1.36 |
| `decode-bench`, 3 passes | wasmtime | 1.65 | 1.52 | 1.61 | 1.59 | 1.58 |
| `buffer-view-bounds/axpy-buf` | wasmtime | 1.21 | 1.22 | — | **0.46** | 0.43 |
| `buffer-view-bounds/rows-buf` | wasmtime | 1.03 | 1.02 | — | **0.39** | 0.36 |
| `buffer-view-bounds/scale-buf` | wasmtime | 0.72 | 0.74 | — | **0.33** | 0.30 |
| the compiler, building `chunk_543` | wasmtime | 1.92 | 2.01 | — | 1.90 | 1.98 |
| the compiler, 5 sources ×20 | V8 | 1.21 | 1.20 | — | 1.22 | 1.24 |

The three `buf` kernels are flat on V8, and so is the small-function twin of `leafbig` (0.22 s at
every size), while `leafbig` itself is 6x: V8's own wasm inliner covers a small caller and runs
out in a large one, which is plumb's case. Of the other eight `bench/` programs that change,
seven are byte-identical between sizes 4 and 8 and move within the noise those identical pairs
show (up to ±25% at this load); `algorithms/dispatch-table` reads V8 0.44 → 0.38 s, wasmtime flat.

**Why 8.** Size 6 catches `rg` but not `sr`, and leaves 6,722 calls in the unit; 7 and 8 build
`chunk_543` byte-identically and reach `-O3`'s call count within 44 calls and `-O3`'s speed on
the stand-in. 8 is taken over 7 for one node of margin — a helper that masks its result, such as
`rg(i) & M32`, is 8 — at +7 KB on the compiler. 12 buys 38 more inlined calls for +28 KB. The
unit's size cost is the inlining itself: `-O3` is the same size.

**Price.** Where leaf calls are dense the module grows to `-O3`'s size (`chunk_543` +14.1%);
elsewhere it is small (the compiler +0.94%, `decode-bench` +21 bytes, the 86 `bench/` programs
−117 bytes in total). The optimiser costs +23% CPU on `chunk_543` and +11% on the compiler, where
`-O3` costs +76% and +87%.

**What was rejected.**
* *`--one-caller-inline-max-function-size`.* Binaryen already inlines every single-caller
  function at `-O`, which is what L8 had to restrain; the leaf helpers have thousands of callers,
  so this option cannot reach them.
* *`--flexible-inline-max-function-size` at `-O`.* Binaryen consults it only at `-O3` or above.
* *A much larger size.* L4 measured `-aimfs 400` doubling `decode-bench` and costing V8 3–6%;
  12 already buys almost nothing over 8 here.

PL-053 later raised the size to 16, for a helper whose fast path branches to a slow call (the
next section).

## `-O` inlines a fast path that calls out to a slow one (2026-09-28) — plumb PL-053

**The defect.** plumb does every float operation through a helper that reproduces x86's NaN:
`function fmul32(a: f32, b: f32): f32 { const r = a * b; if r != r { nan32(a, b) } else { r } }`,
where `nan32` picks the first NaN operand, quieted, else `0xffc00000`. Binaryen sizes that helper
at 11, or 12 in the `if r != r { return nan32(a, b) }; r` form plumb's `rt.vl` uses, just over
PL-027's size of 8, so at `-O` every float operation in a translated unit was a call: 5,692 of
them in `chunk_464`. V8 does not inline them in a function that large either; in plumb's Chrome
profile `fmul32` alone was 1.18% of the game worker's ticks and `fsub32` 0.51%. plumb measured
binaryen's `--always-inline-max-function-size=16 --inlining-optimizing` run after `vl build -O`
on every unit: +2% size (164.4 → 167.6 MB) and Mac Chrome 272 → 309 fps.

**The rule.** The `-O` rung's size goes from 8 to 16 (`OPT_PASSES` in
`compiler/opt_scan.vl`). `nan32`, at about 20, stays a call: the fast path is inlined and
the slow path is not. L8's run-once marks still win, and `-O3` is unchanged.

**What was rejected.**
* *Partial inlining* (`--partial-inlining-ifs`, `-pii 1` and `3`). Binaryen splits only a
  function whose body STARTS with the `if`; this one starts by computing `r`, so it inlines
  nothing here (0 of 601 calls in the stand-in), at every setting measured.
* *12.* The smallest size that inlines both forms of the helper. It builds the float-heavy units
  as 16 does, and the compiler 1.0% smaller. 16 is what plumb measured end to end, and leaves
  room for a helper one or two nodes larger (an extra operand, a mask on the result).
* *A host step that inlines only "fast path plus a call" functions.* The host can already force
  exactly chosen callees inline (lane L4's renaming step), but that costs a second `wasm-opt`
  run over each 2 MB unit, while the plain size costs the compiler 2.3% and plumb's units
  without float helpers under 1.3%.
* *An `inline` hint on a function.* A language change; left to the owner (PL-053's report).
* *The same size at `-O3`.* `-O3` inlines a "lightweight" function up to 20, but a function
  that makes a call is not lightweight, so `-O3` also keeps `fmul32` a call (5,692 in
  `chunk_464`). plumb builds at `-O`; changing the release rung is a separate measurement.

**Measured.** binaryen 133 (130 inlines the same sizes). Sizes in bytes of a `--names -O
--import-memory` build, as plumb builds its units; optimiser CPU is `wasm-opt` alone at load
3–24, so read it as noise within ±10%.

| `-O` with size | 8 (was) | 12 | **16** |
| --- | --- | --- | --- |
| plumb `chunk_464` (most `fmul32` uses) | 275,874 | 412,722 | **412,722** |
| its calls to `f{add,sub,mul,div}{32,64}` | 5,692 | 0 | **0** |
| plumb `chunk_448` | 264,303 | 348,715 | **348,672** |
| plumb, every 64th unit (10), bytes | 2,594,630 | 2,680,920 (+3.33%) | **2,688,466 (+3.62%)** |
| the same 10, optimiser CPU / largest RSS | 20.1 s / 68 MB | 20.8 s / 69 MB | **20.6 s / 73 MB** |
| the compiler, `-O` bytes | 2,690,477 | 2,723,319 (+1.22%) | **2,751,172 (+2.26%)** |
| 90 `bench/` programs, bytes (changed) | 103,443 | — | **105,537 (3)** |
| `plumb-shape-cost.py`'s two units | — | — | **byte-identical to 8** |

Eight of the ten sampled units change by under 1.3%; the growth is in the float-heavy units
(`chunk_448` +32%, `chunk_464` +50%), and it is the inlining itself. plumb's whole game grew 2%.

Runtime, CPU seconds, median of 7 alternating rounds at load 2–4. V8 is node 24 instantiating
the module; wasmtime is `vl run` on the prebuilt module. The stand-ins are verbatim copies of
plumb's helpers called from a kernel: `big` is one function of 600 helper calls run 10^6 times,
`small` one of 9 calls run 10^8 times.

| program | engine | size 8 (was) | **16** | `-O3` |
| --- | --- | --- | --- | --- |
| `big` | V8 | 0.769 | **0.686** (−11%) | 0.807 |
| `big` | wasmtime | 0.670 | **0.690** (+3%) | 0.720 |
| `small` | V8 | 0.555 | **0.550** | 0.559 |
| `small` | wasmtime | 0.910 | **0.560** (−38%) | 0.920 |
| `bench/` `binarytrees`, `struct-alloc`, `fib` (the 3 that change) | both | — | flat within noise | — |
| the compiler building `chunk_543` | wasmtime | 1.54 | **1.51**, identical output | — |

V8's own inliner covers the small kernel and runs out in the large one, as PL-027 found; plumb's
frame rate is the large case. Neither the seed nor its size gate moves: the seed is built without
`-O`.

**Correctness.** Inlining must not move a NaN's bits. `tests/fixtures/opt-leaf/nan-exact.vl`
runs every helper over signalling and quiet NaNs with payloads on either side, `Inf - Inf`,
`0 * Inf` and ordinary operands, in both operand orders; its 72 expected lines were checked
against an independent numpy model of the x86 rule, and `-O` must print them exactly, with every
helper inlined and `nan32`/`nan64` still called. The -O output under binaryen 133 and under V8
prints the same.

## `-O` skips `ssa-nomerge` for a function over 8,192 sets (2026-09-24) — plumb's tail units, D2336

**The defect.** After #3108 and #3112, plumb's rebuild was set by its tail: 23 of 625 units
over 10 s, `chunk_335` at 45.8 s wall inside a `-P12` run. Every one of the five slowest was
binaryen, not the compiler (`VL_PROFILE`, 335: compile 1.3 s, `wasm-opt` 16.1 s), and every
one holds a translated function of 10,000–28,000 `local.set`s. `ssa-nomerge` gives each of
those sets a local of its own; `coalesce-locals` then crosses binaryen's 8,192-local limit for a
dense interference matrix and does its N² pair loop in a hash map, `code-pushing` pushes the new
single-assignment locals and re-walks the rest of the block per `if`, and `inlining-optimizing`
re-runs all of it after inlining the PL-027 leaf helpers. D2336 has the per-pass readings.

**The rule.** The host adds `--skip-pass=ssa-nomerge` to either rung when some function of the
rung input holds more than 8,192 `local.set`/`local.tee` (`SSA_SPLIT_MAX_SETS` in `compiler/opt_scan.vl`). The count is an
upper bound on the locals `ssa-nomerge` can make, so a module under the bar can never reach the
hash-map matrix through it, and such a module gets exactly the pass list it had.

**Measured.** binaryen 133, `BINARYEN_CORES=1`, `--names -O --import-memory`, before = master
host and seed, after = this rule and D2335, CPU min of 2 interleaved at load 3–7:

| unit | largest function's sets | before | after | size |
| --- | ---: | ---: | ---: | ---: |
| `chunk_335` | 19,902 | 12.8 s | **3.7 s** | +0.08% |
| `chunk_334` | 21,661 | 13.2 s | **6.5 s** | +0.07% |
| `chunk_568` | 16,966 | 15.0 s | **6.2 s** | +0.7% |
| `chunk_393` | 22,917 | 11.9 s | **8.3 s** | +0.2% |
| `chunk_101` | 17,781 | 10.1 s | **7.2 s** | +0.07% |
| `chunk_0` (median) | 253 | 3.66 s | 3.64 s | +0.02% |

Of the 615 units in plumb's tree that day, 27 hold a function over the bar (counted from source
assignments, which matched the emitted set count exactly on the units checked).

**Runtime.** No `bench/` program and not `tools/decode-bench.vl` has a function over the bar:
all 48 build byte-identical at `-O`. For the units that change there is no runnable unit (they
import the rest of the game), so the stand-in is one generated function of 12,000
transliterated-style blocks (registers as `i64` lets, `{ const m = …; st64(m, r) }` blocks,
flag updates, labelled blocks left by `break`, register spills around calls), called 400,000
times: V8 3.12 → 3.11 s, wasmtime 5.18 → 4.86 s, min of 3 interleaved, same stdout. Its build
went 25.9 → 5.5 s.

**What was rejected.**
* *Skipping `ssa-nomerge` everywhere.* It is 7–30% off `wasm-opt` on ordinary units too, at
  ±0.5% size, but every `-O` output in the tree would change for a pass whose runtime effect
  on small functions was not measured here. The bar keeps the change to the modules that pay.
* *Capping inlining into huge functions* (`--inline-max-combined-binary-size`). It removes the
  re-optimisation, and with it PL-027's inlining of `rg`/`sr` into exactly the functions that
  call them most: 6x on V8 in the leaf stand-in of that section.
* *Inlining the leaves before `-O`* (`--inlining` first). The helpers only reach size 8 after
  the first function pipeline, so the early pass inlined nothing and `-O` cost the same.
* *Reusing locals across sibling blocks in the emitter.* `ssa-nomerge` splits them again: the
  count it creates is set by the writes, not by the locals it is handed.

## A string-literal type reps as the atom wherever it lives, and a `const` bound to a literal has its type (owner, 2026-09-23) — D2150, D2156, D2157

*The owner's two rulings: "comparing two string literals should be allowed, even if in objects,
but requires O(1)", and `const Z = "zz"` infers `"zz"`, not `string`.*

**THE REP FOLLOWS THE MEMBER SET, NOT THE SPELLING.** A literal union's type did not carry its
rep: a declared `type K = "a" | "b"` was the interned i32 atom, an inline `"a" | "b"` at a field,
parameter, return, local, global, capture or type argument was a string ref compared with
`__str_eq__`. The emitter decided by arena identity (`tyIsLitUnionAlias`), and an inline set was
a fresh index nobody registered. The rule now is one sentence: **a string-literal set reps as the
atom at every position, however it is spelled.** It is built by making the inline spelling an
alias rather than by teaching every consumer a second rep: the checker registers each inline set
as a hidden alias `#luN` when it first resolves one (`annUnionInnerTy`), and writes a
`UnionDecl` for each into the program before canon, so the emitter's passes that walk
declarations see it exactly as they see a written one. `#` is not an identifier character, so
the name cannot collide, and `demangleMsg` renders it as its member set, so no user reads it.
The registry is indexed by member set, so a lookup costs a key, not a scan.

**THE CHECKER DOES NOT COLLAPSE A MINTED SET ONTO THE ALIAS.** A join, a narrowing or a generic's
`T | "b"` substituted at a pin keeps its own arena index. The pin case decides it: the instance
returns the `string` its pinned `T` is, so the call's recorded type must be a set the emitter
reads as a string and narrows at a literal-typed destination. Where one question needs the member
set (a function whose inferred return is a join equal to an alias's set), the emitter asks the
member-set predicate `litUnionAliasNameOfTy` rather than the index.

*Alternatives.* Teaching each of the ~40 name- and index-keyed rep sites the inline set (the
litunion-compact-rep-design.md route) is the same change spread over every consumer, with the
cross-module and mono-pin spellings each a place to miss. Keeping the string rep and pricing its
compare by member length meets neither ruling.

**Every alias defect was an inline one waiting.** Making inline sets aliases exposed five
defects the written alias already had (D2151–D2155): a row twin claimed by a `{f: "x"}` literal,
a specialised function-value call, an inferred return whose set equals an alias, `is string`
over a pinned atom, and two unions' arms folded onto one heap. Each is closed at its alias
spelling, which is where it was reachable before.

**A ONE-LITERAL TYPE IS ONE VALUE, so its compares need no read.** A bare `"z"` stays a string
ref (its rep is not in question: no second value exists), and `==`/`!=` against one folds to a
constant beside another literal, or to the member's atom id beside an atom, after both operands
evaluate for their effects. Equality of two literals is by decoded value, never by lexeme, so an
escape and the character it spells agree.

**`const Z = "zz"` HAS TYPE `"zz"`, AND IT WIDENS WHERE IT IS STORED.** After TypeScript's
widening literal: the type is minted fresh per binding and flagged, kept wherever the value is
read, and widened to `string` where it is stored somewhere reassignable — a `let`, a list or
object literal, a type argument, an operator operand, the element an empty container pins from
it — and the widening is structural, through joins, function results, lists and maps. A
function's inferred return widens as well. Where the value flows into a literal-typed destination
(an argument, a binding, an annotated list or object literal element) it is taken at the literal
type it has, and a `const` bound to a join of constants keeps the join's literal set. Without the widening,
`let s = Z; s = "other"`, `[Z].push("w")` and `wrap(Z).push("other")` all stop checking. The
recorded node type is the widened `string`, so no emitter classifier sees a literal it never
saw before; `nodeWideStrLitText` is the one question the literal answers. Scope, as ruled: a
`const` of a string literal. A `let` keeps `string`; a numeric `const` is unchanged. This
section first left `const MODE = "debug"; if MODE == "release"` a false test rather than an
error; the owner reversed that the same day — see "A `const` literal is never compared with a
literal it cannot equal" below.

**One predicate for type and rep.** The getter contract prices a compare of two tag operands at 0
through `nodeCmpsByTag`: a string literal, a value typed as one literal (`tyIsOneStrLit`, the
same predicate the emitter's fold reads), or one whose type reps as the atom (`tyLitUnionAliasIx`,
the predicate the rep layer assigns the valtype from). A compare the contract prices at 0 is one
the emitter lowers to one `i32.eq` or a constant.

**Not decided here.** A string-literal member of a MIXED union (`"a" | i32`) still boxes its
member string, and its compare still calls `__str_eq__`; changing that is the tag-scheme ruling
litunion-compact-rep-design.md §7 leaves open. A string member read on a multi-member set
(`k.length` over `"a" | "bb"`) is still refused: it would need the atom widened first.


## A `const` literal is never compared with a literal it cannot equal (owner, 2026-09-23) — D2198

*The owner's ruling: take the TypeScript approach. `const MODE = "debug"; if MODE == "release"`
is refused, like the declared case, with a message that suggests declaring the domain.*

**THE RULE.** A compare (`==`, `!=`) or an `is "lit"` test is refused when one side is a `const`
bound to a string literal — or to a join of such constants — and the other side is a string
literal, a declared string-literal type, or another such `const`, and the two share no member:

    MODE is always "debug" here, so this comparison is always false. If MODE can take other
    values, declare them: const MODE: "debug" | "release" = "debug"

The suggested declaration is the constant's own value plus every member of the other side, so the
other side is a subset of it and the compare the author wrote then checks. `!=` says "always
true". `const MODE: string = "debug"` is the escape to full flexibility, which is why a `string`
annotation on such a constant is no longer reported as a redundant annotation — deleting it, as
that hint and its quick fix said to, now changes what the program means.

**THE PRECEDENT.** TypeScript refuses `const MODE = "debug"; if (MODE === "release")` with
"This comparison appears to be unintentional because the types '"debug"' and '"release"' have no
overlap" (TS2367), for the same reason: a `const`'s literal type is exact, and a compare that
cannot hold is almost always a typo (`MODE == "relaese"`) or a stale branch. VL already refused
it for a DECLARED literal type (`k: "a" | "b"; k == "c"` is "not a member of the union"); leaving
the inferred case silent made the annotation the only thing standing between a typo and a dead
branch. The cost is a small departure from "VL does not require annotations": a configuration
constant compared against its alternatives must declare them. Accepted for this corner case.

**WHERE IT STOPS, AND WHY.** Only where both sides are string-literal sets known at check time.
A side typed `string` (a parameter, a runtime value, `const S: string`), a `let` (which widens to
`string`), a nullable literal type (already refused by the compare's own rule), and a mixed union
(`"a" | i32`) are untouched. A literal spelled with an escape (`"a\nb"`) is never called disjoint,
because membership compares lexemes and an escape and the character it stands for are one value.
`match` has no arm to refuse: its scrutinee may not be a string, so a `const` string literal
cannot reach an arm pattern. `is string` over the constant reads it as the `string` it is, as
every operator does, rather than refusing it as a type that "can never match".

## `vl run` starts the GC heap at 256 MiB, and no host-side policy can be adaptive (2026-09-23) — plumb PL-014 lane 1

#3022 started `vl run`'s GC heap at 64 MiB. plumb's decoder still spent ~45% of its time on
wasmtime re-copying a 5.6 MB live set 89 times per pass (`docs/internals/perf/decode-bench-gap-2026-09.md`
§3 A1). `vl run` now starts at 256 MiB, `vl run --batch` stays at 64 MiB, `vl test` at 8 MiB per
worker, and `$VL_GC_HEAP` overrides all three. Measurements: `docs/internals/perf/gc-heap-policy-2026-09.md`.

**Why a fixed size and not a survivor-aware one.** The right policy grows the heap when a
collection's survivors are a large share of the semispace, so memory follows the live set rather
than total allocation. wasmtime 47 gives a host nothing to build that from: no collection callback,
no public live-set size, no way to request growth (`GcHeapOutOfMemory::new` is crate-private), and a
limiter that can only veto. The one route that works is an epoch callback allocating a host-side
balloon, and epoch interruption alone cost 11–16% CPU on the decoder, more than the growth bought
back. So the fix that belongs upstream is filed upstream (draft:
`docs/internals/perf/wasmtime-copying-heap-growth-issue.md`), and the host picks the one number it
controls.

**Why 256 MiB.** Decode CPU stops falling there: 1 pass 0.86 → 0.68 s (−21%), 3 passes 2.60 →
1.92 s (−26%). 384 and 512 MiB measure the same as 256. The price is memory the program touches,
never its live set: a program that allocates less than the heap in total pays nothing (hello and a
2 M-allocation program are unchanged). One that allocates more commits up to 256 MiB and pays ~40 ms
of page faults for it (a short heavy allocator: 73 → 270 MB, 0.08 → 0.12 s wall).

**The container cost.** Committed memory is what a cgroup counts. Under `MemoryMax=200M` or
`256M`, a program with a tiny live set and 20 M allocations is OOM-killed (rc 137) at the 256 MiB
default and runs at `VL_GC_HEAP=64M`, which `vl help run` says. A follow-up could cap the default
at a fraction of the cgroup limit (`/sys/fs/cgroup/memory.max`).

**Why `--batch` and `vl test` stay small.** Both make a fresh store per case or worker, so the
fault cost is paid per store: a 48-case batch went 0.87 → 1.26 s wall at 256 MiB, and a 12-file
`vl test` at 64 MiB per worker commits 823 MB against 134 MB at 8 MiB.

**Why an environment variable.** `run_cmd` parses `vl run`'s flags in Rust, so a flag was possible.
An environment variable was chosen because it matches `$VL_GC`, the other collector dial, and
because it reaches every path that builds a user-program engine: `vl test`'s workers, `--batch`, and
a `vl` started by a script or a child process, none of which a `vl run` flag would reach. It is also a
tuning knob that never changes what a program means, which is what this host keeps in the
environment. A value that does not parse, or is not UTF-8, is a hard error.

**Revisit** when wasmtime grows a copying heap by survivor share: the default can then come back to
64 MiB or below and take the RSS price with it.


## A float literal is not a type; an integer literal type stays distinct from a float (owner, 2026-09-23) — D2221

*The owner's ruling: remove float literal types (option c), and keep integer literal types
distinct from floats (option b).*

**THE RULE.** A float literal in a type position (`2.0`, `1.5`, `1e3`) is refused by `vl check`
in every position that takes a type: a parameter, a return, a union member, an alias, a generic
argument, an array element, a map value, a field, an `is` test, an `as`/`as?` target. The message states the rule and
the fix:

    a float literal cannot be a type: float equality is not set membership (`-0.0 == 0.0`, NaN
    never equals itself, and rounding makes different spellings one value), so no `is` or `==`
    could test the set it names. Write `f64` (or `f32`), or the integer literal `2` if an
    integer was meant, in place of the float literal `2.0`

A whole-number spelling names its integer; any other names "an integer literal". Float VALUES
are untouched: a float literal expression has no literal type at all, so `const X = 2.5` is an
`f64` (the const-literal inference of D2157/D2198 is string-only and stays so), and neither the
impossible-compare refusal nor the `is`-overlap narrowing (D2205) has a float case left to meet.

**THE PRECEDENT.** Python's PEP 586 (`Literal[...]`) admits ints, strings, bytes, bools, enums
and `None`, and deliberately excludes floats, for the reason above: a literal type is a set whose
membership is decided by equality, and float equality is not an equivalence on spellings. `0.0`
and `-0.0` are equal and distinct; `NaN` is a member of no set, itself included; `0.1 + 0.2` is
not `0.3`, and `1e0` and `1.0` are one value under two lexemes. A test against such a set cannot
be both total and honest — D2221 was the concrete failure (`n: 1 | 2.0 | 3; n is 2.0 | 3` answered
`false` for every value).

**INTEGER LITERALS STAY DISTINCT FROM FLOATS.** `1 | 2 | f64` holds the integer `2` and the float
`2.0` as different members; `is 2` dispatches on the member's rep before comparing values, so it
holds for `2` and not for `2.0`. Nothing in the fix needed changing for that once the float
literal member was gone: D2221's wrong answers were all the float member's membership compare.

**THE MECHANISM, AND ONE REFUSAL SITE PER ROUTE.** The refusal banks its sentence on the
unknown-type reason wire (`unkTyClash`, as `u8` does) at both annotation routes — the spelling
tree and the name — so the positioned caller reports it once and nothing downstream sees a
half-resolved union. `LitKind` lost its `"flt"` member.

**THE PRICE, MEASURED.** 129 of the 2,094 tracked `.vl` files carrying a float lexeme are
refused: 100 corpus cells (all minted by the census's `f64lit` rep, `type F = 1.5 | 2.5`) and 29
`tests/cases` fixtures; none in `compiler/`, `std/` or other scripts. Of the corpus cells, 35
graded `runs`: 21 only DECLARED `F` in a shared prelude and keep running with the line removed,
and 14 used it and are design refusals now. `gencensus.vl` keeps its `f64lit` level, because cell ids are sequential over the axes and dropping a level renumbers every block and orphans the committed named sets; those cells are now design refusals. `mkmatrix.vl`, whose preludes only declared the alias, drops it.

## A `return` outside any function is refused (owner ruling, 2026-09-23) — D2262, plumb PL-028

**Ruled: `return` — bare or with a value — is illegal at module scope, whether it stands
directly at the top level or is reached through a top-level `if`/`while`/`for`/`match`
block.** `const n = 3; if n > 0 { print("early"); return }` used to pass `vl check` and fail
only when the emitter tried to classify the module's synthetic entry function, with a message
that named the emitter's own invariant rather than the program: `emitProgram: a bare
\`return\` in a function the emitter classified non-void — the checker owed this diagnosis`.
The message now reads `return\` is only valid inside a function; to end the program early use
\`exit(code)\` from \`std:process\`, or restructure with \`else\``.

**THE PRECEDENT.** JavaScript's modules and Python both refuse a top-level `return` as a
`SyntaxError` — `return` names a function's exit, and a module has none. VL's module already
has an equivalent early exit for the whole PROCESS (`exit(code)` from `std:process`, plumb
PL-014), so the language loses no capability by refusing the statement that looks like it
means the same thing but does not: a top-level `return` cannot mean "stop the module" in a
language with no implicit wrapping function, and reading the rest of the file as unreachable
after it would be a second, silent behaviour change nobody asked for.

**THE MECHANISM.** The checker already tracks "am I inside a function" as `T.curRet`, saved
and restored around every `FuncDecl` body (a named function, a nested function, a method, a
getter, or a lambda — anonymous or bound to a module-scope `const`) and otherwise left at the
`-1` `initChecker` sets once. `checkRetStmtNode` read `T.curRet` to decide what type the
return owed, but every branch was gated on `want >= 0`, so `-1` fell through every one of them
silently. The fix is one check at the top: `T.curRet == -1` refuses, before asking about a
value at all — a bare and a valued `return` are refused identically.

**THE PRICE, MEASURED: zero.** Zero of the 7,589-cell distilled corpus moved under
`regress.py`, and a ground-truth scan of every `.vl` under `tests/cases/`, `std/`,
`compiler/` and `scripts/` — 3,943 files, checked with the fixed compiler — found no existing
use of a module-level return. No shipped program changed behaviour.

## Deleting from a map while walking it is defined, and behaves like JS `Map` (owner ruling, 2026-09-24) — D2315

**Ruled (option a): a `for` walk over a map or Set whose body deletes from, or inserts into, the
collection it walks is DEFINED.** It behaves like JS `Map` iteration: every entry is visited once
while it lives, an entry deleted before the walk reaches it is skipped, and an entry inserted
during the walk is visited. `for k in m { m.delete(k) }` over 40 keys visits all 40 and leaves
the map empty; master visited 25 and left 15, because `delete` compacted the entry arrays under
the walk's cursor.

**THE MECHANISM.** A delete never moves an entry: it clears the live flag and nulls the entry's
key and value references (string keys, ref values), so the collector frees the payload and only
the slots stay allocated. Compaction moved from `delete` to insert: an append compacts first when
dead entries exceed `size + INITIAL_CAP`, through one `__map_compact_<row>__` helper per map
shape that slides the live entries down IN PLACE (only the index is reallocated), then probes
again. An insert can therefore still compact under a running walk, so exact JS semantics needed
one more fact without tracking walks: each entry carries an i64 insertion sequence (map fields
`seqs` and `next`), which grows along the entries and survives compaction. A walk keeps its
current entry's sequence; after the body, if the entry at the cursor no longer carries it,
`__map_resync__` moves the cursor to the first entry whose sequence is later. That is where JS
resumes, including after the current key was deleted. Resize only rebuilds the index and a grow
copies entries in place, so neither moves a walk.

**WHY AN I64, AND WHAT IT BOUNDS.** A first cut kept the sequence in the low 31 bits of the live
flag and compared serially. That is sound only while every LIVE entry is within 2^30 inserts of
the walk's saved sequence, and the bound is the map's lifetime insert count while any old entry
survives, not the span of one walk: a permanent key plus 2^30 churn inserts (about a minute) made
a walk revisit entries or end early (D2323). An i64 sequence at one insert per nanosecond wraps
after 292 years, so the comparison is a plain `i64.gt_s` with no window. Renumbering on
compaction was rejected because a running walk holds a sequence the renumber would invalidate.

**ONLY A MODULE THAT DELETES PAYS, AND ALL ITS MAPS DO.** `scanPrintUse` sets `gMapDeletes` when
the module calls `.delete` anywhere, matched on the name, so one unused `.delete` switches every
map in the module to the 9-field struct. Without it there is no dead entry, so no compaction,
sequence or resync is emitted and the struct keeps its 7 fields: the `map-i32`, `map-string`,
`word-freq`, `set-ops` and `live-set-churn` benches emit identical code to master. The layout is
therefore per MODULE, and two separately built units exchanging a map would disagree on it; no
map crosses a unit boundary today (plumb's maps live in one unit), and a cross-unit map ABI has
to fix one layout when it is built.

That "identical code" no longer holds since D2370: a delete-free module now keeps no `live`
array (nothing reads it), an i32-keyed map keeps no `hashes` and probes a (key, entry) pair
index, and so a `.delete` spelling the name scan missed would trap or return a deleted entry,
where before it only forwent compaction.

**THE PRICE, MEASURED** (median of 7–9, alternating master/candidate, `vl run`, box at load
10–27): the D2291 churn (`m[k] = k` then `m.delete(k - W)`) at 25M ops costs +1% to +7% CPU
across two runs (W = 4: 0.94 → 0.97 s; min-of-9 +4.3%, +1.6%, −2.1% for W = 4 / 100 / 1000),
from the sequence stamp on each append. Peak RSS at 1M churn FELL from 54–76 MB to 23–29 MB, since
compaction no longer allocates fresh entry arrays; at 25M both sit at the heap's 264 MB. A 1M
i32 map deleted to 10 and given 1M more inserts peaks at 87.7 MB against master's 260.8 MB (1M
inserts alone: 55.6 MB). Memory per entry grows by 8 bytes (the i64 sequence) in a deleting
module. The seed grew 3,999 bytes (+0.14%).

**FOLLOW-UP, not built (a′):** compacting on delete as well when no walk is active would reclaim
slots in a delete-only phase, and needs the walk tracking this ruling avoided.

## Closures capture variables by reference (owner ruling, 2026-09-24) — D2339

**Ruled (option a): a closure captures the variables it names by reference, everywhere.** It
always sees a variable's current value, and a write through a closure is seen by the function
that declared the variable. This is what JS, Swift, Kotlin, C#, Go and Python do. Before it the
answer depended on something unrelated: `let k = 1; const g = () => k; k = 5; g()` returned 1
in a function, 5 once any never-called closure also wrote `k` (D2285's box), and 5 at module
scope, where `k` is a global.

**THE RULE.** A binding is SHARED (boxed in a heap cell both scopes index) when a closure
captures it AND an assignment to it can run after the capture:

* a closure assigns it (anywhere — the closure may run at any time);
* the declaring function assigns it later in the body than the closure is created, except in
  the other arm of an `if` the capture sits in (one pass runs one arm);
* or the assignment and the capture share a loop that does not also enclose the declaration,
  so a later iteration writes the binding an earlier iteration's closure holds.

Every other captured binding — never reassigned, or assigned only before every capture — is
copied into the closure, which no program can tell apart from sharing it. That is the fast
path, and nearly every capture takes it. `=`, compound assignment (`+=`) and `++`/`--` are all
assignments. The rule is a sufficient condition, not an exact one: an assignment after a
`return` that ends the capture's path still boxes. That only costs speed.

**LOOPS, AS JS `let`.** A `let` declared inside a loop body is a fresh binding each iteration:
closures made in different iterations hold different bindings, and a write later in the same
iteration is seen by that iteration's closure (`for i in 0 to 2 { let j = i; fs.push(() => j);
j = j * 10 }` gives 0, 10, 20). A `let` declared OUTSIDE the loop is one binding for the whole
loop, so every closure made in it sees the last write (`let n = 0; for … { fs.push(() => n); n
= n + 1 }` gives 3, 3, 3). A `for x in xs` variable, and both variables of `for v, k in xs`, is
per iteration like JS `for (const x of xs)`, and writable; a write to the index `k` changes
this iteration's `k` only, and the next iteration's is still the count walked, captured or not
(D2342; master carried the write over, so a closure capturing `k` changed what printed). A range
variable (`for i in a to b`)
is per iteration like JS `for (let i = …; …; i++)`: a write to it, from the body or through a
closure, is the value the next iteration steps from, and a `continue` carries it over.

**FRAMES.** Every function frame runs the rule: a top-level function, a nested function, and a
lambda for its own locals and parameters. A PARAMETER that must be shared gets a cell seeded
from the argument at the top of the body (so `(p) => { const g = () => p; p = p * 2; g() }`
returns `2p`). A closure nested in a closure shares through the outer one. A returned closure
keeps its cell alive after the function returns. At module scope a top-level `let` is a wasm
global, which every closure already reads and writes in place; a `let` in a module-scope block
and a module-scope loop variable are locals of the start function and follow the rule.

**NARROWING.** The checker already refuses a write that would retire a narrowing a closure
captured (`let x: i32 | null = 3; if x != null { const g = () => x + 1; x = null }` is a type
error), so a closure written under `x != null` may keep reading `x` as `i32` whatever later
writes the checker admits. The emitter carries that narrowing onto the shared cell's read
inside the closure (D2341, which was check-clean invalid wasm on master for any closure that
wrote the variable).

**A `let` WITH NO INITIALIZER** that must be shared starts at its type's zero value (`0`,
`0.0`, `false`, `""`); definite assignment still refuses a read before the first write. A type
with no zero value — a struct, list, map, union or function — is refused with a message naming
the binding (D2340, open). Capturing it by value instead would print a stale value silently.

**THE MECHANISM.** D2285's `captureBoxRewrite` (`compiler/emit_rewrite.vl`) is the one place:
`let c = e` becomes `let c = [e]` and every use `c[0]`, before monomorphization; a parameter or
loop variable `v` gets a `let v$cb = [v]`. The decision is one scan per frame that records each
capture and each assignment in walk order, with the loop and `if` arm it sits in. A call with
named arguments evaluates them in parameter order, so every closure among its arguments is dated
to the call's start (D2343). Beyond that scan, only the for-in index step and the narrowing
replay changed.

**THE PRICE, MEASURED.** Only a program with a shared binding pays, and the corpus says that is
rare: of the 4,039 programs in `tests/cases/` and the distilled corpus that both seeds build,
ONE compiles to different bytes (`definite-assign-nested-fn-capture-ok.vl`, whose `x` is
assigned after a nested function captures it, 248 → 1,953 bytes, same output), and every `bench/` program (all three closure benches —
`lambda-hot`, `dispatch-table`, `map-filter-reduce` — included) builds byte-identical wasm at
default and `-O`, as does plumb's `chunk_662` (429,605 bytes at `-O`). What a shared binding
costs is a cell access per read and write: a loop doing nothing but `acc = acc ^ i` 500M times
on a shared `acc` takes 0.77 s against 0.12 s unshared (6.4x, the same at `-O`, since the cell
escapes into the closure); the same loop with a `%` in it is +2%. Compile cost: guest fuel
+0.15% on the plumb-shape unit (9,080,340,986 → 9,094,068,473 in review; 9,096,474,433, +0.18%,
after the D2342/D2343 fixes) and +0.11% on `chunk_662`, whose output is byte-identical; peak RSS
unchanged; the seed grew 17,190 bytes (+0.61%).

**FOLLOW-UPS, not built.** The cell is a one-element growable list because D2285 built it that
way; a one-field mutable struct would drop the list header and bounds check from every access.
A loop that calls no closure could keep a shared binding in a local and store it back at the
loop's exits.

## Loops stay top-tested (2026-09-24) — plumb PL-037 item 3

**VL keeps emitting `block { loop { br_if block (!cond); body; br loop } }`. The bottom-tested
form — one guard, then `loop { body; br_if loop (cond) }` — was built for every `while`, range
and list walk, measured, and taken back out.** Under wasmtime it is up to 2.4x SLOWER, and under
V8 it is neutral:

| module (min of 7) | wasmtime, top-tested | wasmtime, bottom-tested | V8, top / bottom |
|---|--:|--:|--:|
| `bench/arith/mixed-width` (`while`), plain build | 299 ms | 517 ms (1.73x) | 190 / 188 ms |
| the same kernel as `for i in 0 until n`, plain build | 194 ms | 470 ms (2.42x) | 193 / 188 ms |
| `bench/arrays/binsearch`, plain build | 1226 ms | 1159 ms | 940 / 956 ms |

It is the same Cranelift behaviour `opt-profile-design.md` §7 traced for binaryen's `loop { if
… br }` rewrite: a loop whose back-edge is conditional costs a register shuffle per edge and a
spill of the widest loop-carried value, graded by how many values the loop carries. Emitting the
textbook rotation ourselves does not escape it; it moves the penalty into the default build,
which has no flag to avoid it (§7.7's `none` column exists to catch exactly that). On V8,
bench/vs-rust's `matChain` moved −3% to −7% over two interleaved runs, `sort` −2.5% with its
`while` loops rotated too, and the rest stayed inside the noise; the compiler's own self-compile
under wasmtime used 4.6% less guest fuel for the same CPU. None of that pays for 1.7–2.4x on a
tight scalar loop under `vl run`, so it is not shipped. A `while` rotation would also write its condition twice, which
costs the seed +1.4% (`while` is the only loop the compiler itself uses).

Binaryen has no rotation pass to enable instead: `remove-unused-brs` performs the OPPOSITE
rewrite (§7.3), and it leaves a bottom-tested loop alone.

**What did ship from item 3's first two asks: a constant range bound is an immediate.** `for i in
0 until 16` compared `i` against a local holding 16 on every trip; binaryen's `-O` and `-O2`
leave that local in place (only `-O3`'s `precompute-propagate` folds it). A bound that is an
integer literal, a negated one, or an unshadowed module `const` bound to one is now written as
`i32.const` in the test and never stored. The rest of the loop is unchanged. bench/vs-rust:
`matChain` −6% (34.2 → 32.2 ns interleaved), the module 32 bytes smaller, the other kernels
inside the noise.

## Small constant range loops are unrolled (2026-09-24) — plumb PL-037 item 3

**A range loop whose ends are constants (as above) and whose step is a literal is emitted as one
copy of its body per trip when it runs 1 to 16 times and the copies total at most 640 AST
nodes.** Copy `k` reads the loop variable as the constant `A + k*K`, so `m + i * 16` folds and the
row reads become loads from fixed addresses. `break` leaves one block around all the copies and
`continue` ends its own copy, so both keep their meaning; each copy mints the body's `let`s into
the same slots. A nested constant loop is costed once per outer trip, so a 4x4 nest is 16 inner
bodies against the same budget.

The loop stays rolled when the body writes the loop variable (the next trip steps from the
written value), holds a function (a closure's capture of the variable is per iteration — see
"Closures capture variables by reference"), makes a call other than an inline memory intrinsic,
or when a step would wrap (the rolled loop then never ends, and must not start ending). The call
rule is two reasons: a call outweighs the test and step the copies save, and the host reads a
call inside a loop as hot, so unrolling `for k in 0 until 3 { probe(k) }` in run-once code turned
`probe` into run-once code and it stopped being inlined (`selfhost_native_release_escape_test`'s
`identity-alias` caught it).

**The two limits are the measurement's.** `matChain`'s 4x4 product and its 16-trip renormalise
loop both have to unroll to reach Rust (interleaved, ns per call-unit; taken while the rolled
loops were still bottom-tested, which moves only the first row):

| trips / nodes | matChain | module at `-O` |
|---|--:|--:|
| rolled | 31.6 | 2,147 B |
| 4 / 640 (the product only) | 22.5 | 2,413 B |
| 16 / 320 (the renormalise and init loops only) | 29.1 | 3,205 B |
| **16 / 640** | **15.5** | 3,816 B |
| 16 / 1024 | 15.4 | 3,816 B |

bench/vs-rust, master → this (bench.ts `--reps 15`, two runs each, load ~18): `matChain`
2.53x → 1.13–1.15x Rust; `hash`, `sort`, `mix`, `array` and `map` inside the noise. The kernel
module grows 2,219 → 3,818 bytes at `-O`, most of it the unrolled one-time init loops. The
compiler and `std` contain no range loop, so the seed (+4,142 bytes, +0.15%, all of it the
emitter code) and the plumb-shape units (guest fuel +0.02% against the same run on master) do
not move. A 2x partial unroll of `mix`'s variable-trip loop was measured by hand and is worth
0.5%, inside the noise, so it is not built.

## Small variable-trip range loops are unrolled 4x (2026-09-24) — plumb PL-037 item 4

**A range loop with step 1 that is not fully unrolled, and a list walk whose header is hoisted,
run four copies of the body per trip while four trips remain, then the rolled loop for the
rest — when the body is at most 40 nodes of a cheap set:** literals and `null`, scalar operators,
`is`, locals, field reads, `if`, `let`, `break`/`continue`/`return`, an index into a list or a
string, and an inline memory intrinsic. Any other call, a nested loop, a function, a map index or
an allocating literal keeps the loop rolled, as does a body that writes a range loop's variable.
The main loop's test is `v < bound - 3` (`- 2` for `to`), computed once; a bound below
`INT_MIN + 3` runs no main trip, and a walk's `len - 3` cannot wrap. `break` leaves one block
around both loops, `continue` ends its own copy, each copy mints the body's `let`s into the same
slots, and the loop stays top-tested ("Loops stay top-tested").

**Why the copies, and not the list wrapper: the `array` kernel's own disassembly.** At `-O`
the kernel's list is scalarised by binaryen's Heap2Local, so its sum loop has no `struct.get`,
no `ref.as_non_null`, and no VL `i u< len` select (the range proof dropped it) — one `array.get`,
one multiply, one add, one compare per element. What costs is the per-trip overhead, which
LLVM removes by unrolling 8x and V8 does not remove at all. Each overhead was measured on its
own, in V8, on hand-written modules of the kernel's sum phase (20 passes over 1M `i32`s, min of
15, ms):

| shape | GC array (`array.get`) | linear memory (`i32.load`) |
|---|--:|--:|
| rolled, as emitted on master | 8.2 | 8.5 |
| rolled, bottom-tested | 8.4 | — |
| rolled, bound `array.len` instead of the list's `len` | 7.7 | — |
| unrolled 4x, the loop var incremented between copies | 7.8 | 7.4 |
| unrolled 2x, copy `k` reads `i + k` | 7.4 | — |
| **unrolled 4x, copy `k` reads `i + k` (shipped)** | **5.6** | 3.9 |
| unrolled 8x, copy `k` reads `i + k` | 5.4 | 4.0 |
| unrolled 4x, guarded by `i + 3 < array.len` | 5.7 | — |

Rust's whole kernel, push included, is 4.7 ms.

**What is inherent to WasmGC arrays.** At the rolled shape the bounds check costs nothing
measurable (8.2 against 8.5 on linear memory): the loop is bound by its per-trip work. Once the
loop is unrolled it is 1.7 of the 5.6 ms (30%), and V8 elides none of it — not against the
list's `len`, not against `array.len` in the guard. That is the part of the gap to Rust no
emitter change reaches. Push is the other part: 1M pushes are 1.0 ms against Rust's 0.7–0.9,
and 0.44 into a presized array, so growth costs about 0.5 ns per element — `array.new_default`
zero-fills and `array.copy` moves, where `realloc` can extend in place. The push loop is
already Rust's shape (a capacity compare, a store, a length store); there is no fast path left
to take out of it.

**Why copy `k` reads `u + k` as an expression, and also stores it.** Chaining the increment
between copies (`i = i + 1`) is 7.8 against 5.6 in V8. Storing only the value (`i = u + k`, then
`local.get i`) is correct but loses to binaryen: it sinks the store into a `local.tee` at the
first read, and a second `xs[i]` in the same copy is then a different expression, so
`local-cse` cannot merge the two `array.get`s. A branchy body (`if xs[i] > 100 { s += xs[i] }`)
went 0.37 s → 0.44 s under wasmtime `-O` that way; reading `u + k` at every use, 0.31 s. The
store stays, so a reader that bypasses the identifier path still sees the right value.

**Why 4 and 40.** 8x is 4% faster than 4x on the kernel for twice the code; 2x keeps most of
the overhead. 40 nodes covers a body of a few statements over list reads and keeps a loop's
growth to four more copies of something small; the vs-rust module grows 3,912 → 4,503 bytes.
`mix`'s loop, which the section above measured 2x-unrolled at 0.5%, is copied too and stays
inside the noise. bench/vs-rust, master and this interleaved twice (`--reps 15`, load 6–8):
`array` 1.86 / 1.95 → 1.48 / 1.48x Rust; every other kernel inside run-to-run noise.

**A list reached through a field is cached too.** `b.xs[i]` under `for i in 0 until b.xs.length`
re-read `b.xs`, its backing and its `len` and kept the select on every access (binaryen's
`--licm` does not move a `struct.get` of a mutable field). The header hoist now caches a
field path `b.xs` when `b` is an identifier not rebound in the loop, its field is a plain
struct field (not a union, variant, nullable or narrowed receiver), and no field named `xs` is
assigned in the loop on any receiver — `c.xs = …` where `c` aliases `b` looks exactly like
that. The call-free rule the hoist already had covers every other way a list moves: a push,
a pop, a closure, or a call that mutates through an alias. The kernel's shape over a field
runs 10.9 ms on master, 9.4 with the copies alone, 6.9 cached.
`tests/cases/loops/list-mutation-in-loop-matrix.vl` holds the loops that must not be cached,
each against the value master printed.

**Price.** The seed grows 6,520 bytes (+0.23%); of that, 1,491 are the compiler's own loops
(master's source built by this compiler: 104 functions change, the field-path hoist in its
`while` loops — the compiler has no range loop), and self-compile guest fuel falls 0.11%. The
plumb-shape units' fuel moves +0.05% against master. `bench/` arrays and collections build
byte-identical (every loop there is a `while`). Under wasmtime a range sum falls 0.30 → 0.16 s
and a list walk 0.31 → 0.17 s, plain or `-O`.

## A call that may reassign a narrowed binding ends the narrowing (owner ruling, 2026-09-25) — D2390

**Ruled (option a): a call that might run a closure which assigns a captured, `is`-narrowed
binding ends that narrowing.** The code after the call reads the binding at its declared type,
exactly as it does after a direct write the narrowing does not admit. `if v is f64 { k(); v * 2.0 }`,
with `k = () => { v = true }`, is refused at `v * 2.0` with a message naming the call; `"\{v}"`
there runs and prints `true`; re-testing `v` after the call narrows again. Before the ruling the
first program was check-clean and trapped (`cast failure`) — the checker kept the narrowing
through the call, and the emitter read the cell as the narrowed member it no longer held.

**WHY NOT TYPESCRIPT'S ANSWER.** TypeScript keeps a narrowing across a call to a closure that
reassigns the variable — `let v: boolean | number = 1.5; const k = () => { v = true }; if (typeof
v === "number") { k(); v.toFixed() }` type-checks and throws at run time. That is a deliberate
unsoundness in TS (its issue tracker's "trade-offs in control flow analysis"), and it costs TS
only a thrown `TypeError`. In VL the narrowed read is a *representation* decision — the emitter
unboxes the cell as the narrowed member — so the same unsoundness is a trap or, before D2387,
check-clean invalid wasm. **Kotlin** refuses a smart cast on a local that a lambda captures and
modifies ("smart cast is impossible because 'v' is a local variable that is captured by a
changing closure"), everywhere, whether or not a call intervenes. VL's rule sits between the two:
the narrowing holds until a call that may run the writer, and only the writer's reachability —
not its mere existence — ends it.

**THE REACHABILITY RULE** (the owner's refinement: a `map` with an unrelated lambda must keep the
narrowing). A call ends the narrowing of `v` only if a function that WRITES `v` may be reachable
from it. Within the top-level function the narrowing sits in (the whole module, for top-level
code):

* a *reacher* is a nested function or lambda that assigns `v`, or that mentions the name of a
  reacher (so a closure calling the writer is one too);
* a call reaches when its callee is a reacher's name — `k()`, a nested `function w()`, a method
  spelled `x.k()` — or when a lambda is written in place and called at once;
* a reacher has ESCAPED when it is not bound by name (a lambda written as an argument, stored in
  a field, list or map), or when its name is used other than as a callee, an assignment target,
  or inside another reacher (passed as an argument, stored, returned, assigned to another
  binding). Once one escaped, every call reaches except one that provably runs no user code: an
  intrinsic whose arguments are literals, values whose type holds no function, or lambdas written
  in place that themselves call only such calls and do not write `v`;
* an operator that dispatched to a declaration is a call to that declaration — a binary
  operator, and an index read `p[i]` or write `p[i] = x` dispatched to `"[]"` / `"[]="`: it
  reaches when a declaration of that operator is itself a reacher (its body calls or writes the
  writer), or when a writer has escaped. An operator closure field reaches only an escaped
  writer. A getter is not a call here: its body contract refuses any effect, a call through a
  function value included, so no getter can run a writer.

A writer that is a local `const` and is only ever called by name has not escaped, so
`xs.map((x) => x + 1)` keeps the narrowing and `xs.map((x) => { k(); x })` ends it. Any use of a
reacher's name other than as a callee or an assignment target is an escape, including one inside
another reacher (`const r = () => k` escapes `k`). An interpolation hole over a scalar
(`"\{v}"`) renders through std:fmt without reaching user code, so it ends nothing. The rule is
name-based and flow-insensitive: a same-named
binding elsewhere in the root, or an escape later in the function, ends narrowings it strictly
need not. That costs a re-test, never a wrong value. A module binding narrowed inside a function
is asked the same question a second time with the whole module as the root, so a top-level
function or a module-level closure that writes it is a writer like any other (D2401).

**WHERE IT ENDS, precisely.** The retirement is in place, as a falsifying write's is, so it
outlives the block the call sits in, and the arm join at the enclosing `if` sees it.

* *After the call's statement.* The emitter retires at statement granularity (the checker banks
  the names on the statement, `callRetireAfterOf`, read by `pushPostGuardNarrow`), so a read
  later in the SAME statement as the call is refused outright: `return k() + v` names the call
  and asks for the read in a later statement.
* *Before a loop.* A loop re-runs the reads before a call after it, so a narrowing live at the
  loop that a call anywhere in the loop (condition, header or body) may end is ended before the
  loop starts, in both halves (`callRetireBeforeOf`, `preStmtNarrow`). A re-test inside the loop
  narrows per iteration and runs.
* *In a condition.* A fact a condition establishes for `v` is dropped when the condition holds a
  call that may write `v` — `!(v is f64) || k()` does not narrow the code after its early return,
  and `v is f64 && k()` does not narrow the then-arm. The emitter declines the same names while
  lowering that condition (`condNarrowDropOf`). This is coarser than evaluation order: `k() && v
  is f64` also loses the fact, which a later refinement may recover.

**ONE QUERY.** Every drop site asks `callMayWrite(call, key)` — "may this call write this
place" — with `key` a bare name or a path (`o.v`, `xs[0]`). Today its bare-name answer is the
reachability rule above and its path answer is the existing write-effect rule
(`callInvalidatesNarrowedPath`). It is the invalidation primitive the effects summary
(`docs/internals/function-effects-design.md`, §G6) is meant to replace: a `W` fact split per path
answers it without any caller changing.

**THE IDEAL IT DEFERS.** The owner's stated ideal is flow analysis: if `k` only ever assigned
`v` a boolean when `v` was already a boolean, `if v is f64 { k() … }` would keep the narrowing.
That needs the value `k` writes related to the value `v` holds when `k` runs — a per-path
effect with a guard, the same machinery A6b Stage B's stored witnesses need. Not built; the
conservative rule is the sound floor it would refine.

**THE OTHER FORMS (D2400–D2405, closed).** Every one answers through `callMayWrite`.

* *A path a call ends reads its declared type after the call's statement* (D2405). The call banks
  the path for the emitter to retire after that statement, as it banks a bare name, so the
  re-test the diagnostic asks for narrows again; a read later in the same statement is still
  refused. A narrowing of an enclosing function stays a refusal, since the emitter retires only
  the function it is lowering; so does one ended inside a body with an un-annotated parameter,
  or by a method on a receiver not yet typed, since the re-check at each call's argument types
  decides, and a declared-type read settled earlier would reach it against types it never saw.
  A map's `set` ends a narrowing of the key it writes, like `m[k] = v`; `push` ends none.
* *A call to a `const`-bound lambda is a call to its body* for the path rule, since the write
  shapes below see a write through an alias of a captured object (D2461; #3150 kept such a
  lambda opaque unless it wrote no place). Handing the narrowed value itself to a callee ends
  nothing, since the callee holds the value, not the place.
* *A declared operator is a call* for the path rule too (D2400): its operands are its arguments,
  the declaration is the one the checker resolved (every declaration of the operator where
  none is resolved yet), and an operator closure field is opaque, as a call through a closure
  field already is. Operator sites compose into a callee's write summaries.
* *A path fact in a condition* is dropped when a later call in the condition may write it
  (D2404), exactly as a bare name's is.
* *In a loop*, a call that may write a path narrowed outside the loop is refused when the loop
  read the path before it, an inner loop's reads included (D2403). This differs from the bare-name rule, which retires before
  the loop: which call may write a path depends on checked types the loop body does not yet
  have. A re-test inside the loop runs.
* *A write through another name for the object* ends a path narrowing like a call (D2584,
  D2585; the owner's extension of (a) to places, 2026-09-26). `q.f = null` after `const q = p`
  ends `p.f`, as do `ys[0] = …` over an alias of `xs` and `n["k"] = …` over an alias of `m`. The
  write's shape (`.f`, `[0]`, `["k"]`, `[]`) is matched against every step of every live key,
  the rule a call's write summary uses, so a nested alias (`const s = p.g`, `s.f = …`) and a
  second parameter holding the same object count. It stays sound and cheap by three facts,
  never by flow: a field step matches only when the two receivers' types may be one object; a
  store the narrowed type admits into the key's last step keeps the narrowing; and a `const`
  bound to a new object whose name its root uses only as a field or cell receiver is the only
  holder of that object. That last fact is about the BINDING in scope at the write, not the
  name — a module `let` of the same name, or a same-named `const` in another block, is another
  binding — and it makes the sole holder apart from everything: a write through it reaches no
  other key, and a write through anything else never reaches its first step. Two distinct
  objects of one type held any other way (two parameters, two call results) are the price:
  the read after the write re-tests. It settles like a call's retirement — after the
  statement, refused in a loop that read the path first or a closure made before — and a write
  inside a nested function ends an enclosing narrowing only for the rest of that body, since the
  calls that run it are what the call rule already charges.
* *A write inside a condition* ends what the condition established before it (D2589). `&&`
  checks its right operand under the left operand's facts, and a write there (an assignment
  in an if-expression arm, a `match` arm, a loop in that arm) retires them as any write does;
  the arm the whole condition guards, and the code after an `||` guard's early return, then
  read the place at its declared type, and a re-test after the write narrows again, in both
  halves. Evaluation order decides, unlike the call rule above: a write before the test
  (`(… p.f = mk() …) && p.f != null`) keeps the test's fact. A write the fact admits keeps a
  field's or cell's fact (`p.f = { r: 9 }`), but not a bare name's: a name written inside an
  if-expression arm reads at its declaration after the arm, as it does after any block that
  wrote it (D1736), so `x != null && (if c { x = { r: 9 }; true } else { false })` must
  re-test `x`.
* *Testing an assignment narrows its target* (D2602). `(x = e) != null`, `(x = e) == null` in
  its else and after an early return, and `(x = e) is T` narrow the bare name `x`, which holds
  the tested value, exactly as the same test of `x` written after the assignment would. A
  field or cell target (`(p.f = e) != null`) does not narrow yet; the test is on the value.
* *A nested function made under a narrowing* (D2402) of a binding some function may write keeps
  the narrowing only when it is called by its handle in the body that makes it and neither
  writes nor tests the binding itself; each such call is refused unless the binding still holds
  the captured type there. A lambda handed straight to an array's `map`/`filter` keeps it too,
  and so does one handed to a declared function whose body only ever calls that parameter, when
  the call reaches no writer (`callMayWrite` on the call itself). Otherwise the body reads the
  declared type. A clone a generic's instance makes of the lambda answers what it did. A path a nested function read under the
  narrowing makes a later writing call in the same function refused; a closure that escapes
  reads the path at its declared type (D2407, below). A declared function that hands the
  callback on to another that only calls it counts as only calling it.

**AN ESCAPING CLOSURE LOSES WHAT IT CAPTURED (owner ruling (a), 2026-09-25 — D2407, D2462).** A
closure that escapes the function making it — returned, stored in a field, list, map or global,
assigned to another binding, or handed to a callee not known to only call it — reads every
captured field, element and map-value path at its declared type, and every captured bare name
that is assigned anywhere (a `const`, or a `let` never assigned, cannot change and keeps its
narrowing). A closure used only by its handle in the body that makes it, or run as a callback
inside the call it is handed to, keeps the narrowing under D2402's per-call check. The reason is
the one D2402 gives for a bare name, made unconditional: a path can be written by any holder of
the object, after the function that made the closure has returned, so no analysis of that
function bounds it. A re-test inside the closure narrows again. **The owner's ideal is smarter**
("if we know `o.v = null` doesn't happen then it's fine"): keep the narrowing when no write of
the path can run before the closure does. That is flow analysis over every holder of the object,
the same machinery as A6c's, and is deferred with it; the loss is the sound floor it would
refine.

**A WRITE UNDER A NARROWING IS CHECKED AGAINST THE DECLARATION AND RE-NARROWS (owner ruling,
2026-09-26 — D2604, D2609, D2610, D2612).** Inside a narrowed block, any write the binding's
DECLARED type admits is allowed, and the write re-narrows the place to the written value's type
for the rest of the flow. This follows TypeScript and Kotlin. `if x is string { x = 5; x + 1 }`
over `x: i32 | string` runs and `x.length` after the write is refused; `if y == null { return }`
then `y = null` over `y: A | null` is accepted and `y == null` reads `true`. It holds for every
narrowing form (`is`, `!= null`, `== null` with an early return, an `||` guard, a `while` guard's
`break`), for a module binding, and for a field, list cell or map cell, and in both faces.

* *Where the value lands.* A value lands on the member of the declaration it IS before one it
  merely widens to: `5` into `i32 | f64` narrowed to `f64` re-narrows to `i32` and is stored as
  the `i32` member, because that is the representation the emitter writes. A union-typed value
  lands on one member only when each of its members does; otherwise the place reads its
  declaration, unless the narrowing it had already admits every member, which it then keeps.
  A `null` write reads the declaration after it.
* *After an `if`.* The place holds what either path left, and a numeric member is never absorbed
  by one it widens to: a one-branch `x = 1.5` under `x is i32` leaves `i32 | f64`, not `f64`
  (D2627). A value of such a union is refused where only its widest member is expected (`f64`),
  because no delivery converts the box yet (D2611, open); `is` re-tests it.
* *A null test after a write.* After a write under a guard the storage may hold `null` again,
  so the test is a real question for the rest of that scope, as after an assignment's
  narrowing. Where the value is proved non-null the test is dead, which the next section rules
  a warning.
* *In a loop.* A write in a loop that may leave a narrowing made outside the loop ends that
  narrowing before the loop starts, in both halves, as a call that may write it does (the
  "before a loop" rule above), since the reads above the write run again after it. The loop
  decides this from the value's type as the loop begins: a literal, a name, an object literal
  naming one member's fields, or a call of a function with a declared return type. A value whose
  type needs the loop (a local declared inside it, an expression) must still land within the
  narrowing the loop began with, or the write is refused with the barrier's sentence.
* *Under a closure.* A closure made under the narrowing and called by its handle keeps it, and a
  call of it after a write that left the narrowing is refused (the D2402 per-call check, which
  now also answers a direct write, where before the write itself was refused whenever any
  function body had been checked since the narrowing began). A closure that escapes reads a
  binding assigned anywhere at its declared type (D2407).

**THE PRICE.** A re-narrowed place meets the existing refusal of an `is` test that can never
match: `if x is i32 { x = "s"; print(x is i32) }` over `i32 | string | null` printed `false` on
master and is refused now, since `x` is a `string` there. 58 of the 4,600 cells of the
narrowed-write grid (`scripts/capability-probes/narrowed-write-grid.py`, since deleted) are that shape, all at
the test of the member the write left. #3184's review grid (2,373 cells) moves 22 cells from
running to refused, all one shape: a one-branch write of a widening member whose condition was
false on the run, read where the other member is expected, e.g. `if x is f64 { if c0() { x = 5 };
useF64(x) }`. The same program with the condition true trapped on master; it is refused now as
D2611's union-to-`f64` delivery. No other cell that ran on master changed.

**AN IMPOSSIBLE TEST IS AN ERROR ONLY BY ITS DECLARED TYPES (owner ruling, 2026-11-12; it
replaces the coordinator's "a write's narrowing meets the same refusal" of the same day).** A
test that can never pass is an ERROR when the operands' DECLARED types can never overlap: an `is`
of a member the declared type does not have, a `match` arm naming one, an `==` of types that do
not compare (D2198 stands for these). It is a WARNING (`dead-test`) when the impossibility comes
only from flow: a write's narrowing ("A read of a `let` takes its most recent write's type"), an
enclosing guard's narrowing, or `match` arms already covered (a redundant arm). The dead test is
lowered over the declared types, so it runs and answers at run time. A `const`'s type is the
literal its initialiser declares, so `const MODE = "debug"; if MODE == "release"` stays an error,
and its message names the fix: `const MODE: "debug" | "release" = "debug"`. An always-true test
runs, with or without an `else`; its `else` is typed from storage (D15955). The 11 programs the
coordinator's ruling had refused run again in their plain spelling, now with the warning, as do
the four fixtures that pinned the old refusal of a redundant arm or a narrowed-away compare.

**A NULL TEST OF A VALUE PROVED NON-NULL IS A WARNING (owner ruling, 2026-09-26, option (a) of
open-rulings §dead-null-test).** `x == null` or `x != null` over a value whose type admits no
`null` (by its declaration, a narrowing or a write) compiles, with the warning "`x == null` is
always false here (x is A | B)" (lint code `dead-null-test`, the channel `recordDeadCoalesce`
already uses for a dead `??` default), and the emitter lowers it to its constant: the operand
runs for its effects unless it is a bare name, and is never read as nullable. This follows
TypeScript's split. An impossible `match` arm, `is` member or literal comparison stays an
ERROR (D2198 stands): those name a member the type does not have, where a null test only
asks a question whose answer is already known. "No member admits `null`" is decided by
`assignable(null, T)` as well as the member walk, so a recursive alias that hides a `null`
arm (`Json`) keeps its real test. The ruling lets the assignment narrowing take its path twin
(D1848): `o.v = 5` over `o.v: i32 | null` strips `null` for the code after it, and the three
fixtures that null-test a binding read out of such a field run with the warning.

**AN ASSIGNMENT'S NARROWING REACHES A BODY ONLY WHERE NO `null` CAN FOLLOW (D2529).** A guard's
narrowing reaches a closure called by its handle through D2402's per-call check. An assignment's
narrowing (`x = 1` over `i32 | null`, which removes only `null`) and a post-guard one reach a
function body only where no write can falsify them first, so a function body reads the binding
at its declared type when a write that may store `null` can run before the body does:

* a module `let` read by a top-level function or a module-level closure, when any assignment in
  the program may store `null`; and, for a top-level function, which may be called before its
  own declaration, also unless the program's first top-level write of the binding stores a
  non-null value with no call, operator or index dispatch that may reach user code ahead of it;
* a local captured by reference, when a write that may store `null` follows the capture, shares
  a loop with it that the declaration is not inside, or sits in another closure. For a local of
  a scalar nullable (`i32 | null`, `f64 | null`) any such write counts, `null` or not, because
  the shared cell holds the value box and a closure's read of it is not yet narrowed (D2555).

"May store `null`" is syntactic: a literal other than `null` (a number, string, character,
boolean, object, array or function) cannot, nor can a `??` whose default is one, and anything
else may. So a later `g = "abc"` into a
`string` narrowing keeps it, while `g = mk()` ends it whatever `mk` returns. A callback run inside
the call it is handed to (D2402) keeps the narrowing, and a re-test inside the body narrows again.

**THE PRICE.** `let g: string | null = null; g = "ab"; function f() { g.length }; g = mk()` ran
on master (the ref ops tolerate a null ref, and trap on one) and is now refused at `g.length`, and
so is the same shape with a call before `g = "ab"`. On master the scalar-box spellings of every
such program were check-clean invalid wasm, and the ref ones trapped as soon as the write stored
`null` (`r2`, `r5` in #3169's review). The refinement that would recover them relates a write's
checked type to the narrowing, which needs the write checked before the body; the conservative
floor is what the checker's single pass can answer.

**THE WRITE SHAPES (D2461, D2471, D2472, D2473).** A path's writers are found by what a write
REPLACES, not the name it is spelled through. `fnWriteShapes` summarises a function as the fields
it may store (`.f`), the cells it may store (`[k]` under a literal key, `[]` any) and the map cells
it may remove (`-[k]`, `-[]`), each cell shape tagged with its container's kind and element type,
plus the free names it may rebind (`=g`). It folds in every callee and operator declaration. A
call of the function's own parameter `i` is `@i`, and each call site charges what its argument
there writes, so a read-only callback keeps a narrowing and a writing one ends it wherever the
call to it sits; inside a recursion cycle, every function value an edge hands on is charged, since
the cycle may call it in any slot; any other unknown callee is opaque. A call ends a narrowing of a path when a
shape hits a step of it. So a write through a second parameter, a `const` copy, a list holding the
object, a module binding, an argument or a receiver is seen without being named: any object of
that shape reachable to the callee is assumed to be the narrowed one. The refinements that keep
it from refusing what cannot change: a cell shape hits only a container of the same kind whose
element type one of them is assignable to; a write one step below a `const` the function built
itself is left out; a store into the path's own last step is harmless when that place stores
exactly the narrowed type. A field shape is scoped only by name, and that is not a shortcut:
width subtyping lets a `{ x, y }` record be passed where a `{ x }` is expected, so a callee's
`q.x = null` may be the caller's `p.x`. Built-in methods read one effect column
(`builtinMethodEffect`), applied only when the receiver's type has that built-in: an append
(`push`, `add`) replaces no held cell; a list's `pop` and `clear` and a map's `set` and `delete`
may. A method a record declares, and a std function reached by the method spelling, is
summarised from its body.

Whether a declared operator may have side effects beyond its operands at all was floated by the
owner, not decided (ROADMAP, "Narrowing invalidation across calls").

## `{[K]: V}` and `T[]` are concrete types; `Set<T>` is a distinct type (owner rulings Q1 and Q2, 2026-09-25)

Recorded from `docs/internals/collections-representation-design.md` (branch
`design-collections-representation`, revision 2), §5 and §11 Q1/Q2.

**Q1 — ruled (a): the shorthands name CONCRETE types, which reverses C2.** `{[K]: V}` is the
built-in map with its full method surface (`get`, `set`, `has`, `delete`, `keys`, `values`,
`length`), exactly as `T[]` is the built-in list with `push`, `pop` and `slice`. `Map<K, V>` is
only a longer spelling of `{[K]: V}`. `T[]` is NOT a subtype of `{[i32]: T}`, in either
direction. This reverses `collections-design.md` §C2, which read the index signature as a
structural interface with `Map`/`List`/`Set` as its subtypes. Why:

* **The index contracts differ.** `xs[i]` out of bounds traps and has type `T`; `m[k]` on a
  miss yields `V | null`. `xs[i] = v` out of bounds traps; `m[k] = v` inserts. A subtype that
  changes what indexing returns and what a write does is not a subtype. The iteration rule
  (element first for a list, key first for a map, C2.4) is a second, independent reason.
* **The checker already treats them as disjoint** (design doc §2.4, run): a list is refused
  where `{[i32]: i32}` is written, and hole inference refuses to guess between them. C2's
  interface reading was never implemented.
* **The bug C2 was chosen to fix came from `Set` being spelled `{[T]: boolean}`,** not from
  maps carrying map methods (design doc §5(i)). `Set<T>` as its own type removes it.
* **The alternative re-decides every hand-written site.** Keeping C2 means interface
  subtyping and a choice at each of ~2,800 `{[K]: V}` / `Map()` sites (design doc §6).

"Any mapping" is written as a bound (`<M: { get(K): V | null }>`), not as `{[K]: V}`; making
built-in methods satisfy such a bound is the design doc's step 4 (§11 Q5, not yet ruled).

**Q2 — ruled (a): `Set<T>` is a distinct type.** Its surface is `add`, `has`, `delete`,
`keys()` and `values()` (both `T[]`, the elements), `length`, and `for x in s` over the
elements (`for x, i in s` pairs each element with its position, as a list does). It has no
index (`s[x]` is refused with a sentence naming `has`/`add`), no `get`/`set`, and no relation
to `T[]` or `{[K]: V}`: neither is assignable to it and it is assignable to neither. It is
invariant in its element. `Set()` and `Set<T>()` construct it, and it prints as `Set<T>` in
hover and diagnostics. One union is refused for now: a `Set<K>` beside a map whose value is one
i32 cell (`{[K]: boolean}`, `{[K]: i32}`, a literal union), because the two lower to the same map
struct and a union box could not tell them apart (D2673, which lifts the refusal; the map-with-map
pair D2493 closed with a box tag per member type). On master that
union collapsed to one type, so `f(x: Set<string> | {[string]: boolean} | null)` called as
`f(null)` ran and is now a check refusal: a loud runs→not-runs. `{[K]: boolean}` stays legal and means a plain map of booleans, built
by `Map()`, with one change: **`.add` is a Set method only** (owner ruling, 2026-09-25, after
#3158's review counted zero call sites in the repo and every consumer). On a boolean-valued map
it is refused with "`.add` is a `Set` method — use `m[k] = true`, or make it a `Set<K>`"; B6a had
admitted it there because the set flavor used to live in the binding, which Q2 retires. There is
no forced migration: `Set()` had zero uses in plumb, glean, veldt, sunsuz
and webcraft on 2026-09-25, and the in-repo uses (29 fixtures, one bench, 108 curated corpus
cells and four grid generators) were rewritten from `{[K]: boolean} = Set()` to `Set<K>`.

**The representation did not change.** A set is still the map struct with membership in
`vals`. What changed is where the set flavor lives: in the TYPE (the arena's `mSet` bit), which
every spelling of `Set<T>` now sets, instead of in the binding that called `Set()`. The emitter
reads it from the expression's type (`setShapeOfTy`), so a set passed through a parameter,
field or return walks its elements (D2469, which printed `true`s), and the bound `.values()` of
a bare `Set()` builds (D2470).

## A self-function the resolution order can never reach is an error (owner ruling, 2026-09-25) — D2475

**Ruled (collections Q6, generalised by the owner): a `self`-function whose name `recv.name(…)`
would never reach is refused at its declaration.** `recv.name(args)` resolves in one order — a
built-in method of the receiver's kind (list, map/set, string), then a field of the receiver
type (a closure-typed field is called), then a `self`-function in scope — so a function named
after a member every admitted receiver already has is dead code. Before the ruling
`function get(self: {[i32]: i32}, k: i32)` was accepted and `m.get(1)` silently called the
built-in; on a list, a set or a string the emitter even called the function the checker had not
typed (D2476). The refusal names the member and the rung, and never says "built-in":

> `get` is already a method of `{[i32]: i32}`, so `m.get(…)` would never call this function — rename it
>
> `x` is already a field of `P`, so `p.x(…)` would never call this function — rename it

(code `self-fn-shadowed`, data `member` / `recv` / `rung`).

**IT IS DECIDED BY THE DECLARED `self` TYPE, AND ONLY WHEN EVERY RECEIVER IT ADMITS IS SHADOWED.**
A free function named `get` over an unrelated type stays fine; so does one whose `self` a
receiver without the member can reach:

* **a type-parameter `self` is never refused.** `function slice<T>(self: T, …)` is reached by
  `(3).slice(…)` and shadowed by `"s".slice(…)`; the call site decides, per receiver, and the
  emitter follows the checker's answer there (D2476). Refusing only when EVERY instantiation
  would shadow is the conservative reading the lane was given, and for a bare `T` no such
  bound is checked — a bound that itself names a field (`T: {x: i32}` with `x(self: T)`) is
  therefore accepted although no instantiation reaches it. A `T[]` or `{[K]: V}` `self` is not
  a type parameter: every instantiation is a list or a map, so `push<T>(self: T[], …)` is refused.
* **a nullable or union `self` is not refused** (`x(self: P | null)`): the null receiver, or a
  union receiver with no common field, reaches the function.
* **a map and a `Set<T>` answer from their own tables**, since #3158 made them distinct types
  (neither is assignable to the other): `has`/`delete`/`keys`/`values` are members of both,
  `get`/`set` of a map only and `add` of a set only. So `get(self: Set<T>, …)` and
  `add(self: {[K]: boolean}, …)` are legal and reached; on the map the function answers before
  the "`.add` is a `Set` method" hint, which is for a map with no such function in scope.
* **`length` is a member read**, not a method, so `xs.length()` reaches a function named
  `length`; `size` is no member of any collection since Q9 (below), so `m.size()` reaches one
  named `size`.

Why an error rather than a lint: the function is not merely unused, it is unreachable by the
spelling its `self` parameter exists for, and the author's intent — to override or extend the
member — is exactly what the language will not do. A warning would leave the silent half in
place for anyone who does not read warnings; the rename costs one word.

## Every collection counts with `.length` (owner ruling Q9, 2026-09-25)

**Ruled (a): `m.size` is removed, and the other languages' spellings of a count or a collection
type are refused with the VL spelling named.** Recorded from
`docs/internals/collections-representation-design.md` (branch `design-collections-representation`)
§11 Q9; `collections-design.md` §C2.3 had already ruled `.size` dropped, and the checker still
answered it on a map or a `Set`.

| written | refused with |
| --- | --- |
| `.size` or `.count` on a list, map, `Set` or string | `no field 'size' on map {[string]: i32}; did you mean '.length'?` |
| `len(x)`, when nothing in scope is named `len` and `x` has a length | `undeclared identifier 'len' — a length is a member in VL; did you mean 'x.length'?` (a `len` of anything else is a plain `undeclared identifier 'len'`) |
| `Array<T>` | `unknown type 'Array<i32>'; did you mean 'i32[]'?` |
| `Record<K, V>` | `unknown type 'Record<string,i32>'; did you mean '{[string]: i32}' or 'Map<string, i32>'?` |

Why: two names for one property is a permanent second spelling that every reader has to learn
is the same thing, and a refusal that names the answer teaches it in one step — the house style
`.contains` → `.includes` already set. Each redirect is a SUFFIX on the sentence the checker
already raised, so a consumer matching `no field '…' on` or `unknown type '…'` keeps matching.

**The names stay free for a program's own use.** Only the collection built-in is removed: a
record field named `size` reads as before, a `self`-function `size(self: {[K]: V})` is reached by
`m.size()`, and `len`, `Array` and `Record` resolve to a program's own declarations — each
redirect fires only after resolution has already failed. `N.size`, a `flat` record's byte size,
is a layout constant on a TYPE name and is untouched.

**Priced — BREAKING for `m.size`.** In-repo: 148 sites in 55 fixtures under `tests/cases/`, 147
derived and 2 curated corpus cells, 6 capability probes and 4 matrix templates, one compiler
diagnostic that recommended `m.size`, 17 inventory-row witnesses, two design-doc snippets, and eleven generator scripts (`gen.py`,
`gencensus.py`, `mkmatrix.py`, `genorder.py`, `d341/mkgrid.py`, `day-one/grammar.py`,
`sabotage.py` and four one-shot repro scripts) now spell `.length`; the corpus moved no cell. None in `std/` or
`compiler/`. Consumers: plumb has three (`tools/fuzz-gen.vl:233`, `tools/translate-all.vl:251`
and `:267`) plus the filed repros PL-025 and PL-035; glean, sunsuz and webcraft have none.

## `in` is a for-loop keyword, not an operator (owner ruling Q10, 2026-09-25)

**Ruled (a): `a in b` in an expression is parsed only to be refused, with the membership test
the receiver does have.**

| receiver `b` | the sentence ends |
| --- | --- |
| a map (or a nullable one) | ``; to test for a key, use `m.has(k)` `` |
| a `Set` | ``; to test set membership, use `s.has(x)` `` |
| a list | ``; use `xs.includes(x)` for a value, or `i < xs.length` for an index`` |
| a string | ``; to test for a substring, use `s.includes("a")` `` (with the program's own operands) |
| anything else | the head alone: `` `in` is not an operator in VL outside a `for` loop's head `` |

Before the ruling `"a" in m` was a parse error cascade — `expected ',' but found 'in'`,
`undeclared identifier 'in'`, a second comma error and a `print` refusal for one mistake. Why
not make it work (option b): `has` already answers for a map and a set, and a list has two
readings (a value or an index) that `in` would have to pick between; refusing costs one parser
rule, teaches the right method, and keeps the keyword free if a working `in` is ever wanted.

**Mechanism.** `in` stays a soft keyword, an `IDENT` token. `parseBinary` gives it the
relational tier (`IN_PREC`, the binding power of `<`) when it follows an operand on the same
line, and builds an ordinary `BinExpr` with op `in`; the checker refuses that op first and
answers `boolean`, so `if x in xs && y` is one diagnostic. A `for` head consumes its own `in`
before any expression is parsed; `in` at the start of an operand is still an identifier
(`let in = 4; print(in + 1)`); a line break before `in` still ends the statement, since only
token kinds with a binary precedence continue a line.

**One spelling that ran now refuses.** VL accepts two statements on one line with no separator,
so on master `print(1) in = 5` — a second statement assigning a variable named `in` — ran. `in`
after an operand on the same line is now the operator, so that line is a parse error
(`expected an expression but found EQUAL`). It is loud, the fix is a line break or `;`, and no
`.vl` file in `tests/`, `std/`, `compiler/` or `scripts/` (the distilled corpus included) has it:
the tree was searched for `in` outside a `for` head, and every use is `in` as a variable at the
start of a statement or operand, which parses as before.

## An `i64` map key is a third key probe, hashed by a 64-bit multiply into the i32 key's pair index (collections Q8 (a), owner ruling 2026-09-25) — D2505

**Ruled (a): `{[i64]: V}` is a built-in key type now**, ahead of any dense-map or struct-key
work, as one more key probe inside the existing map helpers and with no new element-kind family.
Key equality and hashing are a function of `K` alone; there is no user `==`. It closes plumb
PL-018 and PL-029.

**THE REP.** The key is a KIND (`MAP_KEY_STR`, `MAP_KEY_I32`, `MAP_KEY_I64`, from
`typecheck.mapKeyKindOfTy`) where the emitter used to carry an i32-keyed boolean: the mono
sentinels are `-4`/`-5` (i32 map/Set) and `-6`/`-7` (i64), an mv slot's key column holds the
kind, and the struct differs from the i32-keyed one only in field 0, the i64 list. The index is
the i32 key's (tag, entry) pair layout, with a TAG in the key's place.

**THE HASH.** The tag is the top 32 bits of `key * 0x9E3779B97F4A7C15 mod 2^64`, the 64-bit
Fibonacci constant, and the slot is then placed from the tag by the same 32-bit Fibonacci step
an i32 key takes. Three properties decided it. (1) Every bit of the key reaches the tag, and two
keys that differ only in their high 32 bits always get different tags, because the difference of
their products' high halves is `d * lo32(C) mod 2^32` with `lo32(C)` odd. Folding the halves
with `xor` was the alternative the brief suggested, and it sends every key whose halves are equal
(`(n << 32) | n`) to tag 0. (2) Because the tag is 32 bits, the pair resize
(`__map_resize_i32__`) and the compaction re-place an i64 map exactly as an i32 one, so only the
probe is new: `__map_probe_i64__` compares the tag first and confirms against the keys backing
only on a tag match. (3) A tag match is not a key match — multiplication by an odd constant is a
bijection mod 2^64, so keys can be constructed to share a tag — which is why the probe keeps the
key compare, and why `i64-keyed-basics.vl` carries six keys with one tag: a seed whose probe
trusted the tag failed it.

**THE PRICE, MEASURED** (`bench/collections/map-i32`'s loop with only the key type changed, 200K
keys, 40M lookups, `-O`, min of 5 interleaved at load ~12): the same keys as i64 run 1.05x the
i32 map's time; the keys spread across the full 64 bits (`k * 4294967311`) run 0.67x, since the
i32 map places `7i + 3` by one Fibonacci step and the i64 map by two. A module with no i64-keyed
map builds byte-identically.

## A generic's member call is resolved per instance, in the same order — D2517

`recv.name(…)` inside a generic body has a type-parameter receiver, so which member it names
depends on the instance: `x.push(1)` in `f<T>(x: T)` is the list's own `push` at `f(xs)` and a
`push(self: i32[] | string, …)` function at `f("s")`. **Each instance resolves the call in the
language's one order — built-in method, then field, then `self`-function — on its own receiver
type** (`memberRungOnTy`, the same answer D2475's declaration refusal reads). The body was
typed once, against the function, so at an instance where a built-in or a field takes the call
the checker's pin requires that it fit how the body used it: the arity, each argument's type,
no named arguments, and for a built-in the value's type — `x.slice(0, 2) + 1` against a
`slice(self: string | boolean, …): i32` is refused at `f("hello")`, since the string's `slice`
returns `string`. A field's value is not held to the body's use: a field already took the call
per instance before this ruling (D1063), and `print(x.tag())` reads either value.

**A map or set method name leaves an un-annotated parameter open when a `self`-function of
that name is in scope (D2518)**, instead of demanding a map the function's own receiver may not
be. `map`/`filter` still demand a list: the pin cannot state a callback's parameter, and a site
the emitter cannot re-dispatch per instance (below) keeps the demand, so its built-in runs.

**Only a call on the generic's own parameter is re-dispatched.** A call through a local bound
from it, or from inside a closure, is refused at an instance whose built-in or field would take
it, naming both and the spelling that works (D2520, open); on master it ran the function.

## A collection's stated cost is contract, and an automatic representation is never slower than the baseline (owner ruling Q3+Q4, 2026-09-25)

Recorded from `docs/internals/collections-representation-design.md` (branch
`design-collections-representation`) §11 Q3 and Q4. The ruling, verbatim:

> A collection's stated complexity is contract, and so is this: no automatic representation is
> ever slower than the collection's baseline representation. Representations are chosen (1) by
> the type: always allowed; (2) by size only: allowed silently if it depends only on `.length`,
> has hysteresis, and falls back exactly to the baseline; (3) by data pattern: only when a named
> type already offers the same representation, the exit is one-way to the baseline,
> `vl run --stats` reports each exit, and the cost page names the trigger. No representation may
> change what a program prints. No build flag selects representations. The dense int-keyed table
> is a named, consumer-chosen type.

**The three tiers**, as a checklist for any change that gives one surface type a second
representation:

| tier | chosen by | allowed when |
| --- | --- | --- |
| 1 | the TYPE (`u8[]` packed bytes; a future `boolean[]` as `i8`, or a niche for `(i32 \| null)[]`) | always |
| 2 | SIZE alone | silently, if the choice reads only `.length`, has hysteresis (no flip-flop at one boundary), and falls back to exactly the baseline representation |
| 3 | the PATTERN of the data (density, ascending inserts) | only if a named type already offers the same representation, the exit to the baseline is one-way, `vl run --stats` reports each exit, and `docs/guide/costs.md` names the trigger |

Every tier obeys the two rules above them: no representation may change what a program prints,
and none is ever slower than the baseline representation. No build flag selects one, so a
representation is a property of the program and not of how it was built.

**What it settles.** Q3 was whether cost is contract (option (a), taken: a data-dependent mode
ships only with an observable and a cost page). Q4 was whether the dense int-keyed map is a
named type or a hidden holey-ascending mode inside `{[i32]: V}`. It is a named type the consumer
chooses: `IdTable<V>` in `std:idtable`, over a `(V | null)[]`, iterating in key order and costing
one slot per id up to the highest set. A hidden mode inside `{[i32]: V}` is not ruled out, but it
is tier 3 and needs `IdTable` to exist first (it does) plus the `--stats` observable (it does
not). The user-facing statement of the complexities is `docs/guide/costs.md`, and a change that
alters a row there is a contract change.

**Why a named type first** (the design doc's §7 step 2d). plumb's hand tables are already
arrays, so a mode inside the map would speed up none of them; a slot table iterates in key
order and keeps holes, which is a different contract and so a different type; and it adds no
branch to every map operation. Measured on plumb's access pattern (ascending ids 7 apart in one
shared id space, deletes 2,000 behind, 32 lookups per insert, `-O`): with a record value
`IdTable` runs 6.6 ns per operation against the map's 10.6. With an `i32` value it is on par
(11.3–13.7 against 13.4–19.2), because `(i32 | null)[]` boxes every element; the tier-1 niche
above is what would close that.

## A tree of integer literals takes a 64-bit destination's width, and a literal shift count must be below the operand's (2026-09-26) — D2709, D2710

**The rule.** A bare literal already takes its destination's type: `const x: i64 = 5` stores 5
at 64 bits. An operator tree over integer literals alone — `3 << 32`, `2147483647 + 1` — now
takes an `i64` destination too, so it is computed at 64 bits rather than wrapped at 32 bits and
then widened, and an operand beside an `i64` one takes that one's type, so `x + (1 << 40)` adds
2^40. An `i32` variable is never widened, so a tree that mixes one keeps the 32-bit rule, and an
`i32` destination is unchanged, wraparound included. A float destination is unchanged too: the
reading there changes the value of programs that run today and awaits a ruling (D2711).

**The shift count.** Wasm takes a shift count modulo the width, so `x << 32` over an `i32` is
`x`. A literal count below 0 or at or above the operand's width is refused, as in Rust and Go;
the refusal is graded after every literal tree has its width, so `const a: i64 = 1 << 40` is
accepted and `const b = 1 << 40` is not. A computed count keeps the wasm modulo. The one
program in the repo that relied on the wrap was a fixture that had recorded it by mistake.

## `--low-memory-unused` folds an i64 address's constant, and takes a size (2026-09-28) — plumb PL-061

**The ask.** plumb's translator addresses guest memory through i64 registers, so its natural
spelling of `[rsp + 32]` is `__load_i64__((rsp + 32) as% i32)`. That lowered to
`i32.wrap_i64(i64.add(rsp, 32))` and a load at offset 0: one add per access, which V8 cannot fold
into the machine addressing mode. Binaryen's `optimize-added-constants`, which `vl build -O
--low-memory-unused` already runs, folds only an `i32.add(x, C)` pointer, and has no rule for a
wrap of an i64 add. So plumb spelled every access in the explicit offset form
(`{ const mb = rsp; __load_i64__(mb as% i32, 32) }`), 28% of its 43.5M generated lines.

**The two programs, precisely.** Write `a = wrap(p)` (the low 32 bits of `p`) and `o` for the
access's own memarg offset. `wrap` is a ring homomorphism from i64 to i32, so the original
address `wrap(p + C)` is exactly `(a + C) mod 2^32`, for any `C`: the i64 spelling and the i32
spelling `a + C` are the same program, and the only question is the one the i32 fold already
answers. Wasm adds the memarg offset to the address WITHOUT wrapping, so

* original: effective address `((a + C) mod 2^32) + o`;
* folded, `wrap(p)` with offset `C + o`: effective address `a + C + o`.

They are equal whenever `a + C < 2^32`. Otherwise, for `0 <= C < 2^32`, the original's address
is `a + C - 2^32 + o`, which is below `C + o` because `a < 2^32`; the folded form's is at least
2^32, beyond any wasm32 memory (at most 65,536 pages, 4 GiB), so it traps. Peeling several
constants (`p + 8 + 24`) is the same argument over their sum: every wrap it can take lands below
the sum. **So the two differ exactly on an access whose effective address is below `C + o`,
and a promise that no access reaches below `N` makes them the same program whenever `C + o < N`.**
Not below `C` alone: with `o = 2000` and `C = 8`, the original's wrapped access lands in
`[2000, 2008)`, outside a 1 KiB promise. Binaryen checks the same total (`offset=1000` over
`+ 8` folds to 1008; `offset=2000` over `+ 8` stays an add).

**What VL's flag promises.** Before this change, `--low-memory-unused` passed binaryen's flag of
that name and promised exactly what binaryen assumes: the first 1 KiB is never accessed
(binaryen 130 fixes the bound at 1024 and ignores `--pass-arg=low-memory-bound@N`, checked).
Nothing VL itself emits touches linear memory below the heap window (no data section, no shadow
stack), so the promise is about the program's own intrinsic accesses and `std:buffer`'s window.

**The rule.**
* Under `--low-memory-unused` the EMITTER folds an address's added constants into the memarg
  when their sum plus the access's offset is below the promised size: an i32 `q + C`, and an
  i64 `(p + C) as% i32` as `wrap(p)` with offset `C` (`memLowFoldK` in `compiler/wasmEmit.vl`,
  set by the host through the seed's `setLowMemoryUnused`). Without the flag nothing changes,
  and the add wraps as before (`tests/cases/intrinsics/memarg-i64-address-wraps.vl`).
* `--low-memory-unused=<bytes>` promises a larger region; the bare flag is `=1024`, today's
  promise. plumb never maps its low 64 KiB and measured its accesses' constants: 95.13% below
  1024, 2.73% in 1024–4095, 1.79% in 4096–65535, 0.35% at 65536 or more, so `=65536` covers
  99.65% of them. Only VL can use a larger size, since binaryen cannot be told one; binaryen's
  own pass still runs for any promise of at least 1 KiB, and folds what inlining exposes.
* A heap window that starts inside the promise contradicts it: `--heap-base` below the size exits
  2, and so does a module that allocates from the default window (base 1024) under a larger
  promise. A module that never allocates is unaffected by where the window starts.
* The flag still needs `-O`/`-O3`, as before: it is a licence to optimise, and a debug build
  keeps every add.

**Why the emitter and not a pre-pass before binaryen.** The minimal target was that
`__load_i64__((p + 32) as% i32)` and `__load_i64__(p as% i32, 32)` build to the same wasm; the
emitter meets it before binaryen runs (`-O --low-memory-unused` builds the two to identical
function bodies, and a module holding both deduplicates them), for the sized promise too, where
no binaryen pass can. A pre-pass would have to be a wasm rewriter in the host, which has none.

**A trivial accessor's call folds too (PL-061, part 2).** `function ld64(a: i64): i64 {
__load_i64__(a as% i32) }` called as `ld64(rsp + 32)` has nothing to fold inside `ld64`, and once
`-O` inlines it the address is `i32.wrap_i64(i64.add(rsp, 32))`, which no binaryen pass folds.
Under the promise the emitter emits such a call in place (`emitLowMemAccessorCall` in
`compiler/wasmEmit.vl`): the accessor's own body, with its address operand replaced by `wrap(rsp)`
and 32 added to the memarg, and its value parameter's read replaced by the caller's argument. That
is the direct spelling `__load_i64__((rsp + 32) as% i32)`, so the argument above covers it. It
stays exact because only a trivial accessor qualifies: not generic, i64 parameters with no
default, one expression that is a scalar load of `a as% i32` under `as` casts and a `&` with a
literal or module `const`, or a store of `v` or `v as T` there, each parameter read once and in
parameter order. The arguments are then evaluated once each, in their order, before the access,
as the call evaluated them; a non-constant address, a named argument, an i32 argument or a
missing flag keeps the call. A rewrite after binaryen's inlining would have needed a wasm pass in
the host and could only reach binaryen's 1 KiB, and it would not have met the target: the two
spellings build to identical wasm only if they reach binaryen identical.

## Labels are marked at the exit, and any loop carries a value (owner ruling 2026-09-29) — plumb PL-073

**The spelling below is superseded**: a label is `@B` at the declaration and at the jump since
the 2026-09-30 ruling (next section). The semantics here stand unchanged.

**The rulings.** A block takes a label as a loop does, `B: { … }`. The label is named again at the
exit, Zig-style: `break :B`, `break :B v`, `continue :B`; the declaration stays `B:`. A bare
`break v` leaves the innermost loop with `v`, and a bare `break` keeps working, so `break x` with
`x` a name now means the value `x`. Any loop may carry a value: its type is the
join of every `break` value, a block's tail joins in, a `while`/`for` that can finish without a
`break v` adds `null` (`T | null`), and `while true` — a literal `true`, which cannot run out — is
plain `T`. `continue :B` on a block is an error. The guide is `docs/guide/loops.md`.

**Why the colon at the exit.** A label and a value share the operand slot after `break`, and a
value is the common case plumb's forward-exit blocks need. Marking the label rather than the
value keeps `break v` the short form and makes `break :B v` unambiguous at the parser, with no
lookup of which names are labels. Zig reads the same way.

**Why `null` for a loop that can run out and plain `T` for `while true`.** A loop whose condition
fails has produced no value, and `null` is VL's absence, the same rule as an else-less `if` used
as a value. `while true` has no such path, so adding `null` would make every search loop's result
need an unwrap that can never fire. The literal is the test, not flow analysis: `while 1 == 1`
runs out as far as the type is concerned.

**How it lowers.** The checker types the loop (`checkBreakNode`, `lpPopResult`); the emitter's
first pass (`loopValueRewrite`) turns a loop whose value is used into
`if true { let $lv: T [= null]; <loop>; $lv } else { __trap__() }` with each `break v` storing
`$lv = v` first, so every delivery position lowers the value through a binding it already
handles. A nullable `T` starts at `null`; a non-null one is carried out of the loop's `block
(result T)` frame by `br` and stored where the binding's read validates. A block is a `block`
frame with no `loop`. A loop whose value is discarded is a statement and `break v` evaluates `v`.

**What it costs a program without one.** Nothing: the rewrite and the formatter's fold are both
gated on a program holding a value loop, and `break`/`continue` lower as before.

**A labelled block is left only by its name (owner ruling, same day: option C, Rust's E0695).**
The first reading let a bare `break` leave the innermost loop *or block*, which made a block
silently capture a `break` meant for the loop around it. Now a bare `break`, `break v` or
`continue` never targets a block: one whose way to its loop crosses a labelled block, or a bare
`break` in a block with no loop around it, is refused at `vl check` naming both fixes
(`break :B`, or label the loop and `break :L`). A bare `break v` with no block in between still
leaves the innermost loop with `v`. The refusal is the parser's, which already tracks the labels
in scope; the checker and emitter never see a bare jump that could reach a block.

**One spelling needs parentheses.** A labelled block as a call argument, `f((B: { … }))`, since
`f(B: …)` is a named argument. Choosing the named argument keeps every existing call meaning
what it meant.

## A label is `@name`, and `{ name: … }` is always an object (owner ruling 2026-09-30) — D3374

**The ruling.** A label is one token, `@name`, spelled the same where it is declared and where a
jump names it: `@outer while …`, `@L for …`, `@B { … }`, `break @B`, `break @B v`,
`continue @L`. A label goes only on `while`, `for` and `{`; `@name` anywhere else is a parse error
saying so. The semantics of the 2026-09-29 rulings are unchanged: a labelled block is exited only
by name (E0695), `break v` carries a value, a loop's value is `T | null` and `while true`'s is
`T`, and loop labels stay optional.

**Why a sigil.** `name:` shared its spelling with an object field, so `{ a: { b } }` needed a
rule to say which it was, and every rule was wrong somewhere: #3293 read the inner braces, #3302
also read the token after them, and D3374 was the same braces reading as a block in a `then` arm
and an object in an `else` arm. `@` was unused, and `'` (Rust's `'a`) is VL's char quote. With
the label lexically distinct, `{ name: … }` is ALWAYS an object literal — a function or lambda
body, an `if`/`else` branch, a `match` arm — and the heuristics that existed only for labels
(`labelBraceOpensStmt`, `labelledBraceIsBlock`, the recorded object-looking arms and their note)
are gone. A labelled block is now a call argument as written, `f(@B { … })`, since nothing reads
`@B` as a named argument. What stays is the shorthand rule, which has nothing to do with labels:
a body `{ b }` is a block whose tail is `b`, and `{}` is an empty block.

**One spelling costs parentheses.** `break @C { … }` names the label `C`, so a labelled block
that is itself the value of a `break` is written `break (@C { … })`.

**Migration, and how long it lasts.** The retired spellings are parse errors with the fix:
`` `B: { … }` is no longer a label; write `@B { … }` `` (and the `while`/`for` twins, in statement
and value position), `` `break :B` is now `break @B` ``, and, when an object literal fails to parse
with a field `name: {` or `name: while` in it, `` `name: …` is an object field here; a label is
written `@name { … }` `` (`@name while …` for a loop). That note is how an old labelled block
first in a body reads now: as an object, so the note rides the object's own error. A
`break @C` that names no label and has a `{` after it adds that a labelled block as the value is
written `break (@C { … })`, and `@while` is refused as a label name. The detection (`oldLabelAt`,
`oldLabelFieldNote` and the `:` arm of `parseJumpLabel` in `compiler/parser.vl`) is kept only
while sources written before the ruling are migrated — plumb's generated units are the known
population — and is deleted once plumb regenerates; nothing else depends on it. One old shape
migrates silently and cannot be detected: an unused label on a loop first in a body,
`function f() { L: while c { … } }`, is now an object holding the loop's value, which the
checker refuses only when that value is `void`. `scripts/codemods/label-at.vl` rewrites a tree,
and rewrites that shape too.

## `{ name, … }` is an object too; only a lone `{ name }` is a block (2026-10-02) — D3475

**The rule.** Where a body, branch or arm may be either a block or an object literal, braces whose
first token (past newlines) is a name followed by `,` are an object literal, as `{ name: … }`
already was: `{ id, x: x }`, `{ id, x }`, a trailing comma `{ id, }`, and each of those across
lines. Braces holding a lone `{ name }` stay a block whose value is `name`, and `{}` stays an empty
block. The deciding function is `looksLikeObject` in `compiler/parser.vl`, which every such
position consults: a function or lambda body, an `if`/`else` branch, a `match` arm and a
statement.

**Why a comma, and why not a lone name.** No statement is followed by a comma, so `{ id,` could
only ever begin an object, and before this rule it was a parse error (sunpa SP-001); taking it is
a pure capability add that changes the meaning of no program master accepted. The trailing-comma
form `{ id, }` follows from the same argument: a block cannot contain `id,` either, so it is a
one-field object rather than a second rule. `{ name }` is different: it is a legal block today, an
`if b { x } else { y }` arm reads naturally as one, and reading it as an object would silently
retype every such program. The one-field shorthand object in a body position is written
`({ name })` or `{ name, }`.

## Parameter names in a function type are documentation (owner ruling A1, 2026-09-29) — plumb PL-060

**The ruling.** A function type may name its parameters, `type GuestCall = (fn: i32, rcx: i64,
rdx: i64) => i32`, and the names are never part of the type: `(a: i32) => i32`, `(b: i32) => i32`
and `(i32) => i32` are one type for assignability, joins, canon and type keys, monomorphization
keys and a union's member set. The editor shows them — hover and signature help on a call through
a binding whose annotation wrote them, through an alias too — and a mismatch diagnostic on such a
binding quotes the annotation as written. A named-argument call through a function VALUE
(`g(rcx: 1)`) stays refused, now with its reason: `named arguments work only on declared
functions, not on a function value`. Named calls on declared functions are unchanged.

**Why names are not identity.** Identity by name would put a name on every lambda and every
inferred function type, and make two otherwise equal closures unassignable over a spelling. As
documentation the step is reversible: resolving `g(rcx: 1)` against the static type's names (C#
delegates do) is purely additive later (A2), and refusing it now reads nothing into the names.

**All or none.** `(fn: i32, i64) => i32` is refused, `name every parameter of a function type, or
none of them`, at the list's `)`. A half-named list reads as though the unnamed slots were a
different kind of parameter, and "all or none" keeps the one question a reader asks — which
argument is which — answered by the type or not at all. A name inside a parenthesized type that
is not a function type names nothing and is refused too. Function types have no optional or rest
parameters today, so there is nothing for a name to attach to there. A keyword cannot be a name,
and one list cannot name two parameters alike — the same two rules a declared parameter list
follows, the second of which it now enforces too (D3279).

**Where the names live.** The parser keeps them on the `TS_FUNC` spelling node's text and never in
the synthetic type name, so nothing downstream of the parser can see them; the four spellings in
`tests/vl_fn_type_param_names_test.ts` build byte-identical modules. The editor reads them from a
second, never-cleared column of the annotation and alias spelling roots (`annTsWrittenOf`), since
canon drops the live root of an alias-spelled annotation. An annotation that writes names is not
reported as a redundant annotation: inference cannot recover what it documents. That check
resolves each annotation's alias names, so it reads a name → root map built once per program
(`aliasTsRootOf`), and `tests/vl_scaling_shape_test.ts` holds one name's price over 3,000 aliases.

**Not covered.** A method member of a type literal (`{ area(scale: f64): f64 }`) is a sibling
construct, not a function type, and still takes types only — D3270 asks for the same reading.
A call through a record FIELD (`o.cb(…)`) shows the field's type bare, since the field's
declaration is not reachable from the member's resolved structural type.

## A `const` with a literal value is a `match` arm (owner ruling A, 2026-09-29) — plumb PL-062, D3271

**The ruling.** `match sig { MAGIC => …, ROOT => …, _ => … }` where `MAGIC` is a `const` whose
initializer is a literal: the arm is compared by value and treated like the literal it holds —
duplicate arms, exhaustiveness over a literal union, and the dense-`br_table` lowering all read
its value. A bare name in pattern position that resolves to no type and to no such constant is a
hard error. VL has no binding patterns, so a bare name has no other meaning, and refusing it now
closes Rust's hazard where renaming a constant silently turns its arm into a catch-all binding.

**Decided in the lane, within the ruling.**

* **Which wins, a type or a constant of the same name, depends on the scrutinee (coordinator
  ruling, review round 2).** Over a VALUE vocabulary (an integer or a literal-union scrutinee)
  no type but `null` is ever a valid pattern, so a lexically visible literal-valued constant
  wins over a same-named type or type parameter. Over a union of types the arms are types, so
  the type wins and a constant there is refused as a value. This refuses nothing that could
  otherwise run. A hole scrutinee is decided by its arms, so there a type stays a type.
* **The module merge keeps both spellings.** It renames a pattern as a type, as before, and
  when a local value shadows the name it banks the value spelling beside the node
  (`matchPatValueName`), so each vocabulary reads the name it takes. Round 1 skipped the
  rename instead, which refused an imported type pattern that a local shadowed.
* **Imported constants work, renamed imports too.** They resolve through the import like any
  value reference. VL has no qualified module access (`mod.MAGIC` does not parse anywhere), so
  there is nothing qualified to admit.
* **A local constant shadows a module one**, where the `match` stands, as any read does.
* **The unused-variable lint counts an arm as a use only where the checker reads a constant:**
  a literal-valued `const` binding, with the name either no type the file could mean or the
  `match` visibly over values (a literal arm, or an `i32`/`i64`-annotated scrutinee). The lint
  runs without the checker, so this is the syntactic reading of the rule above.
* **Typed constants work** (`const K2: K = "a"` over `K`, `const W: i64 = 3` over `i64`); the arm
  reads the constant, so its type is the constant's and the assignability rule is the literal
  arm's. A `const TS: string = "a"` over `K` is admitted by value, as `k == TS` is.
* **Negative constants work** (`const N = -1`): the value is `-` over a number, exactly the
  negative literal arm.
* **Computed constants are refused for now** (`const B = A + 1`, `const A2 = A`). The ruling
  admits them when the compiler already folds them, and #3262 does — but in the emitter, after
  the checker, which needs the value for duplicates and exhaustiveness and keeps no constant
  scope (D1588). The refusal names the fix; D3272 carries the recommendation (one checker-visible
  constant evaluator the emitter's fold then reads).
* **Every other name is refused as what it is.** A `let`, a parameter or a loop variable reads
  "is a variable, not a `const`", a function "is a function", and a name bound to nothing is an
  unknown name. The checker banks a declaration only for its constants (the per-scope `const`
  chain it already kept), so the sentence does not tell a `let` from a parameter; a chain of
  every binding's declaration cost measurable compiler fuel for that one word.
* **A character or boolean constant is refused** with its own sentence: no integer or literal
  union arm takes that literal kind today, so the constant has nothing to be compared as.
* **An `f64` scrutinee stays unsupported**, as it is for literal arms (D1572).

**How it lowers.** The pattern node is rewritten in place into a read of the constant, so the
desugared test is the hand-written `scrut == MAGIC` and types, narrows and emits as that does;
the constant's literal is kept beside the node, and `switchLitPair` reads it, so a dense set of
constant arms is one `br_table` exactly as its literal spelling is.

## A literal binding takes its type from its uses (owner rulings (B), then B′ + C "for now", 2026-09-29) — D3246, plumb PL-054/PL-056

**Provisional.** The owner ruled (B) — a literal binding takes the join of its uses — and then,
after review showed operands re-typing values in ways nobody expected (`i * 0.5` beside an index
refused, `b / 3` turning into float division), refined it to **B′ for `let` and C for `const`,
"at least for now"**. Both are below; the grid and the review generator grade exactly these.

**`let` (B′).** An un-annotated `let` initialised by a bare numeric literal — possibly negated or
parenthesised — is re-typed only by:

* DELIVERIES of the binding WHOLE (through parentheses and a negation): a typed parameter, a
  typed binding, a field or element of a record or list literal delivered to a typed slot, a
  map value or other stored place, a nullable number slot (its number), an annotated return, a
  list index (`i32`), a map key;
* STORES into it (`s = e`, `s += e`), where `e`'s type counts, joined with the literal's own type
  (a float literal adopts the float stored into it: storing an `f32` into `let x = 0.5` makes it
  `f32`, D16490); a stored literal, whole or in the stored
  expression (`y += 3000000000`), bounds it to the types that hold that literal (`y = 3000000000`
  needs a 64-bit type; `y = 0xFFFFFFFF` is `-1` at `i32` and 4294967295 at `i64`, the width the
  other uses choose);
* a store of another literal `let` (whole or in an operand), solved jointly by a worklist; one
  read in an integer intrinsic's operand (`b = divU(a, 2)`) bounds `b` from below and is never
  widened by it, since an operand chooses nothing, while one in a float intrinsic's operand
  (`y = abs(x)`) is solved as a copy is: a float binding falls below `f64` only through an
  `f32` destination, which the target's answer can pass on but never widen, and the intrinsic's
  own first-pass `f64` bounds nothing (D3387). The answer does not depend on the order the bindings are
  declared in (D3343, plumb PL-079): the stores settle first, each binding offering only the
  narrowest type its own rows need, and only then does a store's target bound the binding
  stored into it — so `r9 = r10 * 2` widens `r9` to `r10`'s `i64`, never caps `r10` at a
  default `r9` guessed first.

Rules:

* **Operands never choose.** `s < n64`, `b + mk()` or `take64(b + 1)` give `b` no type; a read
  inside an expression is an operand of it. It still vetoes a type that would make that
  expression wider than where it goes: `take64(b); xs[b - 6]` keeps `b` an `i32`.
* **Within kind, except a float store.** An integer literal becomes only a wider integer (`i32`
  → `i64`), a float one only `f32`/`f64`. A destination of the other kind widens at that use as
  it always did, and the binding keeps its type — `takeF64(b); print(b / 3)` stays integer
  division. Such a destination still vetoes a choice the binding could not widen from:
  `take64(b); takeF64(b)` keeps `i32`.
* **A float stored into an integer literal `let` joins it** (owner ruling, 2026-11-15, reversing
  the clause above for stores: ruling 4.3's one join rule applied to a literal `let`'s stores). A
  store of a typed float that holds the literal exactly makes the binding that float — `let t =
  0; t = t + 1.5` is `f64`, `t = f` with `f: f32` is `f32`. A float literal stored, whole or
  beside the binding (`t = t - 0.1`), adopts a typed float stored there and makes it `f64` only
  where none is (`t = f; t = t - 0.1` is `f32`, D16490). A float that does not hold the literal
  exactly keeps the refusal (`let t = 16777217; t
  = f`). In an un-annotated generic, a store of the parameter's hole (`t = t + xs[i]`, `for x in
  xs { t = t + x }`) types the binding as that hole, so each call's pin decides: `sum([1, 2])` is
  `i32`, `sum([1.5, 2.5])` is `f64` (D16293). Integer-only stores keep the integer widening.
* **Vetoes keep the default.** A float-literal operand (rules out `i64`), a bitwise operand (an
  integer) and `==` with an integer literal (rules out `f32`) choose nothing; when the chosen type
  would break one, the binding keeps its literal's own type rather than being refused.
* The choice is the join of the in-kind deliveries and stores, else the meet of the destinations
  (`takeI32(b); take64(b)` keeps `i32`), else the narrowest type satisfying them all. Two in-kind
  uses nothing satisfies are refused with both named ("`s` takes its type from its uses, and they
  conflict: the use on line 18 needs `i64` and the use on line 19 needs `i32`").
* **A type parameter needs nothing.** An argument to a parameter whose type names one (`id(b)`)
  neither chooses nor vetoes, and a refusal never names it.
* An exported `let` is typed only by its own module's uses; an importer's use is an ordinary use
  of whatever type the module gave it.

Mechanism: a pass records the uses; a `let` whose type moved has its type written as a
synthesized annotation and the program is checked again (at most three passes), so the re-check
is the annotated program. A move no read can observe — a decimal or small-radix integer, written
only by literals that mean the same at `i32`, every read of which widens where it stands — skips
the re-check; only its recorded type (hover) then shows the literal's default. `prefer-const`
does not suggest `const` for a `let` whose type moved, since a `const` would not keep it.

**`const` (C, Go/Zig-style).** An un-annotated `const` initialised by a bare numeric literal has
no single type: every READ is its literal, typed by where it stands exactly as the literal written
there would be — a typed parameter, binding or field sets it; a binary operand beside a typed one
takes that one's type where the literal would; with no context it is the literal's default. So
there is no solve and no re-check for a `const`, and no cross-module effect: an exported `N` or
`std:fs`'s `ENOENT` is typed per read in each module (`half()` printing `N / 2` prints `3`). A
literal that does not fit the read's type (`const B = 3000000000` read as `i32`) is the literal's
own error at that read. `const x = -1` is its negated literal, as a `let`'s is. An annotated
`const` is unchanged.

Declaration order never changes a value: a read above the declaration, at the top level or in
a function written above it, is the literal too, so a literal `const` has no dead zone (a
`const` computed from anything else still has one). A binding initialised by a bare read of a
literal `const` holds that literal as if it were written there — `let bb = M` is a literal
`let`, typed by its deliveries; `const A2 = A` is a literal `const`, and a `match` arm — at any
depth and, at the top level, in either order.

Mechanism: the checker rewrites each read into a copy of the literal the moment it resolves it,
so the checker and the emitter see the literal, and the editor still records the read as an
occurrence of the name (a read above the declaration included), with the type it takes there
for hover. A parameter default and a `match` arm are rewritten like any read, so they take the
literal at the parameter's or the scrutinee's type (`x: i64 = B` and an arm `B =>` over `i64`
are 4294967295 for `const B = 0xFFFFFFFF`); an arm's diagnostics still quote it by name. A
default is delivered like an argument, so `x: f32 = 0.1` is the `f32` 0.1, written or read
through a `const`, as `let g: f32 = 0.1` already was. Two
kinds of read keep the NAME:

* a write target (`K = 1`, `K += 1`, `K++`): the write needs the binding, and its refusal names it;
* a `for` range bound or step: a range is `i32`, where a literal and its name read the same, and
  the constant-range refusals and the step floor judge a literal the author wrote.

One more is rewritten but flagged, because its check is about a literal the author wrote: a
newtype's brand (a named value is not brand-polymorphic). A shift count was flagged too, and
taken modulo past the width; since the exact-constant ruling it is a constant and refused past
the width as a written count is (D2724).

**Hints.** "redundant type annotation" on a literal `let` also requires the solve to agree. On an
annotated literal `const` it is withheld where the bare literal would read differently: an `f64`
meeting an `f32` operand, or a literal tree taking a destination's width (`take64(C * 1000000000)`).

**Programs whose behaviour changed.** Two kinds, and in every graded cell the new value is the
one the rule gives. An integer `let` widened by an `i64` delivery: `let b = 7; take64(b);
print(b * 1000000000)` printed `-1589934592` and prints `7000000000` (the review's B′ grid, 1,155
cells: 229 such values, each equal to its `i64`-annotated twin). And a `const` read in a context
where its literal means something else: `const M = 0xFFFFFFFF; let a: i64 = M` printed `-1` and
prints `4294967295` (the review's const grid, 590 cells: 135 values moved from master, each equal
to the literal written at the read). Neither grid loses a running cell. In the repository: two
inventory rows moved (D1730's `xs[i]` with `const i = 0` now keys and runs; D2443's
literal-`const` spelling runs, since a copy of a literal `const` holds the literal and no alias
of the shadowing local is formed, and the row is graded on its parameter spelling); fixture
changes are listed in the PR. The compiler's `gLowMemUnused` is annotated `i32` so the
self-compile does not re-check.

**Cost, against master `e70102886`.** One self-compile +0.8% guest fuel; the plumb-shape units
−8.0% / −8.6% (a `const` read is now a constant, not a global); plumb's runtime modules +0.6% to
+2.6% with no re-check; a generated chunk that builds on current master (`chunk_1`, its labels
respelled for the labelled-block ruling) −7.9%, its only difference each
`i64.extend_i32_s(local.get y)` becoming `i64.const 32`. The seed grows 40 KB (+1.1%) and the
seed-size baseline is rewritten with it.

## Exact constant arithmetic (owner ruling A, 2026-09-30) — D2712, D2724, D2725, D3053, D3054

**The ruling.** A `const` whose initialiser is literal arithmetic — numeric literals, other such
`const`s, parentheses, unary minus, `~`, `+ - * / %`, `& | ^`, `<< >> >>>`, with integer and
float literals — is folded and typed at each use. Its integer arithmetic is EXACT, like Go's
untyped constants or Zig's `comptime_int`; its float arithmetic is IEEE-754, as at run time
(owner, 2026-11-15, below). A use whose destination cannot hold the exact value is a check error
(`constant 2147483648 overflows i32`), never a silent wrap. It extends ruling C (a bare literal
`const` is its literal at every read). A tree that reads a variable, calls a function, or names a
`let` is untouched, and so is an annotated `const` except as below.

**Where it applies (owner, 2026-09-30).** A read of a literal `const` is already the literal
written there, so a tree of literals written in place is the same program as a `const` holding
it; the owner confirmed that scope. The fold runs on every such tree wherever it stands — a `const` initialiser, an argument, a shift count, a
generic body, a join — and on nothing else. So `x << (16 + 16)` is `x << 32` (refused, D2725),
`1 << K` is `1 << 40` (D2724), `[x, -(-0x80000000)]` holds 2^31 beside an `i64` (D3054),
`(-(-(-0xFFFFFFFF))) as% i64` is `-4294967295` like the single negation (D3053), and
`g<i64>(0)` over `x + (3 << 31)` adds 3 * 2^31 (D2712).

**Mechanism.** The checker folds a tree the first time it checks its root (`cexTryFold`, and
before any scope exists for a module initialiser, `cexFoldModInit`), computing it in
`compiler/const_exact.vl`, and rewrites the root in place into the literal of the value: a
decimal, a hex literal for a bit pattern (below), a decimal float, with a negation over it when
negative. Every use then types that literal exactly as it types one the author wrote, so there is
one set of rules for a literal and a constant, and the emitter never sees the tree. A name the
tree read stays an editor reference.

**The details, following Go.**

* Integer division truncates toward zero and `%` takes the dividend's sign, as at run time.
  Division or remainder by an integer zero has no value and is a check error (`division by zero
  in a constant expression`); the run-time trap is still there for a divisor that is not a
  constant.
* A shift count must be a non-negative integer (`shift count -1 is negative`). `<<` is exact and
  `>>` floors. A count too large for the destination shows as the value not fitting there, as in
  Go: `1 << 40` at `i32` is `constant 1099511627776 overflows i32`, and at `i64` it is 2^40. A
  constant count beside an operand that is not a constant is graded as a written count is
  (D2710): refused at or past the operand's width, a `const` name (D2724), a tree (D2725) and a
  radix count read at its full value (D3427).
* Mixing an integer and a float makes a float constant (`1 + 0.5` is 1.5); an integer `/` of two
  integers is still integer division (`7 / 2` is 3 at every destination; D2711).
* A float constant at an integer destination — a binding, argument, return, field or list
  element — is that integer when it is a whole number (`2.5 * 4` is `10` at `i64`); otherwise it
  is refused as any float there is.
* An integer constant at `f32` or `f64` is taken as an integer literal is: when that float holds
  it exactly, and refused otherwise (D1890's rule; a VL integer literal does not round).
* **A float constant folds in IEEE-754 (owner, 2026-11-15, lane O's spec question 9; this
  reverses ruling A's float half).** Folding never changes a float result: each float literal is
  its nearest double, each float operation rounds to the nearest double, ties to even, and an
  integer operand converts to the nearest double as it enters one. So `0.1 + 0.2` is
  0.30000000000000004, `1.5 % 0.1` is 0.09999999999999992, `(1.5 % 0.1) / (2.5 % 0.1)` is
  1.0000000000000007, and `1.0 + 1.0/9007199254740992.0` is `1.0`. A float zero keeps its sign
  (`0.0 * -1.0` is `-0`). The integer part of a mixed tree still folds exactly, and a float
  result at an integer destination is still refused unless it is whole. A tree initialising a
  binding annotated `f32` folds in `f32` arithmetic; at any other `f32` use the fold sees no use
  type, so the double result rounds once more to `f32` (D16414, open).
* **Precision.** Integers are exact to 512 bits, past which the expression is a check error
  (`constant overflows the 512-bit exact integer range`); Go's compiler uses the same bound.
* **A refusal names the constant and the destination** at an integer, float or union
  destination: `constant 2147483648 overflows i32`, `constant 123456789000 is not exact at f32`,
  `constant 1.5 is not a whole number, so i64 cannot hold it`, `constant 2147483648 fits no
  member of i32 | string`. A `u8` element keeps the literal's own refusal.

**Where VL keeps its own rules.**

* **A radix literal is the bit pattern at its use's width under every operator (owner,
  2026-09-30, ruling A on radix arithmetic).** `0x80000000 / 2` at `i32` is -1073741824 and
  `0xFFFFFFFF % 7` at `i32` is -1, as on master and in Java and wasm; an unsigned reading is
  spelled `divU`, `remU`, `ltU` or `>>>` (for `i32` and `i64` operands; since U1, a
  `u32` or `u64` operand reads unsigned under `/`, `%` and `<`, §"`u32` and `u64` are value
  types"). The width is the use's, which the fold cannot see, so a
  tree whose value depends on it is not folded and computes where it is used, as before:
  arithmetic (`+ - * / %`) over a pattern, `>>` and `~` over a pattern whose top bit is set at
  its own width (32 or 64 bits), any operation over a pattern wider than 32 bits (which an `i32`
  does not hold), and a pattern shifted past 32 bits. Such a tree is left whole: no decimal part
  of it folds on its own, so `(1 << 31) - 0x1` is 2147483647 at `i32`, as on master, rather
  than an `i64` literal minus a pattern. What reads the same at
  every width folds, and stays a pattern that fits a width by its digits: a negation, `&`, `|`,
  `^`, `>>>`, and `<<` within 32 bits (`0xFFFF0000 | 0xFF` is -65281 at `i32` and 4294902015 at
  `i64`; `0xFF << 24` is `0xFF000000`). A decimal literal is a number: `1 << 31` at `i32` is
  refused as Go refuses `int32(1 << 31)`; `0x1 << 31` is the pattern.
* **At an `f64` the use's width is 64 (owner, 2026-11-15, spec question 4.2).** A radix tree
  delivered to an `f64`, or beside an `f64` operator peer, computes at 64 bits with integer
  division and then converts: `let x: f64 = 0xFFFFFFFF + 1000` is 4294968295 and
  `(0xFFFFFFFF + 1000) + p` with `p: f64` adds 4294968295. This reverses D14990's reading, which
  computed such a tree at 32 bits (`const c: f64 = 0x7FFFFFFF << 2` was -4, now 8589934588).
  An `f32` use and no context keep their 32 bits (D16390).
* **In a float context a radix literal is the value its digits spell (owner, 2026-11-15, ruling
  4.1, as clarified).** At an `f32` or `f64` destination, or beside a float, the float must hold
  that value exactly, as it must a decimal integer literal (`const b: f32 = 0x7FFFFFFF` is
  refused); `as f32` / `as f64` rounds it, so `0xFFFFFFFF as f32` is 4294967296 where it was -1.0,
  the pattern's signed value. An integer context keeps the bit pattern.
* **A numeric literal joined with a typed value adopts its type where it fits (owner, 2026-11-15,
  ruling 4.3).** One rule for every join form, `if` and `match` arms, `??` and list elements: a
  literal beside values of one numeric type takes that type when the type holds it (an integer
  literal exactly, a float literal at `f32` as `let x: f32 = 0.1` does), and otherwise keeps its
  own and the join widens as before. `if c { 5 } else { f }` and `[5, f]` with `f: f32` are
  `f32`; `[0.1, f]` is `f32[]`; `if c { 9000000000 } else { f }` is `i64 | f32`. A join of two
  typed members of different types keeps today's reading. An un-annotated function's returns
  are a join too, so `if c { return 5 } return fv` infers `f32` (D2774).
* **A float division by zero, and a float constant past the largest double, are not folded.**
  `1.0 / 0.0` and `1e308 * 10.0` stay the IEEE computation they were, which gives the same
  Infinity or NaN; Go refuses both.
* `>>>` of a negative constant depends on the width it runs at, so it is not folded either, and
  a tree containing one keeps the literal-tree reading at its destination's width (D2709).
* A `u8` element takes a constant as it takes the literal (past 255 refused, a negative one
  stored truncated), since ruling C makes a constant its literal; whether a negative literal
  should refuse there is D3428's open question.
* An annotated `const` is a typed constant (owner, 2026-09-30): its annotation is the tree's
  destination, so `const x: i32 = 2147483647 + 1` is refused rather than wrapped.
* An integer literal past the `i64` range is refused wherever no float holds it exactly
  (D3425), where it used to keep its low 64 bits; a constant past it (`(1 << 62) * 4`) is refused
  at the use, not where it is declared, so `((1 << 62) * 4) >> 60` is 16.
* **A constant shift count decides an untyped literal operand's width (owner, 2026-11-15, Q8).**
  A count of 0 to 31 leaves the literal `i32`; a count of 32 to 63 makes it `i64`, so
  `(-3) >>> (40 + 1)` and `0xFFFFFFFF >> (40 + 1)` compute at 64 bits; a count of 64 or more is
  refused with E6.2's sentence (`4294967296 >> 65535`, `1 << 64`). An operand whose type is fixed,
  a declared `x: i32` or an `i32` destination (`const c: i32 = (-3) >>> (40 + 1)`), keeps E6.2's
  refusal for a count past its width. The count may be a literal or a constant tree (D16378).
  A shift is typed at its left operand, and a count never types it: an untyped literal takes its
  destination's or peer's width first, then a constant count's widening, so
  `(0xFFFFFFFF << 31) << c` at an `i64` is -17179869184 whether `c` is `i32` or `i64`; a variable
  count widens nothing (`1 << c` with `c: i64` is an `i32`), and `x <<= w` with `x: i32` and an
  `i64` count is legal.
* In a generic body, an `i64` operand beside a type-parameter operand records a constraint
  (`OP_LITFIT`) that a narrower pin refuses (`i32 cannot hold the 64-bit operand it meets`),
  since the body alone cannot see the width (D2712, D3426);
  an `f32` pin is refused by the direct spelling's pair rule, `operator '+' mixes f32 and i64` (D3429).

**Programs whose behaviour changed.** Every one computed a constant that wrapped, or a float
constant rounded step by step, and now has the exact value or a loud refusal. One more kind is not a wrap: an operation over
float literals under an `f32` operation (`y * (0.5 * 3.0 + y)`), which #3324 read as an `f64`
widening the operation above it, is now its constant, an `f32` literal beside `y`, so the
operation stays at `f32` (`tests/cases/arith/float-literal-operation-nested-f32.vl`). The
exact-constant grid
(`scripts/capability-probes/const-exact-grid.py`, since deleted; 36 initialisers x 15 uses x 2 spellings =
1,080 cells, expected values from Python's exact integers and fractions, and for the 180 cells
of radix-pattern arithmetic master's own output) grades 1,080 of 1,080 as the rule says; against
master `028dedb33`, 207 cells moved from a wrapped or step-rounded value (98 now refused, as `K`
at `i32` for `K = 2147483647 + 1`, and 109 now exact), and no cell that printed the exact value
on master changed.
The literal-binding grid (594 cells) still grades every cell as its rule program does; against
master `5e277ab52`, 172 of its cells moved from master's wrapped value to the exact one (a literal `const` read into `b * 1000000000`).
Fixtures that pinned a wrap were rewritten, each listed in the PR. Every module initialiser that
is a constant tree is folded before the module is checked — a `let` and an annotated `const` as
well as a literal `const` — so each is checked as the bare spelling of its value would be (a
`let` holding one is a literal `let`; an annotation on one is as redundant as on its literal).

**Cost, against master `028dedb33`.** The fold is one walk per arithmetic operator, stopping at
its first leaf that is no constant, with the operators a nested walk found to be none
remembered: the plumb-shape units +0.22% / +0.23% guest fuel, a generated plumb chunk
(`chunk_0`) +0.20% (most of its constants are arithmetic over a hex base, which the radix
ruling leaves at its width, so the walk is paid without the saving), the L2 self-compile
+0.8%, the seed +33 KB (+0.8%). plumb's 428 units check with byte-identical diagnostics; their
builds differ only as constants folded earlier (identical after binaryen's constant folding, or
after `-O2`, but for three `x86.vl` records whose initialisers became constant expressions). A
chain of `const`s whose exact value grows each step pays for the
growth: 200 floats each four times the last cost +65% over computing them at run time.

## Flow narrowing: per-path facts meet at joins (owner ruling 2026-09-29) — plumb PL-064, D3285

**The ruling.** General branch-join narrowing, built as one core plus slices, rather than a
special case for `if x == null { x = 0 }`. D2390's "flow analysis later" is this; its call rule
becomes the core's transfer function for calls. Slice 1 (this) is `if`/`else` joins. Slice 2 is
early exits (a `return`/`break`/`continue` dropping a path), slice 3 `match`, `&&` and `||`,
slice 4 loops (a fixpoint). Each slice ships at the same bar: no program that ran stops running,
and every newly accepted program runs correctly at the direct, `<T>` and hole spellings.

**The core.** Each path through an `if` carries narrowing facts, place key → type, over the place
keys the checker already has (a name, `o.v`, `xs[0]`, their compositions). The facts that hold
below the `if` are the meet of the surviving paths: a key reads at the join of what each path
left it at, a diverging path contributes nothing, an absent `else` is the fall-through path. The
state a path carries is the scope chain plus the path overlay, as before; what the core adds is
the per-arm ledger it folds (`narClob*`, one row per transfer) and the meet at the join
(`applyArmJoins`, `compiler/typecheck.vl`). One pass folds a subtree's rows in order, and the
join then replaces them with one summary row per key at the `if`'s own statement depth
(`narCompactIf`), so an enclosing join folds each inner `if` as a single transfer and the whole
thing stays linear in the function however deep the nesting.

**The transfer functions,** each the existing rule, now feeding the ledger rather than beside it:

- a null test, an `is` test, a discriminant or a type-guard call sets each arm's START for the
  keys it tests (`collectThenNarrows` / `collectElseNarrows`); a key the condition does not test
  starts both arms at its entry type;
- a write narrows the place to the member it stores: the straight-line null strip (`x = 5` over
  `i32 | null`), the re-narrow under a guard (#3289), a path's twin (D1848). A non-null write to
  an un-narrowed nullable path is now a row too;
- a call that may write the place ends its narrowing (D2390), as a row the join cannot merge a
  fact back over; so does a variable-index write to any cell of the receiver, and an aliased write;
- a write inside the condition may or may not have run, so it joins into both paths.

**Where the join lands.** In the block that holds the `if`, banked like the post-guard
fall-through, which is exactly the lifetime of the emitter's push after the statement
(`pushPostGuardNarrow`); the earlier in-place write at the binding's own depth outlived a loop
body or an enclosing arm. An `else if` link installs nothing of its own, its parent joins it. An
`if` in value position installs when its statement ends, and only when it is that statement's
whole value (a `let` initializer or an assignment's right side), since nothing else guarantees it
ran. A join row naming a name a closure writes is renamed to that name's cell (D3288).

**A fact is about a binding, not a name.** A ledger row records the binding its key's root
resolved to (`narClobDecl`, `narBindDepthOf`), so an inner block's `let x` neither feeds nor
retires the outer `x`'s join. A path overlay slot records the declaration its root resolved to
(`npRoot`), so any inner binding of the root hides it for its scope (D14541), and the emitter pushes a shadow
entry that hides the outer narrowings until the block ends (`shadowNarrowFor`). The respelling
pass that renames a captured binding renames its join rows with it. A call that may write a
place leaves its row on its path even when a sibling arm already retired the name in place, so
the meet sees both paths' ends.

**A kill on any path survives the meet.** A call that may write a place, an alias write, a
write to an outer binding an inner declaration hides, and a write with no key (a computed index)
leave the place UNKNOWN on their path (`NAR_UNKNOWN` in the fold), and so does a write to any
prefix of the key, the root included, whatever it stored (D3319: sound and deliberately
imprecise, since `a.in = { v: 5 }` could re-narrow `a.in.v` but slice 1 does not read the
literal's fields); only a later write at that
arm's own depth replaces it, and the meet declines a key any surviving path leaves unknown. A
kill row is pushed even when a sibling arm already retired the place in place, so no other
path's re-narrow can erase it. Inside a loop, a write the body may make to the key, to a prefix
of it, to a cell of its receiver at a computed index, or to the same field through another
receiver ends the fact before the loop (`loopWriteMayReach`), since the reads before it run again.
Through another receiver the write's value is judged against that place's declared storage, so a
non-null write keeps the fact, as master did and the straight-line alias rule does.

**Every path write leaves a row, and a retired entry is not a read.** A write over a
narrowing that a sibling arm or a kill already retired in place still records what it stored
(D3315), so no path is mistaken for untouched. After such an `if` the path narrows again on the
next non-null write, a join installs even over a retired entry, and an assignment's target is
never refused as a read of the retirement (D3316). A loop's literal-subscript write names its
cell (D3317), and the else arm of a null test restates a path a live overlay already held
(D3318), so a then arm's in-place retirement cannot leave the two halves disagreeing.

**What slice 1 declines.** A key whose path types hold a type variable or a hole: inside a
generic body `T | null` is gradually assignable to `T`, the join would read as `T`, and join rows
are banked per node while the emitter lowers per instance (D3286, open). A condition-tested key
where one arm diverges stays with the post-guard rule, which slice 2 routes through the core.

**Cost.** Two GROWTH axes in `tests/vl_scaling_shape_test.ts`: sequential joins of one name read
3.98 (linear), and joins nested deep 5.26, which is the depth-proportional walk a write makes
over the name's narrowing layers (`narWriteStorage`), not the join. Master's nested straight-line
writes already read 8.2 on that walk; the emitter's narrowing stack now keeps a per-key slot
index so a lookup or retirement costs the key's own entries rather than the whole stack, which
took a flat run of straight-line writes from 10.5 to 3.95.

**A `.length` test proves the next pop (owner ruling A on sunpa SP-008, D3558).** Inside `if` /
`while k.length > 0` (also `!= 0`, `>= 1`, `0 < k.length`), the first `k.pop()` is the element,
not `T | null`. This is a fact about a list place rather than a type, so it is kept beside the
narrowing core (`neEnter`/`nePopTakes`, `compiler/typecheck.vl`) and not in the ledger: it is
consumed by the pop rather than joined. It is ended, in checking order, by anything that may
shrink or rebind the list or re-run the pop: any call or operator that may dispatch (which is how
an alias's pop, a closure's and a callee's are caught), a write to the key's root name, any
write to a field or element (another name may reach the same list), a declaration of its name, a loop, and a call with named arguments, whose arguments run in
parameter order. A `push` ends it too, as the ruling says, though it cannot make the list empty.
The emitter reads such a pop unchecked; there is no postfix `!` (declined; D3555 names it).

## Record covariance: only a fresh value widens (owner ruling "A, with C eventually", 2026-09-29) — D2996

**The ruling.** A record delivered where a record of the same field names stores a field
differently is allowed only for a FRESH value: an object literal at the delivery, which is built
there, or a binding that holds only a literal, which adopts the destination type. Any existing
record — a binding, a call result, a field — is refused, and the message names both fixes:
build the source at the wider type, or copy it with a literal `{ f: i.f }`. Records are shared
references, so widening one in place lets a write through the wider handle break the narrower
one's invariant; this is the array-covariance rule ("No implicit container widening") for
records. Copy-on-delivery (B) was rejected because it silently changes aliasing. Read-only
covariance (C: a `readonly` record type or view) is a later, additive extension: it only admits
deliveries this rule refuses, so nothing here precludes it.

**Rep, not type, decides.** The rule asks whether the two records STORE a field differently
(`fieldStorageEq`), not whether their types differ. A list field and its `readonly` view, an
integer literal type and `i32`, a map whose entries store alike, and two records whose fields all
do are one storage, and the delivery is shared soundly as it always was; D2060's reads-only rule
still governs writes through such a handle. `i32` into `i32 | null`, `i64`, `f64` or
`i32 | string`, `O` into `O | null`, a record into a union of records, a string literal union
into `string` and a nested record of any of these differ.

**Where it is asked.** Every delivery the checker's assignment seam sees (argument, return,
binding, assignment, field and element store, `push`, list literal element, closure argument,
generic receiver) and every join operand (`if`/`match` arm, `??` operand, inferred return, list
literal element) is queued and walked once the pass is over (`recRunPending`, beside D2060's
`rcwRunPending`), when the occurrence index is complete; a pair of types no existing record could
be refused at is dropped before anything is resolved, so a program with no such pair pays
nothing measurable (plumb's shape units read +0.04% guest fuel).

**What counts as fresh.** The walk follows a value to where it was built: through parentheses,
un-annotated bindings (a `const`, or a `let` assigned only object literals), `if`/`match`/block
tails, both `??` operands (an existing record on either side is refused), an element read of a
list literal, a container built by inference (`Map()`, `Set()`, a generic call whose result names
a type parameter and into which no existing list goes), and a generic identity call (`id(x)`, a
bare `T` result from one `T` parameter). An object or list literal reached that way is fresh and
judged field by field and element by element. One reading goes past the ruling's words and is
recorded as such: **a call of a function with no declared result (a lambda bound to a name
included) that returns only fresh records is fresh too**. The distilled corpus depends on it —
refusing those call results cost 598 behavioural classes (17,155 census cells) of running
programs — and it is the same fact as a binding: nothing else holds the value. A returned local
that the function also hands to another place (an argument, a store, a literal) is shared, and is
judged by its type (D3341).

**Adoption, and where it stops.** A fresh BINDING delivered where a record of its field names
stores a field differently takes that record as its type: the destination is written as its
annotation and the program is checked again, the literal-binding re-check of D3246. Every later
use then sees the destination type, which is what makes D2933's element delivery run, and two
demands that store differently are refused naming both lines. The binding is found the way
freshness is (D3441-D3443): through an `if`, `match` or block tail, either `??` operand and a
generic identity call, and at a union destination on the member the value lands on, its one
record (or list of records) member of those field names, as the annotated twin
`const q: D = …` lands. Adoption is all or nothing per binding, and it has these limits:

* **Across a numeric width or kind the binding adopts fully** (owner ruling D3339 (A),
  2026-09-30): `const q = { v: 1 }` delivered as `{ v: f64 }` is that type at every read, before
  the delivery and after it, so `q.v / 3` prints `0.3333333333333333` exactly as
  `const q: D = { v: 1 }` does. It is the literal-binding rule (B′) one level down: a literal
  takes its type from its deliveries. A delivery the literal's own type refuses outright
  (`i32` into `f32`) adopts too (`recAdForce`). The re-check is never undone for such a binding:
  a read that needs the old width (`const n: i32 = q.v`) is refused, as the annotated twin's is,
  and the refusal names the adoption. The first attempt served such reads at the literal's own
  type one read at a time, and that leaked through lambdas, loops and identity calls and changed
  the values running programs printed. A destination that drops a nested field is a shape the
  literal cannot be written at, so that delivery keeps its own-type build.
* **No adoption of a function's result.** The first candidate wrote the destination as a
  function's declared result, and an annotated function whose literal is built at a declared
  record of its own fields is invalid wasm where the un-annotated call ran (D3342). A function's
  call stays master's delivery, with one exception (D3444): a function called at exactly one
  site whose every returned value is an object literal builds those literals at that call's
  destination (their rep type, `recFnBuiltAtDst`), which lets an integer field land in a float
  one and takes precedence over a declared row of the literal's own fields (D2437, D3349,
  D3351, D3430). Called at two sites, such a delivery is refused as below; building both at the
  destination would be adopting the function's result.
* **The re-check is undone** when it refuses anything but the adopted binding handed on whole,
  for an adoption that changes no number's width or kind.
* **A destination that merges two of a field's own numbers blocks it** (owner ruling, 2026-11-12,
  D12462). Where the re-check is undone and the binding keeps its own type while it is built at
  the destination, the delivery is refused when the destination stores two of a union field's own
  numbers as one member: once delivered, the binding is one record with two views, and the
  own-type view cannot tell them apart (D3011's refusal, `recAdMergeRefuse`). Two numbers merge
  when they land on one destination class, whether one of them is held there (`i32 | f64` into
  `f64`) or neither is (`i32 | f32` into `f64`). Keeping the own member's tag inside the wider box
  was rejected: it changes the rep every reader of the destination sees, to serve a spelling whose
  neighbours (one numeric member, an annotation, a second literal) already run. Writes through the
  destination need no condition of their own: D2060 refuses a widened write.

Where master built invalid wasm for a delivery the checker neither adopts nor refuses as
existing, it refuses instead, with the existing-record wording: a record a function called at
more than one site built into a record (not a union) with a
bare `f32`/`f64` field it holds as an integer, which has no conversion (`recFloatBuiltElsewhere`);
a literal built inside a function or through a generic identity call where a record of its own
fields is declared, by a `type` or inline in an annotation (D3430), which builds it at that row
(`recBuiltAtDeclared`, D3338 — a method or generic argument declines, since `Map.set` of the same
call runs on master; a fresh call handed through a generic identity is judged at the identity);
and one binding or function a kept delivery builds at another
storage and that is handed on whole at its own type, or delivered at two storages
(`recKeptConflicts`).

**Measured for lane RC3, against master `028dedb33`.** The annotated twin is the oracle. A 312-cell
grid (six field pairs, seventeen delivery positions, reads before, after and none): 0
disagreements, 62 running cells print their twin's new value, 0 runs lost. A 216-cell
function-result grid and a 162-cell declared-own-row grid: 0 runs lost, 168 cells from a
refusal or invalid wasm to runs, 14 from invalid wasm to a refusal; the 48 cells still disagreeing are a function called at two
sites or handed through a generic identity, both refused, none invalid. The distilled corpus
moves exactly as master's does, and plumb's 214 entry files check identically. A union
destination (`R | string`, `R | null`, `R | G`) keeps master's boxed build of a fresh call at
every site count (a 72-cell grid and the #3325 review's 720-cell grid: 0 runs lost).

**Measured before landing, against master `2b30e3674`, after the #3312 review.** The distilled
corpus lost no runs. The review's 1,344-cell grid: 0 value changes, 0 fresh runs lost, 9 invalid
modules to runs, 1,012 invalid or emit-refused cells to check refusals; 12 existing-record runs
(`O` into `O | null` at a map value or closure capture) are refused as the ruling requires, and 74
cells stay invalid or emit-refused as on master (D3339, D3349-D3351). A 540-cell width grid
(six width pairs × six fresh spellings × five positions × three uses): all 320 running cells
print master's values, and all 220 invalid or refused ones are now check refusals. The 936-cell
position grid and the 88-cell adoption grid show 0 value changes and no new silent cell.
plumb's 508 files check identically.

**Measured for the D3339 ruling, against master `d0789e90a`.** The oracle is the annotated twin.
A 1,920-cell grid (five field pairs, three literal shapes, eight readers, eight delivery
positions, reads before and after the delivery) and a 324-cell grid of second demands both
agree with their twins everywhere except nine cells of D3340's container refusal, identical on
master. 572 running cells print a new value, each equal to its twin's. 73 running cells are now
refused, each as its twin is: a read that needs the literal's own width after the adoption
(`const n: i32 = q.v`, an interpolated `f64 | null` field). The distilled corpus loses no runs
and 26 classes (3,795 census cells) move from a check refusal to runs.

## A function value at another function type is adapted where it is delivered (2026-09-30) — D3073, D3112

The checker admits a function value where a function type of another rep is expected (a record
result read as a union, a record list read as a `readonly` union list, a union parameter read as
a record one), and a function value keeps the `$fnsig` it was built at, so the call through the
destination's type trapped. The coordinator's note on D3073 was: (A) an adapter at the delivery for
a result a read-only view serves, (B) a check refusal for anything that needs a copy.

**The adapter is a rewrite, not an emitter thunk.** `fvaAdapt` (typecheck.vl) replaces the
delivered expression, in place, with `(p…): R => f(p…)` at the destination's type and checks it
as written code. Each argument and the result then convert through the delivery that already
exists for them (the D3041 view, a union box, a generic's instance), and a conversion the language
refuses is refused by the same rule a hand-written wrapper meets: D2715's `A | B` result read as
`B` is the record-covariance refusal, since a call's result is not provably fresh. An emitter
thunk would have needed its own copy of every delivery conversion. A function declaration or a
`const` is called directly; any other value is read once, as the argument of a lambda called in
place, so a later store to a `let` does not reach the adapter.

**"May differ" is decided on the rep, not the type.** The checker has no `$fnsig` key (the
emitter interns those after checking), so `fvaSlotMayDiffer` mirrors what the key ignores: a single
literal is its base scalar (`() => "ab"` is `() => string`), a union's members compare as a set
(`Circle | Sq` is `Sq | Circle` and `Shape`), a list differs only by its element, and anything else
unequal counts as a difference. The #3314 review's first round lost 79 running cells to a
type-level comparison that forced adapters, and container refusals, on same-signature functions.

**A function inside a container is refused, not adapted.** A list, record, map or `| null`
holding functions taken at a wider function type would need each function rewritten on the way,
which is a copy; the check refuses it and names the fix. A literal adapts each element or field,
since that is a delivery per element. The `| null` case could be adapted behind a null test, but a
lambda parameter of nullable function type has no representation in the function-value ABI yet.

**A result widened exactly as a number is admitted (2026-11-12, D15896).** `(i32) => i32` is a
`(i32) => f64`, and `() => i32` a `() => i64`: the adapter's body returns the call, and `i32` to
`f64` there is the delivery a `return` already makes. This lifts D9011's refusal, whose premise
was that nothing converts a function's result. The container rule is unchanged: a held list or
record of such functions is refused (D15895), and a literal adapts per element. A parameter
widened the same way stays refused; only the result direction was ruled.

A numeric literal union widens the same way (D9492): `() => 1 | 2 | 5000000000` is a `() => i64`
and a `() => f64`, because a `return` delivers it there (`litNumUnionConverts`: the destination
holds each literal exactly), and the adapter's `return` converts it. A member the destination
cannot hold (`16777217` in `f32`, `5000000000` in `i32`) keeps the union refused there.

**A generic function named as a value is always adapted**, whatever type the checker gave the
name, so its instance is built by the adapter's direct call (D3112, D3113). One held with no
concrete function type at all is D3381, which asks for a ruling.

Measured against master `3291e99e1`: the distilled corpus lost no runs, the filed-witness grader moved only
the five rows this re-grades, and plumb-shape guest fuel moved +0.02% (main and tail). The
compiler's own source has no delivery the adapter rewrites (its first self-compile was
byte-identical to the second).

## A map read off a hole is read at the map its instance pins, by the emitter only (2026-09-30) — D3130, D3155

A read `m[k]` off an un-annotated parameter (or a `<T>` one) is an element derivation of the
hole, and at a map pin it is the value or `null`. The emitter never resolved it there, so a hole
instance read every map as a plain `i32` map: a `boolean` printed `1`, an atom printed its id, and
a scalar miss bound the raw `0`.

**The emitter resolves it; the checker does not.** `holePinReadOf` and `nodeTyPinIxOf` answer the
derivation at a map pin (`mapPinReadTy`), and the emitter's map readers ask the receiver through
`mapRecvTyIn`: its recorded type, else the instance's own binding (`holeOperandTyOf`, or the exact
binding of a `<T>` instance), else the program's one banked pin. The #3282 candidate resolved it in
`substHoleTyReal` as well and lost running cells in each of four review rounds, because every
deferred `??` and demand re-asked at the pin changed at once. The price of leaving the checker is
D3400: a demand on the read (a member access on the nullable result, `print` of a map) is not
re-asked at the pin.

**A `??` default that no member can hold keeps the template reading.** `atomMap[k] ?? 5` is an
`AB | i32` join, which no spelling lowers (the direct one refuses it at check, and `x ?? 3` over a
`K | null` binding is an emit refusal). Reading that map at its pin makes the emitter refuse it,
which loses the twelve `d3127-coal-price` cells whose key misses and so print the default. Those
keep master's lowering (`coalMapReadForeignDefault`); the hit that prints the id is D3127.

**The binding's box comes from the one banked pin**, since a shared `LetDecl` carries one
synthesized annotation. Two calls at two map types therefore still bind the raw scalar (D3398).

Measured against master `8df60e472`: the distilled corpus lost no runs, rep-fuzz is exact, the
filed-witness grader moved only the five rows this re-grades, and plumb-shape guest fuel moved
-0.03%. Lane MH's map-read grid (11 value types, 9 readers, a hit and a miss, a field or a bound
receiver, in the hole, `<T>` and direct spellings) went from 67 wrong values to none against the
direct twin, and from 68 invalid modules or traps to 44, all of them D3399 or D3400. It lost no
running cell with `i32` or string keys or with a second instance.

**Review round (#3318).** Two instance readers must not outrun the fused map `??`. A store
narrows the read after it to non-null, and `coalesceOperandPinNonNull` then emitted the bare
read, which is still the map's nullable rep (6 cells ran on master and built invalid wasm); a
fused map read now keeps the fused lowering. And a `??` over an atom map read whose default is
a hole's read of the same kind keeps the `-1` niche (`coalMapReadNulAtomTexts`), where `print`
had spelled the sentinel as a member. The pin-nullable default is asked only there: widening
`coalesceDefaultNullable` itself broke three `d3127-coal-price` chains. Two `<T>` cells moved
from a refusal to D3398's wrong value, recorded as the named set `mh-two-instance-price`.

## `vl fmt` keeps a field written as shorthand, and an object literal is one line when it fits (2026-10-03) — D3478, sunpa SP-004

**A field prints the way it was written.** `{ seq }` stays `seq` and `{ seq: seq }` stays
`seq: seq`; the formatter converts neither way. Shorthand is a supported spelling, and a
formatter that rewrites it means a file only ever holds the long form, and that every format
moves text under the author's next scripted edit (sunpa lost two fields that way). It is the
formatter's own standing rule, "never re-spell what the author wrote". Method shorthand
`{ f() { … } }` is a separate, older decision and still canonicalises to the arrow field
(`docs/internals/format-notes.md`).

**Meaning cannot move: the printer adds no braces, keeps an object's parens, and keeps the
comma on a lone shorthand field.** A one-field `{ id }` in a body position is a block, so an
object there is written `({ id })` or `{ id, }` (D3475). The `Paren` node keeps the parens, and
a single shorthand field written with a comma after it prints as `{ id, }`, the one place the
one-line form keeps a trailing comma: dropping it, as every other one-line list does, turned
`{ id, }` into the block `{ id }` (found by D3475's own round trip). Several fields (`{ id, n }`)
print the same tokens and re-parse the same way. The printer recognises a shorthand by its
value sharing the key's source position, which a written `seq: seq` cannot. The fmt tests prove
the round trip by running both spellings, and the D3478 one by building them to byte-identical
wasm.

**Layout: one line whenever it fits.** An object literal takes the same `wrapList` rule as a
call's arguments and a non-scalar array: one line if it fits in 80 columns from where it starts,
else one field per line with a trailing comma. How the author wrapped it is not consulted, so a
literal written over several lines that fits is joined, and one that does not is split. That is
the rule calls and arrays already follow (an array of scalar literals keeps the author's uniform
rows, which an object has no analogue of). The SP-004 split was not a layout rule: expanding the
shorthand pushed the literal past the width. Keeping the author's line breaks was considered and
not taken: it would make objects the one bracketed list whose layout is the author's, and a
written break would then survive every later edit that shortened the literal.

## Runtime numbers of different types join as a union, and operators dispatch per member (owner ruling, 2026-09-30) — D3345, D3363, D3449, D3450

The goal is that no annotation is ever required, and a join that silently widened `i32` into
`f64` lost the one fact an annotation would have kept: which type the value is. The ruling has four
parts. A literal adapts, as before (`if c { 2.5 } else { 5 }` is `f64`). Two runtime values of
different numeric types join as their union (`i32 | f64`), in any arm order, beside a `null` arm,
and in the direct spelling, a generic pin and a hole alike. An operator over a numeric union
computes at each member's own type and yields the union of the results (Julia's dispatch), so
`i64 | f64` stays exact and `is` still answers after arithmetic. A numeric union delivers into a
single numeric type only when every member converts to it exactly.

**What a "join" is here.** The arms of a value `if` or `match`, an inferred return set
(`return` statements, a tail `if`'s arms, the implicit tail), and — since the owner's ruling of
2026-10-03 below — a `??` and its default, and a list literal's elements. An arm counts as a literal when
every value it yields is a number literal, an operator tree of them, `null` or an assignment, and
one is not `null` (`valueIsLitOnly`): an arm of only `null` adapts to nothing, so `if a { x } else
if b { y } else { null }` keeps `x` and `y` apart. A literal inside a union chain boxes at its own
type when that type is a member (`if a { y } else if b { x } else { 4 }` boxes `4` as `i32`).

**Where the rule lives.** `joinTys` takes `njApart` for one call; `joinArmLit` and `inferRetJoin`
set it when neither side is a literal, and `numApartJoin` then keeps the numeric members apart
instead of taking `assignable`'s widening. A join kept apart over type parameters is marked
(`markTpJoinApart`) so its pin re-joins apart too (`rejoinMembers`), which is what closes D3345; the
emitter's pin join (`joinPinnedArmLit`) reads the same literal flags off the arm nodes.

**Dispatch is a lowering, not a desugaring.** `emitNumUnionBin` stashes each operand once in a
lazy-frame slot keyed by nesting depth (codes 26 and 27), tests the box tag, and runs each member
pair through the scalar opcode tables at the pair's type (`numPairOpTy`, the checker's own pair
rule, so the two cannot disagree). A rewrite into an `if` chain would have needed a fresh binding
for every operand that is not a place, which VL has no expression form for. A pair the scalar rule
refuses (`i32 + f32`, `i64 + f64`) refuses the whole operator, naming the pair.

**A program with no numeric union pays one global read per hook.** `numUnionMinted` is set the
first time `mkUnionTy` mints a union of numbers outside a `std:` function body (a join, an
annotation, a substitution, a narrowing's remainder), and every checker and emitter hook tests it
first. std's own narrowings do not count: `toString`'s `i32 | i64 | boolean | f64` narrows to a
numeric remainder in every program that interpolates, and std does no arithmetic over one. The
classifier gates sit inside the `if`/operator arms that could misread a box, not ahead of the
typed fast path, since even one global read there priced plumb's units at +0.1%.

**The join is kept only where every caller reads it directly; elsewhere it stays master's widening
(D3494, D3495).** The #3327 review found three loss families, and each needed a different
mechanism to carry the union somewhere new:
- a wrapper's template, through `validateEscJoins`;
- a literal adapting beside kept-apart arms at a pin;
- master's own mistyped `f32 | i32` for an `i64` arm, which the new operators trapped over where
  master had refused them.

Each lost programs that ran on master. So the lane holds those positions back instead of fixing
them in a fourth round:
- A function is `njFnReached` when it is named inside a lambda body, read as a value, names
  itself, or is named inside a generic or hole body. Every join in it is master's, and so is its
  instance (`njPinGated`). One exception (D3589, below): a helper that yields only its own
  parameters, through `return` or an `if`/`else` chain with no `match`, named in a generic or
  hole body whose own function is not `njFnReached`.
- A return set holding a literal leaf, or a call of a held-back function, is `njFnGated`. Only
  its return joins are master's.
- The result of a call to a held-back function whose own inferred return is a join, and a
  `const` bound only from such a result, is `njExprHeld`. The operators, conversions and
  deliveries the ruling adds are refused over that expression, as master refused them. The hold
  is on the expression, never the type: a direct join's `i32 | f64` is the same arena row, and
  holding the row refused arithmetic on a direct union once any held call shared it (the second
  re-review's v5).

The test is per function, not per call, so a direct call of a function some generic also calls
widens too. That is the conservative direction. On the review's 1,248-cell return-set grid every
held cell prints or refuses as on master: eight that build invalid wasm on master still do,
first failing at a later line. Every direct, generic and hole cell prints
the member's own value.

**A generic or hole caller reads its callee's join as a union of its own parameters (D3589).**
`G(k, a, b)` inside `F<A, B>` returns `G`'s deferred join of `F`'s `A` and `B`, which no call site
of `F` has pinned yet. It used to collapse to one arm, noted as an escaped join, and every pin
where the join stayed apart refused it; before that, the gate above held `G` to master's widening,
so `F(1, 2.5, 3)` read the `i32` as an `f64`. When the callee's arms joined apart, or its return is
annotated, and every member is the caller's own parameter, the call is typed as a kept-apart
union of them (`keptParamUnion`), the one an annotated `A | B` return would give, and each pin of
`F` re-joins it without widening. That is what lets the gate stop holding such a callee: the
caller's pins read the union the callee builds. The exception is syntactic and narrow on
purpose: the #3367 review's 18,900-cell wrapper grid lost 274 right cells when every callee a
generic or hole body names was released, through a `match`-bodied helper and through a wrapper
that binds the call before returning it, neither of which this union carries. Those, recursive
and value-read wrappers (D3494), and a join with a `null` arm (D3591) keep master's widening.

**`??` and list literals join the same way (owner ruling, 2026-10-03, A; D3451).** `q ?? b` is
the `if q != null { q } else { b }` it spells, and `[a, b]` holds what `[if c { a } else { b }]`
holds, so rewriting one spelling as the other must not change what a program prints.
- A runtime default of another number type joins apart (`coalJoinApart`): `q ?? b` over
  `i32 | null` and `f64` is `i32 | f64`. A literal default still adapts (`q ?? 2.5` is `f64`).
- A list literal joins its runtime elements apart and then lets each literal element adapt to
  that join (`listJoinApart`), so element order does not decide the type: `[a, b, 4]` over `i32`
  and `f64` is `(i32 | f64)[]` with `4` an `i32`, `[a, 2.5]` over `i32` is `f64[]`, and `[1, 2.5]`
  is `f64[]`. This is the `match` with its runtime arms first; an `if`/`match` chain that puts
  the literal first types its inner pair before the runtime arm arrives.
- An annotated destination converts as for any numeric union: `const xs: f64[] = [a, b]` builds
  an `f64[]`, and a member that does not convert exactly is refused.
- Four positions keep master's widening, each because joining apart there reaches a defect the
  lane did not fix: a `??` whose left operand is a field, an index or a method call's result
  (`coalLhsParts`: the emitter's `??` lowerings read those at the operand's own rep), a `??` in a
  generic or hole body (its instance lowers the result at the left operand's rep, D2562, D3580),
  a list literal with a literal element in a generic or hole body (the pin's re-join cannot tell
  the literal's member from a runtime one, D3534), and a list with a nullable runtime element
  outside such a body (a generic `==` over the resulting `T | U | null` traps or does not lower,
  D3535).
- Where a literal sits beside a runtime number, `??` adapts it by its value and the `if` by its
  type (`q ?? 5` over `f32 | null` is `f32`, the `if` is `f32 | i32`). That divergence is older
  than this ruling and is the owner's question in D3536.

Measured on the NJ2 twin grid (7,484 programs: every `??`, list literal and `??` chain beside its
`if`/`match` twin, over `i32`/`i64`/`f32`/`f64`, their nullables, two-member unions and three
literals, at 17 positions): master's 1,535 twin disagreements fall to 390, every one of them
either master's own (341 cells unchanged on both spellings) or a literal tail in a chain (49,
D3536); 0 new invalid wasm or traps, and 344 master invalid-wasm cells run. The #3353 review's
left-operand shape grid (192: local, field, index, `.get()`, call, `?.`) loses no run, and its
1,280-cell grid loses 16, each a `[a(), b()] == [a(), b()]` whose `==` over a list of a number
union has no lowering (its `if`-spelled twin refuses the same way on master). Runs lost on the
twin grid are 5, each the ruling's own type: a `+` over `i32 | f64 | f32`, two `indexOf` over
`(i32 | f32 | f64)[]`, two `is i32` over a list `5` adapts into as `i64` or `f64`. The `if`
spelling's outputs did not move in any cell.

**`as T` over an all-numeric union converts when no member can fail** (a float target, or `i64`
over integer members), because that is what the ruling's fix message (`write x as f64`) needs
`as f64` over `i64 | f64` to do. Where some member's conversion can fail (`(i32 | f64) as? i32`) it
stays the member cast it is over any union, so no running program changes meaning.

Measured on the numeric-join grid (four member types in every ordered pair, with and without a
`null` arm in three positions, at nine positions, each cell printing every operator's result
against a Python oracle): 432 of 432 cells correct, 40 of 40 lossy deliveries refused. Before the
lane, a probe build counted the joins whose type would change: none in plumb, none in the
distilled corpus's if/match/return joins, one in `tests/cases` (`numerics/f32-f64-join-widens.vl`,
whose values did not change; its `redundant annotation` hints went, since the functions now infer
a union).

## `--source-map` is its own flag, and the map is a side channel (2026-10-03) — D3561, sunpa SP-010

A `--names` trap frame reads `pick@2`. The name section is per function, so `@2` is the
DECLARATION's line, and in a 300-line function that leaves the author bisecting by hand. The
`vl-src` rows have the per-statement answer, but only for the emitter's bytes, so `-O`/`-O3`
strip them. A JS host never reads them in any build.

**`vl build --source-map` writes `<out>.map`, a source map v3 in the wasm convention.** It has
one generated line, and each segment's column is a MODULE byte offset: the offset V8, Node and
Deno print after `wasm-function[i]:`, and the one the `vl-src` rows already use. The rows nest,
so they are flattened, and the narrowest row wins. Each `wasm-opt` run (the escape step and the
rung) takes the map as `--input-source-map` and writes it back as `--output-source-map`.
binaryen keeps an expression's location through its rewrites, and an inlined callee keeps the
CALLEE's line. A `sourceMappingURL` section names the map, for DevTools. `vl addr2line
<module> <location>` reads the map back offline. It falls back to the `vl-src` section of an
unoptimized `--names` build. Given `-`, it annotates a pasted stack trace frame by frame.

**Why a flag of its own, rather than riding `--names`.** The map is a second FILE beside the
module, and `--names` has only ever changed the module itself. A build that asked for names
has not asked for an extra artifact, and `-o -` has nowhere to put one (`--source-map -o -`
is refused, as `--wat` is). The flag still asks the seed for the `--names` sections, since the
map is made from `vl-src`, and then drops whichever ones the build did not ask for. Both are
appended after the code, so dropping them moves no byte the map names.

**Price, measured on a 2 MB plumb-shaped unit (`gen-plumb-shape.vl`, under load).** binaryen's
code is BYTE-IDENTICAL with and without the map at every rung: the module grows by the
30-byte section and nothing else (`tests/vl_addr2line_test.ts` pins this). The map is 396 KB
at the plain build, 541 KB at `-O` and 536 KB at `-O3`. CPU: the plain build is unchanged
(2.87 vs 2.89 s); `-O` reads 10.5 → 11.5 s and 12.6 → 12.3 s (noise to +9%); `-O3` reads
15.4 → 18.4 s and 15.2 → 18.0 s (+18%), because binaryen tracks a location per expression.
Peak RSS rises by about 6 MB. A build without the flag is byte-identical to master's: 51
sources (`bench/` and three probes) × five flag sets, `cmp`-equal, and the seed's fixpoint is
unchanged.

**What a line means after `-O`.** It is the line of the expression binaryen kept for the
trapping instruction. When binaryen folds a check into a later use, the trap is reported
there. The #3351 review saw this at `-O`: an `as!` null trap was attributed to the line that
dereferences the value, not the line of the `as!`. An offset in no function body (a custom section, past the end, a
stale module) has no answer: the map's last segment would otherwise claim it. An unnamed
function gets no `wasm-function[i]` label, because V8 13.6 (Node 24) counts imported
functions in that index and V8 15 (Deno 2.9) does not.

**Not done.** `vl run <module.wasm>` still reads only `vl-src`, so an optimized module run
there prints names and no lines. `vl addr2line` gives that line. No DWARF is emitted: DevTools
reads a source map natively and DWARF needs an extension, so a map is the smaller step.

## A list built by pushes of a known count is reserved, and the pushes keep their count test (2026-10-04) — D3623, sunpa SP-036

**When `const o: T[] = []` (or `let`) is followed, before any other use of `o`, by pushes that
are unconditional statements in constant-trip range loops, with no `break`, `continue` or
`return` in that region, `o`'s backing is allocated at the product of the trip counts.** The
region's pushes store through a local copy of the backing at a local count, and `len` is written
back once, after the region's last statement. A count of zero, a non-constant bound, a push
under an `if`, or any other mention of `o` ends the region where it stands; whatever is counted
before it is still reserved.

**Every region push still tests its count against the reserve.** Past it, the push writes the
count to `len` and takes the ordinary growing append. The analysis is exact by construction,
so this branch never runs, and it costs about 15% on SP-036's product (a hand-edited build
without it reads 119–123 ms against 132–137 ms). It stays because the reserve is an
optimisation whose input is an AST walk, and a walk that is wrong one day should cost a
growth, not a wrong list: a seed that reserves HALF the count passes the 660-cell grid in D3623
unchanged. Moving the growing append to an out-of-line helper measured about 7% and is not
built.

**Two neighbours had to learn about a region push, and they were worth more than the reserve
itself.** A push is a `Call`, and both the list-header hoist (`hoistSafeExpr`) and the unroller
(`unrollCost`) refuse a call. A region push moves only its own fresh list, which nothing else
holds and which the region never indexes, so the hoist may keep other lists' headers in locals
across it; and it is inline code, so it may unroll, weighing `UNROLL_PUSH_NODES` (16) extra
nodes for its growing append. Measured on SP-036 (ms, medians): master 168, reserve only 158,
+ locals 150, + hoist 141, + unroll 137; `filled` + index 115.

## Prefix operators bind tighter than `as` (owner ruling A, 2026-10-04) — D3629

**Every prefix operator — `-`, `!`, `~`, `++`, `--` — binds tighter than `as` / `as?` / `as!` /
`as%`, as in Rust, and `as` stays tighter than every binary operator.** `-x as T` is `(-x) as
T`, and `-x as T + y` is `((-x) as T) + y`. Before this, the parser read `-x as T` as `-(x as
T)`, while the guide already said unary operators bound tighter; the guide was the intended
rule and the parser was brought to it.

**Why Rust's order.** The cast then sees the value the source spells. `-1 as u8` is the constant
-1, which no byte holds, so it is a check error under the constant rule (§"Exact constant
arithmetic"); `-2147483648 as i32` is `i32`'s minimum rather than a refusal of 2147483648; and
`-0.5 as i32` names -0.5. The other order made `-1 as u8` a negated byte, -1 as an `i32`, which
is not a `u8` at all. The cost is at one edge: with `m: i32` holding INT_MIN, `-m as i64` is now
-2147483648 (the `i32` negation wraps first) where it was 2147483648. That is the reading a
Rust or C programmer expects, and `-(m as i64)` spells the other one.

**`!` and `~` follow `-`.** Under the old grouping `!x as i32` was `!(x as i32)`, a type error
for every operand, and `~x as f64` was `~(x as f64)`, which compiled to invalid wasm; both now
mean what they say.

**A type guard is not part of the rule.** `!x is T` stays `!(x is T)`, the narrowing idiom, and
`x as T is U` stays `(x as T) is U`. The guard binds to a prefixed operand's own postfix
expression, and to a whole cast chain.

**Census before landing.** Twelve `-<literal> as T` uses in `tests/`, none in `compiler/`,
`std/` or `scripts/`, and two in consumers (plumb `~255 as% i64`, sunpa `-2.45 as f32`); each
means the same value under both groupings. `vl fmt` output is byte-identical under both parsers
over all 15,413 `.vl` files in the tree; the printer had always emitted `-x as T` bare.

## An integral operand's cast tests only the range (2026-10-09) — sunpa SP-056

**The rule.** When the operand of a numeric cast to an integer is `floor`, `ceil`, `trunc` or
`nearest` of an f64 or f32 — written directly, or as a `const` that one of them initialises —
the emitter drops the integrality compare (`trunc(d) == d`) and keeps the range test, in all three
modes. The value is integral by construction, and NaN and ±Inf still fail the range test. An `as!`
on such an operand still prints `as! i32 at <line>:<col>: not exact`; at an i32 or i64 domain it
then traps at the conversion itself, whose range is exactly the test's, so the host's note names
the range or NaN, as it did for master's direct spelling. At `u8` it traps at `unreachable`.
Neither a `let` nor a chain of `const`s is followed (a name in the initialiser would resolve at
the cast's scope), and a binding, global or function named `floor` declines.

**What it replaced.** For the direct spelling only, a peephole skipped the whole test and relied
on `i32.trunc_f64_s` trapping out of range. It had two faults. Its shadowing test was weaker than
the call's: with `const floor = (x: f64): f64 => x + 0.5`, `floor(1.0) as! i32` printed `1`
instead of trapping (`as-cast-integral-operand-trap-shadowed.vl` fails on master). And it was the
slower code: on V8, a bare `i32.trunc_f64_s` after `f64.floor` costs more than the same conversion
behind an explicit range test.

**Measured** (Deno 2.9.6 / V8 15.0, `-O3`; sunpa's `vnoise` kernel, 5M points × 4; median of
medians of 5–9 interleaved rounds of `run.ts`'s 7, load 15–30):

| `vnoise` lowering | ms | vs Rust |
| --- | --- | --- |
| master: integral + range test, message, then trunc | 272–308 | 1.07–1.15x |
| bare `i32.trunc_f64_s` (the peephole, applied to the `const`) | 298–318 | 1.15–1.2x |
| bare `i32.trunc_sat_f64_s` | 320 | 1.2x |
| **range test, then `i32.trunc_f64_s`** | **242–250** | **0.96–0.98x** |

**Every `as!` reason is one call.** The reason used to be streamed a character at a time at
each site, about 150 bytes a site, so keeping it on every new integral site cost sunpa's game
+2.4%. It is now printed by one `__as_fail__(line, col << 3 | domain row)` helper, reserved when
the module has an `as!` with a sad path, so a site pays two constants and a call; binaryen
specialises the helper on a constant argument. The helper prints the place in decimal at run
time, so its body is the same for every site.

| sunpa's game, `-O3`, no names | bytes |
| --- | --- |
| master | 2,718,883 |
| the range-only rule, reason kept per character | 2,784,528 (+2.4%) |
| the range-only rule, no reason on an integral site | 2,728,643 (+0.36%) |
| **the range-only rule, every reason through `__as_fail__`** | **2,723,550 (+0.17%)** |

On 100 sites in one function, `-O3`: fractional `(x + k) as! i32` 11,114 → 6,435 bytes, and
`floor(…) as! u8` 10,814 → 5,831. `floor(…) as! i32` is 1,094 → 5,735, because master's sites
carried neither the range test nor a reason. A module with one or two sites pays the helper's
body: `bench/arrays/binsearch` `-O3` 648 → 757.

**Rejected: inlining `signed` at `-O3`.** SP-056 also asked why the 10-op leaf `signed` stays a
call. `-O3` inlines through binaryen's "lightweight" rule (no call, no loop, size ≤ 20), and
`signed` with `hash` inlined into it measures 29–30, so it stays a call; `-O3` also does not carry
`-O`'s `--always-inline-max-function-size 16`. Raising the flexible size to 40 inlines it, and on
V8 the kernel is 4–6% SLOWER (259.8 against 243.7 ms), with or without V8's own wasm inliner;
the game grows 3.2%. The call is not where the gap was.

## A list index's guard is a branch to the trap, not a `select` (2026-10-09) — sunpa SP-056

**The rule.** A list read or write tests `i u< len` and, when it fails, branches to an out-of-line
read at index -1 of the backing, so the trap is still the engine's own `out of bounds array
access`. A record list's backing traps by a one-element `array.copy` to index `array.len` instead,
which `-O`'s flattening rewrites as it does a list's growth, where a read it would box. A copy to
-1 also trapped, but flattened to dest -4 with length 4, whose end is exactly 2^32: out of range
only for an engine that checks the sum without wrapping. At `len` it is out of range by construction. The guard used to be
`array.get backing (select -1 i (i u< len))`: the same compare, but on the index's data path.
A list whose backing this module never typed keeps the `select`.

**Measured** (Deno 2.9.6 / V8 15.0, `-O3`; sunpa's `run.ts track 100000`, medians of 7, load 3–9;
sums identical):

| | track VL | track Rust | VL / Rust |
| --- | --- | --- | --- |
| master | 162.9–165.9 ms | 121.5–126.3 ms | 1.29–1.37x |
| **the branch guard** | **127.9–133.1 ms** | 122.1–124.4 ms | **1.03–1.09x** |

`bench/arrays/fill-sum` −22% and `binsearch` −7% on V8 (start function, medians of 5); wasmtime
is flat to slightly faster. `noise` (no list reads) is unchanged.

**The price is bytes.** Each guarded access carries the `if` and its trap: sunpa's game
(`-O3`, no names) 2,736,128 → 2,898,196 (+5.9%); the seed 4,453,444 → 4,773,370 (+7.2%), its
baseline rewritten here. Part of it is binaryen no longer merging repeated checks of one index,
since a branch to a trap is not a pure `select` it can fold, so `-O` keeps more guards. The L2
self-compile's guest fuel against master is −1.7% (59.64 G → 58.61 G). The release-shape rows
moved in bytes only.

**Rejected: versioning the loop.** SP-056's design was a range loop cloned behind one pre-entry
check, the clone's candidate indices unguarded. Built and measured, interleaved at low load:
versioning alone 1.027x master (slower), versioning with the branch guard 0.855x, the branch
guard alone 0.776x. The hot reads that matter in `sample` are not in counted runs — the
`while` scans of `k.times[i]`, the span reads, the norm — and the clones cost code the engine
then has to compile and predict.

**Rejected: `unreachable` in the untaken branch.** Measured equal on speed (0.773x) at +1.5% on
the game instead of +6.0%, but the trap becomes `unreachable` with the note "a compiler-emitted
trap" rather than the bounds trap the guide and `std:bytes` promise. Keeping the message was
chosen; the smaller form is one line if that trade is wanted.

**Amended 2026-10-15 (D4782): the trap branch ends in `unreachable` AFTER its bounds trap.**
A branch that fell through left the index unchecked on that path, so `-O` kept every later
check of it. Under wasmtime that cost `bench/arrays/reverse-inplace` 55% (1787 → 2769 ms on
an M1). With the closing `unreachable`, binaryen drops the repeated checks and shares one trap
block, and the message is still the bounds trap. Against the branch alone: reverse-inplace
2784 → 1721 ms on wasmtime and 2713 → 2259 on V8, matmul 2152 → 1586 and 1747 → 1513, and
sunpa's `track` 121.1 → 121.6 ms on V8, where `select` reads 150.8. The price is `struct-soa`
on wasmtime, +5%. All variants and benches are in D4782.


## An optimized build's `unreachable` banner names what it may stand for (owner ruling (c), 2026-11-02) — D3723

**The rule.** At `-O`/`-O3` binaryen may prove that a trap always fires (an index into a list it
knows is empty) and fold it into `unreachable`. The trap's kind is then gone from the module, so
`vl run`'s banner for an `unreachable` says, after "a compiler-emitted trap", that an optimized
build also stops this way where another trap always fires, such as an out-of-range index or a
failed `as`. An unoptimized build keeps naming the index.

**Why not exact.** Naming the folded trap's own kind needs the module to carry it: one kept trap
function per kind (wasm-opt `--no-inline`) or a source-map row read at the trap. Both cost bytes or
a flag the default build does not pass. That is backlogged in ROADMAP.md.

## `u32` and `u64` are value types (owner rulings U1–U4, 2026-10-03 and 2026-10-04)

**VL gets `u32` and `u64` (U1 = A, 2026-10-03).** They are value types beside `i32` and
`i64`, and the type picks the unsigned operation: `/`, `%`, comparison, `>>` and widening
read the bits as unsigned. This amends §"Types & semantics", *"Unsigned integer ops are
operations, not a `u32` type"*: `divU`, `ltU` and `>>>` stay, for `i32` and `i64` operands.
Three consumers had built unsigned arithmetic by hand, and the type removes that class of
bug. Design and options: `docs/internals/unsigned-types-design.md`.

**Implicit conversions are only the lossless ones (U2 = A, 2026-10-03).** The lattice gains
`u32 → i64`, `u32 → u64` and `u32 → f64`. Every other conversion is written `as` (exact or
fail) or `as%` (wrap).

**A radix literal with no context stays signed (U3 = A, 2026-10-03).** `print(0xDEADBEEF)`
prints -559038737, as it does today. A literal is `u32` or `u64` only where its use names
that type, so no existing program's output changes.

**Mixed signed and unsigned operands are a check error (U4 = A, 2026-10-04).** `u + i` is
refused, and the message says to write `i as u32` or `u as i32`. A literal operand adapts,
and a shift count may be any integer. This is the rule of Rust, Go and Zig, and it follows
from U2: `i32 ↔ u32` has no lossless edge.

Questions U5–U14 of the design doc are not yet ruled. Nothing here is built.


## A positional argument lands at its written index (Q8, committee on owner delegation, 2026-10-11)

**The rule.** A positional argument may follow named ones only when every named argument
before it sits in its own parameter position. Naming a parameter that a positional argument
already filled is refused ("given twice"). In a method call `x.f(…)` the receiver is
position 0. The principle: a positional argument always lands at its written index. This is
Kotlin's rule since 1.4.

```vl
function box(w: i32, h: i32): i32 { return w * 10 + h }
box(w: 3, 2)   // ok: `w` is in position 0, so 2 lands at position 1 — 32
box(h: 3, 2)   // refused: `h` is not in its own position
box(3, w: 2)   // refused: `w` is given twice
box(3, h: 2)   // ok — 32
```

**Before.** Named arguments bound first, and positional ones then filled the parameters
still unbound in declaration order, wherever they stood. `box(h: 3, 2)` and `box(3, w: 2)`
both printed 23: the positional argument moved to a later parameter without a word.

**Why not Python's rule (positional first, always).** It would break 11 calls in diderven,
`src/craft/recipes.vl`, of the shape `gear("Copper Sword", SN_ANVIL, base: 100, [...])`,
where the label documents an argument that is already in its own position. This rule keeps
those and checks the label. No consumer or corpus call relies on the old skip rule.

The committee voted 2–1 for this option, amended from the open question's (b)
(`docs/spec/OPEN-QUESTIONS.md` Q8). The checker does not enforce it yet (D4061).

## `is` tests whether the value fits the type (owner ruling (A), 2026-10-10) — D3885

**The rule.** `v is B` asks whether the value `v` holds fits `B` structurally, not which type
`v` was declared at or built as. With `A = { x: i32 }` and `B = { x: 1 | 2 }`, a value
`const a: A = { x: 1 }` gives `a is B` true, and `{ x: 7 }` gives false. Values carry no
runtime declared-type tag.

```vl
type A = { x: i32 }
type B = { x: 1 | 2 }
function f(v: A | B): string { if v is B { return "B" } return "A" }
const a: A = { x: 1 }
print(f(a))   // B
```

**Why.** VL's records are structural (D3870, option C: same-shape records are one type). An
`is` that answered by declared type would need a hidden tag on every record and would
contradict that ruling.

**What it adds.** A HINT, not an error, where one arm contains another: `` `B` is contained
in `A`, so `is B` tests the value `` (code `contained-arm-is-test`). Disjoint literal sets are
a real discriminant and get no hint. The string-against-integer-literal check reject keeps
its behaviour. Where the operand's declared type is a single record containing `B`, the
compiler still answers by the declared type (D4058).

## `is` over a list tests every element (owner ruling (a), 2026-10-14) — D4771

**The rule.** `xs is K[]` is true when every element of `xs` fits `K`, at every nesting
depth; an empty list fits every list type. It extends D3885 from record fields to list
elements, and lowers to a loop over the elements.

```vl
type K = 0 | 1
const b: i32[] = [5, 6]
print(b is K[])   // false
```

**Why.** `i32[]` and `K[]` share one list rep, so a test that read the rep folded to true
for any list. Under D3885 `is` asks whether the value fits, and a list fits when its
elements do.

**What it keeps.** A `string[]` tested against a string literal set does not narrow to
`S[]` in the then-branch, because strings and atoms are stored differently; the same reason
D4058 keeps a record's declared type. A box union's list arm is tested by its tag only where
the tag gives the structural answer: a `string[]` arm tested `is S[]` also tests its elements,
and the then-branch keeps the union, as D4056 keeps a record union's (D4779). A list of
string-literal atoms beside an `i32[]` arm holds its own tag (D4906), at every list depth
(D4914), and two atom-list arms sharing a tag test their atoms (D4938). An arm in a disjoint
rep fitted when empty (D4915) until the D16047 refinement (2026-11-15): an arm whose element
type is fixed is tested by its tag alone.

**Superseded by the D16047 refinement (2026-11-15):** an arm of another tag no longer fits an empty list, so nothing is stored back and the mechanism below is gone. **An `is` that fitted that way stored a new empty list back into the place (D4949).** The
local, global, record field, list element or captured variable it tested now holds an empty
list of the tested arm, so the then-branch reads, pushes into and delivers that arm's rep. A
captured variable a closure tests so becomes a shared cell, as one a closure assigns does.

```vl
const e: f64[] = []
const b: { items: f64[] | string[] } = { items: e }
if b.items is string[] { b.items.push("v") }
print(b.items.length)   // 1
print(e.length)         // 0
```

The old list cannot change rep in place, since another reference typed as the other arm (`e`
here) would then hold a `string`. Nor can the push go through the old list, which cannot hold
the new element. The price: after such an `is`, the place and any earlier reference to the old
empty list no longer share writes, so an `e.push(1.5)` after the test is not seen through
`b.items`, where with no `is` it would be. A place the `is` has no store for still reads an
empty list of the tested arm (D4939).
`is K[]` with a numeric `K` over a union with no `K[]` arm is still refused (D4778).

## A reassigned function binding called at several types holds one closure per type (owner ruling, 2026-10-15) — D3975

**The rule.** A written function binding called at more than one argument type compiles.
Its rep is an instance record with one closure slot per call type: a write such as `f = k`
fills every slot, and each call reads its own slot.

```vl
function id<T>(x: T): T { return x }
function k<T>(x: T): T { return x }
let f = id
f = k
print(f(1))     // 1
print(f("s"))   // s
```

**Delivery is by value.** Where the binding goes to a place that holds one plain function
(a list element of `((x: i32) => i32)[]`, a parameter, a field, a return, a `push`, a map
value, an annotated `let`), the compiler stores the instance at the destination's type. A
later write to `f` does not reach the stored value. A destination with no fixed function
type (an un-annotated list, an inferred return) has no instance to pick and keeps the emit
refusal.

**Cost.** Only a binding that is both reassigned and called at two or more types changes
rep. Every other call, plain or generic, compiles byte-identically; the difftree
`--identity` proof differs only on programs master refused.

**`==`.** Every `==`/`!=` read of the binding reads one slot, so equality compares the
function the binding holds, as it does for a plain function binding; the record itself is
never compared. Of the three options (compare the held function, compare slot by slot,
refuse `==` on such a binding) this is the conservative one, and the other two stay open.
A15's line that `==` on two functions is a check error does not describe the compiler:
`==` on two function bindings compiles and compares the function held.

## Record arms that share a field name form a legal union (Q4 (c), owner ruling, 2026-10-12) — D4056

**The rule.** A union of records whose arms share a field name is legal, whether or not a
field is literal-typed in both. `u is A` answers whether the value structurally fits `A`,
field by field. A tag may serve as a fast path only where it gives the same answer as the
structural test.

```vl
type A = { v: i32 }
type B = { v: boolean }
function f(u: A | B): i32 { return if u is A { 1 } else { 2 } }
print(f({ v: true }))   // prints 2
```

**Why.** The owner: "'is' is not a nominal check; the language is structural", and "We can
do a nominal check for perf reasons, but fundamentally the language is meant to be
structural." This is the same principle as D3885 and D3870, applied to the union's formation
rule. The 2026-09-02 refusal it replaces is retired.

**Before.** The union was refused when formed, whichever way the `is` went.

**How it is built (D4056).** Arms are tagged by their field types, a literal set read as its
base scalar, so arms whose values cannot overlap keep the tag test alone. Where another arm's
values may fit `A`, `is A` adds that arm's tag and a test of each field only some of its values
fit. A value that passes is still laid out as the arm it was built as, so the then arm keeps
the union type there (D4262).

## `x == L` narrows a literal union as `x is L` does (Q10 (a), owner ruling, 2026-10-12) — D4059

**The rule.** For a literal union `K`, `x == L` narrows exactly as `x is L` does: in the
then-branch, in the else-branch, after an exiting guard, and with `!=` reversed.

```vl
type K = "a" | "b" | "c"
function f(k: K): i32 { if k == "a" { return 1 } if k == "b" { return 2 } return 3 }
```

**Why.** The guide already said it, and `x is L` reads as `x == L` with narrowing. One
spelling that narrows and one that does not was a trap. The checker does not do it yet
(D4059).

## A declaration shadows an ambient name of the same name (Q11 (b), owner ruling, 2026-10-12) — D4066

**The rule.** A declaration named like an ambient name (a built-in type, `print`, `Map`,
`Set`, a float or integer intrinsic) shadows it in its scope, for both the call and its
type. Compiler intrinsics (`__name__`) stay refused.

```vl
function print(s: string): i32 { return 7 }
print("x")   // calls the program's own `print`, typed by its own signature
```

**Why.** A call and its type must agree about which name they mean; today a declared
`print` is called but typed by the ambient one. Shadowing is how every other scope works.
Built by D4066: the merge renames such a binding, so no spelling-matched site sees it.

## A re-export binds its name locally (owner rulings R1–R3, 2026-10-04) — sunpa SP-014, SP-020

**R1 (A).** `export { X } from "m"` publishes `X` and also binds `X` in the re-exporting
module, as an import would. This is what shipped (#1196) and what `std:fs` relies on: it
uses `Buf` in its signatures through `export { Buf } from "std:buffer"` alone. JS and TS
bind nothing locally here; VL does, so one line both uses and publishes a name.

**R2 (A).** An `import` of a name the same module also re-exports from the same specifier
is redundant, and gets the duplicate-import WARNING with a `--fix` that removes the
import. std's eight instances (`std:args` 1, `std:env` 4, `std:process` 3) are cleaned up
in the change that lands the warning (D4064).

**R3 (A).** `export { x }` without `from` stays refused when `x` is an import. There is one
spelling for passing an import on, `export { x } from "m"`, and the refusal names it.

The questions and options are `docs/internals/modules-design.md` §2.1.1.

## No prelude: every library name is imported (owner ruling O7, 2026-10-07)

**The rule.** No default prelude and no configurable one. Every library name, `std:str`'s
and `std:array`'s included, is imported explicitly. The ambient names a module sees with
no import are the intrinsic floor, not a prelude. This supersedes the configurable-prelude
amendment in `docs/internals/modules-design.md` §2 (`builtin-methods-to-std.md` §O7).

The owner's words were "stay explicit". The reasoning and the reopen condition below are
not the owner's. They come from the five-reviewer debate memo the ruling was decided after
(5–0 for explicit imports), and are recorded as that memo's argument.

**The memo's argument.** `std:str` and `std:array` collide on several names (`lastIndexOf`,
and under A′ `includes`, `indexOf`, `slice`, `get`), so a prelude would need type-directed
dispatch or a new shadowable scope tier. Tooling carries the typing cost instead: `vl check
--fix` adds the import, choosing the module by the receiver's type. The memo would reopen
the question only if receiver overloading (O1) and a shadowable prelude tier both exist and
the default set is versioned, or if agents keep retrying imports after the receiver-typed
`--fix`.

## Exported signatures are not frozen at the module boundary (owner ruling, incremental-compilation Q4 (A), 2026-10-17)

**Superseded 2026-11-15** by "Exports are frozen at the module boundary" below: an export's
interface is its inferred signature, not its body. The no-annotation clause stands.

**The rule.** An exported function may leave its parameters and return unannotated, as any
function may. `export function twice(x) { x * 2 }` stays a generic whose body is its
interface. Nothing requires an annotation on an export so that a build can be faster.

**Why.** In the owner's words, a frozen signature "impacts users outside of perf
improvements". Requiring annotations changes what users write, and
the only gain is a cheaper incremental re-check. So the incremental build pays instead: S5's
interface hash includes the bodies of exported generics and of exports with an inferred
return, and an edit to one re-checks its importers
(`docs/internals/incremental-compilation-design.md` §"Owner questions", Q4).

## Record adoption crosses module boundaries (owner ruling, incremental-compilation Q1 (B), 2026-10-07)

**Superseded 2026-11-14** by "An exported binding takes its type from its own module" below, and
for every export by "Exports are frozen at the module boundary" (2026-11-15).

**The rule.** An exported record binding without an annotation takes the field types its
importers deliver it to, as it would in one file. `export let pt = { x: 1, y: 2 }` passed by
an importer to `take(w: { x: i64, y: i64 })` widens `pt`'s layout in that program. Nothing
refuses it, and no `--fix` adds an annotation.

**Why.** In the owner's words: "don't want an auto fix. vl design principles is minimal
annotations. I rather we have more complex incremental build machinery." An incremental
build therefore keys a module on the layout demands its importers make
(`docs/internals/incremental-compilation-design.md` §"Owner questions", Q1).

## The module system's eight decided directions (owner review, 2026-06-06) — modules-design §5

`docs/internals/modules-design.md` §5 lists eight directions the owner reviewed, folded in by
commit `e295c6986` ("docs(modules): fold in owner review — std: scheme, no prelude,
fine-grained modules, live-ref/readonly(A9) exports, `as` aliasing, no extension,
visibility", 2026-06-06). The section says the formal record would land here at
implementation; this is that record. Each direction in its own words:

1. "Std specifier = the `std:` scheme (colon), not `std/`."
2. "No implicit library prelude." (Restated and extended by O7, the section above.)
3. "Fine-grained std modules." One module per concern, flat.
4. "Export semantics = live references; readonly is A9." "Exported bindings are live
   references"; "the imported name is read-only (no reassigning another module's `let`)".
5. "Rename in v1; re-export deferred." `import { x as y }` is in; re-export has since landed
   (the R1–R3 section above).
6. "Omit the `.vl` extension in specifiers." "No index/directory guessing."
7. "LSP cross-file / std navigation = Phase 3, perf-bounded." Tooling, not a module rule.
8. "Visibility: v1 binary." "v1 = top-level `export` or private."

Items 2 and 8 also carry open sub-questions in §5 (a shadowable convenience name;
graduated visibility levels). They stay open. `docs/spec/modules.md` cites directions 4
and 8 for M1.2 and M2.3; D4063 is the gap in direction 4.

## An unbound type parameter defaults at the call (D4551 option (b), 2026-10-15) — D4551, D4910

**Superseded 2026-11-18** by [No default type](#no-default-type-an-empty-containers-element-is-inferred-from-its-uses-2026-11-18--d4961-d4964-d4551).
The section below records the rule the compiler implements until that ruling is built.

**The rule.** An inferred call that leaves a type parameter unbound, because no parameter
annotation of the callee names it and no type argument is written, binds it to `i32`
(`MONO_UNBOUND_TY_PARAM_DEFAULT`, `monoDefaultUnboundTyParams` in `compiler/emit_mono.vl`). The
instance is keyed as the explicit call would be, so `opT(a)` and `opT<i32, i32>(a)` share one.

```vl
function opT<T, U>(a: T[]) {
  const q: U[] = []
  return inner(q) + a.length   // was invalid wasm: `q` was a list over a hole
}
print(opT([1]))                // 2, as opT<i32, i32>([1])
```

**Why a default and not a refusal.** D1819 accepts `countOf<T>()`, whose local `xs: T[]` is
read through `.length`; refusing every body local that names an unbound parameter would
re-rule that accept set, and the program has nothing a caller could get wrong. Such a
parameter names only body locals, and those hold no value of it: nothing outside the body can
deliver one, and nothing inside can make one.

**The invariant: the choice is not observable.** Any default must give every program the
same output. It is enforced in four places:

* **Scope.** Only a parameter that no parameter annotation names is defaulted. One a
  parameter names is bound by its argument or stays an inference error.
* **No spelling reads it.** A parameter whose binding could reach an `is` check type or a
  `T.field` layout constant, in the body (lambdas included) or in a generic the body calls with
  a type argument naming it or an argument whose type has a type variable, is left unbound
  (`monoTyParamReachesSpelling`). Such a program keeps the refusal it had before the default:
  `T.size` with no binding still says `T` needs a parameter, never that `i32` is not `flat`.
* **No values.** A local of an unbound parameter can only be empty (`[]`, `null`, a record
  over such lists), so a read of its length, its nullness or its elements agrees under every
  default.
* **`is` answers by the value.** `q is K[]` over a list whose element type is disjoint from
  `K`'s at some depth tests emptiness (D4910, by the D4771 ruling), so an empty `q` is a `K[]`
  for every `K`, in the body and in any generic it is passed to.

**Measured.** A build with the default set to `f64` against the shipped `i32` build, over a
probe set covering the witness, explicit bindings, `countOf`, nullable locals, closures, list
literals, transitive `is`, nested lists and record fields: identical output.

**An arm that reads the receiver reads an empty `K[]`** (D4911). Where an arm the `is`
narrows reads the receiver as `K[]`, it reads a fresh empty `K[]` in the receiver's place, so
`if q is f64[] { print(q.length) }` prints `0` under every default. A push through the arm
pushes onto that `K[]`, which stays the receiver's place from the first test that fits on, so a
later `q.length` reads it (D4934); the caller's own list is not pushed onto, the detach D4949
pays for a field or capture. A closure declared in the arm reads an empty `K[]` for its capture
(D4935). Only a field receiver still leaves the parameter unbound rather than defaulted.


## No default type: an empty container's element is inferred from its uses (2026-11-18) — D4961, D4964, D4551

Owner rulings, 2026-11-18. They replace D4551's `i32` default.

**(1) No default type.** An unresolved type parameter, or an empty container's element type, has no
default storage type. `i32` is the default only for an integer-shaped literal that no use types as
another number. An empty container's element type is inferred from its uses. A push inside an
`is K[]` arm is one such use: over a list whose element type is not yet fixed, the test is
statically known to pass, so the list is a `K[]`.

```vl
function g<V>(v: V[]) {
  if v is f64[] { v.push(1.5) }
  print(v.length)
  const w = v        // an f64[]: the push above fixed it
  print(w.length)
}
g([])                // 1, then 1 (D4961)
```

Where two uses contradict each other, the program is refused at check with a message that names
both. That case is harder than inference and is left to the refusal for now.

**A genuinely unconstrained empty container still runs** (owner addendum, 2026-11-18). Where
nothing reads, writes or narrows an element, no element type is ever observed, so any concrete
storage is correct. This is the only place a default storage survives: `i32` is acceptable, and a
dedicated empty or `never` element rep may be better.

```vl
const foo = []
print(foo.length)    // 0
```

**The type shown for it is `never[]`** (owner ruling 2026-11-18; hover, diagnostics). It says what
is known, that the list holds no value, and `never` is assignable to every element type, so the list
fits any `K[]` destination it could legally reach. That matches how the checker already reads an open
parameter as `never` in a call's deferred return. `unknown[]` would claim elements of some type could
be read; `T[]` names a type parameter the program never declared.

**(2) A push through an `is K[]` arm is checked by type, not storage.** The push is allowed exactly
when the value is valid for the list's real element type. `i32[] | (1|2)[]` pushing `1` is
accepted. `i32[] | ("A"|"B")[]` pushing `"A"` is refused, although a string-literal union is
stored as a number. This rule is sound and admits as much as soundness allows.

**What it changes.** D4551 bound an unbound parameter to `i32` and argued the choice was not
observable, because a local of such a parameter could only be empty. D4910 and D4911 then read an
empty receiver under an `is K[]` arm as a fresh empty `K[]`. Ruling (1) makes the arm's test the
use that types the list, so the receiver itself is the `K[]`, inside and after the arm. D4961 and
D4964 are its first witnesses. The census of the compiler's default sites, each classified as
inferable, contradictory or unconstrained, comes before any build.

## A union of lists handed to a generic is split by type at run time (D2772 ruling (a), 2026-11-18) — D2772, D16959

**The rule.** A generic call whose argument is a union of list or map types, each member of which
binds the type parameter cleanly, dispatches at run time on the box's tag. Each member's value goes
to the instance that member binds, and the call's result type is the union of those instances'
results.

```vl
function h(c: boolean, t: string) {
  if c { return [t] }
  return [1]
}
function glen<T>(xs: T[]): i32 { return xs.length }
const q = h(true, "s")     // string[] | i32[]
print(glen(q))             // 1: the tag picks glen<string>
```

**The cap.** At most two such arguments per call; the dispatch over two is the product of their
members. Past two, the call keeps #9015's check refusal (D16959): a union that leaves `T` open at a
generic list, record or map parameter.

**Backlogged, not part of the ruling's build.** Where the member is statically known at the call,
the dispatch resolves at compile time to the one instance, as an optimisation. ROADMAP.md, Backlogged.

## A parameter a call leaves open is `never` in that call's deferred return (2026-11-01) — D14802, D2803, D12581

**The rule.** A call can leave open a type parameter that a parameter annotation names. D2803 makes
that legal: an argument a union's concrete member admits whole binds nothing (`pr<T>(v: T | string)`
called as `pr("q")`). D12581 does the same for an empty `[]` handed to a `T[]` parameter. The call's
deferred return check reads each such open parameter as `never`, the type no value has. So the check
refuses exactly a body that would return a value the open parameter must hold:

```vl
function G<A>(v: A | i32): A { return v }
const y: boolean = G(5)
// refused: return type mismatch: expected never, got never | i32 (the return of `G` at the
// call's argument types; the call binds no type to `A`, so give it an explicit type argument)
```

**Why not refuse every call that leaves a parameter open.** Measured on 2026-11-01, that refused 26
tests that run with their `@log` today, D2803's and D12581's among them. The calls are correct; only
a value delivered as the open parameter is not. A parameter no parameter annotation names keeps
D4551's default and its own declaration-time refusal; this rule does not touch it.

**What it leaves open.** `F<A, B>(v: A | B): boolean { v }` called as `F(5)` reads `never | never`,
which every destination accepts. Whether `5` binds `A`, binds both, or is refused as ambiguous is the
owner's ruling, filed as D14803.

**Ruled by the owner 2026-11-14 (D14803): an argument that only a union of type parameters
admits binds EVERY candidate parameter to the argument's type.** `F(5)` against `F<A, B>(v: A | B)`
reads as `F<i32, i32>(5)`, so the return check then refuses `i32` into `boolean`, and
`G<A, B>(v: A | B): A | B { v }` called as `G(5)` runs, returning `i32`. Refusing the call as
ambiguous was the alternative; it was not taken because it refuses programs like `G(5)` that the
design permits, and the binding is sound (each parameter gets the only type the program gives it).
A caller who means the parameters to differ writes the type arguments.

**Extended 2026-11-25 (D17445; ruled by the coordinator, a delegated design decision): the open
parameter binds `never` in the call's result type too.** `wrap<T>(t: T | null, b)` called as
`wrap(null, false)` typed its result `{x: T | i32 | null}` while its instance bound `T` to `never`
(D3178), so the site and the instance stored the field differently. The result now substitutes the
same `never`, and a member the substitution makes `never` drops: `T | null` reads `null`,
`T | i32` reads `i32`, so `wrap(null, false).x ?? -1` is `5`. It is the minimal binding, since
`null` fits `T | null` for every `T`, and it is unobservable for values. A parameter bound only
through a hole argument is left open, since that argument's own call binds it (D6500). Writing
into a `never` slot of the result is a check refusal, never a build: `push` into a `never[]` says
the list holds no value and asks for a type at the call or the binding. An instance keeps
`T | null` at `never` as written, so its guarded reads stay dead and check clean (D3178).
## A plain build drops the functions no root reaches (2026-10-23)

**The rule.** `vl build` and `vl run` emit, for every function no root reaches, a three-byte
body that is `unreachable` (`dfeFlush` in `compiler/emit_sections.vl`). The roots are the
start and module-init functions, every export, and every function used as a value: one with
a table entry, and the thunk standing in for it. Reach is followed over direct `call` and
`return_call` only, recorded as `fbCall`/`fbReturnCall` write them (`dfeCallee`). An indirect
call reaches nothing new, because everything it could call is already a root.

**Why a stub and not a removal.** A function's wasm index is fixed when the first call to it
is written, and the code entries are rendered in index order. Removing a body would mean
renumbering every call, the element section, the exports and the name and span tables after
they were written. A stub keeps every index, so nothing written earlier is patched. The cost
is four bytes and one type-section reference per dead function.

**Why not track function-value flow.** A function used as a value is a root whether or not
the value is ever called. Following values through locals, fields and closures would be a
second escape analysis whose mistakes are traps at run time. Treating every value as a root
is conservative, and `-O`'s DCE still removes what is unreachable through values.

**Measured** against the seed before it (`base`), both building the same sources:

| program | bytes before | bytes after |
| --- | ---: | ---: |
| tests/cases, 5,170 modules | 21,469,396 | 12,264,736 (-42.9%) |
| a small std-heavy program (`std:str`, `std:math`, a map) | 21,483 | 8,882 |
| diderven `src/game.vl` | 603,657 | 584,564 |
| heregeat `src/main.vl` | 153,908 | 133,665 |
| eardstap `src/main.vl` | 183,466 | 167,602 |
| check-filed-witnesses.vl | 167,927 | 132,806 |
| a 68,002-line program of 4,000 `while i < n {}` loops, all called | 423,915 | 423,915 (identical) |
| the compiler itself | 5,753,875 | 5,753,727 |

Over tests/cases, 41,963 functions became stubs, no function a root reaches did, and the
three stubs some live function calls are bodies that were already `unreachable`. `-O` and
`-O3` output over tests/cases is byte-identical, since binaryen already removed these. Build
wall, CPU and RSS did not move on either measured program, and the L2 self-compile fuel moved
+0.03%.

**The one way it reaches `-O`/`-O3`.** The rungs' run-once marks (`runOnceHotCallees` in
`compiler/opt_scan.vl`) are read off the plain module's direct calls, and a stub makes none.
A dead caller used to count as a caller from outside run-once code, which vetoed the mark; now
it does not. On `bench/collections/map-string` and `word-freq` this marks `std:fmt`'s `bnLen`
(it has a loop, and its remaining callers are run-once, one of them in a loop) once the
unreached `bnBitLen` stops calling it, so `-O` keeps it as a function: fns +1, and bytes fall (8,549 to 8,333 and 9,630 to
9,506). That is the run-once rule now judging the program instead of its dead code.

**What it changes elsewhere.** A plain build is no longer a size ceiling for `-O`: inlining
can make a small program larger than the stubbed plain build, so the native `-O`/`-O3` suites
no longer compare the two. LOOP_TABLE's `none` row now counts only what the program can reach.
A program whose only invalid body was an unreached instance validates and runs: D3872's
witness prints `RA`, though the open-`T` instance is still minted.

**Off when relocations are armed.** A scratch build with `RELOC_ARMED` flipped records body
offsets for per-module artifacts (docs/internals/s5-per-module-artifacts.md), and a stub would
move them. Such a build emits every body as before.

## Initialization order: a read before the initializer is an error, and the goal is a compile error (owner ruling, 2026-09-26)

**The rule.** Reading a module global before its initializer ran is a clear runtime error, and so
is a write (D2652, D2653, D2654): `g` read before its initializer ran (file:line), via f. A direct
top-level spelling of the write is a check error. **The goal** is a compile error wherever
init-before-read is not statically guaranteed. Initializers are also reordered at compile time
wherever that preserves behaviour, for globals and for locals.

**Where it stands.** The runtime guard is built. Its reachability pass, `initGuardScan`, is the
analysis the compile error starts from. A module `let` with no initializer gets a nullable zero
cell (#4891, D2655 closed), and its guard sits at the first top-level statement after which every
path has assigned it (#4897, D14360). That position is per statement, so a function that reads
the binding, called later inside the statement that assigns it, traps (D14361, open).

## A finite function set is represented by a tag (step 4 S5, 2026-10-26)

A function value whose member set is finite is an i32 program-wide function id, and a call
through it is a tag-compare chain of direct calls. Delivery to a declared function type, a list
store or a single-type call keeps the closure rep, so the annotated and un-annotated spellings
build the same bytes. Lambdas and thunks are out of scope. `tests/vl_fn_set_rep_test.ts`.

## A choice of names at a split parameter is copied, not tagged (D14439, 2026-10-31)

A hole parameter called at two instances takes one copy per instance (D6210), and a choice of
named functions handed to it (`if c { wrap } else { wrap2 }`) now asks for that split exactly
as one name does, keeping its set untagged. The split plan already hands each copy the choice,
evaluated once (D13360). Two other answers were weighed. Tagging every set that reaches a split
parameter needs the arms per mint scope, a fact for every call through the set in every
instance, and the split plan standing down for a tagged parameter while still copying for an
untagged one beside it, since it rewrites the function once for every caller; the 2026-10-29
experiment built most of that and still moved three corpus files. Splitting per instance makes
the source rewrite instance-aware, which it is not. Copying needs one checker ask and no new
lowering. Its price is one more split-plan case for increment 3 to delete with the plan.

The step-4 lane closed D14439 through the split plan, and then built the mint's emitter reader
(D14430) for the case it next needed: a call an instance makes through a parameter bound to a
set is read through the one set its facts name, in the emitter and in mono (D14737). Arms stay
per call node, not per mint scope (blocker 2), and a set with a leaf in a generic body stays
untagged (blocker 3): a call reached at two tuples of one set keeps one arm set, which no
program in the corpus or the inventory needs yet.

## A function-value set escapes as a lambda (step 4 S3a, 2026-10-26)

Where a finite set escapes into a closed slot (an argument to a declared function-type
parameter, an annotated write, an element, a field), the checker eta-expands it at the slot's
signature. The set value is evaluated once and captured, and the emitter sees an ordinary
lambda. An open slot takes the per-instance path.

## A literal-holding list binding adopts its delivery, all or nothing (owner rulings applied, 2026-10-26)

A list binding that holds only literals, or an argless `Map()`, delivered to a wider type adopts
that type, all or nothing. This is the record covariance ruling and D3339 (A) applied to lists.
An existing list is still refused by covariance. Swapping the type alone, without the adoption,
lost `runs` in 196 classes (3,424 cells), which is why the emitter's destination lookahead was
retired in favour of the checker's stamp.

## Two instances share a function when rep and elaboration agree (#4839)

Two instances of one generic share a wasm function when their rep and their elaboration are the
same; otherwise the instance is minted as `key~spelling`. The checker never joins instances. An
instance's spelling names only the type variables its declaration reads (#4843).

## A record literal's row is settled by the checker (container adoption, 2026-10-26)

The emitter's name scan (`structIndexOfObjCtxGo`) is not moved into the mint. The scan decides at
mint time, and moving it recovered none of 26 fixtures. The checker settles a literal's field
type at the node, and the mint reads the checker's per-instance type; the scan is deleted after
that.

## Kept-function adoption is build-only, and a rep derives from reps (#4922)

Adopting a kept function's result never writes its return type, because that would act at a
distance on every other caller. A container's element rep derives from the element's rep stamp,
not from a walk back up to the kept call.

## Ref-list rows are keyed by rep (#4929)

A ref-list row is identified by its rep key, which is layout identity, not arena or type
identity. Newtype brands stay distinct types that share a row. Of 21 files with twin rows, 5
were real twins (declared same-shape records, alias against inline, newtype), and 16 came from a
lossy name key. Still open: the rep of a polymorphic function value stored as data, today the
`() => void` stub row.

## The ref-list reroute moves readers first, then the mint and the build together (step 6, 2026-10-27)

Readers reroute first. `listRowOfExpr` and deleting the RLK_STRUCT redirect moved 0 outcomes over
tests/cases (#4937), and the field-element reader followed (#4940). The collector's mint and the
literal's build move together, after holes-close. Of 947 first ref-list literals, 353 are generic
templates whose stamps name type variables outside any instance, and 324 are timing: the record
row is not minted yet. Minting from the stamp alone built 12 invalid modules and lost 5 builds,
because `arrLitRowTyIn` and `arrLitElemKind` still choose the row by name and arm. A mint and a
build that choose differently are two producers of one row.

## Holes-close lands as producers; the pin callers go in the slice that closes the last cell (2026-10-27)

The 17 cells #4934 left on pins fall into shapes: hole-parameter delivery (6), a built-in method's
open-result function slot (2), labelled-block values (2), list elements and record fields (slice
(c)), local and nested members (slice (d)), and 4 untriaged. The first three, with the eta
type-parameter lift, land as producers while the pin callers (`monoCallIfBound`,
`monoIfBoundRetAtPin`) stay untouched. No position gate picks which cells take the new path. The
callers are deleted, unconditionally, in the slice that closes the last cell. A gate that sends
some positions to the new producer and the rest to the pin is two producers of one fact, and it
outlives the migration it was meant to stage.

## Building a literal at the width a consumer demands is building, not a fallback (#4939)

`emitNumLitAs(exprIx, w)` builds a literal at the width its consumer names. One literal node is
built at several widths on purpose: a numeric-union member's arithmetic and a fresh-record call's
field each ask for their own. The consumer's width is an input to the build, so it is not a
second producer of the literal's type. A fallback is a read that answers when the fact is missing,
such as a lexeme default. Those are deleted (#4943, #4945).

## An `#anon` row is keyed by its rep key; a generic template's row serves its instances until slice (c) (#4942)

An `#anon` struct row serves only a record type whose canonical id, which carries a closure
field's signature, equals its own. Minting by field names and codes gave every closure field one
code whatever its signature, so `{v, f: () => boolean}` and `{v, f: () => i32}` shared a row and
only the row's name found the second (D3190, D3191). One exemption stays: a generic body's
`#anon` row, whose type names a type parameter, still serves each instance. That row is a
template, not a rep key, and removing the exemption refuses `index/generic-trap.vl` and
`closures/two-lambda-written-let-in-two-instances.vl`, because instances have no mint of their own
yet. Slice (c) mints per instance and removes it.

## No "only when no declared row names the shape" interim (#4944)

An interim was proposed for the collector mint: mint from the stamp only when no declared row
names the literal's shape. It was refused as a position gate. It chooses the producer by a
condition outside the value's own type, which is what the holes-close ruling refuses, and it would
leave the name-chosen row as a second producer beside the stamp.

## The call-result slot takes the rep the callee builds (the next target, 2026-10-27)

Deleting `recReadInPlace` was deferred in #4944. Deleting it moved 9 cells of the
unlanded-call-beside-call-into-wider-record matrix loud→silent, and minting from the stamp did not
clear them. The residue is the call-result slot: a binding, capture or `Map` value holding a call
result is typed at the declared row by name, while the callee builds at another row
(`recKeptFnDstOf`). The slot takes the rep the callee builds. `recReadInPlace` goes after that.

## A readonly list is covariant only over elements that need no conversion (#4948) — D14514

D14514 was filed as a capability gap: `Small[]` delivered at `readonly Circle[]`, where the two
records store a field differently, is refused. It is re-graded DESIGN. A record is shared, not
copied, so a view cannot re-store its fields. The single delivery refuses the same way, and the
two-row delivery is D8301's refusal. The defect was the hints: they offered `readonly Circle[]` and
`.map((x): Circle => x)`, and both refuse. The hint now rebuilds the element from the
destination's field list (`.map((x): Circle => { r: x.r })`), which runs, and the refusal stays.

## (c) is about function values in un-annotated containers, not instances (ruling, 2026-10-27)

Slice (c) was scoped as instances failing to close their holes. Measured, the open-type events are
function values in un-annotated containers outside any instance (about 99%); holes are about 1%.
The ruling takes (δ) and (α), so c-1 folds into c-3. The checker records the SET of call tuples that reach an element. With one
tuple, the closed element type is stamped on the binding and the pin is deleted there. Tuples that
disagree (`xs[0](2); xs[0]("s")`) stay on the pin, counted and listed. Their direction is (γ), one
closure per tuple; (α) is (γ)'s one-tuple case, not a separate rung.

## c-3 stamps the one-tuple case; many-tuple lists are the next slice (ruling, 2026-10-27)

About 29 of 89 open-type files have two or more call tuples: 16 capture cells and about 13
generic or hole function lists. c-3 builds the call-tuple set as the checker fact and stamps the
one-tuple case (about 60 files). The pin stays only for the many-tuple files, which are listed.
The capture cells go to the let-write join slice. (γ) for many-tuple lists is the slice after
c-3, and that slice deletes the pin.

## The impure else-if's nested join is the let-write join slice's (2026-10-27)

The holes-close probe's untriaged `fn-choice-bound-impure-else-if` is a nested join that carries a
set at another set's join tail; the singleton deferral rule covers member names only. It is an
extension of the join rule, so it is grouped with the let-write join slice, not with (c). Its row
is filed on the branch that carries that slice.

## An instance's type and its rep are separate facts (c-2 ruling, 2026-10-27) — D14515 kind 1

D14515's kind 1 (a call result reaching a hole parameter) is produced by `callBindAdoptRekey`
(D8202), which makes the rep row the instance's TYPE binding. That row is never checked against
the body, and the quiet elaboration re-check swallows the ill-typed operator it admits. Direction
(a): the instance stays at the checker's binding, the parameter's pin is its rep, and lets and
returns that copy it take that rep. The rekey is deleted as a type producer, and D8202's
instance-at-row route goes with it. It changes reps, so it runs the rep-fuzz gate, and it is
sequenced after c-3.

Landed 2026-10-31 (D14426 closed): the rekey is `callBindAdoptReps`, which records the adopted
record as a rep row beside the bind row's types. Mono pins the parameter at the rep
(`callArgRepTy`), the elaboration keeps the checker's instance for a pin that only widens it
(`recRepWidens`), and the parameter's storage, a `let` copying it and a result returning it read
the rep.

Extended 2026-10-31 (D14532, coordinator ruling (i)): an ordinary function is instanced by the rep
its argument is built at, only where that rep differs from the parameter's declared build. A read
out of a built container handed to an annotated record parameter, which its function only reads or
writes for a field, notes the argument's rep (`recAnnArgTakesRep`). The function counts as generic
for mono (`recRepFnHas`), the copy's parameter is pinned at the rep, and the elaboration types the
copy at the declared type. Every other call shares the one copy. Measured: over 7,003
`tests/**/*.vl`, no previously building file gains a copy, and the one fixture that hands a rep
has 7 functions against 5 for the same program built at one row. The seed is +2,238 bytes
(+0.04%), all of it the new code: the compiler hands itself no rep.

Extended 2026-11-01 (D14753, coordinator approval): a call result is handed by rep on the same
terms. A call built at a wider record, directly or relayed through an identity or a returned
binding, may reach an annotated parameter its function only reads or writes for a field. That
delivery does not count as landing at the annotation (`recRepArgOf`), and it is noted only once
the whole build is accepted (`recRepArgsNote`), so a refused build leaves no stale rep behind.

## A literal is built at the width of the position that reads it (ruling, 2026-10-27)

This states the rule behind "Building a literal at the width a consumer demands is building". The
producer of a literal's built width is the checker's type of the position that consumes it (a
numeric-union dispatch member, a `const` reference's delivered type), not one node type per
literal. `emitNumLitAs(w)` stays the per-use builder only while every caller takes `w` from a
checker type; a caller that computes `w` itself is the defect. #4952 typed the record-field case,
and a probe against the consumer's checker type leaves 11 files.

## A value stored into an un-annotated container is that container's build (#4954)

One rule serves lists and maps: a `Map()` store, a list-literal element and an index store into a
list-literal binding all contribute the stored value's build, directly or through a `const` that
only stores the value or reads a field of it. When the builds agree they are the container's row;
when they land apart each store refuses at its own row. #4953 had built this for maps alone, and
D14509 and D14518 were the same mechanism at a list element and through a binding. Keeping a
map-only rule beside a list rule would be two producers of one fact. No per-instance rep carrier
was needed.

## A function value in a container keeps its set's one rep — (γ)

A function-value set has one rep, the tag decided from the final check (D14427). (γ) lets a
container element (a list or record literal, an index, a member) reach the direct-call tag rule,
so the element carries that rep and a write into the container joins the set. Two other answers
were refused. Per-tuple instancing of the binding (P) gives each call tuple its own copy of the
list, so a write through one name is not seen through another: it breaks aliasing. A rep that
depends on which set the element holds (R) is a second rep for one value, which every reader
would then have to choose between. Fixed-storage destinations keep the clause-2 refusal (D14532).

## A narrowed read's storage fact has one writer

The checker's `nodeTyAt` gives a narrowed read its narrowed type, so the only thing the emit
narrowing stack still knows is that the read was cut from a wider declared rep. That fact is a
node table, `narrowedFromTy[readIx]`, written once where the narrowing is applied, read by node
and never by name or path key, and reset with the per-check node facts. The emitter does not
rebuild it by walking the place: that walk is the stack under another name, and the stack's
place key already missed reads the checker proves (18 over 5,707 fixtures, #4965). Two writers of
one fact disagree exactly where one of them has a hole.

## Literal widening is part of a literal type's identity (ruling, D14540)

`mkLitTy` interns on (kind, text, widening), so a fresh literal and its regular twin are two
types, as in TypeScript, and `tySame` by arena index agrees with `tyEq` by kind and text. The
`wideLitTyIxs` side table is deleted, and `litRegularTy` replaces the `litTySame` comparator.
Interning on (kind, text) alone was tried and broke the L2 build (`TokKind` widened) and three
`runs`: widening decides what a literal may become, so a key that drops it merges two types that
behave differently. Two equality relations that disagree about one pair are a second producer of
"same type".

## An array-new-default element is a body-scoped inference variable (ruling, D14492)

The element of `__array_new_default__` (`aElem = -1`, pinned in place) becomes an inference
variable in mint's substitution store, scoped to the declaring body. It is not a `?` parameter
hole, and not a `Ty` variant pointing into a row, which was rejected. The peeked `i32` that
`arrDefOperandElemPeek` and `asgReadElemPin` record as the read's type is a snapshot that goes
stale against the final row. Deferred until mint exists.

## Each fresh record delivery builds at its own destination (ruling)

A fresh record delivered into a union destination is built at that destination's rep, so
`e1.v / 2` is 1. The fixture's 1.5 was a clause-1 wrong value, from reading the built rep where
the checker's type says otherwise. The checker type of the position is the producer; a delivery
does not inherit another delivery's rep.

## The mint store is a substitution keyed on (scope, var) (design, a4cf)

Two scopes: the instance scope holds `?` holes and `T`; the declaring-function scope holds
body-local variables, keyed by that function's node. A lookup in an instance falls back to its
declaration's scope. One resolver, `nodeTyInOf`, answers both. A solution that mentions `T`
lives in the instance scope, because it differs per instance and a decl-scope entry would be
shared by all of them.

## Step 6 slice 3: one scrutinee read node per arm; `narrowVariantFor` stays refused (ruling)

`narrowedFromTy` has one writer, `noteNarrowedRead`, called from `checkNodeDone` and
`placeTyNote`. A 5,707-fixture compare left 20 differing files, with these answers. (1) The match
desugar shares one scrutinee node across arms and per-node facts are wrong there, so each arm
reads its own node, still evaluated once (#4969, #4975). (2) Where the checker narrows more than
the stack did, the emitter lowers from `nodeTy`. (3) The identifier narrowing store is unified
into `npKeys`: an identifier is a zero-length path keyed on its declaration. (4) Slice 3 lands
after the hole STORAGE types (8 files) have a read-only instance-of-storage query. Keeping
`narrowVariantFor` for those groups was refused: it would be a second producer of the fact.

## One lexical binder writes every identifier's declaration (B0 ruling, aa0c)

Before B1b moves the narrowing store to (decl, suffix) keys, one walk per module, ahead of
`checkProgramPass`'s checking, writes `identDeclOf` for every `Ident`: module bindings first, so a
forward function resolves, then nested frames, with the D3608 local-function rule. A narrowing is
not a binding. The scope-stack resolution the checker does as it goes is a second producer of the
same fact, and it is late: in the B1b `placeOf` census 56,482 `placeKeyOf` calls read an
`identDeclOf` not yet written, and 74% of the lagging cases are walk order (a lag of at most one).
Fixing the walk order site by site would keep
two producers, so the binder replaces them. It lands as an audit PR, where the binder writes and
`identResolve` only compares, then a deletion PR. The audit makes every mismatch visible before
any resolver goes, and the deletion pays back the audit's check fuel. A `for a, b in xs`
second variable gets its own decl at parse, as its own slice before the deletion, because a
decl shared by two names forces a by-name pick; the audit may keep that pick, filed as a row
whose fix is the parse change. A refused match-arm decl keeps the binder's lexical answer.

## A fresh record converts at one delivery point (s12 ruling)

There is no record→record converting copy: a record is a shared reference (D14532). A FRESH
record delivered into a union arm whose field widths differ is built there by one producer at the
`ExpCtx` delivery point, with `emitStructExprAsVariantBox` as copy plus box. Every other width
patch for that delivery goes, not gated: `recNullWidened`'s i32→i64 allowance (D8302) claimed a
field read narrows back exactly, but nothing emitted that narrowing, and master ran only because
`exprIsI64` read the adopted struct; the read site keeps the literal at its own row instead. The
D81/D139 destination pin (`synthDstPinAnn`) is measured for deletion rather than given a guard,
because a guarded pin is still a second producer of the destination's rep.

**Extended 2026-11-01 (D14817): a fresh call result delivered directly at a narrower own-type
landing is built at the wider row and copied.** One function body builds one record row (D8301), so
`mkcall` delivered at `Circle` by `sink(mkcall())` and at its own `K` by `both(mkcall(), k)` (a
held `k: K` pins `both@K`) was refused. It now builds at `Circle`, and the call that lands at `K`
is copied into `K` field by field (`recCopyNarrows`, `recSiteCopies`; `emitRecCopy`'s `null` arm).
Sound because the copy happens where the call's fresh result is delivered as an argument: no alias
to that record exists between the call and the copy, and every field the copy narrows is one the
own type types `null`, which is the only value it can hold. The original record is dropped at the
copy, so no write through one landing can be observed at the other. The limit: a value stored and
delivered again is not fresh (`const c = mkcall(); both(c, k)`), so it keeps D14814's refusal
(D15180 grades that DESIGN). A field the copy would have to narrow other than to `null`
(`i32 | null` into `i32`) keeps it too (D15184).

**Extended 2026-11-03 (D14818, D15183): the copy reaches a type parameter at any reach, under any
pin.** A fresh call that reaches `T` as a list element, a record field or a nested list element, and
one whose `T` a written type argument pins, is copied the same way: the call is still fresh where it
lands, since a literal holding it is itself fresh. The checker records the copy's DECLARED
destination, the pinning argument's declared type or the written type argument (`recCopyDstOf`), and
the monomorphizer and the literal's elaboration read it (`recCopyTyOf`) rather than the call's build,
so the instance is the pin's and a literal holding the call is built at the destination.

**Extended 2026-11-11 (D15093, owner ruling): a fresh binding that drops a field is built at its
delivery point.** An un-annotated binding whose initialiser is a record literal, delivered into a
record that declares only some of its fields, or into the one union arm it fits so, is built at
that record (`recDropAdopt`), and each dropped field's initialiser still runs for its effect
(D1696). It holds only where no use of the binding reads a dropped field or a field the record
stores differently, and no other use delivers it at its own type; the checker decides this from
its write scan, and a use it cannot classify disqualifies. A binding that fails is refused by the
contract (a record is shared, not copied, D14532), naming the use. Extended 2026-11-12 under the
same conditions: a binding held in a fresh record or list literal is built at its own field or
element of the destination (D15823), and a record literal nested in the binding at the one union
arm it fits (D3566).

## A variant is a position in a union row, and union rows are keyed by member reps (ruling, D14551)

Under structural records (D3870) a plain `{r: i32}` and a union's arm of the same shape are one
type with two reps, so variant-ness cannot be a property of a record node or of a type. It is a
property of a POSITION in a union row: variant identity is (union row, member position), minted
by one producer (`mintVariantRows`) and read through `variantRowAt`/`variantRowInRowOfTy` where a
row is in hand. Union rows are keyed by their members' reps (`repOf`), not their types. The
earlier re-parse of a row's spelling made fresh nodes, a hidden second producer of position
identity; readers that hold only a bare record type go through one named shim until each is
migrated (D14552).

## A binding or an inferred return that reads a later-decided list element is refused (ruling, D14497, D14560)

An un-annotated binding whose initializer's type depends on an open-list element (`[]` or
`__array_new_default__`) decided LATER in source order, by a `push` or store below it, is a DESIGN
refusal at the binding: the type would depend on code the reader has not reached (TypeScript
refuses the same shape as an evolving-array implicit `any`). An inferred RETURN is a commitment
site exactly like a binding, with the same predicate and refusal; it is never inferred `void` from
an unresolved read. Consumption in place (an operator, a compare, `??`, `print`) is not refused: it
resolves through one read column after the last pin, re-deriving one level of parent, with no
dependency walk.

## The binder is the only identifier resolver (ruling, #4995)

After B0 one walk writes `identDeclOf`, and nothing else resolves an identifier: the scope-stack
compare, the pending-use queue and the by-name write fallback are deleted. A name→decl map that
survives (the node-less flow, function-key and name-list callers) is a transitional second
resolver and not an end state; B2 deletes it. A new Ident minted after binding takes its decl from
its source (`identFrom`), never from a name.

## Under $VL_FUEL a multi-root check runs in one instance (ruling, D14561)

Guest fuel is a measuring instrument, so a reading must be a count of the work and not of the
schedule. A pooled `vl check <dir>` serves some roots from a worker's memo, and which roots depends
on the order workers pick them up, so the summed fuel differed on every run (diderven `check src`:
three different totals across three runs). Under `$VL_FUEL` the root pool is off and the roots run
in one instance, as `vl test`'s compile pool already did; one predicate, `compile_pool_allowed`,
gates both pools. The unpooled reading is a different, larger number than any pooled one, so a
baseline taken from a pooled run is re-measured, not compared.

## An instance's diagnostics are the program's only when the instance belongs to the program a build keeps (ruling, 2026-10-31)

The elaboration re-checks each instance a program needs, and a diagnostic an instance owes the
program is a check error (increment 3's error channel). Two rules bound which instances owe it.

An instance is elaborated from a well-typed template, so the elaboration runs only when the rest
of check raised nothing: run over an ill-typed program, it would report cascades with no cause of
their own. A program with both kinds of error is refused in two rounds, the template's errors
first and the instances' once those are fixed. It is never accepted, so soundness holds. The
editor follows the same rule, since the LSP and the playground check through
`checkSrc`/`checkSrcSym`, which reach the elaboration only on a clean check. This is what let
`pinHoleLambdaArg`, a check-time copy of one instance diagnostic, be deleted: `go(name)` handing a
lambda to a hole callee is reported by its instance
(`tests/cases/functions/error-hole-lambda-through-hole-callee-demands.vl`).

A build that splits a function (`fn_split.vl`, D6210) throws away the program it first
elaborated, so that program's instances are not the built program's. `vl build` reports the
channel's diagnostics from the pass whose output stands: one whose emit succeeds, or fails with no
split asked, and the split-applied pass. `vl check` never splits, so where the channel raises
anything it runs the build, and reports nothing from the channel when the kept program raised
nothing, or when the first pass asked for a split no applied pass followed. This holds until the
elaboration instances per call tuple in place of the split plan (increment 3, slice (ii)).

## Union-row identity preserves literals (ruling, 2026-10-31)

A union row is the layout and the dispatch of one union type, and literals decide dispatch: `C | B`
with `C = {x: 3 | 4}` and `B = {x: 1 | 2}` needs `is B` to tell its arms apart, while
`repCanonId` keys a literal as its base scalar and so gives that union the canonical id of
`A | B` with `A = {x: i32}`. Sharing union rows by canon broke two programs that ran
(`is-contained-arm-tests-the-value.vl`, `discriminant-eq-ambiguous-name.vl`). So a row's identity
is its literal-preserving type key (`unTyKey`, read by `unRowOfTyKey`), and a row with a type is
keyed by that type, as a lookup keys it. `repCanonId` stays a rep identity: `unRowOfCanon`
answers row membership where literal folding is intended, and each such caller says so; a
caller that takes the row reads the type key. This refines "union rows are keyed by member
reps" above: a top-level string literal boxes as a string does, but a record arm's literal
fields do not fold.

## A layout family stores a literal-set field at the join of its twins (ruling, 2026-11-01)

Records with one canonical shape, literals folded to their base, are one layout family: `A =
{kind: "circle" | "round", r: i32}` and `B = {kind: string, r: i32}` are twins. When two twins
share one tag, `is A` decides by `kind`'s value, so `B` narrowed by `kind` in `A`'s set is
structurally `A`. Every consumer of that narrowed value (a read, an argument, a binding) then
takes `A`'s layout while a `B`-tagged value also passes the test (D14752). Two ways out were
refused. Converting at the narrowing copies a record, and records are references, so a write
through the narrowed binding would miss every alias. Dispatching at every narrowed consumer
multiplies the positions each must be wired at.

So a family's field storage is the join of its twins' field types: a literal set beside its
`string` base is stored at the string, by the shared arm row and by every struct row of the
family, those minted later included (`famRelayField`, `famRelayStructRow`). `A` then has one
layout, and a field read takes
its rep from the row's storage, not from the read's literal-set type alone. Arms under two tags
are not one family's shared row: there each keeps its own layout and the shared read converts
(D14746).

## A record has one row; a union arm is a reference to it (ruling, 2026-11-01)

A record type gets one emitter row, the struct row: its heap type, field order and field
storage codes. A union arm is a reference from (union, arm) to that row, not a second row of
the same record. The variant table (`uVariants`, `uField*`, `uVarHeap`) grew beside the struct
table, and the two duplicate each other for every record that is also an arm: measured over
`tests/**/*.vl`, 1,341 of 2,853 variant rows (47%) have a struct row of the same record type,
and 1,337 of those are already on its heap with the same fields, order and codes. What the
"variant" label really says is context: the value is a payload unboxed from a union box, which
a tag test casts to. The layout is the row's either way.

The variant row as the only row was refused: most struct rows (about 5,400 of 6,700 in the same
corpus) are records that are never a union arm, and each would need a one-arm union and the
box's tag machinery.

The move goes in steps, each byte-identical: `uVarRow` names each arm's own struct row (the row
of the arm's record type on the same heap with the same fields, never a layout twin of another
type), then readers move off the variant tables onto the struct row one table at a time, then
the shape-to-row lookup answers the struct row only, and the `"variant"` kind label narrows to
the context. An arm whose record no struct row holds (about 1,500 of the 2,853) is given a
reference row before the readers move: the record's type, fields and codes on the arm's heap, a
twin of itself with no type-section entry. Until the shape-to-row lookup is rewritten, every
existing struct-table walk skips a reference row (`sIsRefRow`), so minting one changes no
output; each `sIsRefRow` call is a skip that rewrite retires. One arm keeps a layout that is not its record's row: an arm sharing a tag with
another arm (D1023, one tag and one layout, `is` deciding by the discriminant's value) is laid
out at its tag-mate's heap, while the same record standing alone has its own struct row
(`unions/discriminant-mixed-litunion-bare-literal-arm.vl`,
`unions/discriminant-set-beside-base-alias-arm.vl`, `unions/layout-family-literal-set-beside-string.vl`,
`generics/one-literal-field-through-generic.vl`). Such an arm has no `uVarRow`; its row is its
tag-mate's. An arm's row is found by the arm, never by a literal-folded shape (`repCanonId`
folds literals, so a shape key can land on another arm's row), and the variant-only columns
(`uFieldLitTyIx`, `uFieldTyText`) stay keyed by (union, arm) until a struct-row home is chosen.

Before the field tables move, an arm and its own row agree on each field's element name and type:
where both record the same type, a declared spelling (`Inner`, `Box<i32>`) wins over a
structural render (`{base:i32,length:i32}`), else the row's spelling stands, and the type index
is the row's, the one a row lookup by type finds. Reference rows exist from the end of `collectS` (the struct table is reset at its start, so no
earlier pass can hold one); a reference row's heap is claimed when the union heaps are assigned,
and a record whose own row a later pass interns leaves its early reference row unclaimed,
flagged and skipped like the rest. The passes that re-lay an arm's fields after that point
re-sync its reference row, and each arm's fields are asserted equal to its row's when the heaps
are assigned. An arm's fields are its row's. During collection an arm's fields are staged
(`armStage*`); at the end of `collectS` each arm adopts a row (a struct row of its record type
whose fields match by name and code, else its reference row, else one minted for it), the
variant field columns become the struct-row lists themselves, and the staging is emptied; an arm
created later adopts its row as it is minted. An arm adopting a struct row agrees its element
spellings with the row's as the arms and rows agree everywhere: a declared spelling wins over a
structural one. This waited on the layout compare reading element types before spellings
(#5596), since a declared name written into a row its canon twins compare by spelling made the
twin lookup decline. A shared-tag arm needs no
row of its own: its fields match its record's row by name and code, so it adopts that row as its
field row while its heap stays its tag-mate's; that is the one place an arm's two rows differ. Running `collectS`'s reset before
`collectU`, so arms write rows directly, would remove the staging and is not done. The heap is the first table moved: an arm's heap type is its row's (`variantHeap`), and the
variant heap column is gone. A row is keyed by (record type, field storage codes), not by the
type alone: a record with a tagged function field is a second row of its type. A value cannot
cross between two storage rows of one type without a converting delivery, and none exists, so
for now the function-tag rule declines a record whose fields would mix the two storages, and the
record keeps its untagged row. A delivery that tags one must keep running
`closures/hole-fn-record-beside-declared-row-handed-to-param.vl`,
`closures/hole-fn-record-field-called-at-other-param.vl` and `closures/hole-fn-record-list-element.vl`.

**Where the label stops (step 4, 2026-11-01).** After #5613 the `"variant"` kind is the arm
reference and nothing more: a value's heap and fields come from its arm's row (`variantRowOf`,
which `variantHeap` reads), and the writers in `emit_bytes.vl` take a variant kind through the
struct arms. What stays with the arm is its box tag: every boxing site emits `uTags[vi]` off the
value's variant index (24 readers), and a row does not determine a tag, since structural twins
(`Cat`/`Kot`, one heap through `uVarTwin`) share a row as distinct arms with distinct tags. So
producers keep minting `("variant", vi)`, the `$fnsig` result token keeps its variant kind (a
caller boxing a returned arm reads its tag through it), and the label is not narrowed further.
Folding tags into rows, a tag keyed by (union, row) rather than by arm, would be a separate
tag-numbering decision, and it is not taken.

## Numeric `==` across widths is a value compare, through every box (ruling, 2026-11-03) — D15090

`==` between two numbers of different width widens to the wider type and compares the values,
whether the operands are plain, nullable or members of a union: `(i32 | null) 1 == (f64 | null)
1.0` is true, as `i32 1 == f64 1.0` already was, and `null == null` is true. Only a lossless pair
compares (`i32` and `i64`, `i32` and `f64`, `f32` and `f64`); a lossy one (`i64` and `f64`, `i32`
and `f32`) is refused at check, plain or boxed, so the boxed spelling never answers a pair the
plain one would not. Before the ruling a union `==` compared the two boxes' tags first, so equal
values of different width printed `false`, and `(i32 | null) == f64` was refused while
`(i64 | null) == i32` ran. A float literal against a union whose only float arm is `f32` is
still built at that arm; an `f64` value is compared at `f64`.

The same relation holds element by element between two lists stored apart (D15055): `i32[] ==
f64[]`, `(i32 | null)[] == i32[]` and `(i32 | null)[] == (f64 | null)[]` compare each pair by
value, and `(P | null)[] == P[]` compares records field-wise with a null unequal to a record.
One loop reads each operand at its own storage, so neither list is converted. A lossy pair
(`i64[] == f64[]`) is refused as `i64 == f64` is.

## A record wider than a union arm is that arm's subtype, not a copy of it (2026-11-02)

A record value whose fields begin with one union arm's fields (same names, same storage, in the
layout order) is delivered into the union as that arm. It is the same reference, boxed under
the arm's tag. The arm's row is declared its WasmGC supertype, the way a narrower record row
already is (D622), so the arm's `ref.cast` accepts it. A copy at the box was refused. It would
build a new arm struct from the value's fields, so a write through the original binding after
the delivery would not show through the union, and VL records alias. The edge is safe for
dispatch because a union box is told apart by its tag, never by `ref.test` on a struct.

Of two arms a value fits, it takes the longer one, which is the supertype `buildStructSupers`
picks. Three sources reach the arm: a plain record (its row's supertype chain), a declared record
that is another union's arm (that arm's row), and a box narrowed to such an arm (its payload,
re-boxed under the narrower arm's tag, since a box keeps the tag it was built with). A nullable
record is delivered as the union's null or as the record. Only a direct position lifts: a list
element or map value is a different array type, so those positions are still refused. A union
value delivered whole is re-tagged at run time (D15057): each tag of a wider arm becomes the tag
of the arm it subtypes, and every other member keeps its own. Only a union destination takes
it; a union of wider records into a plain record is still refused, since that needs an unbox.

## A literal names its arm: a record narrower than one declared record is stored as it (ruling, 2026-11-01)

A record literal no delivery adopts has its own checked type, often narrower than any declared
record: `{ r: null }` is typed `{ r: null }`, not `Circle = { r: i32 | null }`. The emitter used to
decide where such a value lives by field-name set twice, with two scans that agree only by
coincidence. At the build site, `objVariantRowCtx` took the first union arm whose names matched.
At the read site, the join-row scan (`joinRowScanOfTy`) mapped the narrow type back to a struct row
the same way. Where they disagreed, a `vl check`-clean program was refused (D14870).

**The rule is one checker query, `recNarrowRecordOf(ty)`.** It answers the declared record that
record type `ty` is narrower than, meaning the same field names with `ty` assignable to it
(`recRepWidens`), and that stores every field alike, meaning the same type or a `null` field. The
candidates are every declared record, union arms and non-arm records alike, each type once. Arms
of two unions that are one structural type are one record, because types are structural and the
answer is a type, not a name. It answers -1 when `ty` is itself a declared record, when no record
widens it, when two different records widen it, and when the one record that widens it does not
store it alike.

"Stores alike" exists because of D14493's test. `{ v: 3 }` beside the arm `{ v: f64 }` widens, but
built at the arm `v / 2` reads 1.5 instead of 1. A numeric widening, or an `i32` field into a
nullable `i32` one, changes what a read computes or how the field is stored. Such a literal is not
stamped and keeps its own row, which is what it did before.

The query has two callers. The checker stamps an unadopted literal with the answer when the answer
is a union arm (`recArmLitsAdopt`), so the literal is built at the arm and its binding, call result
and reads reach the arm through the chains that already carry a rep. And `repStructRowOfTy`'s last
rung asks it of a value's type, for receivers no rep chain reaches (a `??` over a map read, an
element of a generic call's result). The field-set scans are gone: the join-row scan is deleted,
and `objVariantRowCtx` finds an unadopted literal's arm by the literal's own type.

**This is action at a distance.** A declaration elsewhere in the program picks the rep, so adding a
second record with the same field names moves a literal off an arm and onto its own row. It is kept
because it is what the emitter already did, now one checker fact in place of two emitter scans. The
alternative, refused for now, is that an unadopted literal is always its own row and a conversion is
emitted wherever it later meets the union. If the distance ever bites, that is the change to make.

A literal delivered at an annotation of its own record type has been delivered, so the arm pass
does not adopt it: `const xs: {r: null}[] = [{ r: null }]` beside `Circle` keeps `{r: null}`'s own
row. An annotated type keeps its declared layout (coordinator ruling, 2026-11-27, D17738).

## A value-fit list is not delivered at an instance (application of ruling (c), D4981, D5003)

Not a new decision: owner ruling (c) on #3792 (D4928) says a list narrowed by `is K[]` is never
delivered as `K[]`, applied here to the instance of a generic body. At `V = i32[]` an empty list
passes `is f64[]` by value fit (D4771), and the arm reads it as a fresh `f64[]`. Handed to a
parameter, a binding, a return or a field, a write would land in a list the caller does not hold,
so the instance refuses the delivery as D4928 refuses it from a concrete declared type. Read-only
uses in the arm (`v.length`, an element read) stay legal, as does every delivery at an instance
whose list is the tested type or a union holding it. Aliasing the receiver is impossible across
two storage types, and a silent copy is the lossy operation std and this file refuse elsewhere.

The same refinement the records section below names would relax this rule too: a delivery that
no later write can reach needs no copy (D14827, low priority).

## A record narrowed by `is` is read at the narrowed type, not delivered as it (owner ruling, 2026-11-01) — D4084

**The rule.** Records follow list ruling (c) (D4928). A record narrowed by `is B` (or tested
by `as? B`) to a record that its declared type stores wider is read at `B`, but never delivered
as `B`. That covers a binding, an argument, a push, an assignment, a return, and a field or
element of a literal. The error names the copy, `{ x: a.x }`.

```vl
type A = { x: i32 }
type B = { x: 1 | 2 }
const keep: B[] = []
function stash(a: A) { return if a is B { keep.push({ x: a.x }) } }
```

An un-annotated copy (`const c = a`) binds at the declared type (D4133). `as B` from a union
with a wider record member is refused, and `is B` with a copy is the spelling (D4134).

**Why.** A record is shared, not copied. The narrowing is a fact about the record's current
fields, and the caller's `A` may still write a value `B` does not allow, through the same
object, after the narrowed scope has ended (D4084). A delivered `B` would then hold that value.

**The price.** A correct program with no such write is refused too. The fixture for D14752
delivered a narrowed `A | B` value as an `A` with nothing writing it afterwards, and now copies
its fields.

**The refinement, low priority (option (c)).** In an ideal world the compiler detects whether a
later write could invalidate the narrowing, and when none can, the delivery is fine without a
copy. It would relax lists and records alike (D14827, whose witness is D14752's original
spelling).

## A negative literal does not fit a `u8` element (owner ruling, 2026-11-02) — D3428

**The rule.** A negative integer literal at a `u8` element is refused exactly as one past 255 is,
and so is a constant holding one, since a constant is its literal at every read. `-0` fits.
The wrap is spelled with a cast: `as% u8` keeps the low 8 bits (`as u8` is exact-or-fail).

```vl
const xs: u8[] = [-7]          // refused: the literal -7 does not fit a `u8` element
const ys: u8[] = [-7 as% u8]   // 249
```

**Why.** The exact-constant ruling refuses a use whose destination cannot hold the exact value,
and a literal the compiler can see is a mistake it can name. A computed value still truncates to
its low 8 bits at the store, as the `u8` slot rule says, since a runtime range check on every
store is not payable.

## `x! is O` is refused, not read as `x !is O` (owner ruling A, 2026-11-02) — D3585

**The rule.** A `!` written against its operand and apart from a following `is` (`x! is O`,
`xs[0]! is O`, `(x)! is O`) is a parse error. The message names both spellings the writer
may have meant: `x is O` to test the type, `x !is O` to negate it. `x !is O` stays the negated
test, as do `x!is O` and `x ! is O`, where the `!` is not attached to the operand alone.

**Why.** `x! is O` is the TypeScript non-null assertion followed by a type test, and it read
as the negated test, so the program printed the opposite answer with no diagnostic (D3585).
VL has no postfix `!` (D3555), so nothing legal is lost: the parse keys on the token
columns only to tell an assertion from the start of `!is`.

## An importer may assign an imported `let` (owner ruling, 2026-11-02) — D4063

**The rule.** An imported `let` is a live binding the importer may assign. The write lands in
the exporter's binding, so the exporter and every other importer read the new value. A
re-exported `let` is written the same way through the re-export. An imported `const` stays
read-only. This supersedes "the imported name is read-only" in decided direction 4
(`docs/internals/modules-design.md` §5) and `docs/spec/modules.md` §M2.3.

```vl
// file: c.vl
export let count = 0
export function get(): i32 { return count }
// file: main.vl
import { count, get } from "./c"
count = 5
print(get())   // prints 5
```

**Why.** It is what the compiler already did, and the compiler itself relies on it: its own
modules assign imported `let`s throughout. A read-only rule would need a setter for each.

**The price.** No analysis of a module's `let` may assume that only its own module writes it.

## A read of a `let` takes its most recent write's type (owner ruling, 2026-11-02) — D2660

**The rule.** A read of a `let` takes the type of the most recent write in scope, not the join
of all its writes. In `let x = null; const y: string | null = x; x = 5`, the read of `x` is
`null`, so the delivery is sound.
An annotated `let` narrows the same way: the annotation bounds what may be written, and a read
sees the most recent write's type, so `let x: i32 | string = 1; x = "s"; x.length` runs.

**Status.** Backlogged in ROADMAP.md. The checker has no read-after-assignment typing for any
type today, so this is a new rule. D2660 and D14930 are its witnesses and wait on it.

## An inferred result one use delivers wider is built at the destination (owner ruling, 2026-11-02) — D14385

**The rule.** When one use delivers an un-annotated function's result into a wider record (or a
list of them), the result is built at the destination, as a binding is, and the function's other
uses read it at that storage. D14385's witness prints `true` and `false`.

**The constraint.** The value must not be writable, between the delivery and a use, in a way
that breaks the wider or the narrower type. This is the alias rule of D4084's ruling.

**Status.** Backlogged in ROADMAP.md; D14890 is its witness and waits on it. D14385 closed
(2026-11-12) through the fresh-call copy instead: a call the function is called at more than once
is copied where it lands, so the body stays at its own type for the other use, and the
kept-versus-own refusal now fires only where no copy converts the delivery (D15892).

## A type variable's uses join over numeric widening (owner ruling, 2026-11-02) — D2459

**The rule.** When the uses of one type variable at a call disagree only by a lossless numeric
widening (`i32` to `i64` or `f64`, `f32` to `f64`), the variable binds at the wider number, and
the narrower uses widen into it. The order of the arguments does not decide the instance.

```vl
function f<T>(x: T, g: (i32) => T) { return g(2) }
const two: i32 = 2
print(f(two, (i) => i * 1.5))   // T = f64, prints 3, as `f((i) => i * 1.5, two)` does
```

Uses that disagree by anything else still refuse: `i64` beside `f64`, `i32` beside `f32`, and a
number beside a string. A number literal already followed this rule by binding after the values
beside it (D3541); this extends it to typed values and to a callback's result.

**Why.** Binding at the first use made two declarations that differ only in parameter order
accept different programs. The widening edges are the ones every other numeric context already
takes implicitly, so joining over them adds no conversion a reader cannot already see.

**The limit.** A call inside a generic body joins only where the template's own check joined it.
A use typed by the enclosing type parameter (`mix(u, v)` with `u: U`) is not a number at the
template, so the template types the call at `U`, and an instance that joined it would hand back
a type its template never saw. Those calls keep their refusal (D15041).

**The limit is retired (owner, 2026-11-14)** with L2: see "A type parameter carries the requirements its body places on it" below.

## A list callback op fixes the length at entry (owner ruling A, 2026-11-02) — D3068

**The rule.** `.map`, `.filter` and `std:array`'s `reduce`, `mapIndexed`, `some` and `every` read
the list's length once, before the first call. An element the callback pushes is not visited. An
index the callback cuts off (by a `pop` or a clear) is skipped by `filter`, `reduce`, `some` and
`every`, and ends `map` and `mapIndexed` with the trap an `xs[i]` read past the length raises.
The same holds over a readonly view of the list.

**Why.** Before, the core ops fixed the length but read the backing directly, so they returned
the popped element out of its spare slot, and the std ops re-read the length, so a callback that
pushed every time never ended (D3068). JavaScript fixes the length and skips, and VL follows it
except where JavaScript leaves a hole in `map`'s result, which VL has no rep for, so it traps.

**The price.** One length read per step in the core loops. Dropping it where the callback
provably does not change the list is deferred, the simple case first and the complex one later.

## A nested join means what its hoisted twin means (owner ruling, 2026-11-02) — D3657

**The rule.** Inlining or hoisting a sub-expression never changes a program's behaviour. A value
join nested inside another is typed and built as it would be bound to a `const` first: the inner
join's type wins, and its literal tails are built at that type wherever the outer join delivers
it.

```vl
function run(q: i32 | null, r: f64 | null) {
  const x = if q != null { q } else { if r != null { r } else { 7 } }
  print(x is f64)   // true: the inner join is f64, so its `7` is 7.0
}
```

**What moved.** An earlier rule boxed a literal inside a union chain at its own type when that
type was a member, so the `7` above was an `i32`. A float literal tail of an inner `f32` join was
likewise kept at `f64`; it is now built at single precision, as `const y: f32 = 0.1` is
(`tests/cases/numerics/f32-f64-join-widens.vl`). A join whose tails are all runtime values keeps
D3656's member boxing; this ruling settles the literal tails.

## `is` over a map against a narrower map tests its values (owner ruling, 2026-11-02) — D2701

**The rule.** `m is {[K]: V2}` over a map typed `{[K]: V1}`, where `V2` is narrower than `V1`, is
true when every value is a `V2`, so an empty map passes. This mirrors `xs is K[]` over a list
(D4771). A join of two maps that store alike is the wider map (D2666), and this is where the test
now reads true for a value built as the narrower one.

```vl
const w: {[string]: string | null} = Map()
w["a"] = "x"
print(w is {[string]: string})   // true
```

**How.** The checker mints the content check when it types the `is`: a loop over the map's
values, kept on the node (`IsExpr.isFit`) as its one child. The elaboration re-checks it in
each instance and the emitter lowers it in place of the test. Nothing is minted after the check
(option (4); see the post-check minting inventory in `architecture-target-2026-10.md`).

**The alias rule.** The narrowing holds only while nothing can write the map between the check
and the use, as for a list (D4926, D4928). The values read at `V2` until a store through any
alias, or a call that may write, ends it. The map is never delivered as `{[K]: V2}`, and the
error names a copy. A key read still answers `V2 | null`, since a key can be absent.

**The price.** A loop over the values for each such test, paid only where the static types
cannot answer it.


## How step 7's classifier half finishes (orchestrator ruling, 2026-11-10)

Input: `docs/internals/refactor-notes/2026-11-09-step7-classifiers-remaining.md` (42 classifiers, grouped by the fact each would need).

- **A classifier that reads the emitter's own storage stays.** The cell, field code, companion slot or descriptor the emitter wrote the value with *is* the rep the emitter reconciles. The accounting's group 1 (8) moves to `NOT_BLIND` with its reason recorded in the census. It is not a step-7 debt.
- **A missing EMITTER fact is a rep record kept where the emitter already computes it,** so a typed reader can ask for it. Recording it in the type would be the emitter choosing a type, which it may not. This covers groups 2, 3, 4, 6 and 8. For group 7, a named alias or intersection row is minted where the binding's type is first LOWERED. That is a first-reader mint, so it is allowed; a mint on a miss in a question reader is still excluded.
- **A missing CHECKER fact is checker work, not an emitter workaround.** Groups 5 and 9: the instance key of a module copy of a generic, and a call site re-recorded at its callee's published join.
- **Step 7's classifier half is done when every probed classifier either reads a typed fact or is `NOT_BLIND` with a recorded reason.** The probe count reaching zero is the measure. A classifier that is right and blind by design is not counted against it.

## Step 7: what VKind producers stand by design (2026-11-10)

Orchestrator ruling over `docs/internals/refactor-notes/2026-11-10-step7-vkind-census.md` §1.1, under "How step 7's classifier half finishes".

- **`ifExprRefKindAt`'s object-literal arm stands.** An `ObjLit` is built at its context's row, so its kind is where the emitter stores it: a storage fact.
- **`letCellKindGo`'s `holderRecordSigs` arm stands.** The holder record is the emitter's own bundle layout, so its `"struct"` is a layout fact, not a type the emitter chose.
- **`repKindOfSigTok` stands while `$fnsig` keys are strings.** It is the decoder of a stored encoding whose encoder is `repSigTokOfKind`; it goes when the key stops being a string.

## A named function in a record field is a set id, as in a list (2026-11-10) — D15640

Orchestrator ruling, option 1 of `docs/internals/refactor-notes/2026-11-10-d15640-record-of-named-function-options.md`. Steps 3 and 4 make a named function value a singleton set type, and a record field is one more holder of it, like a list element. So `{ f: dbl }` holds `{dbl}`'s id from the check onward, and the late tag decision decides it as it decides `[dbl]`. The record-adoption pin (`recAdPinLet`) may not fix the field at a closure type. Not yet built: the position count is in `2026-11-10-d15640-record-field-matrix.md`.

## Width subtyping of an existing record: specialize per concrete record (owner ruling A, B later, 2026-11-12) — D4054

**The rule.** An existing record of a wider shape delivered where a narrower record is declared is
taken at its own layout, and no copy is made. A declared record parameter is made generic and
instantiated per concrete record, whether it is bare, nullable, or a list's element (D4021–D4023).
A declared binding or return whose only sources are that record takes the record's own type
(D4054). A fresh container (`{ f: a }`, `[a]`) is built at the concrete element.

**The contract.** One storage has one layout. A slot or container whose storage is fixed at the
narrow type, and which would hold records of two concrete layouts, is refused. That covers a slot
fed two shapes or a join, an existing `Pos[]` pushed a wider record, a map value, a field of an
existing `{ f: Pos }`, a global, and a closure capture of such a slot. A `readonly` view keeps its
refusal until the view rep lands (D4050), since taking the record's own type would drop the
promise of no writes.

**Why.** Specializing keeps every write through the narrow handle on the one record, which a copy
would split (DECISIONS "Record covariance", B). A view rep (option B) is the later route for the
refused shapes.

**Option B's surface (owner rulings, 2026-11-12; open-rulings `width-view-*`).** A storage that
receives two layouts becomes a view implicitly, with no spelling. `is` may narrow a view back to its
concrete record. `==` on two views holds when the same concrete type is underneath and every field
of it is equal, as Go compares interface values; comparing only the narrow type's fields is a
backlog operator.

## A sub-word field of a `flat` record has storage semantics (owner ruling (a), 2026-11-12) — D15978

**The rule.** A `flat` field declared `u8`, `i8`, `u16` or `i16` behaves as an array element of
that width does. A computed value stored into it keeps its low bits at the field's width. A literal
the compiler can see is out of that width's range is refused, and the check uses the field's own
width (an `i16` field accepts `-3`; a `u8` field refuses it). A read gives the narrowed value,
widened back to `i32`.

**Why.** A sub-word width has one meaning wherever it appears: `bytes[0] = 300` and a `u8` field
given 300 both read back 44. The rejected options were a layout-only width (the field holds any
`i32`, so the declared width is not what a read sees) and refusing `flat` values with sub-word
fields (a refusal the design does not owe).

## A dead arm narrows its operand to `never`, a true bottom, and is warned (2026-11-14) — D16006

**Ruled by the owner 2026-11-14.** When an `is` (or `==`) test covers its operand's whole type, the
arm that cannot run narrows the operand to `never`. `never` is a true bottom type: every use of it
type-checks (`p + "!"` with `p: never` is `never`), because the code cannot execute. The arm itself
gets a **warning**, "this `else` can never run (`p` is always `i32`)", so dead code is reported once,
on the branch. Only the tested operand becomes `never`; every other expression in the arm is
checked as usual.

```vl
function a(p: i32, q: i32) {
  if p is i32 { print(p) } else {
    print(p + "!")   // accepted: `p` is `never`
    print(q + "!")   // still refused: `q` is i32
  }
  // warning on the `else`: it can never run
}
```

**Why.** It makes `if`, `match` (whose dead `_` arm was already unchecked) and every parameter kind
agree; the instance elaboration and D16006(b) already treated a dead arm this way. Checking a dead
arm at the pre-test type made acceptance depend on which type it fell back to. Widening the operand
later revives the arm, and it is then checked against its real type. The alternative, making any
use of a `never` operand an error, was not taken: it refuses dead final `else`s after `is` chains,
`match`'s defensive `_`, and `else { panic("unexpected " + p) }`, all of which compile today.

## A collection whose element nothing writes fits every `is T[]`; a write through a narrowing pins it (2026-11-14) — D16047

**Ruled by the owner 2026-11-14 (a1), refined the same day.** An empty `[]`, `Map()` or `Set()`
whose element type no write anywhere fixes can never hold an element, so it satisfies `is T[]`
(and `is {[K]: V}`, `is Set<T>`) for every `T`; at run time that test is only "is it a list" (map,
set). A write through a narrowed name is a write like any other: it fixes the element type program-
wide, by the rules direct writes already follow. A second write at a different type is refused as
`xs.push(1); xs.push("a")` is, and calls to one non-generic function share its result's element.
Once a write fixes the type, an `is` that can no longer match is a warning (see the next section).

```vl
const r = if c() { [] } else { 1 }   // nothing writes r's element
print(r is i32[])                    // true
print(r is string[])                 // true

const s = if c() { [] } else { 1 }   // a separate value
if s is i32[] { s.push(1) }          // pins s's element: s is i32[] | i32
print(s[0])                          // 1
```

**Why.** The vacuous answer is only reachable while no element exists, so it cannot be observed
wrong, and pinning by writes is how element types are inferred everywhere else. Refusing writes
through such a narrowing was not taken: it rejects a program the design can run. Settling the hole
to the first tested `T` was not taken: two tests would disagree about one empty list. Joining two
writes into `(i32 | string)[]` is not part of this ruling; it would change direct writes too.

**Refined by the owner 2026-11-15.** The vacuous answer is for a genuinely open collection only:
no annotation and no write fixes its element type, as in the examples above.

* **An annotation fixes an empty collection's element type, as a write does.** An empty `i32[]`
  delivered into `i32[] | f64[]` is tested by its arm: `is f64[]` is false and `is i32[]` true.
  The same holds for a map (`{[i32]: boolean}` is not `{[i32]: i32}`) and a set.
* **An empty literal delivered straight into a union takes the first arm it fits**, as D16276
  does for `Map()`: `const p: i32[] | f64[] = []` holds an `i32[]`.

```vl
const m: i32[] = []
const n: i32[] | f64[] = m
print(n is f64[])   // false
print(n is i32[])   // true
```

The type-test predicate answers a list partly only where its element may fit, and the list test
over a union drops an arm whose element type is fixed apart from the test's, so this replaces the
"fits when empty" answer of D4915 and the store-back of D4949 for such arms.

## An `is` that can never match is a warning, and its branch reads the operand as `never` (2026-11-14) — D16047

**Ruled by the owner 2026-11-14.** An `is` test whose type can never match its operand is a
**warning**, not an error, the twin of D16006's dead `else`. The branch that cannot run narrows the
tested operand to `never` (uses type-check, as in D16006), and the warning names why, including the
write that fixed an inferred element type.

```vl
const b: i32 = 1
if b is string { print(b + "!") }   // warning: this branch can never run (`b` is always `i32`)

const s = if c() { [] } else { 1 }
if s is i32[] { s.push(1) }
if s is string[] { s.push("x") }    // warning: can never run (`s` holds `i32[]`, fixed by the push above)
```

**Why.** Both directions of a dead branch are now treated alike. With element types inferred from
writes anywhere, an error at the `is` would surface far from its cause. Kotlin, Java and Go make it
an error; Swift, C# (`is`) and Scala warn; the owner took the warning.

## Polymorphic recursion is refused for now; a uniform representation is backlogged (2026-11-14) — D2721, D12131

**Ruled by the owner 2026-11-14: (a) now, (b) later.** A generic function that calls itself at a type
built from its own parameter (D2721) and a generic alias that names itself at a larger argument
(D12131) stay check errors: VL compiles one specialised instance per type, and these need infinitely
many.

```vl
function f<T>(u: T | null, n: i32) { if n > 0 { f<T[]>(null, n - 1) } }  // refused
type L<T> = { v: T, next: L<L<T>> | null }                                // refused
```

**Later.** Supporting them through a uniform (boxed) representation for exactly the generics the
growth test flags is backlogged in ROADMAP.md, not rejected. Capping the nesting depth was not
taken: whether a program ran would depend on its input, not its types.

## The seed sidecar lives only in the user's private cache (2026-11-14) — engineering review 2026-11, Small 1

**Ruled by the owner 2026-11-14: option C.** The on-disk seed's compiled `.cwasm` is read and
written only in the seed cache, `$VL_SEED_CACHE_DIR` (default `seed/` under the user cache root),
named `seed-<content key>-<engine tag>.cwasm`, and never beside the seed. It is handed to
`Module::deserialize_file` only when that directory passes `private_cache_dir` (owned by this user,
not writable by group or others). A directory that fails it runs the seed uncached, with one stderr
line naming why, so the cost is visible. A `.cwasm` committed to a checkout the user cloned is
never read, because nothing looks in the checkout.

The seed cache is separate from `$VL_CACHE_DIR` so a test or tool that isolates its module cache
does not recompile the seed on every run. Entries are keyed by content, so every copy of a seed
shares them, and the eight most recently used seeds are kept. CI points `$VL_SEED_CACHE_DIR` at
`$RUNNER_TEMP/vl-seed-cache` and caches that directory. `vl seed --cache-dir` and
`--cache-files` name the directory and a seed's entries for scripts.

The module cache's full envelope (SHA-256 of the artifact checked before every load) was built and
measured first. The seed's sidecar is 46 MB, and hashing it costs 36 ms on a SHA-NI box. A warm
`vl run hello.vl` went from 21.7 to 120.4 ms (median of 15, interleaved) and peak RSS from 58 to
98 MB, because the file is read and copied rather than mapped. Compile time ranks first, so the
envelope was not taken.

Neither the directory check nor a digest could defend a sidecar committed to a checkout the user
cloned: the user owns those files, and a digest is not a MAC. Option B, a per-user HMAC key and a
`.seal` beside each sidecar, was the alternative; C closes the hole with no key and no new file,
at the price of a first-run JIT in a fresh cache (measured ~12 s for one engine configuration).

## A record-typed parameter is row-polymorphic, specialised per concrete row (2026-11-14) — engineering review 2026-11, L3

**Ruled by the owner 2026-11-14: option A.** A wider record passed to a narrower record-typed
parameter runs whatever its field names, because the parameter is specialised per concrete row
rather than relying on the WasmGC prefix-subtype chain, which only works when the extra fields sort
last.

```vl
type Cat = { name: string, age: i32 }
function name(a: { name: string }): string { return a.name }
print(name(c))   // runs; before, it ran only if the extra field sorted after `name`
```

The mechanism is a row variable: `function f(p: P)` is checked as `f<R extends P>(p: R)`, once in
the signature, and the elaboration binds `R` per call, so every call spelling (direct, method,
forwarded, returned, in a lambda) gets it with no per-position wiring. Diagnostics, hover and
printed signatures show `P`, never `R`. A function takes at most 16 distinct rows (the corpus
maximum is 4); a 17th is refused with a sentence naming that contract. A storage slot (a list
element, a field) holding records of several shapes uses prefix subtyping when every shape is a
prefix, and otherwise an accessor view, which keeps identity so a write through the slot is seen
through the original. The view half rides on the slot-store engine.

Taken over a uniform field-map representation (every read slowed, as JS engines do without a JIT)
and over row polymorphism without subsumption (Roc, Elm: `[cat, dog]` as `{ name }[]` would be a
type error, narrowing what the spec promises). Swift's witness tables and Go's itabs are the
precedent for specialising where possible and carrying a table where not.

## Spot fixes stop on rows an architecture item closes (2026-11-14) — engineering review 2026-11, Order

**Ruled by the owner 2026-11-14: option B.** A clause-2 row (a program the design permits that VL
refuses) whose ablated mechanism `docs/internals/refactor-notes/2026-11-14-clause2-architecture-map.md`
assigns to the slot store, L3, L2, L1 or the Rep and hash-consed-type items is not fixed on its
own; it becomes an acceptance row for that item. Spot fixes are for the map's local-fix bucket and
for any clause-1 defect (a program `vl check` accepts that then builds or runs wrong), which always
comes first. The measured split was 111 of 152 clause-2 rows closed by an architecture item and 33
local; a spot fix in the first group is code the item later deletes. The prerequisites (hash-consed
types, then `Rep` as an algebraic type) come before the typed IR, as the review orders them.

## An exported binding takes its type from its own module (2026-11-14) — engineering review 2026-11, exports

**Ruled by the owner 2026-11-14: option B, final.** Every exported binding without an annotation
takes its type from its own module's uses. An importer's use is an ordinary use of that type: it
may widen at the use, as any value does, but it never changes the binding's layout. This reverses
"Record adoption crosses module boundaries" (2026-10-07).

```vl
// a.vl
export let pt = { x: 1, y: 2 }        // { x: i32, y: i32 }, from a.vl alone
// b.vl
take(pt)                               // take(w: { x: i64, y: i64 }) widens at the call
```

A module's types then depend only on its own text, so an incremental build keys a module on its
own source and its imports' interfaces, not on what its importers ask of it.

## Unions stay structural; same-shape members are warned (2026-11-14) — engineering review 2026-11, L4

**Ruled by the owner 2026-11-14: nominal variants dropped.** A union member is a type, not a
name. A shared literal field (`kind: "a"`) is recognised as the discriminant, as today. Two
warnings take the place of nominal variants: where a union is formed (a declaration or an inline
union) with two members of the same type, and on an `is` or `match` arm that names a member the
test cannot tell apart from another.

```vl
type NotFound = { msg: string }
type Denied = { msg: string }
type E = NotFound | Denied     // warning: one member; add a discriminant field
if e is NotFound { … }         // warning: `is NotFound` also matches `Denied`
```

Kind tags already distinguish the members a program needs to distinguish; a nominal layer would
add a second identity to every record for the case a warning names.

## A type parameter carries the requirements its body places on it (2026-11-14) — engineering review 2026-11, L2

**Ruled by the owner 2026-11-14.** A generic function's type parameter is constrained by what its
body does with it, not forced to one concrete type. A call is checked against those requirements.

```vl
function add<U>(a: U, b: f64) { a + b }    // U: anything addable to f64
function getValue<U>(v: U) { v.value }     // U: has a member `value`
function mix<U>(u: U, v: U) { … }          // u and v: one U at each call
```

The requirements are joins, operators and fields. This retires "The limit" of the 2026-11-02
widening ruling (D15041): a call inside a generic body is typed by its parameter's requirement,
so an instance no longer hands back a type the template never saw.

## An unannotated `let` takes its type from all its uses (2026-11-14) — D16293

**Ruled by the owner 2026-11-14: option B.** `let t = 0` is not `i32` because of its literal; its
type comes from every use, as the 2026-11-02 use-typing rule already says for other bindings.

```vl
let t = 0
t = t + big        // big: i64, so t is i64
```

## A function's block body returns a value only through `return` (2026-11-14) — return rule

**Ruled by the owner 2026-11-14: the hybrid.**
- **Expression bodies** keep an implicit value: `(x) => x + 1`.
- **A function's block body** `{ … }` returns a value only through `return`; without one it
  returns nothing.
- **`if` and `match` in value position** keep their arms' last expression as the value
  (`const x = if c { 1 } else { 2 }`): the position states the intent, and braces are already
  mandatory on every arm (2026-08-31, 2026-09-01).

Why: VL infers result types, so an accidental tail value does not fail, it silently changes the
inferred type. Rust catches the same mistake only because it requires return annotations. Kotlin,
Swift, and TS/JS arrows split the same way. The migration is a script. Falling off the end of a
body whose declared type admits `null` returns `null`.

Three details are still open with the owner: whether braces after a signature are always a block,
a warning for a discarded pure tail, and whether callbacks get an exception.

## The pipeline's phases get a design first; the oracle is an external tool (2026-11-14) — engineering review 2026-11, L5 and L6

**Ruled by the owner 2026-11-14.**
- **L5** (phase products and a session value): a design note comes before any code.
- **L6** (an independent oracle): an external tool, adding 0 bytes to the binary. Its CI step runs
  only under the `sweep` label and stays within 30 s.

## The hybrid return rule's details (2026-11-15) — return rule A1, A2, A3

**Ruled by the owner 2026-11-15**, completing the 2026-11-14 hybrid ruling above.
- **A1, braces.** After a `function` signature, `{` always begins a block: `function f() { x: 3 }`
  is refused, and `return { x: 3 }` is the spelling. After `=>`, `{` begins an object literal when
  what follows is a valid field list (`name`, `name: expr`, `...spread`, comma-separated), and a
  block otherwise. An empty `{}` after `=>` is an empty block. The choice is syntactic only.
  ```vl
  () => { x: 3 }      // object
  (x) => { x }        // object { x: x }
  () => {}            // empty block (a no-op callback)
  () => ({})          // empty object
  ```
- **A2.** A pure expression (no call, assignment or other effect) left as the last statement of a
  function's block body, with its value discarded, is a warning with a `--fix` that inserts
  `return`. A call at the tail is never warned.
- **A3.** No callback exception: a lambda's block body returns a value only through `return`.
  Where the expected function type wants a value, the valueless block is a type error at the tail,
  with the same `--fix`.

## A radix literal is a bit pattern in an integer context and its value in a float context (2026-11-15) — spec 4.1, 4.2, D16390

**Ruled by the owner 2026-11-15.** The 2026-09-04 bit-pattern rule stands for every integer
destination. In a float context (an `f32`/`f64` destination, peer or `as`), a radix literal is the
value its digits spell. As a decimal integer literal does (D1890), it is legal at a float
destination only when the float holds it exactly; an explicit `as` rounds to the nearest float.
A radix constant tree at an `f64` destination or peer computes at 64 bits, which reverses
D14990's f64 clause.

```vl
0x80000000 as f32                // 2147483648.0
0xFFFFFFFF as f32                // 4294967296.0 (nearest f32)
const b: f32 = 0xFFFFFFFF        // refused: constant 4294967295 is not exact at f32
let x: f64 = 0xFFFFFFFF + 1000   // 4294968295
```

Why: hex in a float context has no pattern meaning; C, Go, JS and Rust's `u32` read the value, and
games use hex for integer bits (colours, hashes, masks), never for float arithmetic.

## A numeric literal joined with a typed value adopts its type when it fits (2026-11-15) — spec 4.3, T3.6

**Ruled by the owner 2026-11-15.** One rule for `if`/`match` arms, `??` and list elements: a
numeric literal beside a typed numeric value takes that value's type when it fits (an integer
exactly; a float literal at `f32` as `let x: f32 = 0.1` does), and otherwise keeps its default and
the join widens. `if c { 5 } else { f }` with `f: f32` is `f32`, `[5, f]` is `f32[]`, and
`if c { 9000000000 } else { f }` is `i64 | f32`.

The join decides a literal's context before its destination does (coordinator's reading of 4.3,
2026-11-15): a radix tail beside a typed `i32` arm is the `i32` pattern, and only then is the join
widened, so `(if c { 0xFFFFFFFF } else { v }) * k` with `v: i32`, `k: i64` is -1, as it is with
the join bound first. A join of literals alone, or with a 64-bit arm, still reads a radix tail at
its destination's width (D2617), and a pattern wider than 32 bits still widens the join.

## An empty container's element type is fixed by its annotation (2026-11-15) — spec 4.4, refines D16047

**Ruled by the owner 2026-11-15.** `is` on an empty list, map or set decides by the type it was
built at, and an annotation fixes that type as a write does: `const m: i32[] = []` makes
`(m as i32[] | f64[]) is f64[]` false. An empty literal delivered straight into a union takes the
first matching arm, as D16276 does for `Map()`. D16047's vacuous answer remains only for an empty
container nothing types: no annotation, no write. A map's `.length` is its entry count (4.6).

## A shift count past 31 makes an untyped literal operand i64 (2026-11-15) — Q8, D16378

**Ruled by the owner 2026-11-15.** A constant shift count from 32 to 63 makes an untyped literal
operand `i64` (`1 << 40` is 1099511627776); a count of 64 or more is refused with E6.2's sentence.
An operand whose type is already fixed (a declared `x: i32`, an `i32` destination) keeps E6.2's
refusal for a count past its width.

## Float constants fold in IEEE at their use type (2026-11-15) — Q9

**Ruled by the owner 2026-11-15**, reversing the float half of "Exact constant arithmetic"
(2026-09-30); integer constants stay exact. A float constant expression computes in IEEE at the
type it is used at, identical to the same expression at run time: `0.1 + 0.2` is
`0.30000000000000004`, `1.0 / 0.0` is Infinity. A float `/` or `%` whose divisor is literally zero
is a warning. Why: refactoring a constant into a variable must not change a result; C, Rust, Java,
Swift and JS fold floats this way.

## Generic newtypes are branded per instance and erased (2026-11-15) — A14, D2031

**Ruled by the owner 2026-11-15: option (a).** `type Handle<T> = new i32` gives each application
its own compile-time brand, so `Handle<Texture>` and `Handle<Mesh>` are distinct and neither
accepts a bare `i32`; `type Box<T> = new { … }` is branded per instance, so getters key on it and a
structural value is refused. Brands are erased at run time; an `is` that would need to tell a
newtype from its base at run time stays refused.

## `==` between records needs one field set; a union compares its arm first (2026-11-15) — D16395

**Ruled by the owner 2026-11-15.** `==` between two record types with different field sets is a
check error. Comparing a union with one of its members tests the arm first, and a different arm is
`false`, even when its fields are a superset. D1180's refusal of `==` between two general unions
stands.

## Nightly fuzzing runs on Actions (2026-11-15) — #8112

**Ruled by the owner 2026-11-15.** The fuzz sweep with the oracle runs nightly on GitHub Actions
(public repository, no minute cost) and fails only on a finding not already filed or known.

## A destination binds a type parameter no argument binds (2026-11-15) — D16410, re-grades D9073

**Ruled by the owner 2026-11-15.** The expected type of a call binds a type parameter of the callee
that no argument binds. For `const k: (x: f64) => f64 = sel(gid)`, with `sel<A>(f: (x: A) => A)`,
`A` is `f64` from the destination, so `gid` is delivered as its `f64` instance and `k(1.5)` prints
`1.5`. D9073's annotated-destination face is to be re-graded under this rule.

## A literal `let` joins to a float store (2026-11-15) — D16293 (a), 4.3 at stores

**Ruled by the owner 2026-11-15: option (a).** Spec 4.3's adoption rule applies to stores as it
does to joins. A `let` initialised by an integer literal and stored a float takes the float type:
`let t = 0` followed by `t = t + xs[i]` with `xs: f64[]` makes `t` an `f64`, and the generic `sum`
of D16293 prints `4` at `f64[]` and `3` at `i32[]`. This reverses the "Within kind" clause of "A
literal binding takes its type from its uses" (B′ + C, 2026-09-29) for stores: an integer literal
binding may now become a float.

## A generic `as?`/`as!` pin that can never fit answers as the direct cast does (2026-11-15) — D16323, follows D2791

**Ruled by the owner 2026-11-15.** D16323 follows D2791: a cast inside a generic instance behaves
as the same cast written at the instance's types. A pin whose operand holds no member the target
could take is a miss, not a refusal: `as?` is `null`, `as!` traps, and a bare `as` propagates.
D16323 closed this way (`size<string>("ab")` prints `0`).

## Exports are frozen at the module boundary (2026-11-15) — engineering review 2026-11, L2

**Ruled by the owner 2026-11-15: yes.** From the review's L2: "freeze exports at the module
boundary: an export's types and layouts are inferred from its own module alone, which reverses the
ruling behind the `half()` result in §3.1. No annotation is required of the user; `vl` can print
the inferred signature."

- An exported function's interface is the signature inferred from its own module. An importer's call
  is checked against that signature and reported at the call site. It never re-checks or re-types the
  exporter's body.
- This reverses "Exported signatures are not frozen at the module boundary" (Q4 (A), 2026-10-17),
  where an exported generic's body was its interface. Q4's other half stands: nothing requires an
  annotation on an export.
- It extends "An exported binding takes its type from its own module" (2026-11-14), which ruled the
  same for exported bindings and reversed "Record adoption crosses module boundaries" (Q1 (B)), the
  ruling behind `half()`. So `half()` prints `0` whether or not a program also passes `origin`
  to a `{ x: f64, y: f64 }` parameter.

```vl
// lib.vl
export let origin = { x: 1, y: 2 }
export function half() { return origin.x / 2 }   // () => i32, from lib.vl alone
```

Why: a module then has a meaning on its own, the precondition for separate compilation, a
query-based LSP and a specifiable inference algorithm (engineering-review-2026-11.md §6, L2).

## Width subtyping reaches nested fields: an existing record is taken at its own type at any depth (owner ruling (b), 2026-11-16) — D3431, extends D4054

**The rule.** An existing record whose nested record carries fields the destination's nested record
does not name is delivered as D4054 delivers a wider record at the top level: the destination takes
the record's own type, nested fields included, and no copy is made. The annotation is checked as a
bound the record must fit; the binding's type is the record's.

```vl
const sv = { pet: { legs: 4, purr: true } }
const u: { pet: { legs: i32 } } = sv   // runs: `u` is `sv`, typed { pet: { legs, purr } }
print(sv.pet.purr)                     // true
u.pet = { legs: 3 }                    // refused: `u.pet` stores { legs, purr }
```

**The contract.** D4054's: one storage has one layout. A slot fed two layouts, a join, a re-pointed
`let`, an existing narrow container, a map value, a global or a closure capture of such a slot is
refused; a declared parameter is instantiated per concrete record. D2996 still governs a field whose
STORAGE differs (`i32` into `i32 | null`); this ruling covers only fields a nested record adds.

**Why.** It is D4054's specialise-don't-copy rule one level down, sound for the same reason: every
name for the record has the record's own type, so no narrow handle can write what the storage
cannot hold. The cost is predictability: a write through the annotated name must fit the real
layout, and its refusal says so ("`u` is `sv` itself, whose `pet` also stores `purr`").

**Order.** Build the depth specialisation and wire every position (graded by a position-matrix
template, annotated and un-annotated faces) before the refusal is lifted (CLAUDE.md, capability gap).

## An annotation fixes an empty list's element type wherever the value goes (owner ruling (a), 2026-11-16) — D16342, D16447, follows D16047

**The rule.** An empty list whose element type an annotation or a write fixed keeps that element
type through a parameter, a type parameter and a container read, so `is` answers by the element
type, not by emptiness. A list nothing fixed still fits every `is T[]` (D4910), wherever it goes.

```vl
const e: i32[] = []
function take(v) { return v is f64[] }
print(take(e))        // false: e's element is fixed at i32
print(take([]))       // true: nothing fixed this list's element
const m: {[string]: i32[]} = Map()
m["k"] = e
const r = m["k"]
if r != null { print(r is f64[]) }   // false
```

**Why.** Moving `x is f64[]` into a helper must not change a program's output; the element type is
a fact of the value, as every other fixed type is. A function reached by both a fixed and an open
empty list answers per call.

**Interim.** Until inferred interfaces record the per-call binding fact (L2 S3), a function reached
by both a fixed and an open empty list at one un-annotated parameter is refused loudly, naming the
two calls; the refusal lifts with L2.

## A radix literal tree under `as%` is its exact value (2026-11-16, chosen under the owner's delegation) — D16494, follows "Exact constant arithmetic" (D3053)

**The rule.** A tree of radix literals folds exactly, as every literal tree does under ruling A, and
`as% T` then applies to that exact value. At `i64` a value that fits is unchanged, so
`(0xFFFFFFFF * 2) as% i64` is `8589934590` and `(0xFFFFFFFF + 1) as% i64` is `4294967296`, the
same as `as i64`. A value that does not fit the target wraps, as `as%` always does. The narrower
targets wrap that exact value: `(0xFFFFFFFF / 2) as% i32` is `2147483647`, not `0`, and
`(0xFFFFFFFF / 256) as% u8` is `255`.

**Why.** The owner asked for the choice that is consistent and meets what a human or an LLM
reading the code expects. A literal tree means what the `const` holding it means (ruling A, and
D3053's negation chains); computing a hex tree at 32 bits first would make the answer depend on
the operator, which is what the defect showed.

## A hand-back is a bound kind in its owner's interface; a set binding is a call-keyed solver table (2026-11-16) — L2 S2/S3, storage decider

**The rule.** A function's hand-back (a value it returns that the caller must store at the caller's
rep) is recorded as a `BND_HANDBACK` bound in the owner's `Iface`, beside its other bounds. A set
binding (which function set a type parameter binds at one call) is a flat solver-output table keyed
by call, parameter and set, beside the instance requests, and never part of an `Iface`.

**Why.** A hand-back is a fact about the function that every caller reads, so it belongs with the
function's other exported facts and is frozen with them at the module boundary. A set binding is a
fact about one call: putting it in the callee's `Iface` would make the interface depend on its
callers, which the export freeze forbids. Design doc §4.3 records the table's shape.

## An explicit type argument fixes an empty list literal's element, as an annotation does (2026-11-16, chosen under the owner's delegation) — D16689, follows D16342

**The rule.** A call's explicit type argument fixes the element of an empty list literal handed at a
parameter that spells it: `g<i32>([])` hands an `i32[]` whose element is fixed, so `is f64[]` there
is false, as it is for `const e: i32[] = []`. A literal whose element only another argument's binding
settles (`pair([], 1)` over `pair<V>(a: V[], b: V)`) is not fixed by this rule and still fits every
`is T[]`.

```vl
function g<V>(v: V[]) { return v is f64[] }
print(g<i32>([]))   // false: the type argument fixes the element at i32
print(g<f64>([]))   // true
```

**Why.** A type argument is an annotation of `V`; the parameter's type at the call is then `i32[]`,
and answering by emptiness after the author wrote the type would surprise a human or an LLM reading
the call. It follows "An annotation fixes an empty list's element type wherever the value goes".

## The slot store is context-insensitive; a set is tagged rather than re-keyed (2026-11-16, chosen under the owner's delegation) — SLOT part D, STORE class 2, D16747

**The rule.** The slot store's classes are one answer per program point, not per call site: a
non-generic function's returned container is unioned across its callers, and a binding gets a
superset of what it can hold. Where that union changes only the layout and not the output (D16801's
returned record), it lands as a named mover with a refutation pin. A function set that is partial
and whose members split at a call it reaches is *tagged* by the storage decider (STORE class 2), so
the existing tagged dispatch serves it; no instance is re-keyed after the tag decision settles.

**Why.** Per-call precision already exists where it matters, through generics and their instances; a
second precision mechanism in the class engine, or a re-keying step after settle, would be a second
place that decides storage, which the one-decider work removes. A union is the sound direction: it
can cost size, never a wrong value, and the pin catches the day it costs a refusal.

## The at-call solve lands before the late storage pass is deleted, one class at a time (2026-11-16, chosen under the owner's delegation) — L2 S3.4d, STORE, D16747

**The rule.** S3.4d's per-call arrow solve lands first with no storage consumer (byte-identical).
Then each class of late storage decisions moves in its own PR: `fnTagDecide` reads the solve and that
class's `fnTagRedecide` branch is deleted in the same change; `fnTagRedecide` itself goes last. A
partial function set whose members split at a call (D16747) is tagged by that solve, not by a second
dispatch keyed on the closure; until then `#8640`'s refusal stands.

**Why.** The earlier plan line ("S3.4d must not land before `fnTagRedecide` is deleted") was circular:
most remaining late decisions need the solve's per-call results to move. Staging keeps the invariant
it protected (storage has one decider at every commit) without the cycle, and one dispatch mechanism
serves every set.

## The slot store's flip lands at its measured price; the old walk goes in two follow-ups (2026-11-16, chosen under the owner's delegation) — SLOT part D/E

**The rule.** Mono reads the place classes, which are built at the end of elaboration only when the
program takes a function as a value (a lambda, or a named function read other than as a callee);
otherwise they are built lazily. The flip lands at its measured net price (L2 about +2.0%, plumb-shape
about +0.5%) with one ledger line, under the bar set for it (within +1% lands as is, up to about +3%
with a ledger line and coordinator approval). The three mono readers still on the delivery walk move
next (D2, graded by identity); the 32-function walk is deleted last (E), only once a call-graph pass
shows nothing reaches it, and E's fuel return revises the flip's ledger line rather than adding one.

**Why.** Holding the flip for further cuts would keep two deciders for the same fact alive for no
correctness gain; each cut is graded on fuel on its own. The eager build is needed only where a
function value can be delivered, so programs without one pay nothing.

## A refusal is parked with its findings, not lifted, when lifting it ships invalid wasm (2026-11-16, chosen under the owner's delegation) — D16786

**The rule.** D16786 (annotated callback parameters handed back through `map`) stays open as clause 2.
Lifting its refusal produced invalid wasm for a lambda written at the call (the closure signature is
recorded but the function's own result row is not derived from it), and a named or held function
needs a per-caller instance clone at the build (D3992's declaration rewrite), not a write onto the
annotation node, which would leak to every caller.

**Why.** A loud refusal of a legal program is clause-2 debt; an invalid module is clause 1. Trading the
first for the second is never a fix.

## `?.` over a value that can only be `null` reads `null` (2026-11-16, chosen under the owner's delegation) — D16338, D16828

**The rule.** `x?.f` and `x?.f(…)` evaluate to `null` whenever `x` is null, including when `x`'s type
is only `null`: a `const` or `let` bound to `null`, a bare `null?.f`, or a hole or generic parameter
handed `null`. `??` then takes its fallback. The checker does not refuse it; in the non-generic
spelling it emits an info-level hint that the expression is always null. The emitter lowers a
null-only `?.` to `null`.

**Why.** `?.` exists to absorb null, and a rule with no type-dependent exception is the one people and
LLMs predict. Generic code written for `R | null` must compose when handed `null`; refusing at the
`null` instance would make a check-clean generic body fail at one of its instances.

## A storage class moves with its late branch deleted or narrowed to named exclusions (2026-11-16, chosen under the owner's delegation) — L2 S3.4d, STORE

**The rule.** Amends the S3.4d staging rule above. Each class PR either deletes its `fnTagRedecide`
branch or narrows the branch's admission to exactly the categories the check-time decision excludes,
with an `emitFail` if the late branch decides a set outside them. One decider per set holds at every
commit; the narrowed list is what the next step deletes.

**Why.** Class T's remaining sets (lambda members, generic or open-type bodies) need per-instance keys
the class step does not have; holding the step until then would hold the 69 sets it moves now (150 → 81) for no correctness gain.

## Rep keys move by layout with two named kept classes (2026-11-16, chosen under the owner's delegation) — REP stage 4b

**The rule.** The heap-identity instrument is fixed first so the shadow reports only true
different-layout merges (10: five function-field rows, five hole or generic-instance rows; alias twins
read 0). Every other struct row then keys by its rep id; a row holding a function field and a hole or
generic-instance row keep their spelling key as two named kept classes, each with a row, and an
unnamed different-layout merge fails under `$VL_REP_SHADOW`. The kept classes go when SLOT stage 3 and
a hole-instance rep (REP's next stage) land.

**Why.** Kept classes have closed the same shape twice (D16720–D16722); waiting for both dependencies
would hold 1,056 same-layout merges behind 10.

## The IR's coercion seats are modelled as conversion ops, not deferred (2026-11-16, chosen under the owner's delegation) — IR I8

**The rule.** I8 is no longer deferred. A delivery's conversion (box, numeric width, atom to string) is
an IR op whose lowering calls legacy's tail, with the decision half shared. It starts with a design
note, then lands in parts: `numSeat` first, then `boxSeat`, then the nullable disciplines that depend on
them. A step's census measurement that a seat caps it is the trigger.

**Why.** Two consecutive coverage steps were capped by I8's seats: `numSeat` held 686 corpus stores
and `boxSeat` held the boxed nullable discipline (690 functions); together they gate more than any
other remaining class.

## A same-output mover is accepted when the new answer is the more precise one (2026-11-16, chosen under the owner's delegation) — SLOT D2

**The rule.** A parity mover that is not byte-identical and not a smaller instance set may still land
when it is output-identical and the new answer is shown to be the correct one (the place classes see a
call the walk missed). It is named in the PR with its mechanism and pinned by a fixture, as D16801 is.

**Why.** Byte identity with the walk is a means, not the goal; matching a known-imprecise answer would
move the slot store backwards.

## An un-annotated function argument does not bind a type parameter (2026-11-16, chosen under the owner's delegation) — D16412, D16562

**The rule.** In `sel<A>(f: (x: A) => A)` called as `sel(hinc)` with an un-annotated `hinc`, nothing at the
call binds `A`, so D16562's default (`i32`) applies there, whether or not the call's result is called
later. `sel(hinc)(1)` runs; `sel(hinc)(2.5)` is a check refusal naming the fix (`write sel<f64>(…)`). The
checker records the defaulted binding at the call and mono reads that record.

**Why.** It is D16562 applied uniformly (`compose(gid, …)` already behaves this way), and letting a later
call of the result decide a generic's type would make the generic's typing depend on its caller's
later use. It accepts nothing new and refuses only programs emit already refused. Binding `A` through
the result remains possible later as a capability extension.

## A union arm keeps its own heap identity (2026-11-16, chosen under the owner's delegation) — REP stage 4b

**The rule.** A union arm's ref row is never fused with a same-shape plain record row: it is a third named
kept class, "discriminating arm row", beside function-field rows and hole or generic-instance rows.
Struct rows are keyed by `repHeapId` plus layout (today's twin key, made an O(1) cache), not by
`tyRepId`, which would fuse rows that store different function-set groups or instances.

**Why.** A union discriminates its arms by struct identity (`ref.test` on the arm's type); fusing an arm
with a plain record of the same shape would let a plain value test as that arm. That is soundness, not
layout.

## Temporary seams and staged deletions in the IR and storage work (2026-11-16, chosen under the owner's delegation) — IR I8, L2 S3.4d

**The rule.**
- The IR's I8 "value hole" (legacy's union box ladder writes the value the IR supplies at one marked
  node) is accepted as a temporary seam: one helper sets and clears it, an open hole at a function
  boundary fails, and it is deleted when legacy body lowering retires. Every ladder predicate it runs
  must be context-free; a predicate found reading context is fixed at its source, not special-cased.
- I8b (box delivery) lands with the boxed nullable rep (N1) as one step, since the op has nothing to
  deliver into without the rep; the atom discipline (N2) follows it.
- S3.4d's late branch, when narrowed rather than deleted, names a fifth exclusion: a set without
  complete check facts.
- A late-demands rise is accepted only when it is an existing mechanism showing up in a new fixture,
  named in the PR with the row that owns removing it.

**Why.** Each keeps one decider per fact at every commit while letting the migration land in measured
steps.

## A held type-parameter-like hole stays pin-generic through a write into a nullable place (2026-11-16, chosen under the owner's delegation) — D3299, D3436

**The rule.** An un-annotated parameter written into a `T | null` place stays pin-generic, as `<T>` does,
and each instance reads the place at its own pin: after `g("abc")`, `s = x; s.length` reads a
`string`. The checker does not infer `string | null` for `x` from the place it is written into. It
lands in two PRs (the `tvPlaceWrite` admission, identical alone; then the write-position flow skip,
graded on a new matrix) after a census; a census showing a `runs` loss from reads of the hole itself
takes the harder fallback instead.

**Why.** It is assignment narrowing as TypeScript does it, and what a reader expects; inferring the
parameter's type from a place it flows into inverts the direction of inference.

## A bound's refusal names the parameter and the body site, with `line:col` in the text (2026-11-16, chosen under the owner's delegation) — L2 S3.5

**The rule.** Each bound keeps its own sentence and hint; the parenthetical becomes the parameter and
the body site that demanded the bound, written as `line:col` in the message. A structured related
location (LSP, oracle) is filed as its own row. Per-kind phrasing (§4.2) is a possible later step,
not planned.

**Why.** The site is what a reader needs to act on the refusal, and text keeps every consumer working
until the structured location exists.

## A clause-1 defect may close to a check refusal first, and the row stays open (2026-11-16, chosen under the owner's delegation) — D16851, D16860

**The rule.** When the real fix for a trap or invalid module is large, a PR may first make the program
a check refusal (never an emit refusal), reusing an existing sentence. The row stays open as a loud
clause-2 row and closes only when the program runs. The refusal is graded on the matrix A/B: it may
not catch a cell that runs today.

**Why.** Invalid wasm from plain code is the worse failure; a refusal at check is honest and
reversible, and the open row keeps the capability owed.

## A maker's returned lambda is built per signature, never widened (2026-11-16, chosen under the owner's delegation) — D16845, D16851, D16865

**The rule.** A closure returned by a maker and delivered or called at two signatures is built once per
signature, with its environment captured once, as a directly bound hole lambda already is
(`f(3); f(3.0)` prints `1` then `1.5`). It is never built once at a widened join, and never as a
single instance picked from two deliveries. A relay call written into a map or list element with no
closed context takes the one closed signature its element is called at downstream, and stays
not-closed when there are two or none. While a reader and the walk disagree on such a delivery, the
reader matches the walk (parity) and the gap is a filed row.

**Why.** Widening changes results; a single picked instance traps at the other signature. Per-signature
instances are the one answer that matches the direct-binding semantics.

## A container slot called at several signatures holds one instance per signature (2026-11-19, application of D3975 and the maker ruling) — D15900, D16242, D14433

Not a new decision: it applies the owner ruling of 2026-10-15 (D3975) and the per-signature maker
ruling of 2026-11-16 to a function stored in a list element, record field or map value.

**The rule.** A slot of an un-annotated container whose functions are called at more than one
signature holds an instance record with one closure per signature, as a reassigned binding does.
Every write into the slot, through any alias, fills every signature the slot is called at, and each
call reads its own signature. The signatures are the union of the slot's calls, because the slot
store is context-insensitive (2026-11-16). The value is never widened to a join, and is never one
instance picked from two calls.

```vl
function id(x) { return x }
const xs = [{ f: id }]
print(xs[0].f(2))     // 2
print(xs[0].f(2.5))   // 2.5
```

**Why.** A binding is a slot, and D3975 already gives a written binding called at several types one
closure per type. Widening changes results, and a single instance traps at the other signature. A
refusal would be a capability refusal of a program the design permits. D3975's note that a
destination with no fixed function type "keeps the emit refusal" described the compiler as it then
was. That note is not part of the rule.

**Cost.** Only a slot called at two or more signatures changes rep. Each write into it builds one
closure per signature.

## Un-annotated code stays more permissive than `<T>` on a write into a literal-union place (2026-11-16, chosen under the owner's delegation) — D3299, D3436

**The rule.** An un-annotated parameter written into a nullable place stays pin-generic (the D3299/D3436
ruling), except when the place holds a literal union (`"a" | "b" | null`): there the parameter keeps the
flow answer the place gives it. So `g("a")` writing `x` into an `Ab | null` place runs un-annotated, while
the same program with `<T>` is refused.

**Why.** Removing the exception turns nine running cells into refusals; tightening un-annotated code to
`<T>`'s strictness would be a clause-2 step backwards. The asymmetry is chosen and kept, not owed.

## An un-annotated map's literal value is built at the union arm it is delivered to (2026-11-16, chosen under the owner's delegation) — D16866

**The rule.** A record literal written into an un-annotated map and read back into a union-typed place is
built at that union's arm, as a `const` bound to the literal already is. Reads delivered at two
disagreeing arms are refused at check with the existing sentence, never a pick. An annotated map keeps
its declared field types (invariance) and stays refused. Reads at an arm and at the map's own record type
together are an open clause-1 row (filed with D16866's fix) until they get the same refusal.

**Why.** The checker already accepts the un-annotated spelling, so building it changes no verdict; refusing
it would newly reject a program `vl check` passes.

## A numeric literal pattern is a type test first (2026-11-16, chosen under the owner's delegation) — D3689, D3703, D2221

**The rule.** `x is 2` (an integer literal pattern) is an arm test when `x`'s type has any integer arm
(an integer width or an integer literal member): it holds only for an integer-arm value equal to 2. Only
when the subject has no integer arm (`f64`, `f32`, `f64 | string`, `f64 | null`, …) does it compare by
value, the literal converted to the subject's float type: `const x: f64 = 2.0; x is 2` is true,
`-0.0 is 0` is true, and an inexact literal compares after conversion as `==` does. The float-literal
pattern is symmetric. So `1 | 2 | f64` or `i32 | f64` holding `2.0` gives `is 2` false (D2221 stands),
and after a true `x is 2` on a float subject, `x` stays `f64`.

**Why.** Narrowing must stay sound: a pattern that matched a float value and narrowed it to an integer
arm builds an invalid module. "The pattern selects the arm of its own kind when one exists" is the one
statement consistent with distinct int and float arms; an earlier broader wording (compare by value
everywhere) is superseded.

## A hole set element and a hole map key close to `string` (2026-11-16, chosen under the owner's delegation) — D15040, D16207, D1887

**The rule.** An empty `Set()` or `Map()` whose element or key type nothing binds closes its key to
`string`; values and list elements keep the `i32` default (D16412/D16562). The default is unobservable as
a value: a bound result is pinned by its later reads and writes, and an unbound one is empty. It decides
only which inline read spelling compiles; a filed row (with the D15040 fix) owns letting the read's argument type the element.

**Why.** A set's element is its key, and keys already default to `string`; one rule per role.

## A clause-1 defect may land at an existing emit guard when the check cannot yet see the fact (2026-11-16) — D16878, D16881

**The rule.** The check-refusal-first rule (D16851/D16860) has one exception: when an emit-time guard for
the mechanism already exists and the fact it reads is decided only after check (here the instance's
closed callee signature, which mono computes), a trap may close to that emit refusal. The row records
"loud emit reject; `vl check` passes (contract breach)", and a separate open row owns moving the refusal
to check, blocked on the stage that makes the fact available (D16881, on S3.4d).

**Why.** A trap from plain code is worse than an honest build refusal; the breach stays named and owned.

## The late tag decider stays for a named residue until the per-instance key lands (2026-11-16, chosen under the owner's delegation) — STORE, L2 S3

**The rule.** `fnTagRedecide` remains the decider only for a closed list of classes (G, the N residue, T
residue, P, S, V, J, C: 248 programs at the holder rule), guarded by a probe that fails if any other set is
decided late. Its removal moves from "before L2 S3" to STORE's next stage, which consumes the arrow
solve's per-call instantiation vector (InstReq's type part, set components included) at check; that
stage starts from a design note agreed with L2. A second, check-only instance key (option b) is refused
as a duplicate producer of instance identity.

**Why.** Every remaining late decision needs "which instance does this call create"; only the
instantiation vector answers that once, for all classes.

## Two smaller calls (2026-11-16)

- **D16872 is fixed destination-side.** A `let` whose slot is laid out wider than its initialiser widens
  the init to the slot; every other destination of a resolved direct call already converted. Conversion
  at the call would need every width classifier taught the same fact.
- **L2 S3.6 takes option B.** The five ambient substitution modes become one scoped `SubstCtx` with
  enter/leave pairs and a restore guard; threading them as arguments (option A) is deferred until after
  S3.4d, on the setter and reader counts in the S3.6b note.

## An un-instantiated function's hole parameters close at check to the hole default (2026-11-17, chosen under the owner's delegation) — D16898

**The rule.** A hole parameter of an un-annotated function that no call instantiates closes at check
to the default the language already gives an unconstrained hole: `i32`; a body that does not check at
it is never built (amended 2026-11-17, D16927: the flush has no operator-constrained default, and
T9.5's `tag` example stores such a function). A call counts whether it is direct or reaches the
function through a slot or value it flows into; when such a call exists, its type decides the
instance and the default never applies.

**Why.** It is the same rule an empty container's open element follows (`i32` list element, `string` set
element or map key), and it makes mono's former accidental default a stated rule that check can see.

**Where it lives (amended 2026-11-17).** The elaboration already fills this default at check's end
(`elabStoredHoleDefaults`, 560 corpus files, all running), so the rule holds today and the language
reference states it. Writing it into check's own node types moves bytes and has no reader while slot-store
stage 3 is parked, so D16898 stays open as stage 3's dependency and the retype is stage 3's first step.

## A generic function value handed back through a call keeps its polymorphism (2026-11-17) — D16843

**The rule.** A generic function value a callee hands back, directly (`pass(a)(3)`) or captured in a
closure (`wrap(a)()(3)`), may be called at two types; mono splits it per type, and check accepts both.
A callee that calls the value itself (`call1`) fixes its type inside that callee, and check refuses a
second type there. D16843 (the closure capture) is a capability gap in the per-type split, not a contract.

**Why.** The direct hand-back already runs, so a rule refusing the capture would cost `runs` and name a
mechanism. This replaces the same-day ruling "used at one type", withdrawn once measured. Whether `call1`'s
internal call should leave the value polymorphic for its caller is the open owner question.

## Stage 3 of the slot store is parked behind check-time types (2026-11-17) — D16768, D16898

Three attempts to decide mono's pins before mono were refuted, each measured: freeze-time reads (B′-1), a
closed-slot-fact bound (S3a, 13 runs lost), and a pin-typing pre-step (A′, coupled to stored-record shapes and
instancing). Writer 1's answer is the whole pin applied, instancing included. D16768 stays open, blocked on
check-time types (D16898's hole default is its first fact); a mono pre-pass is declined as a large reorder
for an order dependence that loses no `runs`.

## Smaller rulings (2026-11-16/17)

- **Union row keys separate a `Set` member from its boolean-map twin** only in the canonical member walk,
  not in the key text, which generic instances share (D16885, D2720).
- **A1 keys an instance as (KeyId, storage):** function identity sits beside the type vector, never inside it.
- **An inline container read in place settles at its read;** a call result is fresh only when the callee
  hands back a fresh argument or builds the container (hand-back facts), never because its arguments are fresh.
- **D16296's held-container refusal is a contract:** re-wrapping a held container's elements would break its aliases.
- **A mixed scalar-and-composite closure result is interned from its annotation** only once every producer
  delivered at that type builds the box result (#8856's adapter rule); D16889 lands on it.
- **Bare import specifiers have no meaning:** an import names a relative path or a `std:` module, and the
  refusal states that rule.
- **A cost-bound walk limit is allowed only if its answer at the cut is conservative** (`tySameAt`, `callBuiltTy`).
- **D16897 is lowered per instance in emit;** a template shared by instances is never rewritten for one pin.
- **`print(-0.0)` prints `0`,** the same text serialisation writes.
- **Diagnostic, editor and matrix tests anchor on the test-only refusal hooks** (#8819, #8871), never on an open row.
- **Self-compile speed work stays stateless where it can:** the union-arm index and the join accumulator are
  per call or per function; a global memo needs a measured hit rate under a sound stamp.
- **IR order:** N2b-2a, 2c-1, 2c-1b, M1 (`??`), P1 (`print`), the float bit built-ins, 2c-2 (`string | null`),
  then I8c; each step is chosen by the measured count of functions it alone unblocks.

## Rulings of 2026-11-17 (night)

- **IR claiming is on (2026-11-17, coordinator, owner goal "implement IR").** The fully matched
  families (scalar, control, call, global, map) ship the IR's bytes. The parking ruled earlier the
  same day is reversed: shipping is the goal. The claim costs +0.67% L2 (the IR builds every function
  to decide its claim), accepted with a rebaseline (ledger #8947). A blocking `ir claims` gate row
  asserts zero fallbacks. Legacy deletions follow as the claimed share grows (design §10).
  `list` joined `CLAIMED` once its mode-3 throwaway read 0 fallbacks and 0 differ (#8982,
  2026-11-18): the self-compile ships 6,707 functions from the IR (2,218 before), the distilled
  corpus 28,098 (10,869 before), and L2 fell 0.42% because a claimed function skips legacy.

- **A1 keys a fresh literal at its contextual type;** the edge coercion applies only to a non-fresh value, and
  D965's no-implicit-container-copy stands. A lambda passed to a generic builds its fresh result literals at
  the bound result once the call binds `T` (TS's two-phase inference), but only when every value it returns
  is fresh (D16918); a returned binding keeps its own type and stays refused.
- **D16845:** a maker's closure called at two signatures keeps one environment and calls the sibling
  instance directly (instances share one environment layout). No check refusal for an escape at an open
  type; the escape waits on mono following a closure capture (D16843).
- **STORE A1:** A1.1 (arrow rows into the instance vector), then classes P, S and T. Class G (a set with a
  generic member called at two instantiations through one holder) stays in the late residue: its storage
  differs per instance, which the per-set decision cannot express. Storage per (KeyId, parameter) is the
  design step that unlocks G and deletes `fnTagRedecide`.
- **Type hash-cons:** 5b needed no switch (mono's anonymous pin key already carries the set id since 3b); its
  id slot folds into the id-vector key. 5c keys a widened result by its set id; folding two keys into one
  instance requires their storage to agree. The `#7` instance shared by an untagged single function and a
  tagged set is benign: the elaboration keys them apart.
- **REP 3e:** the no-rep code paths and the stored code columns go in one deletion PR, once every population
  shows zero no-rep fields (it does, D16727 included).
- **D16897:** `.length` over a join of a list and its `null`-element twin is accepted; it reads no element,
  so D3367's element-storage ruling does not reach it. Step 2b (`for`) lands before the IR's for-in.
- **IR for-in:** F1 (the non-hoisted walk over an i32 or string list), F2 (string code points), F3 (hoisted,
  unrolled and map walks) later; every other shape is a named miss.
- **The self-compile fuel baseline was rewritten at 94.79G (#8914):** the accumulated drift of many merges
  each under the tier, with no single mechanism; a lane grades its own delta.

## Storage is decided per (KeyId, parameter), and the written-binding join moves to check (2026-11-17, chosen under the owner's delegation) — STORE B0–B3

**The rule.** A function-holding parameter's storage (`RDirect`, `RSetId`, `RClosure`) is decided once, at
check, per instance key and parameter; a set's tag is derived from those rows. Three rulings stand with it:
- **The written-binding join moves to check.** The join of a parameter's set and the writes to a binding it
  seeds is computed per key at check (B1). It is a shadow only until B3, which deletes the elaboration's join
  (`mintSeedNote`), so storage has one producer after B3. This reverses the 2026-11-16 ruling against a
  check-time join of a written binding. The context-insensitive slot store ruling still holds for
  non-generic code; storage enters the key at decision time, so nothing is re-keyed after settling.
- **Order:** B0 (shadow) → B1 (the join at check) → B2 (the decider reads rows where every key agrees) → B3
  (storage in the instance key; `fnTagRedecide`, the elaboration's tag rounds and the mint tables' tag
  readers deleted). The N rows' producer gaps are scheduled from B0's table and close before B3.
- **A call edge between rows that disagree converts `RSetId` → `RClosure` only**, never the reverse, so the
  decision is a fixpoint monotone toward `RClosure`.

**Why.** Every late class but the producer gap needs a fact keyed by instance (G's two instantiations, S's
join, T's lambda and generic bodies); one bit per set cannot hold it, and a second decider after the
elaboration is what the per-row decision removes. Design: `refactor-notes/2026-11-17-store-storage-per-key-param-design.md`.

## A `readonly` destination over a written source is a live view (2026-11-18, the coordinator applying the 2026-09-06 ruling; the owner may reverse it) — D3040, D3056

**The rule.** A list the program writes, delivered where a `readonly` list of another element
storage is declared, is the converting VIEW that reads through the source, so a later write
shows through it. The 2026-09-06 ruling (D1686/D1687) defines `readonly T[]` as a shallow,
read-only VIEW, Kotlin's `List`: it constrains writes through the destination, not the source's.
The licence above, "a `readonly` destination keeps the converting copy for now, licensed where
nothing writes the source", was an interim lowering from before the converting views existed.
With the scalar view (`svMk`, D3028) and the record-list view (`rvEmitView`, D3041) built, it is
lifted: an unwritten source may still take the copy, and a written one takes the view.

**What stays refused.** A source with no named root (a call result) has no handle for a view to
read through. A list of scalar lists into a `readonly` union list has no view built yet.

**Flagged for the owner.** This applies an existing ruling rather than making a new one. If the
owner wants the copy-only reading back, the two checker gates in `objShapeListElemAdapts` and
`covarWriteThrough` restore it, and D3040 and D3056 reopen.

## `is K[]` tests a list's contents, and the narrowing lasts until a write it cannot rule out (2026-11-18) — D16970, D4771

**Ruled by the owner 2026-11-18.** `is K[]` on a list answers by its elements, whatever list type
holds them: a `u8[]`, `i64[]`, `f64[]` or record list whose every element is a `K` tests true,
as `i32[]` and `string[]` already did. How a list is stored never decides the answer.

```vl
type K = 1 | 2
const a: u8[] = [1, 2]
const q: u8[] | K[] = a
print(q is K[])      // true
```

**The narrowing.** Inside the arm the value is a `K[]` (reads convert to `K`, a write of a `K`
converts back) until a write that could change the list. A direct write ends it, as the checker
already does ("'q' is no longer narrowed … re-test 'q' after the call"). Where the checker cannot
tell whether a write reaches the list (an alias written through a function, a callee's effects),
the narrowing ends there too: unnarrow when unsure. Tracking indirect writes more precisely is
backlogged (ROADMAP), not owed now.

**Why.** It is sound: a `K[]` view holds only `K`s while no write intervenes, and the arm stops
being a `K[]` at the first write that might add a non-`K`. It is as open as soundness allows, and
it removes the representation dependence D16970 measured (true for `i32[]` and `string[]`, false
for `u8[]`, `i64[]`, `f64[]` and record lists).

## A narrowed list is not handed on as `K[]`, whatever its storage (2026-11-19) — D16970, D4928

**Ruled by the owner 2026-11-19.** Inside an `is K[]` arm the list may be read and written as a
`K[]`, but it is not delivered as a `K[]`: not to a parameter, a binding, a field, a return or a
capture that outlives the arm. This holds when the storage matches too (`i32[] | K[]`), not only
across storages as D4928 already ruled. To hand the elements on, copy them: `f([...q])`.

```vl
type K = 1 | 2
let keep: K[] = []
function f(xs: K[]) { keep = xs }
const a: i32[] = [1, 2]
const q: i32[] | K[] = a
if q is K[] {
  print(q.length)   // fine: a read
  f(q)              // refused: f could keep q, and a.push(200) would put a non-K in keep
  f([...q])         // fine: keep holds its own copy
}
```

**Why.** The narrowing describes this list at this moment. An alias that escapes keeps the `K[]`
type after the arm ends, and a later write through the original (`a.push(200)`) breaks it. Only a
refusal or a copy is sound, and a silent copy is lossy for a caller who meant to share the list.

**Backlogged.** A purity or escape analysis may allow the delivery where the receiver provably
neither keeps nor writes the list (ROADMAP).

## The function-value storage series resumes; removing code is the goal, not a per-PR bar (2026-11-18) — STORE B3, families A and B

**Ruled by the owner 2026-11-18.** The STORE B-series and the function-value families A (fn-set tag
carriers) and B (a generic as a value) resume after their pause. A stage may add lines when it moves
late rows or unlocks programs, provided it advances toward B3.6 (deleting the late decider). Each
stage still reports its net lines and the late rows it moves.

## A module global's cell takes its storage rep, and a read takes legacy's rep carrier (2026-11-21, coordinator ruling) — D14426, D14434

**Ruled by the coordinator 2026-11-21, option 1 of `refactor-notes/2026-11-21-ir-global-cell-rep-pair.md`.**
In the IR, a module global's cell is at its storage type's rep (`letBindTy`). A read of it takes its
rep from the rep fact legacy already computed and stored for that node, never from its checked type.
This is D14426's shape for parameters, and there is no second rep channel.

**Why.** Neither type alone matches legacy. At the binding rep the initializer misses, and at the
storage rep every read the checker typed at the binding misses (`refactor-notes/2026-11-21-ir-global-cell-rep-pair.md`).
A rep pair on the global (option 2) is a second rep channel. Leaving it to the elaboration
(option 3) parks 116 functions behind work that is not scheduled.

**Conditions.**
- The step is monotone. A global whose initializer would be claimed but whose reads would newly
  miss stays wholly on its current path until the carrier read lands, so the initializer and the
  carrier read land together.
- The carrier is a stored table legacy filled, named in the PR, not a re-derivation from the type.
- Carrier = D14434 binding storage column (coordinator ruling): `letBindTy`, the column legacy
  lays `letCellSlot` out from. A build stores the cell at that row only where its initializer
  builds it, and the global's reads in that build take it as it is. The verifier holds a global
  read off its type's rep to the column's rep (`globalReadAtTyOrStorage`). A local's twin retypes
  the variable to the column's type, so rule 3 holds it.

## The IR verifier checks facts the builder recorded, never legacy's answers (2026-11-22, coordinator ruling) — D17049

**Ruled by the coordinator 2026-11-22**, endorsing the merge queue's position on two PRs (IR-M1's
RRowRetag design and ir-m1-bundle). The verifier adds no call into emit or checker-emit helpers.
A fact it needs, such as a global's held rep, is recorded on the IR by the builder (`irGlobalNote`,
read by `irGlobalRepOf`; `IrFn.irGlobalHeld`) and checked there.

**Why.** At I8 legacy codegen is deleted, and a verifier that asks it has nothing to ask. A check
that re-asks the builder's own source cannot catch the builder's error. The existing verifier→emit
edges (30 imports, D17049) are debt to retire before I8, owner IR-D1.

**Applied.** A byte-free record retag between two reps of one legacy row (RRowRetag) is deferred.
A sound one needs both reps' kids checked against the row's field valtypes by name, and reps carry
no field names (D622's spelling-versus-layout order). A rep that differs from its row's storage is
filed or fixed upstream, never retagged.

## When the IR cannot reproduce a legacy accident, legacy changes, not the IR (2026-11-22, coordinator ruling)

**Ruled by the coordinator 2026-11-22**, on IR-N2's print-slot question. Legacy's union print and
`??` box-field rung take `sharedFieldRecvSlot` before lowering their operand. The IR lowers an in-place
operand first, so its locals are declared in another order. Legacy is changed, in its own
behaviour-preserving PR, to take the slot after the operand. No IR node exists only to mimic legacy's
order, and a case refused "until I8" is not an answer, because I8 needs every function claimed.

**Why.** An IR node that only reproduces a legacy accident is deleted with legacy at I8, and so is
dual-path cost with no lasting value. A lookahead in the lowering would be coupling the verifier
cannot see. Changing legacy's local-declaration order moves only local indices, which the queue
grades by run outputs plus an exact list of moved programs (merge-queue.md Q15).

## A byte-free record retag requires struct identity (2026-11-22, coordinator ruling)

**Ruled by the coordinator 2026-11-22.** A byte-free RRetag from one record rep to another is
admitted only when the two are the same struct. Wasm struct types are nominal in VL's output, so
that means the same heap, or, for a width retag, the declared sub chain. The verifier reads the
heap from an IR-side note the builder records (`IrFn.irRecHeap`), never from an emit query
(merge-queue.md Q20).

**Why.** Two records whose fields agree are still two wasm types when their heaps differ, and a
retag between them with no bytes ships an ill-typed value. Field-by-field comparison is also
unbounded on recursive types: `repFillsHole`'s record arm recursed forever on recursive record
twins (`type L1 = {n: L1|null}` beside an L2 twin), a compiler stack overflow caught by
`tests/cases/structs/structural-twin-heap-dedup.vl`, and it was seen to admit field-alike records
on different heaps. Identity is one compare and is what the target checks. Recording the heap on
the IR keeps the verifier independent of emit (the ruling of the same day above, D17049).

## A call that never returns is built as a value at the rep legacy writes it (2026-11-23, coordinator ruling) — D17064

**Ruled by the coordinator 2026-11-23**, on IR-C1's proposal. The `rep novalue` functions are
not left legacy-owned, because I8 needs every function. A direct call whose checker type is `never`
is built as a temp, lowered as `call; unreachable`, and the IR writes the consumer after it as
legacy does. Its rep is i32, which is legacy's for `never`, or its operator sibling's i32. An operator
over it is i32, or bool for a comparison, and the destination widens it as for any i32. Verifier
rule 3 admits the temp's rep only where its checker type is `never` and its defining Rhs is a never
`RCall`. Rule 6 admits the result rep only for a callee with no result. A returning call's temp
typed `never` still breaks rule 3. The never value at a bool consumer still breaks that consumer's
rule 2.

**Extended by the coordinator 2026-11-23** to a field read typed `never`. A field that is `never`
in one instance never held a value, and its slot stores the default i32 (D15530). The read is built at
that i32, and only where its record's row stores the field as i32 (`fieldStoresRead`). Rule 3 admits
such a temp only where its rep is the row's field kid. A read at any other rep still breaks rule 3.

**Why.** Past the `unreachable` the stack is polymorphic, so legacy's dead code after it is valid,
and the IR has to write the same bytes to claim the function. An operand of another width is a
named miss rather than a copy of legacy's conversion. An f64 one after the `unreachable` is
legacy's own invalid module (D17064), and per the ruling of 2026-11-22 above, legacy changes and
the IR does not reproduce it.

## An invalid claimed module is rebuilt with IR claims off (2026-11-24, coordinator ruling)

**Ruled by the coordinator 2026-11-24**, on IR-P1's pre-review. A unit the IR claims never runs
legacy's lowering, so a refusal legacy would raise there (`emitFail`) never fires, and the claim's
module can fail validation where legacy would have refused (D17094, D17095, D17096).

What the host does with a claimed module the engine refuses (`claims_off_rebuild`, `scripts/vl-host`):

- It rebuilds the unit with claims off.
- If legacy refuses, that refusal is the build's answer (rc 1), with one note naming the claim, in
  every mode.
- If legacy writes a valid module, a normal build ships legacy's bytes with one stderr line naming
  the function. Under `$VL_IR_STRICT=1`, which `gate.sh`, CI, `ir-identity.sh` and `ir-parity.vl`
  set, the build fails as an invalid module (rc 70), so no IR defect hides behind the fallback.
- A fallen-back result is never stored in the compile cache.

**Why.**
- **The exact guard was refused.** It would run legacy's lowering for every claimed unit as well.
  That costs between the shipped build and the armed shadow, and the armed shadow is +18.5% of
  self-compile guest fuel (149.0G against 125.8G). It would also turn the four
  `hole-fn-value-unresolved-read_declared_generic_*` matrix programs, which a claim legitimately runs
  where legacy refuses (each prints the template's 4), into refusals: `runs → not-runs`.
- **The fallback costs nothing on a valid build**: no guest fuel and no byte change. It closes the
  silent class, check-clean invalid wasm, whatever the refusal site.
- **The population measured on master** (seed against `ir-identity.sh --build-claimless`):
  - 0 escapes over 20,539 tests/cases, corpus and probe programs;
  - 0 claimed invalid modules over 93,094 generated capability-matrix programs.
- **Held at zero** by the gate row `ir claim refusals` (`ir-parity.vl --pop refusals`).
- **The fallback leaves at I8** (ir-design-2026-11.md, after the step table).
- **`vl check --codegen` is strict** (coordinator ruling, same day): an invalid claimed module
  reports at the validate stage. The claims-off fallback applies to `vl build`, `vl run` and the TS
  hosts only. A claimed escape is an IR bug to fix, so no `@emit-error` case for it goes in tests/cases.
- **The TS hosts** (the LSP's compile, the playground's Run, the V8 corpus oracle) take the same
  fallback (`lsp/src/claimFallback.ts`, #9848). The oracle is strict, as a gate.

## A claim that meets a shared legacy helper's refusal declines (2026-11-24, coordinator ruling (a))

**Ruled by the coordinator 2026-11-24**: ruling (a), extending G3. The per-unit decline over a
whole-compile rebuild was approved by the coordinator and the queue. D17123 is the witness: a claimed
function's lowering called a shared legacy helper (`emitMapGetScalarBoxTail`), which refused through
`emitFail`. The compile latched that refusal before legacy reached its own, so the claim changed which
refusal a program sees.

**What happens now.**
- While a claim seam builds or lowers a unit, `emitFailAt` records the refusal (`emitSoftMsg`)
  instead of latching it, and does not reset the module writer.
- The claim declines through its existing miss rewind, so legacy writes the unit and raises its own
  refusal, if it has one.
- The guest counts `claim fell back: … a legacy helper refused in `name`: <msg>`. The hosts report
  that as the G3 event:
  - if legacy refuses: legacy's refusal plus a note, rc 1;
  - if legacy builds: legacy's bytes plus a line, or rc 70 under `$VL_IR_STRICT=1`.
- A refusal outside any claim still latches hard.

**Why.**
- About 42 legacy helpers that the IR's lowering calls can refuse. A pre-check per helper would
  mirror each one's refusal condition, a parallel predicate, so the decline is the uniform answer.
- Each seam saves and restores the enclosing scope, so a nested seam never hardens its caller.
- On a build that succeeds today no helper refuses mid-claim, so no byte can move.
- The fallback leaves at I8 (ir-design-2026-11.md, after the step table).

**Conditions the merge queue set on the decline (queue ruling, 2026-11-24, before #9888 merged):** the seam saves and restores the enclosing scope, never sets then clears; it does not reset the module writer in soft mode; the declining unit is `cmp`-identical to a claimless build of it; a refusal outside a claim still latches hard; the refusal a program reports is legacy's; the native and TS note texts are identical. The save and restore is a dynamic scope, so the phase-state census's `emit_state` hidden count rose 11 → 12, accepted with its baseline in #9888 (queue ruling, option A; a depth counter that hid the scope from the census was refused; the census does not match a save through a struct literal, so the true count is 13).

**The playground carries G3 too** (coordinator ruling, 2026-11-24): users meet it directly, so its Run takes the same three outcomes and the same tests as the LSP and the V8 oracle, as a follow-up in lane IR-P1.

## Q57 does not permit losing a deliberate codegen property (2026-11-24, coordinator ruling)

**Ruled by the coordinator 2026-11-24.** Q57 lets the IR's bytes differ from legacy's where the difference is incidental. It does not permit losing a deliberate codegen property (address folding, bounds-check elision, unboxing, a tail form) even where guest fuel cannot see the loss. So lane IR-N8's memory address fold was ported byte-identically (#9870, option A) rather than accepted as a Q57 divergence, and lane IR-M1's heap identity 4b route B, which would have allocated a closure where legacy writes a direct function tag, was refused (#9881 took route A).

**A named price is not a lost property.** #9841's arm-site operand built once ahead of the chain costs about two local operations per executed arm read, with run fuel unmeasured; the queue read it as a price within Q57, recorded in its refactor note, not a lost property.

## A function's value `if` over a module inferred-null binding is re-asked at the later top-level fill, and a fill of another type is refused (2026-11-24, coordinator ruling) — D17203

**Ruled by the coordinator 2026-11-24**, on the merge queue's referral of lane IR-N4's D17203 pre-review.

**What happens now.** A module-scope `let m = null` binds an open hole, which a later top-level write fills in place. A function's value `if` whose arm reads `m` while it is still the hole (a read across the function boundary is not flow-narrowed) is noted with the join it was typed (`In | null`) and its destination. At the fill, `fillIfHoleNodes` re-derives the join from the filled arm:
- where the re-derived join fits the destination, or the join already typed, it is re-banked, so a same-type or narrower fill, and a declared destination that holds both, keep running;
- else the checker refuses at the `if`: "this `if` was typed In | null — the assignment below makes the binding {w: string} | null, so the join is {w: string} | In | null; annotate the binding".

This extends the `??` hole precedent, D1589 (`fillCoalHoleNodes`), which re-asks a `??` over the hole the same way.

**Why.**
- The checker is one-pass. Consumers already checked against the join's type (`pick(false)?.v`) cannot be re-asked, so widening the join to `T | U | null` after the fact would be unsound. Today that widening shows up as silent wrong output or invalid wasm.
- The refusal names a contract: annotating the binding runs.

**Where it fires.** Only where the read is not flow-narrowed. Inside a function, the checker already types a read before any write as `null`, so the local spelling's join is a correct `In | null` and runs. Emit now delivers such a read as the destination's null (D17203's emit half, D17204). The refusal is left to a function that reads a module binding a later top-level write fills.

**Rejected alternative.** A new flow-sensitive "still definitely null" arm was rejected: it covers only the straight-line local case, which the existing narrowing already covers, and not the read across a function boundary.

## A list of only a never-filled `let x = null`'s values is the `[null]` list (2026-11-24, coordinator ruling) — D17304

**Ruled by the coordinator 2026-11-24**, on the merge queue's referral of lane IR-N9's D17304 scoping.

**The rule.** A `let x = null` that no write fills is the `null` type (D1576), so an un-annotated list
whose every element is such a value (`[x]`, `[x = null]`, `[x, x]`, `[x, null]`) is the `[null]`
case. The checker refuses it at the literal with `[null]`'s message (D1832), extended to name the
binding: "a list of only `null` has no element type: a binding of `null` that is never written another
value is `null`; annotate the list or the binding". A `const n = null` is the same hole (D17447). Where the destination names the type (a
`const a: null[]`, a `null[]` parameter, an annotated index store) the list is a `null[]` and runs,
its elements stored as the `null[]` sentinel.

**Why.**
- Before, the literal took the hole's type, which has no list rep: the module failed to validate, or,
  with a closure writing the binding, it ran and printed the sentinel `2` for `null`. That second
  outcome was silently wrong, so the refusal removes a soundness hole, not a running program.
- The fill is only known at the end of checking, since a later write fills the hole in place (D2421).
  So the literal is recorded as a candidate and judged in `flushNullOnlyLits`, where a hole a write
  filled is that write's `T | null` and its list is not refused.
- The refusal names a contract: annotating the list or the binding runs.

## A call refused for its argument count is typed by the callee's declared return (2026-11-25, coordinator ruling) — D17481

**Ruled by the coordinator 2026-11-25**, on lane O2's D17481. Recovery after `wrong number of arguments` types the call by the callee's declared return, not `<error>`, as TypeScript does. What reads the result is checked against that type, so an independent true error still reports: `const s: string = mk(1, 2)` gives the arity error and `cannot assign A to 's'`, which is wrong at any arity. `<error>` would absorb such checks and hide them.

## A narrowed module `let` pays one program-wide writer analysis; a `const` pays none (2026-11-23) — D17063

**Decided by the checker-fix lane that closed D17063 (2026-11-23); confirmed by the coordinator
2026-11-25**, on the checker cost cliff IR-N1 found. A module `let`'s initializer narrows it
(`let g: U = { a: 0 }; print(g.a)` checks), so each later call must ask whether it may write the
cell, and that needs the writer analysis of the whole module. A `const` holding a list is never
narrowed and never asks. The analysis is linear and stays; the quadratic
closure inside it was the defect and is gone.

**Why.** Dropping the initializer's narrowing would reject programs the language accepts today.
Keeping the analysis but caching the module root's walk across functions does not pay: the checker
edits the arena in place between the asks, so a kept walk is stale (measured: no fuel moved).

## A `never | null` is the `null` unit to the shared plans' classifiers (2026-11-25, coordinator ruling) — D17447, D17039

**Ruled by the coordinator 2026-11-25**, on lane SOUND's proposal. An instance keeps `T | null` at
`T = never` as written (D3178), so its parameter is a nullable `never`, while a list of it is the
`null[]` list stored as the `boolean | null` i32 sentinel (D4671). `tyIsNullUnit` (check_ty_rep.vl)
names `never | null` the `null` unit, and the null plans read a `null[]` element's null as that
sentinel; `.map`/`.filter`'s shared plan hands a callback taking `null` the bottom ref.

**Why.** It keeps D3178's instance-as-written rule, it is local to the classifiers every emitter
asks, and it covers both the delivery side (a list literal's element, D17447) and the read side (a
callback's element, D17039). Substituting `T | null` at `never` to `null` in the instance would
reopen D3178's guarded reads. The IR takes the answer from the same classifier and plan
(`emit_plan_null.vl`, `mfLoopTail`) rather than mirroring it (R8).


## A `.map` over a `??` callback with a literal default builds the default's base (2026-11-25, coordinator ruling) — D17561

**Ruled by the coordinator 2026-11-25**, on COV-UNION's finding and lane SOUND's trace. Inside a hole
function's instance, a `??`'s deferred result at a `null` pin is the default's own literal type
(`coalJoinAtPin`), so `[x].map((e) => e ?? "m")` was typed `"m"[]` and stored as atom ids, while the
callback's inferred signature, as the emitter lowers it, returns `string`. The `.map`'s element now
follows the callback's signature: an un-annotated callback whose every returned value is a `??` with
a literal default builds the literal's base (`mapCoalLitElem`, check_member_call.vl).

**Why.** A callback that returns a literal directly is already typed at its base, and so is the same
`.map` over a concrete `null[]` list. Widening at `coalJoinAtPin` instead would also widen
`function j(x) { return x ?? "m" }`, whose `j(null)` delivered to a `"m" | "n"` binding runs and
would be refused (runs → not-runs). The rule is local to the `.map` element and leaves that
direct return alone.

## A hole identity's adopted literal argument keys its instance at the adopted record (2026-11-25, coordinator ruling (a)) — D17426, D17047's family

**Ruled by the coordinator 2026-11-25**, on lane SOUND's trace. D17047's close adopts a hole
identity's object-literal argument at the record its call lands on (`recHoleIdentityArg`), and the
monomorphizer already pins the argument there (`monoArgRowArmTy`). The elaboration still keyed the
instance at the literal's own record, so a body read typed by that key (`v?.d` as `i32`) disagreed
with the storage (`A`'s boxed field). `elabHoleIdentityBind` (emit_elab.vl) now binds the
parameter's hole at the adopted record when the call's argument is such a literal and the body reads
the parameter only through `?.`. A `.` read keeps the literal's key: at `A` it is `i32 | null`, so a
body using it as a number (`v.d + 1`, D17047's pin) would no longer check, a runs → not-runs move.

**Why.** It makes the instance's types agree with storage at the one point the binding is chosen,
which every reader of the instance's types inherits. The alternative, emitting a `?.` read at its
stored row as a `.` read is (#10001), would have to be repeated in each emitter, and legacy's is
frozen.

## A concrete `??` checks its default against its destination (2026-11-25, coordinator ruling) — D17565

**Ruled by the coordinator 2026-11-25**, on lane SOUND's trace. A concrete `??` typed its result
with its literal default widened to the base, so `n ?? "m"` delivered to a `"m" | "n"` binding was
refused, while the same `??` in a hole function called at `null` ran. The default is now checked
against the destination, as a valued `if` checks its arms (`coalLitJoinOf`, check_operators.vl),
when the left side contributes no literal of its own. `function j(x: null) { return x ?? "m" }` at
`"m" | "n"` stays refused by design: an un-annotated return widens its literal, and the refusal now
names the annotation that would make it reach (`retWidenedLitNote`). The hole function `j(null)`
is unchanged.

**Why.** The destination already decides a valued `if`'s literal arms, and a `??` is the same join.
Widening at the un-annotated return keeps a function's inferred signature independent of its
callers.

## Byte identity with legacy stops being a gate; ci-ir-identity grades behaviour (2026-11-25, coordinator ruling)

**Ruled by the coordinator 2026-11-25, after consulting the owner**, ahead of I8 rather than at it.
`ci-ir-identity` no longer reds on a program both sides build to other bytes. It reds when a
program's exit code or refusal differs between the claims-on and the claimless compiler, or when a
program both build runs otherwise (`ir-parity.vl --behaviour-only`: exit code, trap and output, or
a `legacy-wrong:` program's IR-on run against its `@log`/Want). The byte differs are still counted
(`bytes differ N (informational)`); `$IR_IDENTITY_BYTES=1` restores the byte gate for a lane that
wants it. The IR shadow rows (`ir shadow`, `ir shadow cases`) report a claimed function's byte
mismatch the same way (`$IR_SHADOW_BYTES=1` restores that gate); their verifier failures, span
classes and order check still red. The fixpoint, the fuel, seed-size and plumb-shape gates, the Q58 sweeps and the strict
witnesses stay.

**Why.** The lanes were spending most of their effort matching legacy's layout quirks, not
behaviour: the operand-order stash stack, box placement in a desugared `?.`, the order dependence
of row adoption, and legacy reservation changes made only to keep bytes equal. A byte gate against
an emitter that I8 deletes protects nothing a user can observe.

**The blind spot.** A program that prints nothing is graded by its exit code and module validity
alone: 316 of the 26,238 programs these modes cover (299 `tests/cases` programs, 1 capability
probe, 1 distilled cell, 15 `runs` witnesses), counted as no `print(`, `printErr(` or `@trap` in
the source.

## A map of bundle records of different signatures holds their union; the read side comes later (2026-11-26, coordinator ruling)

**Ruled by the coordinator 2026-11-26** (D17106). A map whose stores return bundle records of
different signature sets holds the union of those records in its value slot, each store keeping its
own record whole, and this storage is the final one. The value read back is a second stage
([D17573](docs/internals/inventory/D17573.md)), a `ref.test` dispatch on the row and then the member
pick, with no storage change. Stage 1 is keyed on whether the map has a value read, not on a usage
shape. A map with a read keeps today's refusal until stage 2, so nothing that runs stops running.
Calling a map value at a signature some stored record has no member for is a type error, refused by
the checker with a sentence naming the contract, ahead of stage 2. Stage 2 is not on the I8 path and
queues after family C. Design: `docs/internals/bundle-map-union-2026-11.md`.

**Why.** Building stage 1 as a special case for maps that are only key-tested would have been
thrown away by stage 2. Building the final storage first means stage 2 only reads.

## One structural converter, `irConvert`, for every delivery site (2026-11-26, coordinator ruling)

**Ruled by the coordinator 2026-11-26.** The IR builder converts a value at one rep to another rep of
a checker-compatible type in one function, `irConvert(b, v, dst, dstTy, at)` (ir_build). Every delivery
site calls it: argument, return, tail, tail `if` arm, declaration, assignment, and COV-START's layout
reads. It is a `match` over the destination's rep kind with no `_` arm, and its cases are:
- the identity, or a value the destination stores as it stands;
- a retag the verifier checks (a list's twin, closure openness, a record's struct twin or noted row);
- widening into a nullable niche or a union box;
- a list, map or record copy.

What has no case misses as `convert <src> -> <dst>`, which I8 reads as "cannot yet lower (…)",
capability debt. Each slice deletes the ad-hoc chain it replaces at the sites it converts, so old and
new paths never coexist at a site. Slices:
1. the as-is and retag cases at return, tail and tail-`if` arm (lane COV-CALL);
2. widening, with the argument, declaration and assignment sites;
3. list and map copies;
4. the record row copy, which COV-START writes inside `irConvert` and COV-CALL reviews.

**Why.** Regen-9's argument, return and tail coercion rows split into four families by source and
destination rep: closure openness, element widening, record row, and nullable or box wrapping. All four
are one structural conversion recursing through containers. Built separately they would be four
copies of one walk at each site, and COV-START's layout family would add a fifth.

## A value's IR rep follows its storage (2026-11-26, coordinator ruling) — the layout family

**Ruled by the coordinator 2026-11-26.** A built value's IR rep is the rep of the storage legacy
lays it out in, not the type that first minted the row it lands on. A place (a binding, a field,
an element read) keeps its storage's rep. Where a read's type differs from the stored field's rep,
the read converts with an explicit IR node, which the verifier checks against the row's layout.
A retag by heap equality alone is never admitted.

**Why.** Before I8 every unit of this family is unclaimed, and at I8 it fails. Mirroring a value at
another row only because the two share a heap was unsound: a field the two rows lay out apart is
read wrongly. Holding the value where legacy stores it makes builder and lowering agree, as
#10183's list rule (`listRowRep`) did for lists.

**Stage 1.** This is a node-level rule, not a type-level one: the units' record types are
hole-elaborated, and the type-to-row map cannot see their row. A built record value takes its
storage row's rep (`rowlessRecordRep`). An element read moves only off a list laid out at that row.
Two exclusions are stage boundaries, removed by stage 2 (an object literal at its row, its
function's result at the row too): an object literal keeps its own rep, and a value whose rep
retags into the row keeps its rep. The field-code half is one accessor COV-START owns,
`structRowFnSlotLayout` (a function slot laid out as a closure or a tagged id). It lands with its
first caller, D17015's tag pass.

## A generic call's instance follows the rep its argument is built at (2026-11-26, coordinator ruling)

**Ruled by the coordinator 2026-11-26** (D17641). Where an argument is built at a rep other than its
checker type, the generic callee's instance is keyed at the built rep, and the call's value is the
instance's result type. The built rep is the checker's own stamp (`nodeRepTyIxOf`, set where a
literal or list is adopted at another record's row), so mono reads it where it keys the instance:
each type parameter the argument's parameter names is bound by matching the annotation against the
built rep. Where the built rep is the argument's type, nothing changes. It is the rep-follows-storage
rule, stated as an outcome, not a pin per upstream fact. Making the elaboration's key the binding for
every call, instance bodies included, is [D17574](docs/internals/inventory/D17574.md), next in SOUND's queue, a clause-1 row in its grading list riding on it. Inside an instance body an
annotation naming the type parameter still reads the check's binding, so that rule cannot land alone.

## A record value names its struct row through `irVarRow`, and its rep is that row's (2026-11-26, coordinator ruling) — D17666

**Ruled by the coordinator 2026-11-26.** A rep can be shared by types laid out at different struct
rows, so a rep alone does not name a heap. A record value the builder produces at a known row
(built at it, read off a field that targets it, an element of a list laid out at it) is noted on
the function with that row (`irVarRowNote`), and one accessor answers it (`irVarRow`, `irOpRow`).
The value's rep is the row's own, `rowRep(si)`: the rep of the type the row stores, its targeted
record fields at their rows' stored types (`rowStoredTy`), and a nullable value takes the row of its
inner record. The verifier holds the invariant (rule 3, `varRowsWhy`): the rep is the row's or its
nullable, and a value also noted as built on a heap is on the row's. Where `rowRep` and the
checker type's rep disagree, `rowRep` wins. Every builder read of a row's type goes through
`rowStoredTy`.

**Why.** Before it, the lowering found a field read's struct by the rep's canonical type, which
names the wrong heap for a nested record laid out at another row (D17666's
`[{ r: { f: inc0 }, s: { f: dbl } }]`). Producers (this accessor) and consumers (a place holding
the value, COV-CALL's list, map and record places) are split so the place side builds on one
answer; D17666 closes when both are in.

## A maker's returned hole lambda held at two signatures is a record of its holders' signatures (2026-11-26, coordinator rulings)

**Ruled by the coordinator 2026-11-26** (family C, `docs/internals/maker-bundle-record-2026-11.md`).
A maker returning a hole lambda it creates, one call's value held and called at two signatures,
returns D15144's record of one closure per signature, so every consumer that record already reaches
is reused.

1. **One record per maker, the union of its holders' signatures.** Instances are not split per
   signature set: that would multiply instances per call shape.
2. **All or nothing.** The maker converts only when every call of it is held at the record (a
   holder or copy calling through it, a link, or a function returning the call whole to such a
   holder). Otherwise it keeps today's lowering;
   `tests/cases/closures/maker-lambda-mixed-holders-unconverted.vl` grades that fallback.
3. **Slices.** C0 (D16819, #10281), C1 (holders, captures, `return_inferred`, globals: this),
   C2 (containers, fields, `argument`), then D16079. Each is gated by
   `maker-fresh-lambda-held-at-two-signatures.matrix.vl` with `--before`/`--after` and no runs →
   not-runs.
4. **The record is built in the IR only.** Legacy is deleted at I8, so it gets no return-site build;
   a maker the IR then declines stays loud, and regress guards the corpus.

**Why.** The read side (holder member picks, calls through, the record row) already exists for a
bundle parameter returned whole. Only the producer was missing: the signature list from the
callers' side, the lambda instanced at each signature under the maker's frame, and the `return`
building the record.

## Docs and comments are not part of the job (2026-11-26, coordinator ruling under the owner's delegation)

The owner said docs and comments do not matter to them and left the policy to the coordinator.
The coordinator ruled:

1. **No PR has to write prose.** A refactor note, a `changelog.d/` entry, an inventory row (except
   below) and a docs-only PR are all optional, and none is checked. `ready-check.sh` no longer
   requires `changelog.d/<branch>.md`.
2. **A PR body is at most 10 lines:** what changed, the units before and after, and the proof.
3. **No time goes into comments,** to write them or to trim them. The comment ratchets
   (`comment-budget`, `std-comment-audience`) stay, because they only fail when a count rises, so a
   PR that writes no comment passes them.
4. **What stays:** an inventory row for a clause-1 defect the finder does not fix in the same PR;
   the `std-api-reviewer` pass on a std export change, which reviews the API and not its prose; and
   CLAUDE.md's rules. A stale doc is deleted when it misleads a lane, not maintained.

## A fresh binding is built at the one destination type its uses name (F2, coordinator ruling (A), 2026-11-27)

A `let` or `const` holding a fresh literal (a record, list or `Map()` literal, or a number, string
or boolean), never written as a whole, is built at the one destination type its deliveries name:
an annotated binding, field, element, map or list store, a non-generic parameter or an annotated
result, followed through un-annotated aliases and inferred results. This is an order-free
pre-pass (`bindDestAnnots`, `check_rec_fresh.vl`). A reassigned `let` keeps its widened type, two
different destinations adopt neither, and once adopted a field write is checked at the adopted
type. Design (B), typing the literal at each read, was refused.

**Addendum (coordinator ruling, 2026-11-27).** Adoption takes a destination only where it is one
type at every depth, holds no function, sets every literal field the literal has, and has leaves
that are literal unions or the literal's own types, with at least one that narrows (`destAdopts`,
`check_statements.vl`). A widening leaf is no adoption: "a container never widens implicitly"
stands as design. Adopting at `i64`, at `f64` for an int literal, or at a union leaf printed wrong
values through the binding's own reads; those programs are pinned as D17760, D17761 and D17762.
`f32` is a narrowing: a float literal adopting `f32` is the literal's own typing at its
destination, as `const x: f32 = 7.5` is, not a container conversion. The nullable and
union-of-shapes exclusion is a mechanism limit, not design, and is open as D17763. An annotation
an adoption reads is load-bearing for the redundant-annotation hint. Ruled by the coordinator.

**Addendum (coordinator ruling, 2026-11-28).** An annotated container's slot is a destination
of a fresh binding stored into it (by index or `push`), and a `for` over the binding names none.
An element read whose value is delivered to an annotated destination is a typed read, so it is
a delivery at the element path, as F1's typed reads pin; an untyped index or member read
supplies no shape. One destination type across every delivery and typed read at every path,
with (i)–(iv) at that path; any conflict adopts nothing. A typed read does not pin a binding
the program narrows with `is` (the narrowing types its reads) or one whose slot it writes with a
value other than a fresh literal (the write decides the element type), and an exported binding
is never adopted, since its type is its module's API. Ruled by the coordinator.

## A type parameter's pin is not a binding's set (coordinator ruling, 2026-11-28) — D17117, D17321

A type parameter is a type, not a function's identity. Its by-name pin describes the value bound to
the parameter it annotates. It says nothing about what another binding of that type holds. A
binding holds what its writes store (the D17740 rule). So `let b: F = a1`, with `a1: G`, holds
`a1`'s function, and a call through `b` runs it, never `F`'s pinned function. In an instance, the
binding is typed at its initialiser (`letDeclGradeAnnotated`'s caller, check_statements.vl), and
mono builds it at that parameter's annotation (`monoSubstLetType`), so its read and its variable
agree. `F`'s own set is never widened: in the instance it is the type of the value it pins, which
every read of that value shares. Ruled by the coordinator.

## A binding annotated with a type parameter has that parameter's type at the instance (coordinator ruling, 2026-11-28) — D17323, D17324

`let b: F = a1` gives `b` the type `F` is bound to at that call of the function, one type per
instance. When `F` is bound to a generic signature, that one type is polymorphic, so each call
through `b` is instanced at its own arguments. When `F` is concrete, a call at another type is
refused by the contract sentence that names `F` ("`cI32` is passed as `F`, but `mid` calls `F`
with `string`"). Why: T9.1 checks each call at its own type arguments; an explicit `<T>` behaves
as an inferred hole (D1431, owner); and a parameter `b: F`, or `let b: F = c` with `c: F`, already
runs at two types. The other reading, an annotation monomorphic within the body, would make a type
parameter mean one thing on a parameter and another on a `let`. Two consequences in the compiler:
the unread default that instances a generic handed to a parameter nothing reads (D6213) fixes that
value's instance and never the type parameter other readers use; and a binding's alias source is
the value it stores, whatever its annotation names. Ruled by the coordinator.

The same rule holds one layer down: a type parameter's binding in an instance key comes from the
facts about the TYPE; a value nothing reads gets its default or stub instance separately, keyed by
the value, never by the type parameter (D17878). Ruled by the coordinator.

A further sentence, ruled on 2026-11-28 for D17886, said "a type parameter closing at one instance
of its argument's value is a key shortcut, never its contract type". It was withdrawn by the
coordinator the same day, before it landed: it contradicts T9.1 (D17745) and D6761, and the D17886
(b) ripple refuted it, 2 runs → not-runs
(`tests/cases/generics/concrete-function-into-type-parameter-closed-at-its-type-runs.vl`,
`tests/cases/generics/unread-param-forwarded-beside-a-binding-of-its-type-param.vl`), and its
combined form also lost D6761's
`tests/cases/generics/type-param-binding-called-and-handed-closed-fn-type.vl`. When nothing else
constrains `F`, its sole call shape is its contract type. A binding annotated `F` has `F`'s
contract type, which T9.1 defines.

## A maker's call is built at its destination's record (coordinator ruling, 2026-11-28) — D17226, D17228

A maker's call is built at the record its destination stores. The destination's stored rep
decides the record, and the elaboration builds the call there once, at the point where that
record is known. A value join delivers each arm at the join's record (`adoptArmAt`), and a call
arm is pended to the record solve there exactly as a name arm is. The join then reaches its
destination at one rep, so every delivery position (a binding, a parameter, an annotated or an
inferred result, a nested join) goes through the same code, with no per-position branch.

A maker is not a converter. Its call constructs a fresh record, so building it at the
destination is construction, not a copy, and nothing else holds the old rep. That is why the
rule is legal only for a fresh record. The record solve is the one reader of that condition:
it adopts a record built once at its one destination, and refuses loudly a record that is also
wanted at another record (a write through one would break the other). No second rule is added
for call arms.

One maker wanted at several destinations of differing records needs one instance per distinct
destination record, keyed in the intern key (maker × record), never in a side table. That part
is open as D17228. Ruled by the coordinator.

## A pure final statement of a discarded block has no effect (coordinator ruling, 2026-11-28) — D17877

`unused-pure-expression` exempted every final statement, on the ground that a block's tail is its
value. That holds only where something reads the block's value. The arms of an `if` that is itself
a discarded statement, and a loop body, have no reader, so a pure tail there is as dead as a
non-final one; the exemption hid `letAnnIsUninternedShape`'s always-false answer (D17877). The rule
now treats the final statement of a discarded block as discarded, recursively, mirroring the
checker's `markValDiscard`, and the quiet fixture's two cells that pinned the old exemption
(`unused-pure-expression-no-warn.vl`) now declare the warning. This reverses a pinned lint contract;
the coordinator ruled it, lane START-2 built it. A value-if, a `return if …`, and a function or
lambda tail stay exempt.

## A hole function delivered to a union of function types is built at the one arm it fits (coordinator ruling, 2026-11-28) — D17889

A function with an un-annotated parameter has no signature until something pins it, and a union of
function types names several. Delivered to one, it is instanced at the one arm it fits: the check
decides the arm and stamps the value with it, as a single closed function type is stamped, and the
monomorphizer builds the instance at that stamp. A function that fits more than one arm is refused
at check, "this function fits more than one member of the union (A and B); its parameters need a
type so one is chosen": a union value holds one function, so choosing an arm silently would be
arbitrary, a design refusal rather than a capability gap. One that fits none keeps the assign
refusal. The coordinator ruled it, lane START-2 built it.

## A function's result row stores its kind and slots; its type is derived at use (coordinator ruling, 2026-11-28) — D17891, D17906

The readers of a function's result rep read its `buildFnMap` row: `fRetKind`, and the slot one
derivation (`cloRetValSlot`) takes from the kind and the result type. The type itself is not stored.
It is `cloRetResultTy`, the annotation's type or `fnRetBuiltTy`, read at use. The built type is a
late fact: a stamped row or an open list's built type settles during emit, after the row is written,
so a type snapshotted at the writer named an earlier type id than the one the function is built at
(31 oracle cases). Its -1s were reads made before `buildFnMap` had built the row, not missing
rows. A second writer is what the fold exists to remove. "Derived at use" is sound only
once nothing reads the type before it settles, which is not true on master today: a signature key
is read before the stamped and open-list types settle, and those paths mint. That is D17906, and
until it lands this ruling holds the readers to one derivation, not to a settled one. The
coordinator ruled it, amending an earlier ruling that stored the type; lane I8-PREP built it.

Amended by D17906 (coordinator ruling, 2026-11-29): the type is now stored, minted once at the
row's recorded writer (`fRetTy`, filled in `fnRetColsFromRecorded`), and `cloRetResultTy` reads it.
The objection above is withdrawn for these: the type was not late, only re-minted. In 29 of the 31
cases every reading from `recordedVoidFns#2` on is `tyEqSealed` to the final type, and two calls in
a row already gave different ids, because the derivation adds a fresh copy for an open,
tie-moving or function-holding list element. A read made before the row is complete still derives.
The 2 cases whose type does change during body emission take the row's copy; they are D17906's open
half.

## The eta re-check does not refuse a call through a set the first check tagged (coordinator ruling, 2026-11-28) — D17107, D17896

- `fnTagDecide` runs twice when the eta re-check is asked for. The coordinator ruled the tag decisions monotone across that restart: a set the first check tagged is not un-tagged by the re-check, which applies the first check's plan for it (as the decision after the elaboration keeps the check's plans).
- **Narrowed by CENSUS, approved by the coordinator 2026-11-28:** the re-check applies a first-check plan only where a call through that set would otherwise be refused. The broad form, applying every first-check plan before the re-check decides, lost 7 closures fixtures (runs → not-runs, among them `fn-choice-bound-as-callback.vl` and `written-let-of-hole-fns-results-agree-at-hole-arg.vl`).
- The narrowed form is a fallback keyed on an outcome; it exists because the two checks still disagree (D17896). It retires when D17896 makes the re-check agree with the first check: then the broad form must run all 7 fixtures, and the narrowing is deleted.
- **Superseded by "decide once from run 2's attributed facts" (coordinator ruling, 2026-11-28).** Run 1 is provisional; the re-check, which has the eta adapters and the let-wide retype, makes the one decision, reading each adapter node as the delivery it replaces. The broad form is not reinstated: run 1's plans carry stale leaf types (D17896's classification), so no run-1 plan reaches run 2, and the narrowed fallback is deleted when D17896 builds that attribution.
- **Built 2026-11-29 by CENSUS (D17896):** one map, written once in `fvaAdapt`, records each eta adapter node against the delivery it replaces; the decision's readers consult it, and the narrowed fallback and `fnTagEtaRerun` are deleted.

## Functions whose results differ join covariantly (coordinator ruling, 2026-11-28) — D17862

Two functions of one parameter list whose closed results differ join as one function type at the
join of the results. A member without a set is delivered into that type through a T8.3 adapter;
a set's members keep tag dispatch, as M1 built them (D17100). So a choice of two annotated
functions, `if c { str } else { bo }`, is callable, and a call through it is an ordinary call at
one signature. D15791 makes the program legal; the join only picks the representation.

The adapter is the existing one, delivered at each position a choice reaches: a value `if` or
`match` (and the records they join, and an `else if` chain or a nested join, adapted once at the
outermost join), a list literal, an argument, and each return of an inferred result. A `??`
reaches no adapter, so there the join still needs both sets and a set-less choice stays the
check reject it was (D17897 is the annotated spelling's emit gap). Parameters that differ are
not joined here; that needs a meet of the parameters. Ruled by the coordinator, built by lane
COV-IS; the position matrix is `scripts/capability-probes/matrix/covariant-fn-join.matrix.vl`.

## A range loop's list guard keeps its legacy proof until I8 (coordinator ruling, 2026-11-28)

`rangeProvenIndex` stays the one proof for `SRangeLoop`, at every rung; `ir_bce` proves every other
list guard. Two reasons: it is the proof plain builds have (`ir_bce` runs under `-O` only), and an
`SRangeLoop` copy reads `v + k` at an offset the IR does not carry. It retires with `SRangeLoop`
at I8 (`ir-design-2026-11.md` §1.2), when range loops lower as native `SLoop`s with the copies
as real `v + k` temps. The coordinator ruled it, lane COV-START built it.

## Range loops lower as native loops, unrolled by a proven induction; `ir_bce` runs at every rung (coordinator ruling, 2026-11-29)

This supersedes the entry above. Every range loop the IR builds is a native `SLoop`. A wrap exit
and a dynamic step are plain IR tests. Partial unroll is decided by the induction the IR proves,
not by the loop's spelling: an exit test `v < b` or `v <= b` over an invariant bound, an `i32`
`v` written only by a closing `v = v + 1`, and a cheap body whose every bounded access is the
pair the slack fact proves in each copy, a check of one named list at `v` under that list's
length (`ir_unroll.vl`). So a `while` with the same induction unrolls alike, and a loop no copy
would prove (a string's bytes, another bound, two lists) stays rolled, so no guard reappears.
The copies read `v + k` as temps.

`ir_bce` is the one proof site and runs at every rung, plain builds included. Its slack fact is
one general rule: `i < len - m` proves `i + k` for `k <= m`, on any loop with that shape,
hand-written or unrolled. It keys lists by variable or by a field or global path, which a field
store, a write of the root or any resize ends. It keeps outer facts through a nested loop that
ends none of them. Legacy's range proof (`rangeProvenIndex`) and copy slots (`urSlot`) are
deleted with `SRangeLoop`. Plain bytes move behind the behaviour and cost gates; byte identity
is not a gate. The coordinator ruled both questions, and lane COV-START built it.

## A record a set's dispatched calls judge at one field call is built at the closure rep (coordinator ruling, 2026-11-29) — D17917

A call through a set of named members judges its record arguments at each member's own calls
through the record's function field, the reader a direct call of a member uses
(`judgeSetMemberFieldCalls`, holes bound positionally as a set call binds a member's result). When
every member asks one instance the record is built there, and the elaboration keys each member at
the set's rep from the same binding (`elabSetMemberRepRows`). So a record whose function field only
dispatched calls reach is now built with a closure at that field, not stored as a tagged set's id:
`y2`'s module grows 506 → 607 bytes, with the same output. That is the named price; over the corpus
it moves 5 D17925 fixtures (+55 to +101 bytes) and no bench program.

The build and the tag decision must agree on that field's storage. Today the build runs first
(`pinSolve`, then `fnTagDecide`), and the decision reads the built closure type, so it does not tag
the field's set; `elabBuiltFieldTagged` (emit_elab.vl) asserts the agreement after the decision, over
the literals the per-member judgment built (another literal may hold a tagged member through an
adapter). The dependence is on phase order, which is fixed.
The storage stage of L2 S3.4d may revisit this once the tag decision's inputs are decided before
the build. Ruled by the coordinator, built by lane I8-PREP; the members-differ case stays loud
(D17941).
