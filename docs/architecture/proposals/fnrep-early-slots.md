# FNREP R4-6: container slots and arrow-keyed value calls in the early decision

[Architecture](../README.md) › [FNREP](../fnrep/README.md) › [R4-6](../fnrep/r4-6.md) › slots and value calls

Status: design. Two pieces of R4-6 step 2a/2b, taken beside the early decision
(`compiler/fnrep_early.vl`, which keeps the walk, the mono pin and the delivery switch). They are
built against the early decision's interface: `fnrepEarlyParamRep(k, i)` and
`fnrepEarlyResultRep(k)` give `direct`, `tag`, `closure` or `""`; `fnrepEarlyUnite(a, b)` unites
two places; `fnrepEarlyExternal(place, why)` makes a place's class external. Each piece lives in a
file of its own and adds no arm to the frozen files.

## The one fact

Every place that holds a function value has one class, decided before mono, including a place
inside a container. A call through a place runs a member's instance keyed at that place's
signature, the one signature its class holds.

## Piece 1: container slots as places

- **Container classes.** A place whose type holds a function below a list element, a map value or
  a record field is a container place. Container places join classes by the moves the walk already
  draws for function places (an argument, a `let` or `=`, an arm, a `return`, a call's value). No
  new edge kind is added: the walk's place test widens from "holds a function"
  (`earlyHoldsFn`) to "holds a function at itself or at a slot".
- **Allocation sites are members.** A list, map or record literal is a container class's member,
  the way a lambda is a function class's member.
- **A slot is a place.** The slot at path `p` (a sequence of field names and the element step `[]`)
  of container class `C` is the place `S<root(C)>:<p>`. It is the same in every instance, because
  an allocation site is not per instance.
- **Slot moves.** A literal's element or field value moves into its slot. `xs[i] = v`, `r.f = v`,
  `xs.push(v)`, `m.set(k, v)` and a spread element move `v` into the receiver's slot. A read
  `xs[i]`, `r.f` or `m.get(k)` moved anywhere moves the receiver's slot there. A built-in callback
  method (`.map`, `.filter`, `.forEach`, `.find`, `.some`, `.every`) moves the receiver's `[]` slot
  into the callback's first parameter place. That last move is the one the 142 `.map` callback
  losses miss today: the walk notes the callback (`feSlotDecl`) and moves nothing.
- **Deferred slot resolution.** The walk records each slot move as a triple (container place,
  path, other place) without resolving it. After the walk, a fixpoint resolves each triple at
  `root(container)` and unites the slot place with the other place. A union of two container
  roots then unites their slots pairwise at equal paths, and a nested slot unites when its holder
  does. This is the rule the IR's walk already applies after the decision ("merges the classes'
  container slots"). Here it runs before mono, so there is one rule, applied earlier. No hook is
  needed in the union itself.
- **Escapes.** A container class reaching a place the decision does not choose (a host call, a
  spread into an unknown arity, a write through a `_` or unknown type) is external, and so are all
  its slots. A slot read whose receiver has no container place (a value of a type the walk does
  not track) makes the destination external, as the other-move fallback does today.
- **Supersedes** the early pass's "external only because it joins a slot" count (step 2b's work)
  and the slot half of the other-move fallback (`fnrep early external other-move member`,
  `index`). The legacy slot co-producers are not removed by this piece; their removal is R4-6
  step 3's. Those are the elaboration's `eplEdgeAt`/`eplUnion` slot classes and the check's
  `fnTagSlotJoins`/`fnTagSlotReaches`.
- **Acceptance.** The census's `fnrep early external slot` and `other-move member`/`index` rows
  fall. Its `differs` rows do not rise. The disjoint-set cells written to a list element, held in
  indexed list literals and held in a record field (r4-6.md, Acceptance) are composed, with no
  slot place external.

## Piece 2: a value call keyed at its callee's arrow

- **Rule.** A call through a function-holding place keys each member instance it reaches at the
  place's signature at that frame: its parameter types and result substituted at `k`. It is never
  keyed at the arguments' types. A class holds one signature (`fnrepDecideEarly` splits a root by
  signature), so every call through the class keys the members alike, and the class's storage has
  one ABI.
- **Where it binds.** The elaboration keys a call through a value from the argument types today
  (`elabCallInstFrom`, recorded by `elabValCallNote`, read by `instCallReachAt`). This piece
  replaces that key's input with the callee place's arrow. It is one rule for every value call,
  not a per-position arm. A call whose callee has no place (a call's result called at once, or an
  element read in place) keys at the callee expression's checked arrow, which is the same fact.
- **Against the early rep.** A `direct` class whose one member is not generic is called by name
  and keeps its own key. A `tag` or `closure` class keys every member at the class signature. A
  `direct` class whose member has a hole parameter also keys at the class signature, because the
  place's arrow is what the value is delivered at.
- **D18070.** `const v: (x: i32 | string) => i32 | string = deliver()` delivers the lambda at the
  annotated arrow, and `v(5)` keys `(x) => x` at `x: i32 | string`, so the lambda's parameter is
  a union box. The refusal `refuseMakerLambdaBoxDeliveries` is then deleted.
- **Not D19647.** D19647's repro holds no function value. A `match T` whose arms have different
  types is delivered to `const r: T`. It needs the match value's name, whose rows the match owns at
  each delivery (shape-walk.md, "A match's value"). This piece does not close it. It stays parked
  against R4-6's delivery enumeration, which is a row owner over type deliveries, not function
  places.
- **Order.** The early decision runs after the elaboration settles, and this rule changes the keys
  the elaboration makes. The arrow, however, is a checked type, not an early-decision output: the
  key reads `nodeTyIxOf(callee)` at `k`, which is known before the elaboration. `fnrepEarlyParamRep`
  is read only to assert that a `tag` or `closure` class's members were keyed alike. A mismatch is
  an internal compiler error, not a re-key.
- **Acceptance.** D18070's repro runs and prints `5` then `s`. So do the `return_inferred`
  annotated cell of `anon-lambda-param-two-types.matrix.vl` and the five cells of
  `maker-lambda-at-delivered-fn-type.matrix.vl`. `refuseMakerLambdaBoxDeliveries` and
  `compiler/check_maker_lambdas.vl` are deleted.

## Open questions for review

1. Piece 1 types container places by type shape. A container whose type names no function but
   whose slot is written one (a `_` element type) is not tracked and so escapes. Is that the right
   conservative default, or should such a slot be a place too?
2. Piece 2 changes the elaboration's key for value calls whose argument and parameter types
   differ. Other rows where a narrower key was relied on for a cheaper instance would move from a
   scalar parameter to a boxed one. That is sound and slower; is it acceptable, as r4-6.md step 2
   accepted tag-to-closure?
