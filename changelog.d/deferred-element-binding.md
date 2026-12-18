## Type system (Track A)

- A `let` or `const` initialised from an expression over an element of a list that a later write still decides (`const y = w[0]`, `const s = w[0] + 1`, `let b = if … { w[0] } else { 0 }`) now takes its type from that write instead of being refused; a function's return keeps the refusal.
