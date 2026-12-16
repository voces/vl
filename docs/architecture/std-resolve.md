# std resolution (`std-resolve`)

[Architecture](README.md) › `std-resolve`

**Status:** partial

**Invariant.** A reserved module key resolves to exactly one source per compilation: `std:` from
one host-pinned root (`$VL_STD`, a development tree's `std/`, or the copy embedded in the binary),
`vl:intrinsics` from the compiler, whose exports bind the named intrinsic and no program binding
captures.

## How it works

**The compiler names, the host reads.** The compiler never touches a filesystem for `std:`. A
well-formed `std:` specifier (`std:` then `/`-separated `[a-z0-9_]` segments) is its own module
key, returned verbatim by `modResolveSpecifier`. A std module may import another std module but
never a relative path, since it has no directory. Every module key the compiler needs goes to
the host as one read request, so the host is the only party that maps a key to bytes.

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

**`root:` resolves against one root per module.** A module's root is decided by one rule
([modules.md M3.7](../spec/modules.md#m3-7)): the nearest ancestor of its file holding an entry
named `vl.json` or `.git`. The host owns the filesystem walk, as it owns every read: one marker
list, `scripts/vl-host/src/main.rs:ROOT_SENTINELS`, which `module_root_of` walks and the LSP's
`lsp/src/moduleGraph.ts:ROOT_SENTINELS` copies (a test holds the two equal). The host stages
each module's root beside its source (`RootIn`, `compiler/driver.vl:modRootCommit`), and the same
root keys the module's stable id (`modIdKeyOf`, D5760), so a file has one root for identity and
for `root:`. `--root=<dir>` is staged once per command and answers for a module whose staged
root is empty (`compiler/driver.vl:modRootFor`). `modResolveSpecifier` resolves `root:p` against
`modRootFor(fromKey)`, after the same backslash refusal a relative specifier has. It refuses an
empty `p`, a leading `/`, a `..` that climbs above the root, a `std:` importer, and an importer
with no root, each with its own message. The key is written in the importer's form: absolute
after an absolute importer, otherwise relative to the staged working directory, as a relative
specifier's key is. So a file reached both ways is one key and one module. The playground stages
no root, so a `root:` import there is the no-root refusal.

**The embedded copies are generated.** `scripts/gen-std.vl` walks `std/` once and writes the
binary's table (`scripts/vl-host/src/std_embedded.rs`), the LSP's and playground's
(`std/embedded.ts`), and `compiler/std_receivers.vl`, the export and receiver table the checker's
missing-import hint names without loading std. That last table is read off the compiler's own
check of each std module (`stdExportsText`), so its types are resolved, not spelled. `vl std
--hash` and `vl --version` report which root is in use and its digest.

## Interface

- **Producers** (write the fact): `scripts/vl-host/src/main.rs:std_source` (the root),
  `scripts/gen-std.vl:collectStdSources` (the embedded copies).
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
  `vl:intrinsics` pass verbatim, and a `root:` path joins `modRootFor(fromKey)`.
- `scripts/vl-host/src/main.rs:module_root_of`: a module's root, by `ROOT_SENTINELS` (producer);
  `compiler/driver.vl:modRootFor` reads it, else the `--root` directory.
- `compiler/driver.vl:intrOfExport`: the intrinsic a `vl:intrinsics` export binds (producer);
  `compiler/driver.vl:modIntrTarget` is its merge target and notes the plain name, which
  `modShadowBind` and `modRenamed` read to rename a same-named binding apart, and
  `compiler/driver.vl:modImportIsIntrinsic` reads the origin for the reserved-name check.
- `compiler/driver.vl:stdExportsText`: the std export table the generator reads back.
- `scripts/gen-std.vl:collectStdSources`: the walk every embedded copy is written from.

## How it is checked

- `tests/vl/std_resolution.test.vl` pins resolution and specifier refusals against a `$VL_STD`
  workspace.
- `tests/vl/root_imports.test.vl` pins `root:` resolution from a `vl.json` root, a `.git` root and
  `--root`, one module reached both ways, and each refusal; it also holds the host's and the
  LSP's marker lists equal.
- `tests/vl/std_cmd.test.vl` compares the host's std digest with an independent one computed by
  `scripts/gen-std.vl`.
- `tests/node/std_embedded.ts` fails when an embedded copy is stale against `std/`, and CI's
  release job refuses a binary built from a stale `std_embedded.rs`.

## Prevents by construction

One file loaded as two modules because one import named it by `root:` and another by a relative
path. A `root:` import that reaches outside its root. Two roots for one file, one keying its id
and another resolving its `root:` imports. A compilation that reads two different std trees, or a released binary that compiles against
std sources its seed never saw. An imported intrinsic that computes otherwise than the intrinsic:
the import binds that intrinsic, not a wrapper of it. A plain intrinsic name a module reads without
binding it.

## Status and gaps

Partial: every host serves one std root per compilation, chosen by a fixed ladder; the
`vl:intrinsics` gaps below keep it partial.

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
