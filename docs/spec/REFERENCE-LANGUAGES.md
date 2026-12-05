# Reference languages

The languages the `spec-reviewer` agent (`.claude/agents/spec-reviewer.md`) compares a spec
rule against. The owner may amend this list; the agent reads it on every run and does not keep
its own copy. Each entry says why it is here. A language with no reason should be dropped.

The links are where a review starts reading, not citations. A review cites the specific page
it read for each claim, or marks the claim "from memory, unverified".

Cloud sessions may not reach the documentation sites. The fetchable source is the same
documentation's source on `raw.githubusercontent.com`, which they can reach (`curl` it). Cite
the file read. Where it says "none found", only the site has the page.

## Primary: compared on every review

| language | why it is here | start reading at | fetchable source |
|---|---|---|---|
| TypeScript | VL's surface heritage: structural records, unions, literal types, `readonly`. A VL program should read the way a TypeScript reader expects, unless VL chose otherwise. | https://www.typescriptlang.org/docs/handbook/ | https://raw.githubusercontent.com/microsoft/TypeScript-Website/v2/packages/documentation/copy/en/handbook-v2/ |
| Rust | Soundness and numerics: fixed-width integers, no implicit widening, explicit casts, checked overflow, immutable bindings by default. | https://doc.rust-lang.org/reference/ | https://raw.githubusercontent.com/rust-lang/reference/master/src/ |
| Kotlin | Null safety, smart casts, the safe cast `as?`: the nearest mainstream model of VL's narrowing and nullable discipline. | https://kotlinlang.org/spec/ | https://raw.githubusercontent.com/Kotlin/kotlin-spec/release/docs/src/md/kotlin.core/ |
| Swift | Value types, optionals and optional chaining, copy-on-write collections: VL's value-semantics questions. | https://docs.swift.org/swift-book/ | https://raw.githubusercontent.com/swiftlang/swift-book/main/TSPL.docc/ |
| OCaml | Inference and variants: let-polymorphism, exhaustive `match`, polymorphic variants and structural object types. | https://ocaml.org/manual/ | https://raw.githubusercontent.com/ocaml/ocaml/trunk/manual/src/ |
| Zig | Integer widths, explicit layout, `comptime`: VL's flat records, numeric types and compile-time constants. | https://ziglang.org/documentation/master/ | https://raw.githubusercontent.com/ziglang/zig/master/doc/langref.html.in |

## Specialist: compared when the rule is in their area

| area | language | why it is here | start reading at | fetchable source |
|---|---|---|---|---|
| set-theoretic types, negation | Whiley | Flow-sensitive union, intersection and negation types checked by a verifier; the closest to VL's `is` and union narrowing done formally. | https://whiley.org/ | none found |
| set-theoretic types, negation | Ceylon | Unions and intersections as first-class types with a decidable subtyping, in a mainstream-shaped language. | https://ceylon-lang.org/documentation/current/spec/ | none found |
| set-theoretic types, negation | Elixir (new type system) | A gradual set-theoretic type system designed onto an existing dynamic language, with negation and `dynamic()`. | https://hexdocs.pm/elixir/gradual-set-theoretic-types.html | https://raw.githubusercontent.com/elixir-lang/elixir/main/lib/elixir/pages/references/gradual-set-theoretic-types.md |
| flow typing, narrowing | Typed Racket | Occurrence typing: the formal origin of type tests that refine a variable's type per branch. | https://docs.racket-lang.org/ts-guide/ | https://raw.githubusercontent.com/racket/typed-racket/master/typed-racket-doc/typed-racket/scribblings/guide/ |
| flow typing, narrowing | Flow | Refinements and their invalidation by writes and calls, which TypeScript deliberately leaves unsound. | https://flow.org/en/docs/ | https://raw.githubusercontent.com/facebook/flow/main/website/docs/lang/ |
| flow typing, narrowing | Crystal | Whole-program flow typing with union types inferred from assignments, compiled natively. | https://crystal-lang.org/reference/ | https://raw.githubusercontent.com/crystal-lang/crystal-book/master/docs/syntax_and_semantics/ |
| flow typing, narrowing | Luau | Gradual refinement types added to a dynamic language, with explicit rules for what ends a refinement. | https://luau.org/typecheck | none found |
| reference capabilities, readonly | Pony | Reference capabilities (`iso`, `val`, `ref`, `box`): read-only views versus immutable values, stated in the type. | https://tutorial.ponylang.io/reference-capabilities/ | https://raw.githubusercontent.com/ponylang/pony-tutorial/main/docs/reference-capabilities/ |
| reference capabilities, readonly | D | Transitive `const` versus `immutable`: the cost of deep versus shallow read-only. | https://dlang.org/spec/const3.html | none found |
| numeric promotion | Julia | Explicit promotion rules between numeric types, defined in the library rather than the compiler. | https://docs.julialang.org/en/v1/manual/conversion-and-promotion/ | https://raw.githubusercontent.com/julialang/julia/master/doc/src/manual/conversion-and-promotion.md |
| numeric promotion | Go | No implicit numeric conversion, and untyped constants that adopt a type at use: VL's literal adoption. | https://go.dev/ref/spec | https://raw.githubusercontent.com/golang/go/master/doc/go_spec.html |
| error messages | Elm | The reference for refusals that name the contract and the fix. | https://elm-lang.org/news/compiler-errors-for-humans | none found |
| error messages | Roc | Elm's diagnostic style carried into a language that compiles, runs and reports partial programs. | https://www.roc-lang.org/tutorial | none found |
| records, row types | PureScript | Row-polymorphic records: open records typed by the fields a function uses. | https://github.com/purescript/documentation/blob/master/language/Records.md | https://raw.githubusercontent.com/purescript/documentation/master/language/ |
| records, row types | Roc | Structural records with open and closed rows and tag unions, inferred. | https://www.roc-lang.org/tutorial | none found |
| effects | Koka | Row-typed effects and handlers, inferred: the reference for an effect system VL might grow. | https://koka-lang.github.io/koka/doc/book.html | https://raw.githubusercontent.com/koka-lang/koka/dev/doc/spec/book.kk.md |
