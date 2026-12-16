## Codegen, memory & runtime (Track B)

- **A trap's reason goes to stderr:** `as!`, `__trap__(msg)` and std preconditions hand their reason to a new `__trap_flush__` import; `vl run` writes it to stderr and `vl test` puts it in the failing test's report (diagnostics.md D6.1).
