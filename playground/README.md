# VL Playground

A web playground for VL that runs entirely in the browser. You edit VL in a
Monaco editor with language features (diagnostics, hover, completion and more),
click **Run**, and see the program's `print`/`log` output and the emitted WAT.
There is no server-side compile and no language-server process.

The deployed copy is built and published to GitHub Pages by
[`.github/workflows/master.yml`](../.github/workflows/master.yml).

## What the page does

- **Edit**: Monaco with a `vl` language and VL's own providers (table below).
- **Run** (or Ctrl/Cmd+Enter): compile the project to one wasm module and run it.
  The Output tab shows the captured lines. A runtime trap shows the trapping
  source lines.
- **Tabs**: Output, WAT and Diagnostics share one panel.
- **Multi-file projects**: one editor tab per file, a **+** button for a new
  file, and `import`/`export` between them. Run compiles the whole graph.
- **Samples**: a picker of built-in programs (`src/samples.ts`). Picking one runs it.
- **Auto-run**: a toggle that re-runs the program as you type. Diagnostics
  refresh on every edit whether it is on or off.
- **-O**: a toggle that builds the module as `vl build -O` does.
- **Format**: reformats the active file with the VL formatter.
- **Share**: puts the entry file's source in the URL hash (`#v1:…`,
  deflate-compressed) and copies the link. Opening a shared link runs it once.
- **Last session**: the open sample and its edited files are kept in
  `localStorage` and restored on reload.
- **Theme**: a light/dark toggle.

## How it works

Everything runs on the self-hosted compiler seed, `build/vl-compiler.wasm`. It
is the same seed the VS Code extension and `vl check`/`vl build` use.

- `src/wasmCheckerBrowser.ts` fetches the seed and wraps it with
  `createWasmChecker` from [`lsp/src/wasmChecker.ts`](../lsp/src/wasmChecker.ts),
  exactly as the Node language server does.
- `src/lspAdapter.ts` calls the feature functions in
  [`lsp/src/features.ts`](../lsp/src/features.ts), the same ones
  `lsp/src/server.ts` calls. `src/main.ts` maps the results onto Monaco
  providers. The adapter never imports the Node-bound `server.ts`.
- `src/playground.ts` is the DOM-free Run path: compile on the seed, run the
  bytes in a worker, and render WAT with `watFromBytes` (`src/wat.ts`).
- Each Run gets a fresh Web Worker (`src/runWorker.ts`, driven by the protocol in
  `src/sandbox.ts`), so a program never runs on the page's thread. The worker
  instantiates the module against VL's host imports (`src/runtime.ts` over
  `runtime/loader.js`) and posts each printed line back as it prints.
- A run still going after 5 s (`RUN_BUDGET_MS`) is stopped by terminating its
  worker. The Output tab keeps what it printed and says `Stopped after 5 s`. A run
  keeps at most 10,000 lines (`MAX_LINES`).
- WAT and `-O` use binaryen.js, loaded with a dynamic `import()`.

If the seed cannot be fetched or instantiated (for example, a browser without
WasmGC), the status line says "Compiler failed to load". Run and the
seed-backed editor features stay disabled. Folding by
indentation and the Monarch grammar's basic colouring still work.

## Editor features

Every row but diagnostics is one `lsp/src/features.ts` function that the VS Code
server also calls. [`tests/node/playground_lsp_parity.ts`](../tests/node/playground_lsp_parity.ts)
checks that both hosts wire every feature to the same function.

| Feature | Monaco surface | Backed by |
| --- | --- | --- |
| Diagnostics, including lints (an unused binding is greyed via the `unnecessary` tag) | `setModelMarkers`, debounced on edit | the seed's `check` + `lint` |
| Semantic-token colouring | `DocumentSemanticTokensProvider` | `semanticTokensAt` |
| Hover (type, docs) | `HoverProvider` | `hoverAt` |
| Inlay hints (inferred types) | `InlayHintsProvider` | `inlayHintsAt` |
| Go to definition, across files | `DefinitionProvider` | `definitionAt` |
| Find references | `ReferenceProvider` | `referencesAt` |
| Document highlights | `DocumentHighlightProvider` | `documentHighlightsAt` |
| Outline | `DocumentSymbolProvider` | `documentSymbolsAt` |
| Rename | `RenameProvider` | `prepareRenameAt` / `renameAt` |
| Completion (identifiers, members, UFCS, std auto-import, keywords) | `CompletionItemProvider`, re-triggered on `.` | `completionsAt` |
| Signature help | `SignatureHelpProvider` | `signatureHelpAt` |
| Code actions (quick fixes, organize imports) | `CodeActionProvider` | `codeActionsAt` |
| Folding | `FoldingRangeProvider` | `foldingRangesAt` |
| Format (whole document) | the **Format** button | `formattingEditsAt` |

A small Monarch grammar colours strings, comments and numbers before the seed
loads. The semantic tokens then colour identifiers and members accurately.

## Run it locally

From the repo root:

```sh
npm ci
npm run playground
```

This builds the bundle into `playground/dist/` and serves it. Open the printed
URL (default <http://localhost:8000/>). Pass `-- --port N` to change the port.

The build copies `build/vl-compiler.wasm` into `dist/`. Without it the build
warns and the page loads with the compiler disabled. Build the seed with
`scripts/refresh-compiler.sh`, or fetch a published one with
`scripts/fetch-seed.sh`.

Open the page over HTTP, not `file://`: module scripts need it. The served page
is the built `dist/index.html`. The top-level `index.html` is a template, and
opening it directly shows unfilled `{{JS}}`/`{{CSS}}` placeholders.

| Command | What it does |
| --- | --- |
| `npm run playground:build` | Bundle `src/main.ts` and write the self-contained `dist/` |
| `npm run playground:serve` | Serve `dist/` (`-- --port N` changes the port) |
| `npm run playground` | Build, then serve |
| `npm run playground:verify` | Headless check of the bundle (see [Testing](#testing)) |

## How it's built

`build.ts` bundles with esbuild on Node: `platform: "browser"`, `format: "esm"`,
`conditions: ["browser"]`, `target: "es2022"`, with bare imports resolved from
the root `node_modules`.

- **ESM is required.** binaryen initializes with a top-level `await`, which only
  ESM output allows.
- **`node:*` is external.** binaryen's glue has a Node-only branch that never
  runs in a browser; external, it stays a dead dynamic `import()`.
- **Code splitting is on.** binaryen sits in its own `chunk-*.js`. It is
  fetched the first time a Run renders WAT or uses `-O`, not on page load.
- **Monaco** is bundled the same way. Its CSS goes to a sibling
  `playground-<hash>.css`, and its `.ttf` icon font is inlined as a data URL.
  Monaco's TS/JSON/CSS/HTML workers are not used, so `MonacoEnvironment.getWorker`
  returns an inline no-op worker.

`dist/` is git-ignored and self-contained: the resolved `index.html`, the
hashed entry pair, the chunks, the hashed seed and source maps. The Pages
workflow deploys that directory as it is (minus source maps).

### Cache busting

Every cached file has a content hash in its name. `index.html`, which points at
them, is the only unhashed file.

| File | `Cache-Control` from `serve.ts` |
| --- | --- |
| `index.html` | `no-cache, must-revalidate` |
| `playground-<hash>.{js,css}`, `chunk-<hash>.js`, `vl-compiler-<hash>.wasm` | `public, max-age=31536000, immutable` |

A content hash changes only when the bytes change, so a rebuild with no change
keeps a visitor's cache warm. GitHub Pages does not let a site set
`Cache-Control`, so renaming changed files is the only lever there.

Two guards keep the names right:

- `index.html` is a template. `build.ts` fills its `{{JS}}`/`{{CSS}}`
  placeholders with the names read from esbuild's metafile, and fails if one is
  missing.
- The seed's hashed name is written to a generated module,
  `src/generated/seedName.ts` (git-ignored), that `main.ts` imports. A missing
  name is a build error, not a 404.

## Testing

`npm run playground:verify` re-bundles the DOM-free modules with the real build
settings and checks that:

- a clean program compiles on the seed, runs, and prints the expected output;
- WAT is emitted, and `-O` runs give the same output from a smaller module;
- a broken program yields an error diagnostic with a position;
- the LSP adapter gives lints, semantic tokens, hover, inlay hints, definition,
  completion, format and quick fixes;
- share links round-trip, and the last-session record saves and restores;
- the full page bundle (`main.ts` + Monaco) builds with every provider wired;
- the cache-busting rules hold, including against a built `dist/` when present.

The seed-backed checks skip when `build/vl-compiler.wasm` is absent.

The Node suites under `tests/node/` cover the rest: `playground_completion.ts`,
`playground_import_actions.ts`, `playground_lsp_parity.ts`,
`playground_lsp_wasm.ts`, `playground_run_on_load.ts`, `playground_runtime.ts`,
`playground_samples.ts`, `playground_theme.ts`, `playground_trap_frames.ts`,
`playground_worker.ts` and `playground_claim_invalid_module.ts`. Run one with:

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test tests/node/playground_runtime.ts
```

`npm run test:node` runs every suite in `tests/node/`.

### Manual check in a browser

1. `npm run playground` and open the URL.
2. The status goes from "Loading compiler…" to "Ready", and the first sample
   shows.
3. Identifiers are coloured by kind, and inlay hints such as `: i32` follow
   unannotated declarations.
4. Hover an identifier to see its type. Ctrl/Cmd-click a use to jump to its
   declaration.
5. Pick the **error** sample. Picking a sample runs it, so the Diagnostics tab
   opens on `Cannot run — 1 error`, and a red squiggle marks the mismatch. Add
   `let x = 1` without using `x`; it is greyed out.
6. Pick the **print** sample: it runs at once and the Output tab shows its lines.
   After an edit, click **Run** (or Ctrl/Cmd+Enter); edits run on their own only
   with **auto-run** on.
7. Open the WAT tab to see the module text.
8. Replace the source with `print(1)` and `while true {}` and click **Run**: the
   page stays responsive, and after 5 s the Output tab shows `1` and
   `Stopped after 5 s`.
9. Click **Share** and open the copied link in a new tab: it runs once loaded.

## Layout

```text
playground/
  index.html            page template; build.ts fills {{JS}}/{{CSS}} into dist/index.html
  assets.ts             content hashing, cache-control policy, template rendering
  build.ts              esbuild bundler, writes dist/
  serve.ts              static server for dist/ with the cache headers
  verify.ts             headless bundle test
  .gitignore            ignores src/generated/
  src/
    main.ts             Monaco and DOM wiring (the bundle entry)
    lspAdapter.ts       browser transport over lsp/src/features.ts
    wasmCheckerBrowser.ts  fetches and instantiates the seed
    playground.ts       DOM-free Run path: compile, run, WAT, -O
    runtime.ts          instantiate a module and capture its output
    sandbox.ts          the run worker's protocol and time budget (DOM-free)
    runWorker.ts        the run worker's entry, bundled on its own by build.ts
    wat.ts              binaryen loader and WAT disassembly
    samples.ts          built-in sample projects
    share.ts            share-link encode/decode
    projects.ts         last-session persistence
    generated/          seedName.ts and the bundled run worker, written by build.ts
                        (git-ignored)
  dist/                 build output (git-ignored)
```

## Limitations

- Monaco and every VL provider run on the main thread.
- A share link carries only the entry file (`main.vl`), not other project files.
- Only one session is remembered; picking another sample replaces it.
- There is no code lens: its counts need the workspace use-map that the VS Code
  server builds on save.
- The page provides no filesystem host imports, so a program that uses them
  fails to link.
- The binaryen chunk is large; it is fetched on the first Run.
- `samples.ts` holds copies of programs; they do not follow changes to the test
  corpus.
