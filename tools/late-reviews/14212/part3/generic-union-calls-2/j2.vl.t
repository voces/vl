[ERROR]: cannot infer type parameter `T` in this call to `apl`: its argument is `string[] | i32[]`, and each member would bind `T` differently — hand it one member, with `as!` or a copy under an `is` test
    print(apl(mk(c), (x) => {
          ^~~~~~~~~~~~~~~~~~~
  at j2.vl:30:9
Found 1 error. (type error)
rc 1
