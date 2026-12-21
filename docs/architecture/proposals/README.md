# Proposals

[Architecture](../README.md) › Proposals

A proposal is the spec of a mechanism that is not built yet. It follows the level-1 page template
with status `planned`, saying what it would replace in "How it would be built", and an
"Open questions" section (the rulings it needs).

## Index

| id | the one fact |
|---|---|
| [`stackify`](stackify.md) | evaluation order is the order of `let`s; lowering reads a stack-carried mark |
| [`views`](views.md) | a value stored at one row and read at another goes through a view, never a copy |
| [`mod-check`](mod-check.md) | a module's check is a function of its source and what it reads from its imports; a compile reads a kept check under the same key instead of checking the module again |
| [`fn-family`](fn-family.md) | a function value created in a keyed unit names its declaration and the creator's key; fnrep resolves its unit at each decided signature |
| [`phase-life`](phase-life.md) | every compiler table is released at the entry of the phase after its last reading phase; a read after release traps |

## Lifecycle

- **On acceptance** a proposal becomes a level-1 page (`docs/architecture/<id>/README.md` or
  `docs/architecture/<id>.md`) and gains a row in the architecture README; its file here is
  removed in the same change. Its status then moves to `partial` or `built` as the code lands.
- **On rejection** the proposal is deleted. A mechanism's reason lives in its page, so the reason
  goes in the page of the mechanism that stays; a language rule's goes in the spec rule's `Why:`
  line.

## Convention

An inventory row whose defect no mechanism owns proposes one here: the row names the missing
fact, and the proposal states it as an invariant with its producers, readers and what it
replaces. Bugs point at mechanisms; a proposal never lists bugs.
