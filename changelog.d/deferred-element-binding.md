## Type system (Track A)

- A `const` bound to an element of a list that a later write still decides (`const y = w[0]` before `w.push(2.5)`) now takes its type from that write instead of being refused: reads of it before the write wait on it, and `y + 1`, `y > 1`, `print(y)` and a call argument are typed once it lands. Any other use before the write keeps the old refusal.
