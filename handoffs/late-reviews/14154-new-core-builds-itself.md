# #14154 at 75694c15cb: OK (Opus 5.6)
Compared with master's core (#14150's build) and today's compiler; tools/late-reviews/14154.
- 1,300 random programs about facts (tools 14140/facts.py; vary.py makes the helpers generic, puts them behind typed function variables, runs inner functions and writing lambdas through generic functions), 200 with rings of generic functions, 23 by hand: all right.
- 260 choices at nullable places: as on master. 264 lambdas at a generic parameter, by result type, body and way: 2 differ (below).
- `-O` answers as plain on 25. 48 rebuilds with a library's writes edited: bytes equal.
## Notes, not blocking
- Newly refused: a lambda that gives a new empty list or map which nothing ever fills, where the generic function keeps it in a list, record or `let` of a written type (v/2, 4, 5, 6): "`l`: expected (i32) => nothing, got (_) => nothing[]". Today's compiler refuses these too. v/1, 3, 15, where the list is used, run today and on neither head nor master.
- Older, master too: after an edit in a library an error says "got function" where a full build says "got (_) => void" (`shapes.vl`, "known": `ts.written` has no text for a function that was taken). zu1.test.vl.
