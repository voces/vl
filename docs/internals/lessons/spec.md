# Lessons: changing and reviewing the spec

Read before changing `docs/spec/`, its grammar, or how the language decides a small case.

## What the owner decides, and how

- Changes of meaning go to the owner as an idea with an example, background first, what other languages do, and a recommendation. Wording-only changes need the locked-path approval but no opinion.
- A rule is judged by merit first: does it follow from a more general rule, is it the easiest to reason about and the most expected, and is it handled generically with little code. Usage is the cost of a change, not the reason.
- Small cases: vl is self-consistent and does what a user or an LLM expects.
- Before proposing a change, look in the git history for an earlier ruling (`git clone --bare --filter=blob:none`, `git log --grep`), and run claims about what vl does on the compiler.
- Spec text is plain, short, neutral and in the present tense, in the tone of the section around it: neither legal language nor addressed to "you". Prefer deleting a caveat to adding one.

## A cold review of a chapter

1. Write 6 to 10 programs per rule and take the answers from running them.
2. Give a reader with no other context the rule's text and a page of basics. Ask for each answer with "clear" or "unsure", and for the two hardest sentences. That last answer finds the most. One reader takes 3 to 5 rules and about 20 programs.
3. A miss is often a place where the compiler differs from the rule. Record a `Status:` and a row in [`core-open-work.md`](../core-open-work.md), or bring an idea. Don't change the meaning.
4. Compare old and new text claim by claim, and try to break each new sentence with programs, with `-O` and with the thing one level inside another value, before `spec-reviewer`.

- Readers miss a condition in a list at the end. Put it beside the opening sentence. A table of warnings needs a short example in each row.
- A "what you have, what to write" table is easy to read and easy to make too wide: try each row with `i64` and `f32`.

## Simplifying a rule

- Build a compiler that reports a marked fault where the simpler rule would act, and run it over all programs. Mark every path, and try each form by hand first (`if`, `match`, `??`).
- To find exceptions, write one program two ways: directly, through a variable, through a function. Differing answers show them.
- Programs inside strings of tests are not in such a count. Run all of `tests/vl*` too.

## Grammar

- `docs/spec/grammar.md` is checked against the parser by `scripts/spec-grammar.vl`, also with broken copies (`--edits 20 <dir>`). A change of syntax changes both. Alternatives are ordered, and an optional part falls back silently where the parser commits, so commit with `!"["`, `!"<"` or `!"|"`.
- It checks only what fits, not the tree, the words or the prose.
- A `>` can be joined to `=` (`Set<i32,>= x`): use `atTypeGt`, `expectTypeGt` and then `noExtraGt`. Where a type ends comes from the parser (`typeEnd`).
- `vl fmt` keeps a statement that it can't print, without a word. Put badly spaced input in `tests/fixtures/fmt`.
- New examples run in the second interpreter as well; what it can't run goes into `scripts/oracle/spec-skips.json`.

## Known cases

- A case in `tests/cases/known` states what is right (`@want`, `@want-error`) and what comes today. Leave places such as "(in `f`, at 10:57)" out of `@error` lines. 57 kept refusals there have not been compared with today's spec; some may be right.
- One example that works doesn't settle a broadly worded gap. Try the form without types, from an imported module, and as a function value too.
