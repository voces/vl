# A fact about `.length` outlives the call or store that changes the length (master's core, at least since batch 29)

Found 2026-12-26 16:18Z by the second reviewer while reading #14172; older than that PR and than #14168.
Builds: batch 29 (a3a73d6b), master 0e234227, #14168's head all answer alike. Today's compiler never narrows
`.length` and refuses each program (`two`: expected 2, got i32).

| program | what it does after `if x.length == 2` | new core prints |
|---|---|---|
| L1.vl | `m.delete("a")` on the same map, then `const two: 2 = m.length` | 1 |
| L2.vl | `xs.pop()` on the same list | 1 |
| L3.vl | `ys.push(1)` through another name of the list | 3 |
| L4.vl | `o["c"] = 3` through another name of the map, then `match m.length { 2 => "two" }` with no `_` arm | two (length is 3) |
| L5.vl | `o.add("z")` on a set | 3 |
| L6.vl | `o.delete("a")` through another name of the map | 1 |

A value of literal type `2` holds 1 or 3, and a `match` with one arm counts as covering every case. No alias is
needed (L1, L2). Nothing ends the fact: neither the method call nor the keyed store.
