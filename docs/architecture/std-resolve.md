# std resolution (`std-resolve`)

[Architecture](README.md) › `std-resolve`

**Status:** partial

**Invariant.** A reserved module key resolves to exactly one source per compilation: `std:` from
one host-pinned root (`$VL_STD`, a development tree's `std/`, or the copy embedded in the binary),
`vl:intrinsics` from the compiler, whose exports bind the named intrinsic and no program binding
captures. Within a compilation each source file has exactly one module key, which `modPathKey`
derives from the file's absolute path.

## How it works

**The compiler names, the host reads.** The compiler never touches a filesystem for `std:`. A
well-formed `std:` specifier (`std:` then `/`-separated `[a-z0-9_]` segments) is its own module
key, returned verbatim by `modResolveSpecifier`. A std module may import another std module but
never a relative path, since it has no directory. Every module key the compiler needs goes to
the host as one read request, so the host is the only party that maps a key to bytes.

**One file is one key.** A file's identity is its normalised absolute path,
`compiler/driver.vl:modAbsKey`, which keys the staged root map, so a file's root and its stable id
do not depend on how the entry was named. Its key, `modPathKey`, renders that path in the
compilation's one form: absolute when the entry was named absolutely, else relative to the staged
working directory. The relative arm of `modResolveSpecifier`, the module commit (the entry's own
key) and the cache lookup all key through it, so every lexical spelling of one file is one module
(modules.md M6.1). The form follows the entry so a diagnostic labels a file as the user named the
program. A host that stages no working directory (the LSP, whose keys are absolute) keeps the
normalised spelling.

**`vl:intrinsics` is the compiler's own.** The one other scheme a specifier may name is the
reserved module of the numeric intrinsics. `modResolveSpecifier` returns it verbatim, and the
loader commits it itself, with no source, so no host reads it. Its exports are each numeric
intrinsic spelled `__name__` (`compiler/driver.vl:intrOfExport`). An import's merge target is the
intrinsic's plain name (`modIntrTarget`), so the checker and the emitter see the intrinsic itself,
and an alias renames it: the emitter's intrinsic route (`numIntrCallReached`) resolves by
that name, and the binder writes no node. `modIntrPlains` is complete before any rewrite, since
every module's rename map is built (`modCollectSelfFns`) before the first statement is rewritten. The merge's rewrite renames a program binding of that plain
name apart (`modShadowBind`), the rule an ambient function has, so no binding captures the import.
`std:math` re-exports them under their plain names. A plain name is bound only by an import or a
declaration: a read that no rename row and no shadow binds is renamed apart to a spelling nothing
declares (`compiler/driver.vl:modIntrUnboundRenamed`; the single-source rewrite adds a row for a
top-level declaration), so it is the undeclared name, which `undeclaredImportRaise` refuses naming
`std:math`, the plain names' one home, whichever other module exports a same-named function.

**The native host picks the root once per process.** `std_source` decides on first use and
caches the answer:

1. `$VL_STD`, if set (a distribution binary announces the override on stderr);
2. on a development build only, the nearest ancestor of the **executable** that holds both
   `compiler/entry.vl` and a real `std/` (`dev_tree`; a directory counts as VL's std only if it
   holds the marker modules);
3. otherwise the copy embedded in the binary.

A distribution build never consults a development tree and notes, once, a stray `std/` beside
the binary that it ignores. `read_module_key` routes every `std:` key through
`read_std_module`, which reads `<root>/<name>.vl` or the embedded table, and on a miss says once
where it looked and why that root was chosen. The compile cache records each read, so a cached
build is keyed on the std bytes it actually saw.

**Other hosts pin their own root the same way.** The Deno test runners resolve `std:` relative
to the checkout. The LSP and the playground resolve it from `std/embedded.ts` through one reader
wrapper in `lsp/src/editorText.ts`. Each host serves one root for a whole compilation.

**The embedded copies are generated.** `scripts/gen-std.vl` walks `std/` once and writes the
binary's table (`scripts/vl-host/src/std_embedded.rs`), the LSP's and playground's
(`std/embedded.ts`), and `compiler/std_receivers.vl`, the export and receiver table the checker's
missing-import hint names without loading std. That last table is read off the compiler's own
check of each std module (`stdExportsText`), so its types are resolved, not spelled. `vl std
--hash` and `vl --version` report which root is in use and its digest.

## Interface

- **Producers** (write the fact): `scripts/vl-host/src/main.rs:std_source` (the root),
  `scripts/gen-std.vl:collectStdSources` (the embedded copies), `compiler/driver.vl:modAbsKey`
  (a file's identity) and `compiler/driver.vl:modPathKey` (its key), read by
  `modResolveSpecifier`, `modCommitStr`, `modCommitCached`, `modRootCommit` and `modIdKeyOf`.
- **Readers** (consume it): `scripts/vl-host/src/main.rs:read_module_key` and
  `scripts/vl-host/src/main.rs:read_std_module` on the native host; the compiler's module loader
  through `compiler/driver.vl:modResolveSpecifier`; `vl std` and `vl --version` through
  `scripts/vl-host/src/main.rs:resolved_std_modules`; the missing-import hint's receiver fit,
  `compiler/check_demands.vl:stdRecvFits`, over the generated table's spelling (builtin leaves,
  type parameters, `[]`, `{[K]:V}`, a leading `readonly`, `|`).

## Entry points

- `scripts/vl-host/src/main.rs:std_source`: the one root, decided once per process.
- `scripts/vl-host/src/main.rs:dev_tree`: the development checkout the executable sits in, if any.
- `scripts/vl-host/src/main.rs:read_module_key`: the single host reply to every module read.
- `scripts/vl-host/src/main.rs:read_std_module`: a `std:` key to source, with the miss explanation.
- `compiler/driver.vl:modResolveSpecifier`: a specifier to a module key; `std:` keys and
  `vl:intrinsics` pass verbatim.
- `compiler/driver.vl:modPathKey`: a file's key in the compilation's form, read by the resolver,
  the module commit and the cache lookup; `compiler/driver.vl:modAbsKey`: a file's identity, read
  by the root map and `modIdKeyOf`.
- `compiler/driver.vl:intrOfExport`: the intrinsic a `vl:intrinsics` export binds (producer);
  `compiler/driver.vl:modIntrTarget` is its merge target and notes the plain name, which
  `modShadowBind` and `modRenamed` read to rename a same-named binding apart, and
  `compiler/driver.vl:modImportIsIntrinsic` reads the origin for the reserved-name check.
- `compiler/driver.vl:stdExportsText`: the std export table the generator reads back.
- `scripts/gen-std.vl:collectStdSources`: the walk every embedded copy is written from.

## How it is checked

- `tests/vl/std_resolution.test.vl` pins resolution and specifier refusals against a `$VL_STD`
  workspace.
- `tests/vl/module_key_canonical.test.vl` pins one module per file across climbing and entry
  spellings.
- `tests/vl/std_cmd.test.vl` compares the host's std digest with an independent one computed by
  `scripts/gen-std.vl`.
- `tests/node/std_embedded.ts` fails when an embedded copy is stale against `std/`, and CI's
  release job refuses a binary built from a stale `std_embedded.rs`.

## Prevents by construction

One file loaded as two modules because two imports spell its path differently, lexically. A compilation
that reads two different std trees, or a released binary that compiles against
std sources its seed never saw. An imported intrinsic that computes otherwise than the intrinsic:
the import binds that intrinsic, not a wrapper of it. A plain intrinsic name a module reads without
binding it.

## Status and gaps

Partial: every host serves one std root per compilation, chosen by a fixed ladder; the module-key
and `vl:intrinsics` gaps below keep it partial.

- Keys are lexical: a directory reached through a symlink is a second path, so its files key apart.
- A host that stages no working directory keeps each key's normalised spelling, so two relative
  spellings that climb above a key's first segment stay two keys there.
- The key form is a per-compilation mode, and `modCommitCached` looks a key up before the entry
  sets it (a cache miss at worst). Keys always absolute, with labels rendered relative at the
  diagnostic edge (`cliDiagFile` keeps its own label table), would remove it.
- `modOrderPathOf`, `compiler/cli.vl:cliPathKey` and `lintScopeKeyOf` still re-derive a file's
  identity from a rendered key instead of reading `modAbsKey`.
- On a development build the seed resolves from the working directory first while std resolves
  from the executable's tree, so a probe run from a worktree can pair one tree's seed with
  another tree's std unless `$VL_STD` pins it.
- The Deno runners resolve std from the checkout independently of the native host, so the two
  host families agree only while both run from one tree.
- The skeleton check and check-within's `wiPrep` compose a target as `name + modSuffixOf`, which
  for `vl:intrinsics` names nothing declared; both fall back to a whole check.
- Go-to-definition, hover and references through an intrinsic's import find nothing; the
  re-export line in `std:math` is not reached.
- An import from `std:math` costs the module about 130 bytes over the same intrinsic imported from
  `vl:intrinsics`, and the `__trap_flush__` host import, whatever it reaches.
- The numeric-method hint (`x.sqrt()`) and the near-name suggestion still offer a plain intrinsic
  name with no import named.
- The hint's receiver fit re-derives admission from the table's spelling instead of `assignable`;
  the two agree only while the spelling's grammar mirrors assignability (exact list elements and
  map keys and values, as both are invariant).

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- module resolution: from `docs/internals/modules-design.md`
- std as API surface: from `docs/internals/std-design.md` and `docs/internals/std-api-review.md`
