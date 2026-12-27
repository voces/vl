# #14133 at 6cdf5db2 (smaller files, fixed texts in one data segment, `byUnits` repair) — OK

Second review, Fable 5.2, 2026-12-26. Base: batch 25 (0733e8b75). Programs and scripts: tools/late-reviews/14133/.

Read: `text_data.vl`, the calls in `unit.vl`, `unions.vl:isKeptAsIs`, `matches.vl:askArm`, `boxes.vl:byUnits` and `tells`, and the `soTells` path through today's `ir_lower_ref.vl` and `emit_str_parts.vl`.

- Texts in the segment (x1 to x12): 70 texts with accents, CJK, emoji, escapes, a zero byte, bytes 0x7f to 0xff, an empty text and one that begins with `s`; counts on both sides of each limit (1 long text, 8 and 9 of 16 bytes, 32 and 33, 64 and 65 texts, three of 300 bytes); a literal appended to in place while the same literal is read again, also from a function and a module constant; literals as map keys and in `match`. Output is byte for byte that of batch 25's core and of today's compiler, plain and `-O`. The files are smaller (x11: 2,045 bytes against 4,247).
- Kept builds (scn-s1, 6 steps): a module goes from 40 long texts to 1, to none, back to 40, to 40 short ones, to 2, so the segment comes and goes. Every step equals a fresh build in check, run, plain and `-O` bytes.
- Records between unions (u1 to u3): a record carried from `A | B` to wider unions and back, written through the wider view and read through the first, records whose fields are unions, a recursive union of records through `T | null | string`. As today's, plain and `-O`.
- Last arms (u4): matches over types, literals, records, `_`, nested matches and a subject with a side effect. As today's.
- The other reader's texts.py, seed 4711: 250 of 250 right, plain and `-O`.
- Repo, 14,406 programs against batch 25's core: 3 newly right, nothing else changed.
- Today's compiler, bytes and messages of all 14,406 programs against batch 25 (byt33.sh): 9,667 files equal, 4,724 refused alike; the 15 with other output differ only in trap addresses and the std path.

Not run: several builds in one process. `textData` rewrites `lgEntry` of the globals it is given; if a kept list of globals ever reaches a second link in the same process where the segment is not made, those texts would be zeros. I found no such path in the commands.
