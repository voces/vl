# #14230: New core, ask, read and hold less when a build follows an edit (head 2c7bc091 on master ad2b378e)

Second review, 2026-12-27 02:32Z, Fable 5.2. Head and base built.

**Verdict: OK to merge. Nothing found.**

- **Builds after edits, cached against fresh** (check, run, module bytes, `-O` at each step): three new sequences in tools/late-reviews/14230/ and eleven older ones, 142 steps, all cached as fresh.
  - v1 (14 steps): a recursive pair whose result type changes (i32, string, `i32 | null`, a list) while its callers are kept; an open list from one module that another fills with strings, then numbers; a generic instance asked with new types; an unused function added.
  - v2 (13 steps): comment and blank lines above a type added, moved and removed, the type under them changed in the same edit and alone, a comment inside the type, a statement above it changed. A changed type is always seen; a moved comment changes nothing.
  - v3 (10 steps): a record's field type changed under three modules of callers, with a deep recursion and a generic copy asking the same question many times.
- **Fresh builds** (for `dropWalks`, which runs there too): plain modules of all 16,557 repo programs equal master's (byte for byte or the same refusal); `-O` modules of 1,316 programs too; run answers of the whole repo as master's.
- **The editor's path** (`asks`, where `dropWalks` is skipped): one checker asked about several programs in turn gives a new checker's answers (10 of 10); answers after 525 edits inside functions equal the base's line for line.
- **By reading, the author's questions:** `holds` is set only where the answer came from `toldOf` or no instance, and `told` only for a settled instance with no open part, so a later walk of an open part can't be skipped. `forget` raises `lost`, and `fill` clears `told` when an instance is taken again. I found no third way for an answer to change; my sequences that change answers between builds agree.

**For the integrator's join:** #14236 changes the same lines of `program.vl:compiled` (`letNotesGo` where this PR has `dropWalks`); see handoffs/late-reviews/14236-hold-less-at-the-end-of-a-build.md.
