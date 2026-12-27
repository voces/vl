# #14006 (CORE-7a, the code generator's state and helpers move), head 4aef64bd: OK to merge once CI is green
Reviewer: Opus 5.6. No difference in any output.
- Today's core: 5,000 random files of tests/cases and std, plain and `-O` (10,000 builds): the same bytes, errors and exit code. The 21 that differ in text print the compiler's own size and function numbers in a crash report, or the output's name.
- New core: 14,434 files, 1,342 give the same bytes and the rest the same words, but for 3 of that same kind.
- New core, 606 programs compiled one after another in one run, twice: same bytes as master's, and the second round as the first.
- The changed lines as sets: beyond the four parts the author lists there is a fifth. `repMint`, `repReserve` and `repSet` no longer call `rtSync` first. In today's core a mint always comes after a rep was asked for; in the new core nothing clears the table between programs (`emitStateReset` doesn't either), so it grows over a long run. Ids are by content, so no answer changes. Worth an `rtClear` at the start of a new-core compile when the editor uses it.
- `emitStateReset` and `genStateReset` together clear what the one did, and `listCastForPush` as well.
- arch-ratchets.vl: the new rule is sound for moves. It can't tell a move from state that is deleted in one file and written anew in a new one, which I'd accept.
