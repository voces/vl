# #14226 at 62e468018e: OK to merge (Opus 5.6)
A test tool, no compiler change. Compiler used: master bee98e0af.
- Same counts on every run: 192 programs, 0 differ in a second run beside two busy loops. 31 to 36 s.
- Not the same in another folder: every count changes with the length of the folder's name. From a folder of 111 characters master itself is red
  in five or more lines ("union in a list, module" 82,858 becomes 171,756; "overloads, line" 5,797 becomes 10,361). CI's folder never changes, so CI is steady.
  Repair: `cd $1 && vl build main.vl -o o.wasm`. For the programs 6, 7 and 22 that gives the same number from both folders (30,872 and 30,872), and lower ones,
  so the limits need measuring again.
- Real repeats turn it red. Two put in at once: `shapes.vl:membersOf` no longer keeps its answer (14 lines red), and `identity.vl:typeDigests` takes in the
  number of statements ("a function at the end" red, with the modules named). Batch 39's compiler, from before the repairs, is red too.
- The message says which program and how much, not what to do. Missing: that the limits are in scripts/both-cores/repeats.txt, and where to look (profiling-the-compiler.md).
- A line of repeats.txt whose name is no program's is passed over in silence.
