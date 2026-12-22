# A module check reused (`module-reuse`)

[Architecture](README.md) › `module-reuse`

**Status:** partial

**Invariant.** A check that reuses stored modules reports what a check of the whole program reports:
the same errors, warnings and hints, in the same order, at the same places.

Spec: [modules.md M7.1](../spec/modules.md#m7-1) (a module's declarations are typed from that module
and its imports, never from an importer), [diagnostics.md D2.4](../spec/diagnostics.md#d2-4).

## Scope

`vl check` of a program with imports, and the editor's re-check of an open importer. Only modules of
the entry's own project are reused; std and other dependencies are read as [`lazy-check`](lazy-check.md)
reads them. `--include-std`, `--codegen`, `--fix`, a build and an editor's symbol queries check the
whole program. The entry is checked on every run.

## How it works

**The interface.** `compiler/check_module_iface.vl:ifaceOf` writes a checked module as VL source: its
own text, with the body of each function no importer's check reads replaced by `while true {}`. A
private function nothing left spells is dropped, and so is an import nothing left spells. A result
the module leaves out is written in, as the check inferred it. Lines stay where they are, so a note
that points into an import points at the real line. An importer checked against interfaces runs the
ordinary pipeline; there is no second reader of a module.

**What an importer's check reads of a body.** Four facts cross a call, and each has one answer:

| Fact | Where it is kept |
| --- | --- |
| what the function writes, through a parameter, a free binding or an alias | a summary beside the text (`compiler/check_write_effects.vl:weStoredText`), loaded by `weCutSet` |
| whether a getter's body keeps the getter rules | a getter's body is kept |
| what a one-statement test proves of its argument | such a body is kept |
| the start order of module bindings | initialisers are kept, and a lambda or a function that may hold one keeps its body |

A question about a cut body that no summary answers is *unknown*: the check notes `WE_CUT_MARK` or
reports what an unknown callee would, and either one leads to the whole check.

**A type an importer decides.** `ifaceLets` lists the type the module's check gave each exported
binding that writes none. A module with an exported type still open has no interface. A check that
gives a held module's binding another type than its list records keeps nothing, which sends the
program to the whole check (`compiler/driver.vl:ifaceKeep`).

**The steps.** `compiler/module_reuse.vl` visits the modules imports first. A module's key is its own
key and source, with a digest per import of that import's interface and of every interface it reaches.
The digest reads tokens, so a comment, a moved line or an unreached private function leaves it alone.
A key the store holds gives the interface and the module's own findings. A key it lacks checks the
module alone, as its own root, against its imports' interfaces. The entry comes last, the same way.

**Only a clean answer is reused.** The whole program is checked when a module checked alone reports
anything, when one has no interface, or when more than `RU_MISSES` modules and over half of those
looked up had to be checked. So every error a user reads comes from the whole check, and a refusal
the reuse gets wrong costs time only. The invariant rests on the other direction: a module that is
clean alone is clean in the program.

**The stores.** `module_reuse.vl` keeps the last interface of each module on its instance. The CLI
files each one in the compile cache under kind `iface`, whose key adds the compiler's identity and
the flags. Checking several files takes importers first (`compiler/cli.vl:cliOrdOrder`), so the first
whole check leaves an interface for each of the rest. The editor calls `checkReuse`, reads the errors,
then `reuseRestore`, which loads the program's own sources back.

## Gaps

- A type declared outside a module's imports can still change what the whole check says of a
  literal with the same fields (known case D20173). The module alone is clean, as M7.1 has it.
- An export added to a module moves its digest for every importer, one that does not name it included.
- An error anywhere costs the whole check.

## Checked by

`tests/vl-instruments/module_reuse.test.vl` runs both checks over a fixed set of edits and compares
every row. `tests/node/lsp_recheck_wasm.ts` does the same through the editor's entry point.
