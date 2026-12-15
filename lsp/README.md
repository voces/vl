# VL VS Code extension (LSP)

The `vl-vscode` extension: a VS Code language client
([`src/extension.ts`](./src/extension.ts)) and a language server
([`src/server.ts`](./src/server.ts)) for `.vl` files.

It provides:

- diagnostics and lints, with quick fixes and organize imports;
- hover, completion, signature help and inlay hints;
- go to definition, find references, document highlights and rename;
- an outline, folding, semantic highlighting and formatting;
- code lenses that count an export's references;
- a **Run Current File** command (Ctrl+F5, the editor title bar, or the context
  menu);
- per-test run buttons and a Test Explorer tree for `*.test.vl` files.

Every language feature runs on the self-hosted compiler seed
(`vl-compiler.wasm`). There is no TypeScript checker. The feature logic lives in
[`src/features.ts`](./src/features.ts), which the
[playground](../playground/README.md) calls too.

## Finding the compiler seed

The server uses the first seed it finds:

1. the `vl.compilerWasm` setting;
2. `$VL_COMPILER_WASM`;
3. `<workspace>/build/vl-compiler.wasm`;
4. the copy bundled with the extension (`dist/vl-compiler.wasm`).

An installed `vl` CLI is no source: a released `vl` embeds the native compiler form, which V8
cannot run.

The order and its reasons are in [`src/wasmCheckerNode.ts`](./src/wasmCheckerNode.ts).
With no seed, the seed-backed features return empty results and folding falls
back to lexical ranges. A status-bar item shows which seed loaded, or that none
did.

## How it's wired

- `main` in [`package.json`](./package.json) is `dist/extension.js`, the client.
- The client starts the server bundle, `dist/server.mjs`, over IPC.
- [`lsp/scripts/build.ts`](./scripts/build.ts) builds both bundles with esbuild and
  copies a seed beside them: the checkout's `build/vl-compiler.wasm`, else a development
  `vl`'s `vl seed` (a released `vl` refuses). A missing seed does not fail the build.
- `dist/` is git-ignored, so build before the extension can load.
- The npm packages the bundles need (`vscode-languageclient`,
  `vscode-languageserver`, `vscode-languageserver-textdocument`, `esbuild`) are
  devDependencies of the root [`package.json`](../package.json), not of this
  folder. Install them at the root first.

### Running programs and tests

- **Run Current File** runs `vl run` on the file. The `vl` binary comes from
  `vl.compilerPath` (relative paths resolve against the project root), else
  `vl` on `PATH`. Diagnostics never need it.
- The **Testing API** integration uses the same binary. It runs
  `vl test <file>`, adding `-t <describe > it path>` for a single test.
- Test discovery is a source scan in [`src/testDiscovery.ts`](./src/testDiscovery.ts).
  A test's name is a string literal, which the checker's token stream omits.
  The runner itself finds tests by instantiating the module, which an editor
  must not do on every keystroke. Unit tests:
  [`tests/node/lsp_test_discovery.ts`](../tests/node/lsp_test_discovery.ts).
- **A failure points at the matcher that failed**, not the `it` line. Each
  `std:test` matcher (`toEqual`, `toBeTrue`, `toBeFalse`, …) takes a
  `caller: CallerLoc = __callsite__` default, so a failure prints a second line,
  `  at <file>:<line>:<col>`. `testDiscovery.ts` parses that line and resolves
  it against the run's working directory. So a body with several assertions
  points at the failing one, a failure inside a helper points into the helper's
  file, and a chain split over lines points at the matcher's line.
- Failures with no location (`fail(msg)`, a raw trap, a compile error) point at
  the `it` line. End-to-end check against the real runner:
  [`tests/vl-instruments/test_runner.test.vl`](../tests/vl-instruments/test_runner.test.vl).

### Folding, outline and sticky scroll

- **Folding** ([`src/folding.ts`](./src/folding.ts)) and test discovery share
  one tokenizer, [`src/vlLex.ts`](./src/vlLex.ts). It follows VL's lexical
  grammar: `//` and `///` line comments, no block comments, and `"…"`/`'…'`
  strings with the lexer's escapes. It needs no seed, so folding works even when
  the seed fails to load. With a seed, each declaration and block also gets a
  region that starts at its header line, even when the signature wraps.
- **Outline** (`textDocument/documentSymbol`) is a nested tree built from the
  same declaration extents. A symbol's `range` is the whole declaration and its
  `selectionRange` is the name. Symbols are declarations only: functions,
  types, module-level `const`/`let`, and lambdas no binding names. Control-flow
  blocks are not symbols. A seed without declaration extents gives a flat,
  name-only outline.

VS Code's sticky scroll picks its source with `editor.stickyScroll.defaultModel`:

| Setting | What sticks in a `.vl` file |
| --- | --- |
| `outlineModel` (default) | functions, types and module-level bindings: the declaration you are in, and nested declarations |
| `foldingProviderModel` | the above plus every braced block: `if`/`else`, `for`, `while`, `match` and its arms, lambda bodies, and runs of comments and imports |
| `indentationModel` | indentation only; no VL knowledge |

Turn it on with `"editor.stickyScroll.enabled": true`. Pick
`foldingProviderModel` to keep a loop or `match` arm pinned in a long body.

### Editor configuration

Brackets, auto-closing and surrounding pairs, `indentationRules` and the
`onEnterRules` that continue a `//` or `///` comment live in
[`language-configuration.json`](./language-configuration.json). There is no
block-comment pair, because VL has no block comment. Syntax colouring before the
server starts comes from the TextMate grammar
[`syntaxes/vl.tmLanguage.json`](./syntaxes/vl.tmLanguage.json). The
language configuration is tested by
[`tests/node/lsp_folding.ts`](../tests/node/lsp_folding.ts).

## Build and install

Run these from the repo root.

Prerequisites: Node at the version in [`.node-version`](./.node-version). With
`nodenv`:

```sh
nodenv install "$(cat lsp/.node-version)"
```

1. Install the root npm packages:

   ```sh
   npm ci
   ```

2. Build the extension into `lsp/dist/`:

   ```sh
   npm run lsp:build
   ```

   This writes `lsp/dist/extension.js`, `lsp/dist/server.mjs` and, when one is
   found, `lsp/dist/vl-compiler.wasm`. `npm run lsp:dev` rebuilds on change and
   skips the seed.

3. Link this folder into VS Code's extensions directory. The link name is
   `<publisher>.<name>-<version>` from [`package.json`](./package.json):

   ```sh
   ln -sfn "$PWD/lsp" ~/.vscode/extensions/verit.vl-vscode-0.0.1
   ```

   Reload VS Code and confirm it is installed:

   ```sh
   code --list-extensions | grep vl   # verit.vl-vscode
   ```

   On macOS, if `code` is not on your `PATH`, use
   `"/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"`.

The extension activates when a `.vl` file opens, or when the workspace contains
a `*.test.vl` file. The **vl** output channel shows the server log.

### After a code change

The link points at the live folder, so rebuild and reload the window:

```sh
npm run lsp:build
```

### Uninstall

```sh
rm ~/.vscode/extensions/verit.vl-vscode-0.0.1
```

## Extension Development Host

To run the extension in a separate window without installing it, press **F5**
in VS Code. [`.vscode/launch.json`](./.vscode/launch.json) (open `lsp/` as the
workspace) or the repo root's [`.vscode/launch.json`](../.vscode/launch.json)
starts an Extension Development Host for this folder. Steps 1 and 2 above are
still needed, because the host loads `dist/`.

## Testing

The extension's tests are the Node suites `tests/node/lsp_*.ts` (and the
`playground_*.ts` suites, which share `src/features.ts`). The `*_wasm.ts`
suites need a built seed. Run one with:

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test tests/node/lsp_folding.ts
```

`npm run test:node` runs every suite in `tests/node/`.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `vl.compilerWasm` | `""` | Path to a `vl-compiler.wasm` seed. Overrides every other source. Empty: resolved as in [Finding the compiler seed](#finding-the-compiler-seed). |
| `vl.compilerPath` | `""` | The `vl` binary for **Run Current File** and tests. Empty: `vl` on `PATH`. |
| `vl.lint.showHeld` | `false` | Also show, as greyed hints, the lint findings a committed per-file ratchet baseline already holds. |
