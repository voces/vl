# PR 14147 (CORE-4, a new record that its name alone reaches) at 9fe0b704: OK to merge

Second review, Fable 5.2, 2026-12-26. Built and run at 9fe0b704 (on claude/batch-1226n). The final head 33651067 on claude/batch-1226o holds the same code with one expected text changed in a test, by its author's word; I did not build it again. Programs: tools/late-reviews/14147/.

No fault found.

## What I tried

- The claim "mentions go by spelling, so the answer can only be not alone too often": a loop variable, a lambda parameter, an inner `const`, a later `const` in the outer block and an inner block's own record of the same name (s4e to s7e, s17, z11). Each program that tests one `p` and changes the record through the other is refused; s17 and z11 run with the right sums (30, `1027 3`).
- Ways out of the name that are not a plain use: `{ p }` shorthand in another record, `[p]`, `[p][0]`, `[o].map((x) => p)`, a field of a parameter (`w.p = p`), `o ?? p`, `if c { p } else { o }`, a pattern `const { me, f } = p` followed by a push, a call inside a text's hole, a method call on a field (`p.me.wipe2() + p.wipe()`), a lambda and a declared function in the block that write the field, one declared after its call (s1e to s3e, s8e to s11e, u1e, u4e to u8e, u10e, u16e): all refused.
- Writes to its own field: plain, under `if c`, late in a `for` and a `while` with `continue`, inside a choice used as a value (s12e to s16e, z1e): refused; a write then a new value then a call of another record's writer still reads the new value (s17).
- A field that holds another record: `p.a.k` and `p.a.v` after a call or a write through the other name are refused (u2e, u3e); the author's k6 to k9 run.
- Modules: an exported module record written by the importer's callback, and by a module function passed as the callback, are refused (x1, u14e, u15e); a function-local one beside calls of imported functions runs (x3: 5).
- The author's 25 probes: 9 run with the right answers, 16 refused.
- Repo, 14,406 flat programs against batch 27's answers: nothing lost, no answer differs from today's or `@log`, 4 newly right, 75 refusals reworded by batch 28's message changes. 93 `_aux` programs and 291 folders: three differences, all those rewordings.
- Kept builds (scn/k1, k2 with seq47.sh; check, run, bytes, `-O` bytes at each step): a mention added and removed (`reg(p)`, `[p]`), a write added, the type gaining a field in the imported module, a generic function with two copies: 11 steps, cached equal to fresh.

## Notes, none blocks

- Compile time: 2,000 `const` record literals in one block take over 50 s, but the base takes as long (47 s against 53 s with another job running), so `notesAlone`'s scan of the block is not what costs. The growth itself is older (tools/late-reviews/14147/ has no copy; the generator is three lines: N typed `const cN: A = { … }` and N tests).
- Today's compiler refuses every one of these programs, also the valid ones, so the answers of the running ones were worked out by hand.
