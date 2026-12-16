## Self-hosting & modules (Track H)

- `root:lib/geo` imports a module by its path from the project root, the nearest directory holding an empty `vl.json` or a `.git`; `--root=<dir>` gives a scratch script outside a project one, on every compiling command. The editor resolves specifiers through the compiler (#13025).
