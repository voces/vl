# Item 7 closed: LVN and LICM parked on their censuses; what was built

Compiler review 2026-11-29 §5, item 7: "DFE, then SCC inlining, then effect summaries, then LVN,
then header hoist/LICM". Lane COV-START. Coordinator rulings, 2026-12-01: LVN parked; LICM parked
if its ceiling fell under 2% geomean, which it did; item 7 closed with this summary.

## Summary of item 7

| step | outcome | measured ceiling | record |
|---|---|---|---|
| 7a DFE | **built** (#11189, #11214): a function no root reaches is never lowered and gets no index; always-on guard | corpus sample: compile fuel −6.5%, functions −28.5% | PR bodies |
| 7b SCC-order inlining | (A) parked, (B) closed | the IR inliner runs only under `-O --low-memory-unused`; a plain-build inliner at most 0.955× bench fuel | `2026-11-30-item7b-inlining-parked.md` |
| 7c effect summaries | parked | 0 bounds checks removed in the 50 bench mains; self-compile −0.03% fuel against +0.99% cost | `../effect-summaries-optimizer-design-2026-12.md` §7 |
| LVN | parked | 0.993× bench fuel geomean (binaryen `--local-cse`, cleanup on both sides) | below |
| header hoist / LICM | parked | binaryen `--licm` 1.000×; the IR's header-load share at most 4.2% of innermost-loop instructions | below |

The pattern is the same across 7b, 7c, LVN and LICM. Binaryen at `-O` already does the work, so a
second implementation in the IR finds little left. Where binaryen cannot act (bounds checks,
mutable header fields), the IR's own share is small: the lowering already hoists list headers
into locals, and the duplicates are few. Every census below used scratch-instrumented compilers
that never entered a seed, validated against a control that fires. Every variant printed its
plain build's output.

## LVN

**Fuel ceiling.** Every `bench/*/*/main.vl`, built plain by a master-source compiler (`bab7c697b`),
then binaryen 130 with the host's feature flags. Guest fuel is `VL_FUEL=1`'s `program` line.
- `--local-cse` alone: geomean **1.002×**. It adds local sets and gets with nothing to fold them.
  10 rows are worse by more than 1%, up to +9.7%.
- `--local-cse --vacuum --simplify-locals` against `--vacuum --simplify-locals` (CSE's own share):
  geomean **0.993×**. Rows at least 2% better: strings/str-eq −9.9%, arith/mixed-width −7.9%,
  arrays/matmul −5.8%, arith/bitcount −3.8%, collections/map-string −3.2%,
  algorithms/binarytrees −2.0%.

**Static IR census.** It value-numbered each straight-line run of the final prebuilt IR:
- keyed kinds: primitive ops, field reads, list length and element reads, bounds checks;
- a write, a call or a control statement ends a run;
- a duplicate's temp aliases the first.

The control `c[i * n + j] * c[i * n + j]` gives 2 prim, 1 get and 1 check duplicate.
- The 50 bench mains: 11 programs have any duplicate, 23 sites in all: prim 9, bounds check 9,
  field 3, get 1, len 1.
- Self-compile: 321 duplicates in 202,099 keyed nodes: check 113, get 76, field 85, prim 29, len 18.

The bounds checks are the share binaryen cannot merge, because they are control flow. That is 9
checks in 9 programs, at most one per hot loop.

## Header hoist / LICM

- Binaryen `--licm`, with `--simplify-locals --vacuum --reorder-locals --coalesce-locals` on both
  sides: **1.000×** on all 50 rows. Flattened first (`--flatten`): 1.000× on the 44 that flatten. It
  moves no `struct.get`, because every field is declared mutable.
- The lowering already hoists a list's backing array and length into locals. In arrays/matmul's
  innermost loop, `a` and `b` are read from locals. Only `c`, stored into each pass, has its two
  header fields reloaded after the store: 2 `struct.get` and 2 `local.set` in a loop of about 99
  nodes, about 4% of that loop.
- Upper bound across the bench: `struct.get` is on average **4.2%** of the instructions in each
  bench's innermost loops (49 programs; highest arrays/struct-soa 13.2%, map-filter-reduce 12.5%,
  nbody 12.1%). That counts every record field read, which is neither a list header nor, mostly,
  loop-invariant. So a list-header hoist has a ceiling well under 2%.
- The static IR loop count (list accesses in a loop with no call, no non-memory write and no
  rebind of the list) was a scratch instrument and was not kept. The fuel bound above decides the
  question without it.

## LVN rows

| bench | plain | `--local-cse` | ratio | cleanup | CSE + cleanup | ratio |
|---|--:|--:|--:|--:|--:|--:|
| algorithms/binarytrees | 7,526,345,986 | 7,373,603,751 | 0.980 | 7,526,345,924 | 7,373,603,319 | 0.980 |
| algorithms/dispatch-table | 6,500,000,119 | 6,700,000,119 | 1.031 | 6,050,000,115 | 6,050,000,115 | 1.000 |
| algorithms/lambda-hot | 8,000,000,055 | 8,000,000,055 | 1.000 | 8,000,000,051 | 8,000,000,051 | 1.000 |
| algorithms/mandelbrot | 49,948,615,089 | 49,964,615,089 | 1.000 | 47,840,039,279 | 47,840,039,279 | 1.000 |
| algorithms/map-filter-reduce | 4,121,411,883 | 4,121,411,883 | 1.000 | 4,128,911,870 | 4,128,911,870 | 1.000 |
| algorithms/nbody | 80,000,004,874 | 80,000,004,914 | 1.000 | 76,850,004,618 | 76,850,004,608 | 1.000 |
| algorithms/spectralnorm | 56,877,919,777 | 56,878,783,298 | 1.000 | 53,247,479,718 | 53,247,463,213 | 1.000 |
| algorithms/value-call | 8,800,000,296 | 8,900,000,300 | 1.011 | 8,500,000,288 | 8,500,000,288 | 1.000 |
| arith/bitcount | 5,400,000,017 | 5,200,000,017 | 0.963 | 5,200,000,017 | 5,000,000,017 | 0.962 |
| arith/bitops | 7,600,000,019 | 7,600,000,019 | 1.000 | 7,400,000,019 | 7,400,000,019 | 1.000 |
| arith/convert | 15,200,000,017 | 15,200,000,017 | 1.000 | 14,000,000,017 | 14,000,000,017 | 1.000 |
| arith/f64-accum | 4,275,000,033 | 4,275,000,033 | 1.000 | 3,750,000,032 | 3,750,000,032 | 1.000 |
| arith/floatops | 9,600,000,017 | 9,600,000,017 | 1.000 | 9,200,000,017 | 9,200,000,017 | 1.000 |
| arith/i32-accum | 9,000,000,031 | 9,000,000,031 | 1.000 | 9,000,000,030 | 9,000,000,030 | 1.000 |
| arith/i64-accum | 15,000,000,017 | 15,000,000,017 | 1.000 | 15,000,000,017 | 15,000,000,017 | 1.000 |
| arith/intdivmod | 5,200,000,017 | 5,200,000,017 | 1.000 | 4,800,000,017 | 4,800,000,017 | 1.000 |
| arith/mixed-width | 9,225,000,039 | 8,550,000,039 | 0.927 | 8,550,000,038 | 7,875,000,038 | 0.921 |
| arrays/binsearch | 4,152,348,402 | 4,152,348,402 | 1.000 | 4,148,351,208 | 4,148,351,208 | 1.000 |
| arrays/fill-sum | 17,664,297,426 | 18,464,297,426 | 1.045 | 17,664,297,422 | 17,664,297,422 | 1.000 |
| arrays/matmul | 32,476,027,157 | 31,828,027,157 | 0.980 | 33,772,027,153 | 31,828,027,153 | 0.942 |
| arrays/push-growth | 7,291,753,624 | 7,291,753,624 | 1.000 | 7,291,753,620 | 7,291,753,620 | 1.000 |
| arrays/push-known-size | 2,352,000,091 | 2,352,000,093 | 1.000 | 2,060,000,087 | 2,060,000,087 | 1.000 |
| arrays/reverse-inplace | 34,553,097,109 | 37,753,097,909 | 1.093 | 29,753,096,305 | 29,753,096,305 | 1.000 |
| arrays/sort-heap | 6,926,013,962 | 7,191,984,179 | 1.038 | 6,571,624,934 | 6,500,827,063 | 0.989 |
| arrays/struct-aos | 14,550,156,771 | 14,550,156,771 | 1.000 | 14,050,156,767 | 14,050,156,767 | 1.000 |
| arrays/struct-soa | 15,115,595,482 | 15,115,595,482 | 1.000 | 15,115,595,478 | 15,115,595,478 | 1.000 |
| collections/id-table | 2,329,553,076 | 2,338,545,076 | 1.004 | 2,188,922,117 | 2,189,922,117 | 1.000 |
| collections/live-set-churn | 3,076,998,156 | 3,376,998,177 | 1.097 | 2,476,998,148 | 2,476,998,147 | 1.000 |
| collections/map-i32 | 2,770,838,885 | 2,765,904,888 | 0.998 | 2,729,680,517 | 2,724,746,520 | 0.998 |
| collections/map-string | 5,454,069,493 | 5,281,498,585 | 0.968 | 5,415,803,634 | 5,240,077,162 | 0.968 |
| collections/set-ops | 3,531,560,089 | 3,574,207,718 | 1.012 | 3,560,300,013 | 3,560,869,860 | 1.000 |
| collections/struct-alloc | 1,933,006,920 | 1,903,930,761 | 0.985 | 1,992,207,749 | 1,963,131,590 | 0.985 |
| collections/struct-array-scan | 6,142,293,533 | 6,142,293,533 | 1.000 | 6,292,293,529 | 6,292,293,529 | 1.000 |
| collections/struct-field | 16,175,000,063 | 16,175,000,063 | 1.000 | 14,450,000,057 | 14,450,000,057 | 1.000 |
| collections/word-freq | 6,630,211,449 | 6,646,391,667 | 1.002 | 6,684,051,853 | 6,661,818,289 | 0.997 |
| recursion/ackermann | 7,262,273,293 | 7,262,273,293 | 1.000 | 7,262,273,293 | 7,262,273,293 | 1.000 |
| recursion/deeprec | 9,602,280,013 | 9,602,280,013 | 1.000 | 9,602,280,013 | 9,602,280,013 | 1.000 |
| recursion/fib | 8,669,888,732 | 8,669,888,732 | 1.000 | 8,669,888,732 | 8,669,888,732 | 1.000 |
| recursion/flatcall-inlined | 15,600,000,051 | 15,600,000,051 | 1.000 | 15,600,000,051 | 15,600,000,051 | 1.000 |
| recursion/flatcall | 26,400,000,043 | 26,400,000,043 | 1.000 | 26,400,000,043 | 26,400,000,043 | 1.000 |
| recursion/mutual | 12,857,037,481 | 12,857,037,481 | 1.000 | 12,857,037,481 | 12,857,037,481 | 1.000 |
| recursion/tailcall | 9,602,280,011 | 9,602,280,011 | 1.000 | 9,602,280,011 | 9,602,280,011 | 1.000 |
| recursion/treewalk | 3,482,320,431 | 3,638,558,257 | 1.045 | 3,636,461,259 | 3,792,699,085 | 1.043 |
| strings/char-scan | 27,450,000,425 | 27,450,003,165 | 1.000 | 27,591,792,252 | 27,591,791,324 | 1.000 |
| strings/concat-build | 657,476,056 | 672,478,056 | 1.023 | 632,456,052 | 627,456,052 | 0.992 |
| strings/int-format | 14,171,997,888 | 14,549,331,186 | 1.027 | 14,123,997,862 | 14,123,997,862 | 1.000 |
| strings/slice-extract | 15,228,440,000 | 15,336,437,138 | 1.007 | 14,976,448,671 | 14,940,449,613 | 0.998 |
| strings/str-eq | 15,999,286,845 | 14,400,292,989 | 0.900 | 16,158,278,435 | 14,559,276,387 | 0.901 |
| strings/substr-search | 9,561,499,235 | 9,561,550,448 | 1.000 | 9,561,416,127 | 9,561,399,708 | 1.000 |
| strings/token-count | 30,185,366,955 | 30,185,369,755 | 1.000 | 29,367,003,940 | 29,367,002,992 | 1.000 |
