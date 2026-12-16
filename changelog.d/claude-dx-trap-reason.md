## Codegen, memory & runtime (Track B)

- **A trap's reason goes to stderr:** it ends at a new `__trap_flush__` import, declared only by a module with a reasoned trap; `vl run` writes it to stderr, `vl test` reports it, and an embedder supplying imports supplies it for such a module (D6.1).
