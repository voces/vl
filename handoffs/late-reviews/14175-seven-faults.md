# #14175 (C167), at 9aec9aa6: OK to merge
Built and run at 811a15ff and 82503889; 9aec9aa6 only renames three fields and rewords two comments (read).
- 66 hand programs: texts of 9,999 to 100,000 bytes in every place (also with `-O`), `extern function nowMillis()` beside `std:time` in 12 forms, places of failed reads. All as today's compiler or as the answers worked out.
- Rebuilds: 600 on each compiler with externs, long texts and mistakes coming and going (ser.py), 720 on each with small functions copied into callers of other files (ser3.py). Output and bytes equal a fresh build. At 811a15ff ser3.py shows 4 differences of bytes in 360 steps, at 82503889 none.
- Fresh builds of 40 programs, plain, `--names`, `-O`, both compilers: same bytes at 811a15ff and 82503889.
- `vl check` of a folder: same errors as today's in a library with five kinds of mistake; the check of one file is unchanged.
Left (small, not blocking): a failed read in a loop that a pass wrote out (`for k in 0 until 5 { s = s\n + l[k] }`) names the loop's line, not the read's (h/p03). The PR says so.
Clash: #14163 repaired the same copy fault; its author keeps this PR's repair.
