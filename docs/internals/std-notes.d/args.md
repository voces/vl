## `std:args`

- **Which clause admits it.** `docs/internals/std-design.md` D2's INVENTORY clause — "what
  the LANGUAGE story needs to be complete without third parties … fs/io/args once WASI
  lands", which names it outright — and NOT "a consumer in the tree", because there is
  none yet; converting `fuzzgen.vl`'s sed-rewritten flags is the FOLLOW-UP, not the
  warrant. `std-api-review.md` §2's last bullet is the criterion that asks.
- **Why `programArgs` and not `args`.** VL has no namespace import, and a module that both
  imports and declares a name is a HARD PARSE ERROR, so an export `args` would make
  `const args = args()` refuse to compile; `argv` promises the C layout this floor lacks.
  It is not `self`-first because argv has no receiver. It answers a LIST rather than
  `argCount()` + `argAt(i)` so that `string[]` reaches the generic surface, where an index
  protocol composes with nothing.
- **`parseOptions` settles each option policy in the open.** Asked for by #13025 (a user
  project's tooling hand-parsed `--name value`). Each policy a half-parser would settle
  silently is a stated rule: `--name value` and `--name=value` both; the value is the next
  argument even when dash-led (GNU `getopt_long`'s rule); `--` ends options; a name given twice,
  an unknown name, a flag given a value and an option without one are each an `OptionError`,
  never a drop or an overwrite. Not here: short `-x` forms and clustering (a `-x` stays
  positional), typed values (`std:fmt`'s parsers are the next step), defaults (`?? "v"` on the
  map read), and generated help. The spec is a record, not two `string[]` parameters a caller
  could swap. `OptionError` is a new type, not `IoError`: no errno applies.
- **Not here, each for a reason.** No bytes accessor and no lossy variant: every
  `std:fs` entry takes `path: string`, so non-text argument bytes could not open the file
  they name. No environment, exit code, program name or stdin.
- **The failure arm is currently unreachable.** The floor hands over `u8[]` and a POSIX
  argument is any NUL-free byte string, but both Rust hosts read `std::env::args()`,
  which panics before VL is instantiated. `programArgs` ships fallible anyway because
  widening a return type later is the breaking change std has no deprecation story for.
- **`Utf8Error` is BORROWED, not invented.** One failure domain; a new
  `ArgError = { code: i32, msg: string }` would be structurally identical to `std:fs`'s
  `IoError`. The re-export costs no host imports — measured, the import section stays
  at three, all called. Same mechanism `compiler/emit_base.vl` uses to republish seven
  type names from `typecheck.vl`.
- **The one `__trap__` rests on a `std:fs` FLOOR INVARIANT.** The empty-argument branch
  traps when `__fs_errno__()` is non-zero, and that is unreachable at both hosts ONLY
  because `__args_get__` zeroes the shared errno cell on success. `PROGRAM_ARGS` being
  immutable does not guard it: the adversarial case is a dirty cell left by an unrelated
  failed `std:fs` call followed by a legitimately empty argument. Cross-module coupling
  of this kind is what `std-api-review.md` §3's last bullet asks about.
- **A host wart the module cannot see.** `vl run p.vl -v x` delivers ONE argument,
  because the host discards unknown dash-led tokens with no diagnostic, while
  `vl run p.vl -- -v x` delivers both. Nothing in std can tell a dropped argument from
  an un-passed one. Pinned by `tests/vl/std_args.test.vl` (#1818).
- **The error is written where it is returned.** A struct produced by a CALL and flowing
  into a union position does not lower at this head, so `programArgs` re-spells the
  `Utf8Error` as a literal rather than forwarding `s`. `std:fs` records the same
  constraint.
