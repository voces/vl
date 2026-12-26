# std resolution (`std-resolve`)

[Architecture](README.md) › `std-resolve`

**Status:** partial

**Invariant.** A reserved module key resolves to exactly one source per compilation: `std:` from
one host-pinned root (`$VL_STD`, a development tree's `std/`, or the copy embedded in the binary),
`vl:intrinsics` from the compiler, whose exports bind the named intrinsic and no program binding
captures; within a compilation each source file has one module key (`modPathKey`, from its
absolute path) and one root (the host's answer, read by its stable id and its `root:` imports
alike), and one resolver, `modResolve`, decides every specifier's key or refusal.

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

**One resolver decides, and the editor asks it.** `compiler/driver.vl:modResolve` returns a
specifier's key or the sentence that refuses it, and the import diagnostic renders that sentence
rather than deciding again. The LSP asks the same function through the seed's resolver channel
(`resolveSpecPush`, `resolveRun`; `WasmChecker.resolveSpecifier`), so rename's specifier scan
and auto-import's specifier choice read the compiler's keys, not a copy of its arithmetic.

**`root:` resolves against one root per file.** A module's root is the nearest ancestor of its file
holding a `vl.json` file or a `.git` entry ([modules.md M3.7](../spec/modules.md#m3-7)). The host
owns the walk, as it owns every read: `scripts/vl-host/src/main.rs:module_root_of` answers a root
query, and with no marker above the file it answers `--root`, which the host reads from its own
command line once (`root_flag`); `vl run -e` and standard input start from `--root` alone, which the seed commits (`cliRunSource`). Every
compile asks its entry's root as a recorded read (`note_compiling`), which a cache hit replays, so a
`vl.json` holding more than whitespace stops every compiling command with exit 1. The answer is staged beside the module's source
(`RootIn`, `modRootCommit`, keyed by `modAbsKey`) and recorded by the compile cache with every
other read, so a cached build keys on the root it saw. The same root keys the module's stable id
(`modIdKeyOf`) and resolves its `root:` imports (`modResolve`), so a file has one root for both. A
`root:` path whose segments are all names is joined to that root and keyed by `modPathKey`, so a
file reached by `root:` and by a relative path is one module. An empty, `.` or `..` segment is
refused, so no `root:` path names a file outside its root. The seed's argument parsers accept
`--root=<dir>` on every compiling command and leave its value to the host. The LSP walks the same
markers (`lsp/src/vlRoot.ts:ROOT_MARKERS`) for the root it stages; its workspace crawl keeps its
own sentinels (`lsp/src/moduleGraph.ts:WORKSPACE_SENTINELS`), a different fact.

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
declares (`compiler/today_build.vl:modIntrUnboundRenamed`; the single-source rewrite adds a row for a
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
check of each std module (`stdExportsText`), so its types are resolved, not spelled. The hint names the
module that declares the name, or one that the program imports from already and whose export has that
declaration as its origin (`driver.vl:modExportOrigin`). `vl std
--hash` and `vl --version` report which root is in use and its digest.

## Interface

- **Producers** (write the fact): `scripts/vl-host/src/main.rs:std_source` (the root),
  `scripts/gen-std.vl:collectStdSources` (the embedded copies), `compiler/driver.vl:modAbsKey`
  (a file's identity) and `compiler/driver.vl:modPathKey` (its key), read by
  `modResolveSpecifier`, `modCommitStr`, `modCommitCached`, `modRootCommit` and `modIdKeyOf`;
  `scripts/vl-host/src/main.rs:module_root_of` and `lsp/src/vlRoot.ts:projectRootFor` (a file's
  root), read through the staged root map by `modIdKeyOf` and `modResolve`;
  `compiler/driver.vl:modResolve` (a specifier's key or refusal), read by the import scan, the
  import diagnostic and the LSP's `WasmChecker.resolveSpecifier`.
- **Readers** (consume it): `scripts/vl-host/src/main.rs:read_module_key` and
  `scripts/vl-host/src/main.rs:read_std_module` on the native host; the compiler's module loader
  through `compiler/driver.vl:modResolveSpecifier`; `vl std` and `vl --version` through
  `scripts/vl-host/src/main.rs:resolved_std_modules`; the missing-import hint's receiver fit,
  `compiler/check_demands.vl:stdRecvFits`, over the generated table's spelling (builtin leaves,
  type parameters, `[]`, `{[K]:V}` for a map, a leading `readonly`, `|`).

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
  `compiler/today_build.vl:modImportIsIntrinsic` reads the origin for the reserved-name check.
- `compiler/driver.vl:stdExportsText`: the std export table the generator reads back.
- `scripts/gen-std.vl:collectStdSources`: the walk every embedded copy is written from.

## How it is checked

- `tests/vl/std_resolution.test.vl` pins resolution and specifier refusals against a `$VL_STD`
  workspace.
- `tests/vl/module_key_canonical.test.vl` pins one module per file across climbing and entry
  spellings.
- `tests/vl/root_imports.test.vl` pins `root:` from a `vl.json` and a `.git` root, `--root` on
  each compiling command and for `-e`, one module reached both ways, each refusal (a warm compile
  cache included), and the host's and the LSP's marker lists equal; `tests/node/lsp_rename_wasm.ts` holds the LSP's
  `resolveSpecifier` to the keys `moduleSurface` reads back.
- `tests/vl/std_cmd.test.vl` compares the host's std digest with an independent one computed by
  `scripts/gen-std.vl`.
- `tests/node/std_embedded.ts` fails when an embedded copy is stale against `std/`, and CI's
  release job refuses a binary built from a stale `std_embedded.rs`.

## Prevents by construction

One file loaded as two modules because two imports spell its path differently, lexically, or
because one names it by `root:`. Two roots for one file, one keying its id and another resolving
its `root:` imports. A `root:` path that names a file outside its root by its segments. An editor
that resolves a specifier to a key the compiler would not. A compilation
that reads two different std trees, or a released binary that compiles against
std sources its seed never saw. An imported intrinsic that computes otherwise than the intrinsic:
the import binds that intrinsic, not a wrapper of it. A plain intrinsic name a module reads without
binding it.

## Status

Partial. Every host serves one std root per compilation, chosen by a fixed ladder; module keys are
lexical, so a path through a symlink keys apart from its target.
The open defects are the known cases that name this mechanism:
`grep -rl "^// Mechanism: std-resolve$" tests/cases/known`.
