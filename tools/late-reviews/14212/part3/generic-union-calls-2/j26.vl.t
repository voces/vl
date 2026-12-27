[ERROR]: operator '+' is not defined for string and i32 (the body of `it`)
  for c in 0 until 2 { print(it(mk(c))) }
                             ^~~~~~~~~
  at j26.vl:34:28
[ERROR]: operator '+' is not defined for i32 and string (the body of `it`)
  for c in 0 until 2 { print(it(mk(c))) }
                             ^~~~~~~~~
  at j26.vl:34:28
[ERROR]: expected i32, got string — `n` on line 29 has no annotation, so its literal defaulted to `i32`; annotate it: `let n: string = …` (the body of `it`)
  for c in 0 until 2 { print(it(mk(c))) }
                             ^~~~~~~~~
  at j26.vl:34:28
Found 3 errors. (type error)
rc 1
