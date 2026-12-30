# Proposals

[Architecture](../README.md) › Proposals

A proposal is the spec of a mechanism that is not built yet. It follows the level-1 page template
with status `planned`, saying what it would replace in "How it would be built", and an
"Open questions" section (the rulings it needs).

## Index

| id | the one fact |
|---|---|
| [`modules`](modules.md) | each exported name has one binding that every import reads, and one function reads an import clause |

## Lifecycle

- **On acceptance** a proposal becomes a level-1 page (`docs/architecture/<id>/README.md` or
  `docs/architecture/<id>.md`) and gains a row in the architecture README; its file here is
  removed in the same change. Its status then moves to `partial` or `built` as the code lands.
- **On rejection** the proposal is deleted. A mechanism's reason lives in its page, so the reason
  goes in the page of the mechanism that stays; a language rule's goes in the spec rule's `Why:`
  line.

## Convention

A known case whose defect no mechanism owns proposes one here: the case names the missing
fact, and the proposal states it as an invariant with its producers, readers and what it
replaces. Bugs point at mechanisms; a proposal never lists bugs.
