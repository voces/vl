# PR #14108 at c1bff518: OK to merge
Reviewer: Opus 5.6. Read: the two lines in `values.vl:deliveredNow` and their test. `remade` says yes only where it raised something or the last round did, so the walk ends, and what can't be made again is still refused.

Ran my own build of it: i8 runs; 220 new programs of wq.py (760 to 980) and 260 of ws.py (tools/late-reviews/14108: records out of lists and maps that stay shared, some with a field more than the written type, read again through the list after a write; each compared with the same program as JavaScript). No wrong output. Everything of the 260 that #14100's last head ran still runs. The repository run is the author's, not repeated.

## Left over, not brought by this PR: the same shape out of a map
b2.vl ran on master before #14100 and is refused ("a value with more fields than its place says"), with a list in place of the map it runs:

    type W = { f: (i32) => i32 }
    function wr(): W { return { f: (n: i32) => n + 7 } }
    function main() { const l = Map()
      l[0] = { f: (n: i32) => n + 1 }
      const h: W[] = [if l.length > 5 { wr() } else { l[0]! }]
      print(h[0].f(4)) }        // 5
    main()

Of the 260, 15 ran before #14100 and are refused with it, on this head too: 4 of this kind (29, 48, 52, 232) and 11 where the record has a field that `W` lacks, beside a `wr()`, inside a list, map or argument (36 and 217 are examples). Without such an outer literal they run.
Older: the same with a field more and a plain `W[]` (b4, b5) was refused before #14100 as well.
