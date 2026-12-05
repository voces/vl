/// <reference lib="dom" />
// The userscript entry: highlighting and playground links only (page.ts). Hover, diagnostics and
// definitions need the compiler seed, which github.com's CSP keeps out of page scripts; the
// extension (tools/github/extension) adds them.

import { startPage } from "./page.ts";

startPage();
