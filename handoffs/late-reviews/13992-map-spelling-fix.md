# PR 13992 (C151: `Map<K, V>` in messages, `--fix` rewrites the braces), second review

Head read: 7e01f9ef. Verdict: OK to merge once CI is green. No fault found in what `--fix` writes.

## Checks

- Every single-file program of tests/cases that holds a brace map type or `x: Map<..> = Map()` (1,877 files): run, `vl check --fix` on a copy, run again (tools/late-reviews/fix-all.sh). 1,799 print the same before and after, 29 fail before and after with the same first error, 45 are left alone, 4 fail with another first error for a reason that isn't the fix's (below). None that ran stops running.
- A second `--fix` on 303 of the fixed files changes nothing.
- Brace spellings left after the fix: only in comments and strings, in two files that declare their own `Map` or `Set` (by design), and in one type that D21148 (filed by this PR) makes the compiler refuse once respelled; the fix's trial run leaves that one as it was.
- 40 files written by hand: the old spelling in comments and strings (also inside `\{…}` holes and beside non-ASCII text), CRLF and tabs, `}=`, `}==`, `}!=`, `}=>` with no blank, `>>` and `>>>` closers, maps nested four deep, in `is`, `as`, `match` arms, type arguments, function types, tuples of records, `readonly`, generic aliases; and for the move to `Map<K, V>()`: a next line that opens with `(`, `[`, `-`, a string or `.`, `;` on the same line, a trailing comment, a default parameter value, `let`, inner blocks. All parse, check and print the same. A map type can't be written over several lines today, so no comment can sit inside one.

## Notes, no change asked

- Two messages still show braces when the source does, since they echo the type as written: `unknown type '{[N]:i32}' within 'i32|{[N]:i32}'` and `operator "[]" for {[string]:i32} can never dispatch: indexing Map<string, i32> is …`. Both go away with step 2.
- The four "other first error" files: after the fix, `i32 | Map<N, i32>` with a key type that can't be a key says "A N-keyed Map is refused" where the brace form says "unknown type"; and one file gains the import that its expected error asks for. Neither is a fault.
- A file that uses the word `Map` or `Set` in any other way (a field named `Map`, a parameter, a value `const mk = Map`) gets no map edits at all, without a word in the summary line.
