# The VL language specification

This directory states VL's surface: what a program means, which programs are legal, and
what the standard library and the command-line tool promise. It does not say how the
compiler achieves any of that. Representations, passes and emitted wasm are covered in
`docs/architecture/` and `docs/internals/`.

Each chapter states the rules in force today, says why where the reason is not evident, and is
marked where the compiler has not caught up.

## Chapters

| chapter | covers |
| --- | --- |
| [lexical.md](lexical.md) | source text, comments, identifiers, keywords, literals, operators, line continuation |
| [types.md](types.md) | primitives, literals and inference, literal types, unions |
| [records.md](records.md) | records, nullability, lists, maps and sets |
| [functions.md](functions.md) | function types, generics, aliases and nominal types, `typeof` in a type |
| [expressions.md](expressions.md) | operators, mixed numeric operands, constant arithmetic, casts, evaluation order, calls, indexing, block values, lambdas, list spread |
| [statements.md](statements.md) | programs, bindings, scope, blocks, `if`, loops, labels and loop values, `match`, `return` and `never`, local declarations |
| [narrowing.md](narrowing.md) | narrowable places, null tests, `is`, literal and discriminant tests, where a fact holds, writes and joins, what ends a fact |
| [modules.md](modules.md) | modules and visibility, exports, imports and specifiers, re-exports, names and the ambient set, running order and cycles, inference across modules, `extern` |
| [diagnostics.md](diagnostics.md) | severities, errors and the build-time rule, findings and their codes, the `vl check` gate, exit codes, traps, suppression |
| [grammar.md](grammar.md) | the whole syntax in one place: statements, expressions, types, patterns, and where a line break ends a statement |
| [std.md](std.md) | what std is, what it promises, and an index of its modules and exports |

Open questions the sources do not settle are collected in [OPEN-QUESTIONS.md](OPEN-QUESTIONS.md).

A change to a rule here is reviewed against the languages in
[REFERENCE-LANGUAGES.md](REFERENCE-LANGUAGES.md) by the `spec-reviewer` agent
(`.claude/agents/spec-reviewer.md`).

## Design principles

These are weighed against each other, not ranked. A rule that gives one up for another says why.

* **Maximal inference.** A program with one sensible meaning needs no annotation.
* **Consistent.** One question gets one answer everywhere. Moving a value into a variable, a list, a
  field or a function does not change what the program does.
* **Works as expected.** Someone who knows another widely used language guesses right. What a language
  keeps only for backward compatibility does not count.
* **Helpful errors.** An error says what is wrong and what to write instead, for a reader that is
  often a language model. A rule that cannot be explained that way is a candidate to change.
* **No silent wrong answers.** A program that cannot do what it says is refused, or stops with a
  reason.
* **Pay only for what you use.** A feature costs nothing in a program that does not use it.
* **One spelling.** The language spells each thing one way. A second spelling is chosen, and
  its rule says so.

The standard library has its own ([std.md](std.md#std1)).

## Conventions

**Normative words.** *Must*, *is*, and *is refused* state the rule. A program that breaks a
rule is refused by `vl check` with an error, unless the rule says it traps at run time, or the
break is in a dependency function the program does not reach ([diagnostics.md D4.7](diagnostics.md#d4-7)).

**Rule shape.** The spec is written for someone who writes VL programs, not for someone who builds
the compiler. A rule reads in this order:

1. A title that names what the programmer is doing, as a heading.
2. One or two plain sentences on what the rule lets you do, or what it is for.
3. A short example, straight away: one that works, and one that is refused where the rule refuses
   something.
4. The cases, as bullets or short paragraphs with a bold label, each beside its own example. A list
   that maps inputs to results is a table. The common case is first and rare exceptions are last.
5. `Why:` and `Status:`, each only where it applies. A rule whose reason is evident from its text has no `Why:`.

**Wording.**

- One idea in each sentence. A condition is written "if …, …", not as a clause in the middle.
- A refusal says what you cannot do, why, and what to write instead.
- Everyday words: *variable*, *field*, *element*, *assign*, *pass*, *unannotated parameter*. A term the
  spec makes up is set in italics and explained where it is first used in a rule.
- A link to another rule goes at the end of its sentence or clause, and the sentence reads on without it.
- What the compiler does inside is left out.

A rule whose prose passes about 40 lines
is split into lettered sub-rules (`T9.11a`, `T9.11b`), each in this shape.

**Examples.** Every example in these chapters runs against the current compiler in CI
(`tests/vl-scripts/spec_examples.test.vl`). `// prints` gives the program's whole output. `// refused:` quotes the
start of the check error, enough to tell it from other refusals, about 60 characters at most. A runnable example is in `vl fmt`'s form, except one fenced
` ```vl layout `: its line breaks, spacing or comments are what it shows, so the formatter would
erase its point. Its `// prints` claims still run.

Every `vl` code fence in `docs/spec/`, `docs/guide/`, the comments of `std/*.vl`, `README.md` and
`docs/README.md` is graded, not only the ones that say what they print: a fence with no claim must
`vl check` clean (and `// warns:` alone is graded too). A real fragment, an elided `{ … }` body or
syntax the language does not have, takes the fence info `vl sketch` and is exempt; the number of
sketches may not rise over the change's base. A free-variable fragment is written as a complete
program instead.

```vl
const x = 0x10 + 1
print(x) // prints 17
```

**Why.** A rule whose reason is not evident from its text carries a `Why:` line: the reason in
one to three sentences, why this rule and not another. A rule has at most one. It gives VL's own
reason: what other languages do, and whether a later reversal would break programs, go in the PR
that sets the rule. It names no person, date or record; git history and the PR that set the rule
carry who decided it (`git log -S` on the rule).

> Why: A `boolean` that is silently a number makes `flag + 1` and `count == true` legal, and both are mistakes.

**Status.** A rule the compiler does not fully follow ends with one `Status:` line:
`Status: partial: <what differs, in words>`, or `Status: planned.` for a rule, or a part marked
**[planned]**, that is ruled and not built. A rule with no `Status:` line is built. The line cites
no defect id or date; a program the compiler gets wrong is a known case in `tests/cases/known/`.
A std name a ruling retires says only that it still imports, since the retirement is std work
that goes through the std-api-reviewer agent ([std.md STD3.2](std.md#std3-2), [STD3.4](std.md#std3-4)).
The status line records the gap and does not relax the rule.

> Status: partial: `==` on two maps or two sets is refused.

**Open questions.** Where the sources are silent or disagree, the chapter writes
`Open question:` and states what the compiler does today. The question is collected in
[OPEN-QUESTIONS.md](OPEN-QUESTIONS.md) with options and a recommendation. The spec does not answer it.
Once ruled, the question's section is deleted there, and the chapter states the rule, with a
`Why:` line where its reason is not evident.

**Purpose.** A construct whose reason to exist is not evident from its meaning gets one sentence
saying what it is for ("It exists for …"). The sentence is one line of intent, never a design
argument; the argument, when one is needed, is the rule's `Why:` line.

**Rule ids and links.** A rule's id (`T4.6`) is stable, and so is its anchor
(`records.md#t4-6`), which every rule and section carries. Every
cross-reference is a link: a rule id or a chapter name. The spec links only within itself; documents about the
compiler link into the spec, not the other way. `vl run scripts/spec-links.vl` writes the anchors and
links, and the spec test reds on a duplicate anchor, a link that resolves to nothing, or a rule
reference left unlinked.

**Sources, in order of authority.** The order is:

1. The spec's rules, as rulings set them.
2. The comments in `std/*.vl`, for what its rules leave to one module ([std.md STD2.1](std.md#std2-1)).
3. `docs/guide/` and the design documents in `docs/`.
4. The compiler's observed behaviour.

Behaviour that contradicts a rule is a defect, and is filed as an inventory row.
A defect whose right behaviour a plain reading of an existing rule already decides cites that rule
and adds no text to it; a rule is written for the class, not grown a clause or example per defect.
Why: a rule that collects every case found stops being readable as the rule.
Behaviour that no rule or document covers is described as it is, and is marked as an
open question if it matters.
