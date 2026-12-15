## Codegen, memory & runtime (Track B)

- **D19617 closed:** a list store or read in a loop whose value or index holds `&&`, `||` or `??` (`m[g] = a[g] && b[g]`) now runs instead of an internal compiler error, and an emit failure names the line being lowered (#13025 V-009).
