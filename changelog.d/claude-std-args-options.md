## CLI (Track C)

- **`std:args` long options:** `parseOptions(args, { flags, options })` reads `--flag`, `--opt value` and `--opt=value`, keeps positionals in order, honours `--`, and answers an unknown, missing, doubled or misplaced value as an `OptionError` (#13025).
