## `std:options`

- **Which clause admits it.** `std-design.md` D2 (a): reading a program's arguments is part of the
  language story `std:args` began. Asked for by #13025 (a user project's tooling hand-parsed
  `--name value`); in-tree scripts hand-parse too, but the first one looked at
  (`scripts/render-parse-census.vl`) has a `--list [name]` optional value this API does not
  take, so it is not ported.
- **Not in `std:args`.** `std:args` is a floor module: importing anything from it declares the
  argv host imports. `parseOptions` is pure list work that runs on any host, so it is a library
  module of its own and takes any `string[]`.
- **Each policy a half-parser would settle silently is a stated rule.** `--name value` and
  `--name=value` both; the value is the next argument even when dash-led (GNU `getopt_long`'s
  rule); `--` ends options; a name given twice, an unknown name, a flag given a value and an
  option without one are each an `OptionError`, never a drop or an overwrite. A repeated
  list-valued option is refused rather than collected: a list value is one argument the caller
  splits, and an `options: {[string]: string[]}` later would be a breaking change, so it is
  declined now. A spec naming one name as both kinds, or a name no `--name` can match, is a
  caller bug and traps.
- **`OptionError` follows std's error family** (`at`, `kind`, prose `msg`, as `Base64Error`,
  `HexError`, `DateError`), with `name` for the option. Not `IoError`: no errno applies.
- **The spec is a record**, not two `string[]` parameters a caller could swap.
