[ERROR]: cannot infer type parameter `A` in this call to `two`: its argument is `string[] | i32[] | f64[]`, and each member would bind `A` differently — hand it one member, with `as!` or a copy under an `is` test
  for c in 0 until 3 { for d in 0 until 3 { print(two(three(c), three(d))) } }
                                                  ^~~~~~~~~~~~~~~~~~~~~~~
  at j28.vl:33:49
[ERROR]: a string[] | i32[] | f64[] cannot be delivered as A[] here: a handle to it reaches n on line 49 of std:fmt, which this check cannot follow. A record is shared, not copied, so a wider value stored through the A[] would sit in the string[] | i32[] | f64[] it came from. Pass a fresh copy, or drop the write
  for c in 0 until 3 { for d in 0 until 3 { print(two(three(c), three(d))) } }
                                                      ^~~~~~~~
  at j28.vl:33:53
[ERROR]: a string[] | i32[] | f64[] cannot be delivered as B[] here: a handle to it reaches n on line 49 of std:fmt, which this check cannot follow. A record is shared, not copied, so a wider value stored through the B[] would sit in the string[] | i32[] | f64[] it came from. Pass a fresh copy, or drop the write
  for c in 0 until 3 { for d in 0 until 3 { print(two(three(c), three(d))) } }
                                                                ^~~~~~~~
  at j28.vl:33:63
Found 3 errors. (type error)
rc 1
