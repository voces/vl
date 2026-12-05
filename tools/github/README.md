# VL on github.com

Browser tools that show VL properly on github.com: `.vl` file views and ```` ```vl ```` blocks in
markdown, issues and PR comments.

## Userscript: highlighting and playground links

1. Install [Violentmonkey](https://violentmonkey.github.io/) or
   [Tampermonkey](https://www.tampermonkey.net/).
2. Open <https://voces.github.io/vl/vl-github.user.js> and accept the install prompt. The script
   updates itself from that URL; the Pages workflow republishes it on each merge that touches it.

To try a local build instead: `npm run github:build`, then drag
`tools/github/dist/vl-github.user.js` onto the extension's dashboard.

Each VL block shows an "Open in playground" button on hover, and a `.vl` file view gets one beside
**Raw**. It opens <https://voces.github.io/vl/> with the source in the link (the playground's
`#v1:` share format), so a file's relative imports are not carried.

The script uses VS Code's grammar (`lsp/syntaxes/vital.tmLanguage.json`) and GitHub's own `pl-*`
colour classes, so it follows GitHub's light and dark themes. It fetches nothing but the viewed
file's raw text from github.com. It does no checking: github.com's CSP blocks wasm in page
scripts, so hover and diagnostics need the extension.

## Extension: hover, diagnostics, inlay hints, go to definition

Install one of the two, not both: the extension also highlights and adds playground links.

1. Download <https://voces.github.io/vl/vl-github-extension.zip> and unzip it (or run
   `npm run github:build`, which writes `tools/github/dist/extension/`).
2. Chromium: open `chrome://extensions`, turn on Developer mode, **Load unpacked**, pick the folder.
   Firefox (128+, untested): `about:debugging#/runtime/this-firefox`, **Load Temporary Add-on**,
   pick `manifest.json`.

On a `.vl` file view and every VL block:

- hover shows the type, docs and effects, and any diagnostic under the pointer;
- errors and warnings are underlined; inlay hints (inferred types) sit at the end of their line;
- Ctrl+click (Cmd+click on macOS) opens the definition, in another file or std at the same commit;
- beside **Raw**, a note says which compiler checked the file and how many problems it found.

The compiler is the rolling `seed-latest` release, downloaded once (6.3 MB) and re-checked hourly
against its published SHA-256. Imports and std are read at the viewed commit. A commit older than
the seed's own gets no diagnostics, since today's compiler would report what was legal then; hover,
hints and definitions still work there. A VL block has no commit, so it is checked as today's VL.
It fetches only from github.com, api.github.com, raw.githubusercontent.com and the release-asset
host.

**PR diffs** (both pieces highlight them; the extension adds the rest on the new side). Each diff
line is highlighted on its own, and a line with GitHub's intra-line change marks keeps GitHub's
paint. The extension reads the file at the PR's head commit (a fork's too), so hover, underlines,
inlay hints and Ctrl+click work on added and unchanged lines. An open PR's head is checked as
today's VL, since it merges into current master. Verified only on github.com's classic diff view,
which signed-out visitors get; the newer "Files changed" view that signed-in accounts may see has
a different page structure and may get no highlighting.

## Files

| File | Role |
| --- | --- |
| `src/vl.ts` | Everything VL-specific: the grammar import, the scope-to-colour map, the seed's URL. |
| `src/tmLite.ts` | The TextMate subset that grammar uses; throws on any rule key outside it. |
| `src/page.ts` | The page hooks: `pre[lang="vl"] > code` fences and `.react-file-line` file lines. |
| `src/userscript.ts` | The userscript entry: `page.ts` alone. |
| `extension/background.ts` | Owns the seed (`playground/src/wasmCheckerBrowser.ts`) and answers with `lsp/src/features.ts`. |
| `extension/content.ts` | `page.ts` plus underlines, inlay hints, the hover card and Ctrl+click. |
| `extension/protocol.ts`, `browser.ts` | The messages between the two, and the extension APIs they use. |
| `build.ts` | Bundles `dist/vl-github.user.js` and `dist/extension/`. |
