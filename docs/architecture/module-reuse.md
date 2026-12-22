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
the module leaves out is written in as the check inferred it, each type by the name its own
declaration has in this module; a result with no such name keeps its body. Lines stay where they are,
so a note that points into an import points at the real line. An importer checked against interfaces
runs the ordinary pipeline; there is no second reader of a module.

**A body stays unless a cut is listed.** `cutRet` cuts a body only when all of these hold:

- every parameter is annotated, and no parameter or result is open, generic or able to hold a function;
- the result is a scalar, or an object the body makes and hands to nothing but its caller
  (`returnsNew`), so no other name can reach what an importer receives;
- it is neither a getter, whose body is held to the getter rules, nor a one-statement `boolean` test,
  which guards its argument.

What a cut function writes, through a parameter, a free binding or an alias, is a summary beside the
text (`compiler/check_write_effects.vl:weStoredText`), loaded by `weCutSet`. A question about a cut
body that no summary answers is *unknown*, and is reported as an unknown callee would be.

**Unknown importers.** A module checked apart from the program has callers and writers no scan finds.
`compiler/check_shared.vl` says which: every exported declaration, except those of an entry nothing
imports. A reader that lists the calls, writes or values of a declaration (`check_write_scan.vl`,
`check_getter_effects.vl`) answers *unknown* for a shared one, and for every path into an object while
part of the program is missing. So a module that is clean alone is clean whatever imports it.

**A type an importer decides.** `ifaceLets` lists the type the module's check gave each exported
binding that writes none. A module with an exported type still open has no interface. A check that
gives a held module's binding another type than its list records keeps nothing, which sends the
program to the whole check (`compiler/driver.vl:ifaceKeep`).

**The steps.** `compiler/module_reuse.vl` visits the modules imports first. A module's key is its own
key and source, with a digest per import of that import's interface and of every interface it reaches,
the home modules its method calls may reach included. The digest reads tokens, so a comment, a moved
line or an unreached private function leaves it alone. A key the store holds gives the interface and
the module's own findings. A key it lacks checks the module alone, as its own root, against its
imports' interfaces. The entry comes last, the same way.

**Only a clean answer is reused.** The whole program is checked when a module checked alone reports
anything, when one has no interface, or when more than `RU_MISSES` modules and over half of those
looked up had to be checked. Unknown importers decide what is reused and never what is reported: every
error a user reads comes from the ordinary whole check.

**One whole check files every interface.** `reuseWhole` first checks the program with every module's
exports shared. Clean, that check says of each module what checking it alone says, so all their
interfaces are kept and nothing more runs. When it reports a type error, or a module alone already
did, the ordinary whole check answers.

**The stores.** `module_reuse.vl` keeps the last interface of each module on its instance. The CLI
files each one in the compile cache under kind `iface`, whose key adds the compiler's identity and
the flags. Checking several files takes importers first (`compiler/cli.vl:cliOrdOrder`), so the first
whole check leaves an interface for each of the rest. The editor calls `checkReuse`, reads the errors,
then `reuseRestore`, which loads the program's own sources back.

## Prevents by construction

A narrowing kept, a widening delivered or a type named in an importer's check on the strength of a
body or a caller that check did not read: a body is absent only under a rule above, and a scan that
would have to see the rest of the program answers unknown.

## Gaps

- A type declared outside a module's imports can still change what the whole check says of a
  literal with the same fields. The module alone is clean, as M7.1 has it.
- An export added to a module moves its digest for every importer, one that does not name it included,
  so a new export in a widely imported module costs a whole check.
- An error anywhere costs the whole check. A program that is clean as it stands and not with its
  exports shared pays for two, and files nothing.

## Checked by

`tests/vl-instruments/module_reuse.test.vl` runs both checks and compares every row, over a fixed set
of edits and over programs drawn by `tests/vl/support/reuse.vl`, whose modules meet in each way an
interface has to describe. `tests/node/lsp_recheck_wasm.ts` does the same through the editor's entry
point.
