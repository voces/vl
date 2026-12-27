# PR 14191: `fromJson<T>(text, "strict")` and `fromJsonValue<T>("strict")`

Read at 7c4805fd (on master 86afd67c) by the second reviewer, Fable 5.2, 2026-12-26 19:22Z.

**Verdict: OK to merge.** No answer against STD3.10 as the PR words it, and lenient mode answers as before.
The PR changes a rule in docs/spec/std.md (STD3.10), so that page is Robert's to approve.

Tools: tools/late-reviews/14191/ (gen.py is Python because the model must not share std's code).

- **1,800 random texts against a model of the rule** (gen.py, judge.py; 13 types and modes, each by `fromJson` and
  by `fromJsonValue` of the parsed text): a five-field record with a nested record, a list of literals and a map,
  in both modes; a list and a map of small records with a `Json` field, in both modes. Unknown names include "",
  "a/b", "~", "é", an emoji, a name one letter off, written plain and with `\u` escapes. Texts that are JSON:
  41,340 answers, all as the model says (kind, path and `at`; 1,166 of them an "unknown"). The model for
  `fromJsonValue` goes record by record: its unknown members in the text's order first, then the fields. Texts
  that are not JSON (210 of 1,800): every answer is an error.
- **Lenient mode as before:** the same 1,800 texts without the strict calls, run with the base's std: 37,800
  answers, byte for byte the same, valid and invalid texts alike.
- **By hand (s1.vl, 43 calls, each in three ways):** an unknown member before and after the known ones, in a nested
  record, in a record of a map under a key with `/` and `~` (`/m/a~1b/~0x`), in the second record of a list, in
  lists of lists and maps of lists, beside `Json` fields that hold objects with any names (not errors), a name that
  is a field once its `\u` escape is read (no error) and one that is not (error with the decoded name), "" and
  `Port` and `port ` as names, a top-level list, map and `In | null`. A text cut off: inside the unknown name or
  its escape the answer is "syntax"; once the name is whole it is "unknown" at the name, whatever follows (no
  colon, a cut value, `1e999`), which is what the page says ("the first one met … the rest of the text may not be
  JSON"). An unknown member given twice is "unknown" for the text and "duplicate" for the parsed value, since
  `parseJson` refuses first. `mode` takes only its two literals ("strikt" is refused with "did you mean").
- **The generated copies** (std/embedded.ts, scripts/vl-host/src/std_embedded.rs) hold std/json.vl exactly.
- **Programs that import std:json** (30 in the repo): the same answers with the base's std and the head's, on the
  new core and on today's with a build of the head. The PR's own case prints its 33 expected lines on the new
  core; today's core refuses both functions by name, as before.
