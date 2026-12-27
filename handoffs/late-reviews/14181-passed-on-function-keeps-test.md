# #14181, a function passed on keeps what a test showed (Opus 5.6)
**OK at 11bc9120.** At 3d0c1069 one program that master runs stopped with "do not settle": a function that nothing calls, which calls another one behind a null test. The repair (`common_records.vl:commonName`) runs it.
On the repair: 1,200 random programs with JavaScript twins give the same as before it (1,170 right; the other 30 are the same on both), 19 of 21 hand programs right (a04 is refused on master too; a07 lacks an import), 560 rebuilds equal to fresh builds with hints.
Tools: tools/late-reviews/14181/.
