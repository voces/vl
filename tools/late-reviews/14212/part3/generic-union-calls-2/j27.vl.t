[ERROR]: cannot infer type parameter `V` in this call to `vals`: its argument is `Map<string, i32> | Map<string, string>`, and each member would bind `V` differently — hand it one member, with `as!` or a copy under an `is` test
  for c in 0 until 2 { print(vals(m2(c)))
                             ^~~~~~~~~~~
  at j27.vl:43:28
[ERROR]: a Map<string, i32> | Map<string, string> cannot be delivered as Map<string, V> here: a handle to it reaches k on line 39, which this check cannot follow. A record is shared, not copied, so a wider value stored through the Map<string, V> would sit in the Map<string, i32> | Map<string, string> it came from. Pass a fresh copy, or drop the write
  for c in 0 until 2 { print(vals(m2(c)))
                                  ^~~~~
  at j27.vl:43:33
[ERROR]: cannot infer type parameter `V` in this call to `getk`: its argument is `Map<string, i32> | Map<string, string>`, and each member would bind `V` differently — hand it one member, with `as!` or a copy under an `is` test
    const g = getk(m2(c))
              ^~~~~~~~~~~
  at j27.vl:44:13
[ERROR]: a Map<string, i32> | Map<string, string> cannot be delivered as Map<string, V> here: a handle to it reaches n on line 49 of std:fmt, which this check cannot follow. A record is shared, not copied, so a wider value stored through the Map<string, V> would sit in the Map<string, i32> | Map<string, string> it came from. Pass a fresh copy, or drop the write
    const g = getk(m2(c))
                   ^~~~~
  at j27.vl:44:18
Found 4 errors. (type error)
rc 1
