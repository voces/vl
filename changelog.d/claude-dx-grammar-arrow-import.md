## Parser (Track G — complete)

- `= >` with a space is refused as the arrow, which is the one token `=>` (L9.1, D18503), and an `import` after a top-level statement is refused, since imports run before the module's code (M3.4, D18529).
