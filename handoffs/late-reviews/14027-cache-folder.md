# #14027 (CORE-2b, the new core keeps each module's results in the cache folder) at d47bd5c8: OK, one stale message

Reviewer on Fable 5.2. Built the head's compiler and its own host. Tools:
`tools/late-reviews/14027/` (`seq.sh scn/sNN`: a program taken through edits, each step
checked and run with the cache carried over, from nothing, and by today's compiler; `dmg.sh`; `dirs.sh`).

**OK to merge. No wrong answer, no mistake let through, no build that differs in bytes. One error message
keeps an old internal name (below).**

## The one difference

`tests/cases/modules/generic-alias-base-shadows-import`, a program with two errors, after a comment is put in
front of `util.vl` (`scn/s60`):

```
cached: `Box@3f9f643ae6c8efa5584d4f51c7088481` takes 0 type arguments, and here it has 1
fresh:  `Box@c95a5ceefa57ca23f319b32f7b9d727d` takes 0 type arguments, and here it has 1
```

`main.vl` is taken and its message names the type by a digest of `util.vl`'s old text. The digest should not
be in the message at all (a build from nothing shows it too); without it the two are equal.

## What held

- **The six fixes.** Two and three programs sharing a module of un-annotated functions, built in turn,
  with the module edited between (`s01`, `s18`, `s23`); a parameter made a rest parameter and back, with the
  callers as they were (`s02`); a one-file program built twice, edited and put back (`s03`); `1e999` corrected
  in the library and in the entry, and written again (`s04`); warnings and the lint's notes on every
  step; std's modules in every program.
- **What a module takes from its imports**, the importer untouched (`s05` to `s17`, `s26`, `s29`, `s33`,
  `s40`, `s61`, `s62`): a result's type, a constant's value and type, a record's fields, their order and
  types, a shared `let`, an export removed, made a constant, a type, private and back, a chain of three
  modules, start order and a shared list, an alias and a nominal type, methods and defaults, lines
  moved under a trap and under a message, a function that no longer never returns, one that comes to
  clear a field, two modules that swap texts, declarations put before, behind and in another order,
  12 kinds of mistake in the importer while the library moves.
- 26 sequences, 240 steps, each as `check` then `run`; five again as `run` then `check`; six with
  `build` and `build -O` between, bytes equal to a build from nothing at every step.
- **Damaged files** (`dmg.sh`): each of the 4 record files of two programs cut in half, emptied, one byte
  changed in the body, the digest and the magic, bytes added, replaced by another record's file,
  removed: 64 caches, all build as before, twice.
- **The same files from another folder**: `sub/main.vl`, `main.vl` inside `sub`, an absolute path, `../sub/main.vl`:
  messages and trap lines name the module as that build spells it.
- **The repo's 285 programs of several files** (`dirs.sh`): cold, warm, with a comment before each other
  module and with it taken out again, against a build from nothing: the one difference above.

## Not tested

Two builds at the same time on one folder; the folder's size limit; the editor's path; host programs
(`vl build --dts`, exports) beyond what the repo's cases hold. 212 of the 285 repo programs stop at an error
in this batch's core (most at "not built yet"), so they compare messages, not output.
