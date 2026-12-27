[ERROR]: not all code paths return a value in 'lz' — add a `return`, or annotate the return type `| null` to fall through
  function lz(c: i32): i32 { return glen(mk(c)) > 2 && glen(mk2(c)) > 1 || apl(mk(c), (x) => 1) > 5 ? 1 : 0 }
                           ^~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
  at j18.vl:28:26
[ERROR]: expected the statement to end but found `?` — a choice between two values is `if c { a } else { b }`, and a type that may be absent is `T | null`
  function lz(c: i32): i32 { return glen(mk(c)) > 2 && glen(mk2(c)) > 1 || apl(mk(c), (x) => 1) > 5 ? 1 : 0 }
                                                                                                    ^
  at j18.vl:28:99
Found 2 errors. (parse error)
rc 1
