## Type system (Track A)

- A write under an `is` guard the narrowing already decides now ends the outer narrowing when the written value is not a literal: the declared-type lookups read every live row at or below the top layer (D18790, partly).