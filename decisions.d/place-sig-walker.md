## Function place classes are a check-time fact with one producer (`place-sig`) — FNREP-9

### Amended by the step-1 walker (2026-12-05)

- Module boundary: checking runs over the merged program, so the walker cuts every move between two
  modules, replacing the seeded boundary above. An imported or exported binding, an exported
  function's parameter, and what an imported function is handed and returns are opaque, and an
  imported function's body is not walked. A module's sets then depend only on its source and its
  imports' interfaces, and the cache keys do not change.
- Instance identity is the callee with the closed key the instance-key shadow gives its call
  (`ikKeyIn`), the notion INST uses. A call relative to its enclosing declaration is keyed inside
  the instance walking that declaration, with that instance's binding, as the shadow composes it;
  a nested declaration's instance is also per instance of its enclosing frame, so a capture reads
  the binding of the frame that declares it. An instance the check leaves open is not guessed, and
  what it is handed or returns is opaque.
- A value no move gives a place is opaque, never empty, so a move the walker misses costs precision
  and never correctness.
- A method call's callee is the checker's (the banked member-call rung, else its member order on
  the receiver), never a second rule by name.
- A built-in moves values by its declared signature (`builtinSigOf`). An argument whose parameter
  is the element joins the elements, and a result that is the element or a list of it reads them;
  a `map` or `filter` callback takes one element. Any other argument or result, up to `| null`, is
  opaque, as is a built-in with no stated signature; a bare one handed nothing returns a fresh
  value. A spread delivers its argument's elements, at every position.

**Ruled by** the coordinator (2026-12-05): the module cut and instance identity on FNREP-9's walker
plan, the callee and built-in rules on the walker's architecture review. The owner may overrule.
