# T2.5 in the oracle: a static use-join pass (2026-11-30)

Approved by the coordinator on 2026-11-30 as project A + C of the oracle lane.

## Problem

The oracle (`scripts/oracle/`) typed an unannotated literal binding when it was first read. The slot held a
`Lit`, and every read saw the default. VL types the binding by all its uses (types.md T2.5, D3246,
D3343). Twenty tests/cases cells diverged on that one gap, in four ways:

- **(a) Scalar literal bindings.** Their deliveries and stores type them, through copies.
  `let y = 5; y = 3000000000; take64(y)` makes `y` an `i64` from its declaration on.
- **(b) List-literal bindings.** Their deliveries type them.
- **(c) Literal arguments joined with typed ones.** A literal argument joins the typed arguments beside it to bind `T`
  (D3541, D16205, D3618). The destination binds `T` structurally (D3539).
- **(d) Literals through a hole parameter.** A literal handed through a hole parameter is typed at the callee
  parameter it reaches (D3225, D3226).

## Design

The pass is the checker's rule read off the AST. It adds no checking: the oracle still assumes
checked input, and never refuses a T2.5 conflict.

1. **Candidates** (`t25.ts`). A candidate is an unannotated `let` whose initialiser is one of:
   - a constant tree;
   - a bare read of another candidate, or of a literal `const`;
   - a list literal of constant trees (step S2).
2. **Bounds.**
   - Deliveries bound it from above, so it takes the narrowest type every delivery takes. A binding
     delivered to both `i32` and `i64` stays `i32`. A delivery is any of:
     - a typed parameter of a callee the pass or the interpreter can name;
     - an annotated binding;
     - a declared return;
     - a field or element at a declared type;
     - a store into a typed place.
   - Stores bound it from below:
     - a decimal literal outside `i32`;
     - a typed value's kind;
     - an arithmetic tree's typed operands.
3. **Ties.** These give the bindings involved one type (D3343, D3387):
   - a copy;
   - a store of another candidate, through operators and integer or float intrinsics.
4. **Exclusions.**
   - Operands do not retype the binding. A use of the other kind converts at the use.
   - A stored value that reads an untyped parameter or a loop variable is typed per call, so the
     pass leaves it to the interpreter.
5. **Use.** A binding nothing constrains, or one that settles at its literal's default, keeps the
   interpreter's reading exactly. Only another type is applied, as the binding's declared type when its `let` runs.
6. **Cache.** One pass per block body. A `let`'s uses all lie inside its block.
7. **(c) in `callBind`.**
   - A constant at a bare `T` adopts the typed arguments beside it.
   - An integer constant `i32` cannot hold widens `T` to `i64`.
   - A float constant beside an integer `T` leaves `T` unbound.
   - `dstBindLits` unifies the declared result against the destination structurally.
8. **(d) at hole-parameter binding.** When `callFn` binds a hole parameter to a `Lit`, the same pass
   runs for that parameter over the callee body. Callee names resolve through the call's bound
   arguments. Results are cached per (declaration, Fn declarations bound to its hole parameters).

## Steps and grading

Each step is graded on three checks:
- a tests/cases per-case diff with no AGREE lost;
- the distilled corpus, with no new disagreements;
- a quiet interleaved A/B of the `oracle adoptions` gate row against the ~95 CPU-s ceiling, investigating above 90.

The steps:
- **S0.** (c) and the structural destination. 4 cells.
- **S1.** The scalar pass (a). 8 cells.
  - Two cells (a) named are filed elsewhere. One is per-call pin typing (D16293), which goes with (d). The other is a record literal field typed by a later view (D3339).
- **S2.** The cells (b) named turned out not to be list-literal use-joins. A list stored into a
  `readonly` list binding is a live view of it, read at the binding's element type, whether the
  source is a fresh literal or a typed list; the assignment yields its right side (D2411, D2394).
  It is never a converted copy: a typed source written after the store shows through the view.
  The parser keeps `readonly` on a list type as a flag. The control aliases a list, stores it into
  a readonly place and mutates it through the alias, from an untyped literal and from an `i32[]`;
  the oracle prints what VL prints. The third cell was a dead `??` default over a parameter
  pinned at a never-null number (D9870, D9910, D9914).
- **S3.** Hole-parameter literals (d). The cache hit rate is reported across tests/cases with the
  cost; a low rate means the key is wrong.

## Results

All four steps landed with no AGREE lost and the distilled corpus unchanged; tests/cases went to
one DISAGREE and one UNSOUND, both other mechanisms (D2666, D3339).

- S1 corrected step 2 in practice: a binding delivered to both `i32` and `i64` stays `i32` (the
  narrowest every delivery takes), and an integer literal binding joins a float stored into it
  (D16293).
- S3's cache over tests/cases: 4239 hits and 3690 misses; 109 misses (3%) repeat an answer
  another key already gave for the same parameter, so the key is not too fine. The misses are
  first calls, since each case parses afresh. The use-join pass read 13044 bodies once and 18
  again per call (`oracle.ts cases --t25-stats`).
- Cost: the `oracle adoptions` row, after one warm-up run per arm excluded in both, measured 80.3
  CPU-s on master and 81.4 with S0-S3 (medians of 3 interleaved runs).
