## Type system (Track A)

- An integer `/` or `%` whose divisor is a constant equal to 0 is refused whatever the dividend (`a / 0`, `a % (0)`, `a / Z` with `const Z = 0`, `n /= 0`), where it warned and trapped at run time; the `divide-by-zero` warning keeps only a float `0.0` divisor (D18501).
