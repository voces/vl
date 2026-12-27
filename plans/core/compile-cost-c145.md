# What the new core costs to compile (C145, step 0, master ebe24a4f1, 2026-12-24)

Guest fuel in billions, one compiler (master's), building three entries.

| entry | check | build | over plain |
|---|---|---|---|
| `entry.vl` | 101.49 | 179.08 | |
| + the code generator's door (`unitMake`, `unitMap`; 1,867 lines with core_build) | 105.89 | 187.96 | +5.0% |
| + the core (9,365 lines) | 114.51 | 205.30 | +14.6% |

The 34% was measured before #13971's own two fixes (`esCloseCycle`, `tyHasTyVar`). Its body gives the same 205.3 after them.
Wall time of the build, two runs each, noisy: 74 and 67 s without, 79 and 92 s with.
Output grows by 3.6%.

## Where the 26.2 billion go

| cause | billions | of the build |
|---|---|---|
| First generic function in the program, whatever it does (three lines are enough) | 5.07 | 2.8% |
| First named function passed as a value (build only) | 3.45 | 1.9% |
| First string interpolation | 1.33 | 0.7% |
| The three together (the first two overlap) | 6.43 | 3.6% |
| The door's and the core's own code | 19.8 | 11.0% |

Free on first use: `.map` with a callback, a callback parameter, a record with a function field, `join` of std:str.
First use of a std generic (`includes`, `some`) costs what any generic costs.

First generic, by function (inclusive, they overlap): `scopeTyAt` 2.2, of which `elabTyRecorded` 1.6 (every read of every function asks whether an instance recorded it); `elabCallOwnersBuild` 0.94 (a walk of the whole program); `elabBankCap` 0.75.

Own code, by function (inclusive, they overlap): `elabOneAt` 2.0, `checkInitOrder` 2.0 (from the door), `irShadowBuild` 1.4, `substTyDeep` 1.4, `psClose` 1.3, `ufcsCallTy` 1.2, `instFrameCheck` 1.2, `bodyStmtsWalk` 1.2, `crwVisit` 1.1. None is over 1.2% of the build.

## Why its own code costs 9.7% at about 2% of the lines
It has four times as many arrow functions per line as the rest of the compiler (65 against 16 per 1,000 lines), and it hands many of them to generic functions over its large recursive types. Each such call substitutes the whole type (`substTyDeep` 1.3, `ufcsCallTy` 1.2), each instance is walked and built again beside its template (`elabOneAt`, `irShadowBuild`, `instFrameCheck`, 1.2 to 1.4 each), and each arrow function has its body walked for captures and places (`psClose` 1.4, `bodyStmtsWalk` 1.2, `crwVisit` 1.1). All of these are near zero without the core. Calls per line, `match` and line length are as in the rest. (`callers.vl` in the tools shows who calls a function.)

## By file (check only, each file with all it imports)
table 106.09, code 106.19, shapes 106.46, fits 108.32, deliver 108.67, storage 108.69, joins 108.71, annotations 109.01, record 109.48, unit 110.47, stmts 113.39.
The largest single steps are `fits` with `types` (864 lines, 1.9) and `stmts` with the files only it needs.

## What a form costs (thousands of fuel per small function, build, less an empty one)
| form | cost |
|---|---|
| `for` loop with a test | 370 |
| own generic function | 500 |
| `xs.includes(x)` | 680 |
| `xs.map(f)`, `xs.filter(f)` | 1,070 |
| `is` chain or `match` over three records | 1,000 to 1,050 |
| own function with a callback | 1,150 |
| `some`, `every` of std:array, callback parameter annotated | 1,730 |
| the same, not annotated | 2,040 at 200 uses, 3,680 each from 200 to 800 |

## A fault of today's compiler
A callback without a parameter annotation given to a generic function costs more the more such calls the program has: `elabBodyCallsGeneric` copies every solved call of the program and searches the callback for each. 800 of them take 4.04 billion to build, 2.80 with annotations. Walking the callback once instead gives 2.80 for both, with the same bytes. Landed with C145.
In the core it costs 0.2 billion today.

Tools: tools/c145/ (`forms.vl` generates the forms, `diff.vl` compares two fuel profiles by function).

## When the rule about generics ends (C154)
Files that `compiler/entry.vl` reaches hold no first use of a generic list method or a string hole, because the first generic instance makes four passes of today's emitter ask about every node (2.6% to 4.2% of the self-compile; the second costs 0.001%). The rule goes when today's instancing goes, at the switch (CORE-7). `compiler/core/`, std, scripts and tests are free of it already. Table: handoffs/C154.md.
