## Evaluation order is SOURCE order, for every expression list in the language (2026-09-03) — D1510, BUILT

### A method call's receiver is its first operand (coordinator ruling, 2026-12-05) — STACK, step S2c of the stackify plan

**Amends the section above.** In `x.f(a)` the receiver `x` is evaluated before any argument, for
the compiler's storage operations (`push`, `set`, …) as for a declared method, so an argument that
writes the receiver's variable or place does not change which value the call acts on. D1510 named
argument lists but not the receiver; E11.2 already makes the receiver position 0, and D3756,
D18088 and D18090 already took receiver-first as their target, so this states the order that
position implies.

**Prior art.** Rust (operands left to right, the method call among them), Kotlin (the explicit
receiver first, then the arguments), JavaScript and Python read the receiver first. Go leaves a
variable read unordered against calls, and OCaml leaves application order unspecified. Swift's
mutating method starts its access to `self` after the arguments. VL joins Rust, Kotlin and
JavaScript because a VL list is a reference: the call acts on the value the receiver denoted when
it was read.

**The door is one-way:** reading the receiver after its arguments would change what `xs.push(f())`
acts on when `f` writes `xs`. A list push's late-receiver plan (`pushLateRhs`) still reads it
after the value where the argument holds a `.pop` (D18560); the stackify page's push exception
(`skPushReads`) is deleted when that plan follows this order.
