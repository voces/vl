## Type system (Track A)

- A write, literal or not, under an `is` guard the narrowing already decides now ends the outer narrowing: the row lookups read every live row at or below the top layer (D18790).
