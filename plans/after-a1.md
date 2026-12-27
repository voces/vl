# After gate A1: building the new core

Robert said to start on 2026-12-23 (22:09Z), with a first stop after about 15,000 lines and the two conditions under "Stop 1" below.

**The question.** Start building the new core in the repository, beside today's, one program built by one core or the other? The compiler grows before it shrinks.

**Recommendation.** Yes, with the first stop after about 15,000 lines, before anything old is touched.

## The first chapters

Each is one reviewed PR behind a switch that is off (`VL_CORE=new vl build`, not documented for users). Today's core stays the default, and no old rule moves.

| | Chapter | Adds | Done when |
|---|---|---:|---|
| 1 | Types and storage: what a type is, what fits where, how each type is stored | 3,000 | Its own tests pass, and its answers agree with today's compiler on the types the test programs use |
| 2 | The walk for numbers, strings, functions, `if` and loops, producing today's IR rather than text | 6,000 | Every test program inside that subset gives the right output, at today's speed or better |
| 3 | Lists, maps, sets, records and wider records | 6,000 | The random programs of these families: none wrong, and no refusal without a listed cause |
| **Stop 1** | | **15,000** | Both conditions below hold, and none of "What would make us stop" applies |
| 4 | Unions, `is`, facts, closures and function types | 8,000 | The same |
| 5 | Modules, std, start order | 7,000 | std's own tests pass |
| **Stop 2** | Gate A2 and B of the plan | **30,000** | 99% of covered programs right, none silently wrong |
| 6 | Errors: positions, wording, every program that should be refused | 15,000 to 40,000 | Gate D |
| 7 | Compiling the compiler itself | 5,000 | Gate C |
| 8 | The switch: old check, instancing, layout and emit code deleted in one change | minus 400,000 | Gate E |

Chapter 2 comes early because it tests the one part the throwaway version never tried: producing the present IR.

## Stop 1: Robert's two conditions

If either looks bad, the work stops there.

1. **Speed, measured against today's compiler.** Compile time, and the speed of the programs it produces, on the programs chapters 1 to 3 support. Same machine, same minute, several runs, plain and `-O`. The first numbers are taken at the end of chapter 2, not at the stop. Known so far: step 18 takes about 2 s for VL's parser where today's takes 1.2 s, and does less. Step 19 is 1.7 times slower again, because it expands each "some K" into its layouts when it joins types; the core must keep it as one member. The speed of its output was never measured.
2. **Reuse after an edit.** A working demo where a small edit reuses the unchanged modules without missing an error. What that needs, and how the demo is judged, is in `reuse/README.md`. It moves a small part of modules from chapter 5 into chapter 2, and asked for one more throwaway step before chapter 2, which is done and holds (`step19/README.md`).

## Lines while both cores exist

- Today: 530,000. At the peak, just before the switch: 590,000 to 630,000.
- The switch brings it to 185,000 to 260,000, the outside reviewer's range.
- Deletions in code both cores share go on as now. Rewrites of code the switch deletes stop.
- The health caps would block the growth, so this needs his agreement to count the new core's folder separately until the switch.

## What would make us stop

At any stop, one of these is enough:

1. The part built is more than half again as large as its line in the table.
2. A wrong output whose cause needs a new rule of the design, not a missing line, turns up for the second time in one chapter.
3. Producing the IR costs more than 10% in compile time or in the speed of the output.
4. Three chapters in a row miss their "done when" by more than a week's work.

The three reviews are the reason for the second point: each one found rules the design lacked. A design that still needs rules after chapter 3 is not ready to carry a compiler.

## How to fall back

- Before the switch: delete the new folder and the switch flag. Nothing old depends on either. The cost is the work, 15,000 lines at Stop 1.
- What stays useful after a fallback: the random generator, the new test programs, the spec answers, and chapter 1's "what fits where" in one place.
- After the switch: the last release with the old core stays available, and the change is one revert until the old code's files are edited again. So nothing else lands in those areas for two weeks.

## Smaller questions that come with it

- The new core can run some programs that today's refuses. Keep refusing them until the switch, so both cores agree? Recommended: yes.
- Errors in functions nothing calls: today they are reported, and the new core checks such a function with unknown parameters, which finds fewer. Recommended: keep that and report what it finds.
