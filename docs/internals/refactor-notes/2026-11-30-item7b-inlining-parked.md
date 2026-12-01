# Item 7b — SCC-order inlining: (A) parked, (B) closed

Compiler review 2026-11-29 §5, item 7: "bottom-up inlining over SCC order with a size budget".
Lane COV-START, 2026-11-30. Both parts were measured before any code landed. Coordinator rulings,
2026-11-30: **(A) parked** ("don't land a partial reorder that recovers 15 of 51 sites in a build
mode no corpus program uses"), **(B) closed** ("a second inliner competing with binaryen doesn't
pay"). Item 7 continues with 7c, effect summaries.

## The premise that was off

The IR inliner (`compiler/ir_inline.vl`) is on only under the low-memory promise: `inlineOn()` is
`memLowFoldFits(0)`, true only for `vl build -O --low-memory-unused`, the flag plumb passes. Its
own comment gives the reason: elsewhere binaryen's `-O` inlines the same leaves, and a plain build
only grows. "A callee claimed after its caller is called, not copied" therefore costs nothing in a
default build.

Measured with a scratch-instrumented compiler (counting the call sites copied, and the calls to a
function that becomes a leaf only after its caller was prebuilt), on master `bab7c697b`:

| population | programs inlining | sites copied | sites missed by order |
|---|--:|--:|--:|
| every `tests/cases` and `bench` program as built today (10,398), and the self-compile | 0 | 0 | 0 |
| control: `tests/fixtures/opt-leaf/leaf-helpers.vl`, `-O --low-memory-unused` | 1 | 4 | 0 |
| promise forced: every 10th `tests/cases` program and every `bench` file (1,128) | 81 | 204 | 51 (48 leaves) |

## (A) callee-before-caller prebuild order — parked

The prototype prebuilt in a depth-first postorder over the call edges `dfeLiveSlots` reads from
the AST (identifier names by stem, plus `identDeclOf`), keeping slot order within a cycle. On the
forced sample it copied 219 sites instead of 204 and missed 36 instead of 51: **15 of the 51**.

The other 36 have no AST edge, because their callee comes from value flow rather than a name in
the caller:
- function-set dispatch arms. In `function run0(fs) { return fs[0](1.5) }` called as
  `run0([half0])`, the IR's direct call of `half0` comes from `tagDispatchArms(ix, fnIx)` per
  instance, not from an identifier in `run0`;
- hole-function and lambda instances (`add$1`, `half4$1`, `__lambda_0`), reached the same way.

So no order computed from the AST can be exact. The exact form needs no order at all. A leaf has
no calls, so whether a function is a leaf never depends on build order; the only order fact is
that a callee's IR must exist when its caller inlines it. The exact form therefore inlines **after
every prebuild**, over the kept IR's real callees, in the W1 transform-after-build driver. Its
cost:
- callers of a leaf keep their node reps past keep-time compaction (`irCompactNonLeaf` drops them
  today, and the copy reads them, `opRepIn`);
- `irMemFoldAdds`, `irRecSroa`, `irDce` and `irBce`, which run after inlining inside each prebuild,
  run again on every caller that changed.

The prototype is on branch `cov-start-7b` (one WIP commit, `prebuildOrder` in
`compiler/emit_sections.vl`); it is not for merge.

## (B) a general inliner for plain builds — closed

Ceiling: every `bench/*/*/main.vl`, built plain by a master-source compiler, then binaryen 130
with the host's feature flags (`BINARYEN_FEATURES`, scripts/vl-host/src/main.rs). Guest fuel is
`VL_FUEL=1`'s `program` line, an instruction count, not wall time. `--inlining-optimizing` (inline,
then optimize the functions inlined into) stands for what an IR inliner plus the IR's own cleanup
could buy a plain build; plain `-O` is shown for scale. Every variant printed the plain build's
output.

- `--inlining-optimizing`: geomean **0.955×** plain (−4.5%); 22 of 50 at least 3% better; 6 worse
  by more than 1%: strings/char-scan +9.3%, recursion/mutual +9.3%, arith/i64-accum +6.7%,
  strings/substr-search +5.7%, arrays/matmul +4.0%, arrays/sort-heap +3.3%.
- Largest wins: arrays/push-known-size −30.9%, arrays/reverse-inplace −18.5%,
  collections/live-set-churn −17.1%, algorithms/lambda-hot −15.9%, arith/f64-accum −15.8%,
  arith/mixed-width −13.8%, arith/convert −13.2%, algorithms/value-call −10.8%.
- `-O`: geomean **0.899×**, which `-O` users already get.
- `-O --no-inline='*'` produced modules byte-identical to plain `-O` (value-call: same bytes, 16
  calls and 9 functions in both), so it does not isolate inlining's share inside `-O`, and no
  figure from it is used.

Ruling: under the 5% bar on most rows, with regressions up to 9.3%, and nothing for `-O` builds.

| bench | plain fuel | + `--inlining-optimizing` | ratio | + `-O` | ratio |
|---|--:|--:|--:|--:|--:|
| algorithms/binarytrees | 7,526,345,986 | 7,527,743,930 | 1.000 | 6,758,436,669 | 0.898 |
| algorithms/dispatch-table | 6,500,000,119 | 5,900,000,114 | 0.908 | 5,250,000,099 | 0.808 |
| algorithms/lambda-hot | 8,000,000,055 | 6,725,000,047 | 0.841 | 6,425,000,043 | 0.803 |
| algorithms/mandelbrot | 49,948,615,089 | 47,596,273,957 | 0.953 | 46,229,714,340 | 0.926 |
| algorithms/map-filter-reduce | 4,121,411,883 | 3,853,911,858 | 0.935 | 3,691,411,833 | 0.896 |
| algorithms/nbody | 80,000,004,874 | 76,500,004,726 | 0.956 | 75,900,004,425 | 0.949 |
| algorithms/spectralnorm | 56,877,919,777 | 56,877,226,495 | 1.000 | 52,036,549,869 | 0.915 |
| algorithms/value-call | 8,800,000,296 | 7,850,000,269 | 0.892 | 7,700,000,199 | 0.875 |
| arith/bitcount | 5,400,000,017 | 5,400,000,014 | 1.000 | 4,400,000,009 | 0.815 |
| arith/bitops | 7,600,000,019 | 7,400,000,016 | 0.974 | 7,200,000,011 | 0.947 |
| arith/convert | 15,200,000,017 | 13,200,000,013 | 0.868 | 13,200,000,009 | 0.868 |
| arith/f64-accum | 4,275,000,033 | 3,600,000,022 | 0.842 | 3,600,000,015 | 0.842 |
| arith/floatops | 9,600,000,017 | 9,400,000,014 | 0.979 | 9,200,000,009 | 0.958 |
| arith/i32-accum | 9,000,000,031 | 8,500,000,020 | 0.944 | 8,250,000,013 | 0.917 |
| arith/i64-accum | 15,000,000,017 | 16,000,000,014 | 1.067 | 15,000,000,009 | 1.000 |
| arith/intdivmod | 5,200,000,017 | 5,000,000,014 | 0.962 | 4,800,000,009 | 0.923 |
| arith/mixed-width | 9,225,000,039 | 7,950,000,028 | 0.862 | 7,200,000,017 | 0.780 |
| arrays/binsearch | 4,152,348,402 | 3,950,638,262 | 0.951 | 3,882,638,085 | 0.935 |
| arrays/fill-sum | 17,664,297,426 | 17,260,297,359 | 0.977 | 16,448,297,184 | 0.931 |
| arrays/matmul | 32,476,027,157 | 33,769,867,141 | 1.040 | 29,232,427,147 | 0.900 |
| arrays/push-growth | 7,291,753,624 | 7,291,742,814 | 1.000 | 5,691,711,210 | 0.781 |
| arrays/push-known-size | 2,352,000,091 | 1,626,000,077 | 0.691 | 1,525,000,071 | 0.648 |
| arrays/reverse-inplace | 34,553,097,109 | 28,153,094,639 | 0.815 | 28,121,094,457 | 0.814 |
| arrays/sort-heap | 6,926,013,962 | 7,156,782,034 | 1.033 | 5,541,699,613 | 0.800 |
| arrays/struct-aos | 14,550,156,771 | 14,050,156,707 | 0.966 | 14,042,156,540 | 0.965 |
| arrays/struct-soa | 15,115,595,482 | 15,115,595,472 | 1.000 | 15,107,595,478 | 0.999 |
| collections/id-table | 2,329,553,076 | 2,065,413,348 | 0.887 | 2,061,413,341 | 0.885 |
| collections/live-set-churn | 3,076,998,156 | 2,551,998,084 | 0.829 | 2,176,547,919 | 0.707 |
| collections/map-i32 | 2,770,838,885 | 2,687,867,284 | 0.970 | 2,474,332,883 | 0.893 |
| collections/map-string | 5,454,069,493 | 5,344,104,069 | 0.980 | 4,759,437,327 | 0.873 |
| collections/set-ops | 3,531,560,089 | 3,435,763,175 | 0.973 | 3,391,729,302 | 0.960 |
| collections/struct-alloc | 1,933,006,920 | 1,933,356,419 | 1.000 | 1,669,923,445 | 0.864 |
| collections/struct-array-scan | 6,142,293,533 | 5,742,293,470 | 0.935 | 5,726,293,290 | 0.932 |
| collections/struct-field | 16,175,000,063 | 14,950,000,053 | 0.924 | 14,300,000,045 | 0.884 |
| collections/word-freq | 6,630,211,449 | 6,465,750,154 | 0.975 | 6,468,442,507 | 0.976 |
| recursion/ackermann | 7,262,273,293 | 7,262,273,293 | 1.000 | 6,424,271,590 | 0.885 |
| recursion/deeprec | 9,602,280,013 | 9,602,280,013 | 1.000 | 9,002,280,010 | 0.938 |
| recursion/fib | 8,669,888,732 | 8,669,888,732 | 1.000 | 8,669,888,732 | 1.000 |
| recursion/flatcall-inlined | 15,600,000,051 | 15,600,000,051 | 1.000 | 15,000,000,052 | 0.962 |
| recursion/flatcall | 26,400,000,043 | 24,000,000,048 | 0.909 | 22,800,000,039 | 0.864 |
| recursion/mutual | 12,857,037,481 | 14,053,537,478 | 1.093 | 14,055,542,475 | 1.093 |
| recursion/tailcall | 9,602,280,011 | 9,602,280,011 | 1.000 | 9,002,280,010 | 0.938 |
| recursion/treewalk | 3,482,320,431 | 3,482,320,431 | 1.000 | 3,162,505,207 | 0.908 |
| strings/char-scan | 27,450,000,425 | 30,004,671,274 | 1.093 | 29,404,659,479 | 1.071 |
| strings/concat-build | 657,476,056 | 592,476,051 | 0.901 | 522,474,045 | 0.795 |
| strings/int-format | 14,171,997,888 | 13,691,997,735 | 0.966 | 13,221,997,915 | 0.933 |
| strings/slice-extract | 15,228,440,000 | 14,976,435,311 | 0.983 | 14,400,454,497 | 0.946 |
| strings/str-eq | 15,999,286,845 | 16,020,295,007 | 1.001 | 14,563,758,114 | 0.910 |
| strings/substr-search | 9,561,499,235 | 10,101,856,272 | 1.057 | 10,101,650,782 | 1.056 |
| strings/token-count | 30,185,366,955 | 29,457,809,172 | 0.976 | 29,457,794,775 | 0.976 |
