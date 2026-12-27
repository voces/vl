# Random programs, mistakes and edits for chapter 2

Numbers, strings, functions, `if`, loops and modules. The answers come from a small checker and
evaluator that follow docs/spec and use no compiler.

    cp -r tools/core-tests/chapter-2 /tmp/ch2; cd /tmp/ch2
    vl build run.vl -o run.wasm; vl build edits.vl -o edits.wasm
    vl run run.wasm -- run --seed 1 --count 1000 --shrink 5 --cmd "env VL_CORE=new vl run"
    vl run edits.wasm -- --edits 250 --seed 1 --new "env VL_CORE=new vl build"

## Programs (`run.vl`)

Draw i of a seed gives `p<seed>_<i>`, with the output it must print, and `x<seed>_<i>`, the same
program with one mistake, which must be refused on a line the model names. Every third one has 2 to 8
modules.

- `--skip a,b` leaves out kinds of code. A core with only numbers and functions:
  `--skip strings,floats,holes,recursion,defaults,loops,ifs,modules,tail,order,traps`. Then drop
  names as they start to work. `holes` are parameters with no type, `order` puts statements above
  the declarations they use, `tail` calls 200,000 deep, `traps` programs that stop.
- `--no-refuse` leaves out the mistakes. `--mods N` fixes the number of modules, `--size N` the
  number of statements (14).
- `--base verdicts.tsv` of another run of the same seed, count and skips shows only what differs. Run
  today's `vl` first: it gets about 2 in 100 wrong (known cases).
- `--shrink K` reduces one program of each of the first K groups of failures.
- `show --seed S --from I` prints one draw and its answer. `--out DIR` holds everything.
- `--compiler x.wasm` and `--flags` run another compiler in today's `vl`, many programs at a time.

## Edits (`edits.vl`)

Each program of 3 to 10 modules gets 5 to 20 edits: a body, a statement added or dropped, a signature,
an export removed or renamed, a mistake put in and taken out, a new module, comments and blank lines,
imports. After each the compiler builds `main.vl -o out.wasm` with `VL_CACHE_DIR` set, and the output,
or the line of the error, must be the model's. No build from nothing takes part, so it also sees what
both builds get wrong. It exits 1 on a failure and keeps the program before and after.

`--until PLACE` stops at the first failure whose message holds the word. For four cores start four with
different seeds and `--work` folders.

## Files

`ast.vl` trees and their text, `check.vl` types and errors, `eval.vl` answers, `gen.vl` programs,
`mistake.vl` mistakes, `edit.vl` edits, `shrink.vl` smaller programs, `run.vl` and `edits.vl` the
commands. When `check.vl` cannot decide a program it says why in `vague`, and the program is dropped.

## How far to trust it

- **The model** agrees with `scripts/oracle` on 682 of 700 single-file programs; the oracle can't read most of the rest.
- **Six faults planted in copies of today's compiler and its cache**, all caught (`faults/mk.py` holds the four compiler patches, `tools/stop1/fault.vl` the other two):

| Fault | Shows |
|---|---|
| `i32` widened to `i64` without its sign | within 100 draws |
| `<=` on floats compiled as `<` | 1 draw in 300, so run 2,000 |
| one-letter names of two modules shared | within 200 draws |
| imports run in reverse | within 200 draws |
| an old module kept after an edit | edit 108 |
| an error missed after an edit | edit 111 |

- **Speed**: about 2,450 programs a minute on 4 cores from a cold cache, today's compiler, batched.
- **Today's `vl`** (d8c3ff44, seed 35): 3,120 of 3,197 right. The rest are valid programs it refuses, most of them un-annotated functions nothing calls (D21047, D21050). It prints no wrong value there; rarer seeds show D21023 to D21028.
- **Not decided by the model**, so never drawn: an `f32` stored in a float `let`, a `let` from a choice of constants in arithmetic, `1.0 / -0`.
- **Limits**: no records, lists or function values, no import cycles, no `std:` imports.

## reuse/: edits on the new core itself

Copy `reuse/` to `tools/zz/` in a checkout (never commit it) and start from there; `run/*.sh` show how, with paths of the thread that wrote them. Each builds the core in, walks a program, edits it and compares a build that takes from the one before with a fresh one, byte for byte.

- `fz6.vl`, `fz7.vl`, `fz8.vl`: random edits over three modules (functions, shared variables, lists). `<seed> <runs> 0`; the last line counts the edits, and `different` has to be 0. 2,100 runs take about a minute.
- `reuse2.vl` (`rv.sh`): the same with programs of `gen.vl`.
- `out8.vl`: three-module programs printed by both compilers. It can draw a program that never ends (seed 99700, number 49), so run each under `timeout`.
