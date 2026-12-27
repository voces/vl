# #14050 (C159 part 1, the compiler's emptiest tables are small) at 6456900b: OK, one changed output

Reviewer on Fable 5.2. Base master b71df4d0. Tools: tools/late-reviews/14050/.

**OK to merge. The bytes are the same everywhere I looked. One diagnostic output changed.**

## The one change: `VL_TOUCH_SET=1` after a build or a run loses names

```vl
let a = 1
let b = 2
function ra(): i32 { return a }
function wb() { b = b + 1 }
function both(): i32 { wb(); return ra() + b }
const xs = [1, 2].map((x) => x + ra())
print(both() + xs[0])
```

`VL_TOUCH_SET=1 vl build tt.vl` (and `vl run`) with master's compiler prints `ra read a`, `both read a,b`;
with this one `ra read ` and `both read b`. `vl check --codegen`, which tests/vl/touch_set.test.vl uses, prints
the same as before. So `esTouchDrop` in `phaseTop` empties sets that the dump still reads when the instance
compiles once (question 1 of the request: yes, `touchDumpBuild`, marked "life: post-build" in entry.vl). That
`wb` keeps `b` suggests the dump adds to the rows again afterwards; the rows now share one map (`none`), so
whatever adds to one adds to all.

## What held
- **Bytes**: each of the 14,406 single-file repo programs built with master's compiler and with this one:
  11,539 build and are equal byte for byte, 2,867 fail with the same text (14 of those are the compiler's
  own stops, equal but for addresses). All 5,038 of tests/cases at `-O` (before wasm-opt): the same again.
- **The compiler's own source** (compiler/entry_tooling.vl, the largest program there is and far past
  8,192 nodes, so the three shared memos overwrite rows all the time): built by master's compiler and by
  this one, 9,033,980 bytes, equal.

Not tested: the editor and `vl test` (instances that compile more than once), `vl check --batch`.
