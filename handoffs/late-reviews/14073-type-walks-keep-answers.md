# #14073 at f2daf37b (today's compiler: three type walks keep their answers over cycles), on master ef5004ec

**Verdict: OK to merge. It changes no output that I could find.**

Both compilers were built from their trees (master ef5004ec and the head) and run with the same std.

| what | compared | result |
|---|---|---|
| the repo's 14,406 single-file programs, plain | bytes of the build, or the text of the failure | 11,539 same bytes, 2,867 fail with the same text |
| the same, `-O` (the bytes before binaryen) | the same | 11,540 same bytes, 2,866 fail with the same text |
| the 285 case folders of several files, plain and `-O` | bytes of each folder's entry | 172 same bytes and 113 same failure, in both modes |
| `compiler/entry_tooling.vl` of master, built by each | bytes | the same 9,331,662 bytes |
| 12 hand programs with types that hold themselves and are filled late (`tools/late-reviews/14073/y1.vl` to `y12.vl`), plain and `-O` | bytes | 9 same, 3 fail the same way |

The `-O` builds and the folders are what the author had not run. Fourteen known cases where the compiler
itself stops print a backtrace; its addresses and the compiler's size differ, the message and the place
are the same.

By reading: the three walks (`tyHasHoleAt`, `elabTyClosed`, `ceReachesOpen`) keep an answer for a type on a
cycle only once the whole walk has ended closed, and forget the trail when a variable is found, so a kept
"closed" is true of everything the type reaches. `ceReachesOpen` asks for the open cases `constrainEmptyD`
acts on (an open hole, an open element, key or value), and the early return is taken only with no watch
set, where `ceCopyClashAt` does nothing. I found no write into a type that leaves `tyMutEpoch` where it was;
the six writers of a pending result all bump it.

Commands: `tools/late-reviews/14073/bytes73.sh` (`MODES="P O"`), `dirs73.sh`.
