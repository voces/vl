# Doc comments

`///` starts a doc comment; `//` starts an ordinary one ([spec L2.1](../spec/lexical.md#l2-1)).
The difference is who reads it. A `///` block written directly above a declaration is that
declaration's documentation: the editor shows it on hover wherever the name is used, and in
the completion list while you are still choosing the name. A `//` comment is for whoever reads
the source, and no tool shows it anywhere else.

```vl
/// Greets a person by name.
/// The second line is part of the same block.
import { stdout } from "std:io"
function greet(who: string): string { return "hi " + who }
stdout.writeLine(greet("Ada")) // prints hi Ada
```

Hovering `greet`, at its declaration or at any call, shows both lines above the signature.

## What attaches, and what does not

A block attaches to the declaration on the **next line**. Nothing else does:

```vl
/// Attached: the very next line is the declaration.
const answer = 42

/// NOT attached: a blank line ends the block.

const other = 7

// NOT documentation: two slashes, not three.
function ordinary(n: i32): i32 { return n }

const x = 1 /// NOT documentation: a `///` after code comments that line and documents
/// nothing.
```

`vl fmt` uses the same rule to decide which code a comment belongs to, so it never moves a doc
block away from the declaration it documents.

Every declaration can have one: `function`, `type`, `const`, `let` and `get`, at module scope
or inside a block, exported or not. With `export`, put the block above the whole declaration.
A field of a record type can have one too, and the editor shows it when completing `v.`:

```vl
/// A point on the screen, in pixels.
export type Point = {
  /// Distance from the left edge.
  x: i32,
  /// Distance from the top edge.
  y: i32,
}
```

The documentation travels with the declaration, so a module that imports `Point` sees it too.

## What goes in one

The text after `/// ` is **markdown**, rendered by the editor. One space after the slashes is
removed, so `/// Greets` reads as `Greets`; any further indentation is kept, so a nested list
or an indented code block survives.

Write what a caller needs and cannot read off the signature: what the function does, what its
arguments mean, what it returns, and the edge case that will surprise them. The editor already
shows the types beside your text, so do not repeat them.

```vl
/// Counts the words in `s`: the runs of characters other than spaces.
///
/// Leading, trailing and repeated spaces start no extra word, so `"  a b "` has
/// two words and `""` has none.
import { stdout } from "std:io"
function wordCount(s: string): i32 {
  let n = 0
  let inWord = false
  for c in s {
    if c == 32 {
      inWord = false
    } else if !inWord {
      inWord = true
      n += 1
    }
  }
  return n
}
stdout.writeLine(wordCount("  a b ")) // prints 2
```
