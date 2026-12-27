# Spec wording for the unused-result warning (for Robert's review, docs/spec is his)

Robert, 2026-12-25: "`a.reversed()` should in general return a warning if the result isn't consumed. This
is just a dead expression we know has no side-effects, right?"

Built in the new core only (`compiler/core/unused.vl`); today's compiler doesn't give it. Two places change.

## diagnostics.md D3.1, the row of `unused-pure-expression`

> | `unused-pure-expression` | warning | a value computed and dropped: a statement that is not the last of its block, or the last statement of a block whose value is discarded (an `if` statement's arm, a loop body), recursively; or a call, wherever its result is dropped, that does nothing but give it (below) |

And below the table:

> A call does nothing but give its result when nothing that it runs, the functions that it calls included,
> changes an object or a variable that exists outside the call, or uses the host. A call that may stop at a
> `!`, an `as!` or a function that never returns, written outside std, does something: it may be there for the
> stop. An index or a division that may fail, and a loop that may not end, don't count. A call through a
> value whose function isn't known is not warned.

## expressions.md E13.1, the sentence on a body's tail

Today: "Anywhere else, a pure expression at the tail warns (`discarded-tail-value`) and a call does not."

> Anywhere else, a pure expression at the tail warns (`discarded-tail-value`). A call there warns only where
> it does nothing but give its result (`unused-pure-expression`, [D3.1](diagnostics.md#d3-1)).

## Examples

```vl
a.reversed()             // warning: nothing uses the result of `reversed`, and the call does nothing else
a.reverse()              // no warning: it changes `a`
xs.map((x) => x + 1)     // warning
xs.map((x) => log(x))    // no warning where `log` prints
sure(x)                  // no warning where `sure` is `return x!`
```
