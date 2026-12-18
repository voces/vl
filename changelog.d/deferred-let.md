## Type system (Track A)

- A `let` initialised from an element of a list that a later write still decides (`let y = w[0]`) now takes its type from that write instead of being refused, and a store to it is checked against that type; `refuseOpenElemLet` is deleted.
