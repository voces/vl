[ERROR]: cannot infer type parameter `T` in this call to `apl`: its argument is `string[] | i32[]`, and each member would bind `T` differently — hand it one member, with `as!` or a copy under an `is` test
  function lz(c: i32): boolean { return glen(mk(c)) > 2 && glen(mk2(c)) > 1 || apl(mk(c), (x) => 1) > 5 }
                                                                               ^~~~~~~~~~~~~~~~~~~~
  at j19.vl:28:78
Found 1 error. (type error)
rc 1
