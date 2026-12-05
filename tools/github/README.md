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
file's raw text from github.com. It does no checking: hover and diagnostics are the extension's
job (a later step).

## Files

| File | Role |
| --- | --- |
| `src/vl.ts` | Everything VL-specific: the grammar import and the scope-to-colour map. |
| `src/tmLite.ts` | The TextMate subset that grammar uses; throws on any rule key outside it. |
| `src/userscript.ts` | The page hooks: `pre[lang="vl"] > code` fences and `.react-file-line` file lines. |
| `build.ts` | Bundles `dist/vl-github.user.js` behind the userscript metadata block. |
