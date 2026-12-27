# lookup: which function a name means

Random programs in which every function prints its own name (`c12`), so a call that reaches the wrong one shows. The answers come from docs/spec alone ([rules.md](rules.md), as code in `model.vl`); no compiler takes part. What the spec left open is in [open.md](open.md) with the settled answers, which the rules follow. Built in C134.

Copy the folder to a local disk first.

```sh
vl build look.vl -o look.wasm
vl run look.wasm -- run --seed 1 --count 2000 --chapter 2 --cmd "env VL_CORE=new vl run"   # the new core
vl run look.wasm -- run --seed 1 --count 2000 --skip "$(cat skip-today.txt)"               # today's compiler
vl run look.wasm -- run --seed 1 --from 158 --count 1 --shrink 1                           # reduce one failure
vl run look.wasm -- edits --seed 1 --count 300 --skip "$(cat skip-today.txt)"              # before and after an edit
```

- Draw i gives `p<S>_<i>`; `t…`, the same with changes that must not matter (imports in another order, a module nobody uses, types spelled out, a file split in two); and `x…`, with one call that must be refused, on the line marked `//!`.
- `--chapter N` keeps to what chapter N of the new core can run: **2** numbers, strings, `boolean`, plain calls, methods, renamed imports, generics; **3** records, lists, maps, sets, operators, getters; **4** unions, literal unions, nullable parameters, closures, function fields; **5** (default) one name for several kinds, std's methods, re-exports, types kept private.
- `--skip a,b` leaves out groups by the tags a report prints (`method/imported-far/gen/ann/list`); `a:b` needs both parts. `--no-refuse`, `--no-twin`, `--mods N`, `--size N`, `--only TEXT`, `--drops`, `--compiler WASM`, `--base verdicts.tsv` as in `../README.md`.
- `edits` adds, removes or renames one function and builds again over the same cache. `../../stop1/run.vl --only lookup` runs it on a build command.
- `--cmd` gets one file, prints the program's output, and writes to stderr only when it refuses.
- About 3,800 programs a minute on 4 cores with today's compiler.

## How far to trust it

- **Six faults planted** in copies of today's compiler (`faults/mk.py <repo> <out> <name>`), seed 41, 800 draws, measured before the open lookups were added to the generator. All show:

| Fault | Verdicts that differ |
|---|---|
| the first overload always wins | 432 |
| the first import of a name wins (import order decides) | 55 |
| the built-in comes before a function in scope | 175 |
| any getter of the name is taken | 63 |
| a hole uses the file's own `toString` | 6 |
| a private function is found beside a type | 3 |

- The last two are the thinnest: run at least 2,000 draws.
- **Today's compiler** without the groups in `skip-today.txt`: 3,578 of 3,586 right (seed 10, 1,200 draws). The other 8 belong to the faults below.
- **Faults found**, all in `tests/cases/known`: D21030 to D21034, D21090 to D21101. Six give a wrong answer with no error (D21031, D21032, D21033, D21095, D21111, D21112). D21110 to D21112 came from the open lookups.
- **Limits**: receivers are typed as written, so narrowing by `is` is not covered. No `i64`, `f32` or small integers. Operators are `+`, `-` and `[]` only.
