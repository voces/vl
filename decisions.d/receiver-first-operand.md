## Evaluation order is SOURCE order, for every expression list in the language (2026-09-03) — D1510, BUILT

### A method call's receiver is its first operand (coordinator ruling, 2026-12-05) — STACK S2c

**Amends the section above.** In `x.f(a)` the receiver `x` is evaluated, and a variable receiver
read, before any argument, for the compiler's storage operations (`push`, `set`, …) as for a
declared method. D1510 named argument lists but not the receiver; E11.2 already makes the receiver
position 0, so this states the order that position implies. JavaScript, Python, Rust, Go and
Swift all read the receiver first. The alternative, reading it after its arguments as a list
push's legacy plan may (`pushLateRhs`), lets `xs.push(f())` act on a list `f` stored, which no
reader of the source expects. The compiler and the oracle already agree on the spec's examples;
the stackify page's push exception (`skPushReads`) is deleted by building this order.
