## Type system (Track A)

- A `const` bound to an element of a list that a later write still decides (`const y = w[0]` before `w.push(2.5)`) now takes its type from that write instead of being refused; other uses before the write keep the old refusal.
