// Headless verification that the BROWSER bundle actually works — most importantly
// that binaryen instantiates client-side (the ROADMAP E key risk).
//
// Strategy: bundle the DOM-free core (`src/playground.ts`) with the exact same
// esbuild settings as the real build (platform: browser, format: esm,
// conditions: browser, node: builtins external), then import that bundle and run
// it. The bundle is the browser artifact — no Node imports, only the inlined
// binaryen wasm + the compiler — so if its TLA-driven binaryen init and codegen
// run here, they run in a page too. We assert: clean program -> diagnostics +
// captured `log`; broken program -> an error diagnostic with a position; WAT is
// emitted on request.
//
// Run via `npm run playground:verify`. Exits non-zero on any failure.

import * as esbuild from "esbuild";
import { readFileSync, rmSync } from "node:fs";
import { access, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createWasmChecker, type Exports } from "../lsp/src/wasmChecker.ts";
import {
  cacheControl,
  hashedSeed,
  isHashedAsset,
  renderIndexHtml,
  SEED_FALLBACK,
  TEMPLATE,
  writeRunWorkerModule,
  writeSeedModule,
} from "./assets.ts";
import { nodeRunWorker } from "./nodeRunWorker.ts";
import { workerExecutor } from "./src/sandbox.ts";

const HERE = new URL(".", import.meta.url);
const ROOT = new URL("../", HERE);
const DIST = new URL("dist/", HERE);

// The self-hosted seed the playground's LSP features run on. Built by
// `./scripts/refresh-compiler.sh`; absent on a fresh clone, in which case the
// seed-backed feature checks self-skip (the same convention as the wasm test
// suites), and the page would likewise disable those features.
const SEED = fileURLToPath(new URL("build/vl-compiler.wasm", ROOT));

// Build a checker over the on-disk seed (the headless analogue of
// `wasmCheckerBrowser.ts`'s fetch), or undefined when the seed isn't built.
const loadSeedChecker = () => {
  let bytes: Uint8Array;
  try {
    bytes = readFileSync(SEED);
  } catch {
    return undefined;
  }
  const instance = new WebAssembly.Instance(
    new WebAssembly.Module(bytes as BufferSource),
    {},
  );
  const exports = instance.exports as unknown as Exports;
  return createWasmChecker(() => exports);
};

// Bundle a single DOM-free browser entry with the real build's settings and
// return its JS text (no `write`). Used for the modules we can evaluate headless
// (the compiler core and the pure LSP adapter); the full DOM bundle (main.ts +
// Monaco) is only *built*, not evaluated (see `verifyFullBundleBuilds`).
const bundleCore = async (entry: string): Promise<string> => {
  const out = await esbuild.build({
    external: ["node:*"],
    absWorkingDir: fileURLToPath(ROOT),
    entryPoints: [fileURLToPath(new URL(entry, HERE))],
    bundle: true,
    format: "esm",
    platform: "browser",
    conditions: ["browser"],
    target: "es2022",
    write: false,
  });
  return out.outputFiles[0].text;
};

// Build the FULL playground bundle the page loads (main.ts → Monaco + the
// compiler + the LSP adapter). We don't evaluate it (Monaco needs the DOM), but
// building it confirms Monaco bundles through the real build pipeline with the
// CSS/`.ttf` loaders — the headline E/Monaco integration risk. Asserts the JS +
// the sibling CSS (Monaco's styles) are both emitted.
const verifyFullBundleBuilds = async (): Promise<void> => {
  const out = await esbuild.build({
    external: ["node:*"],
    absWorkingDir: fileURLToPath(ROOT),
    entryPoints: [fileURLToPath(new URL("src/main.ts", HERE))],
    bundle: true,
    format: "esm",
    platform: "browser",
    conditions: ["browser"],
    target: "es2022",
    loader: { ".ttf": "dataurl" },
    // An `outdir` (vs an `outfile`) is needed so esbuild has an output path for
    // the CSS asset Monaco's imports produce; `write: false` keeps it in memory.
    outdir: fileURLToPath(new URL("dist", HERE)),
    write: false,
  });
  const js = out.outputFiles.find((f) => f.path.endsWith(".js"));
  const css = out.outputFiles.find((f) => f.path.endsWith(".css"));
  if (!js || js.text.length === 0) fail("full bundle emitted no JS");
  if (!css || css.text.length === 0) {
    fail("full bundle emitted no CSS (Monaco styles missing)");
  }
  // The page must register the `vl` language + the LSP providers.
  for (const needle of [
    "registerHoverProvider",
    "registerDocumentSemanticTokensProvider",
    "setModelMarkers",
    "registerInlayHintsProvider",
    "registerDefinitionProvider",
    "registerCodeActionProvider",
  ]) {
    if (!js!.text.includes(needle)) {
      fail(`full bundle is missing the \`${needle}\` wiring`);
    }
  }
  console.error(
    `OK: full bundle builds (js ${(js!.text.length / 1e6).toFixed(1)}MB, ` +
      `css ${(css!.text.length / 1e3).toFixed(0)}KB) with all LSP providers wired`,
  );
};

const fail = (msg: string): never => {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
};

const exists = async (u: URL): Promise<boolean> => {
  try {
    await access(u);
    return true;
  } catch {
    return false;
  }
};

// Cache busting (the DX fix): assert the page cannot reference a URL a browser
// could serve from cache after a ship. Split in two — the template/classifier
// half runs ALWAYS (it needs no build), the on-disk half needs `dist/` and says
// loudly when it is skipped, so a green run can't be mistaken for a full one.
const verifyCacheBusting = async (): Promise<void> => {
  // --- always-on: the template still has its placeholders --------------------
  const template = await readFile(TEMPLATE, "utf8");
  if (template.length === 0) fail("playground/index.html is empty");
  for (const token of ["{{JS}}", "{{CSS}}"]) {
    if (!template.includes(token)) {
      fail(`playground/index.html lost its ${token} placeholder — the entry would ship un-hashed`);
    }
  }
  if (/(src|href)="\.\/dist\/playground\.(js|css)"/.test(template)) {
    fail("playground/index.html references a literal un-hashed entry (the cached-forever URL)");
  }

  // --- always-on: rendering substitutes, and REFUSES to silently under-substitute
  const rendered = renderIndexHtml(template, {
    js: "playground-AAAAAAAA.js",
    css: "playground-BBBBBBBB.css",
  });
  if (!rendered.includes("playground-AAAAAAAA.js") || !rendered.includes("playground-BBBBBBBB.css")) {
    fail("renderIndexHtml did not substitute the hashed names");
  }
  if (rendered.includes("{{")) fail("renderIndexHtml left a placeholder unsubstituted");
  // Negative control: a template whose placeholder was hand-edited back to a
  // literal name must THROW, not quietly emit an un-bustable page.
  let threw = false;
  try {
    renderIndexHtml(template.replace("{{JS}}", "./playground.js"), { js: "a.js", css: "b.css" });
  } catch {
    threw = true;
  }
  if (!threw) fail("renderIndexHtml accepted a template with no {{JS}} placeholder");

  // --- always-on: the cache classifier splits both ways ----------------------
  for (const hashed of ["playground-1A2B3C4D.js", "chunk-2BRMWJCO.js", "vl-compiler-DEADBEEF.wasm"]) {
    if (!isHashedAsset(hashed)) fail(`isHashedAsset missed the hashed name ${hashed}`);
    if (!cacheControl(hashed).includes("immutable")) {
      fail(`hashed asset ${hashed} would not be cached immutably`);
    }
  }
  for (const plain of ["index.html", "playground.js", "vl-compiler.wasm"]) {
    if (isHashedAsset(plain)) fail(`isHashedAsset wrongly treated ${plain} as content-addressed`);
    if (!cacheControl(plain).includes("no-cache")) {
      fail(`un-hashed ${plain} would be cached — index.html MUST revalidate`);
    }
  }
  console.error("OK: template placeholders intact, render substitutes/throws, cache classifier splits both ways");

  // --- on-disk: what the build actually emitted ------------------------------
  const builtIndex = new URL("index.html", DIST);
  if (!await exists(builtIndex)) {
    console.error(
      "SKIP: playground/dist/index.html not built (npm run playground:build) — " +
        "emitted-asset checks skipped",
    );
    return;
  }
  const page = await readFile(builtIndex, "utf8");
  if (page.length === 0) fail("playground/dist/index.html is empty");

  // Every LOCAL reference the page makes must be content-addressed and present.
  // A data: URI is not a fetchable asset — its bytes ARE the reference, so
  // hashing is meaningless for it (the inline SVG favicon, #2171, is the case
  // that surfaced this: the classifier predates data: URIs, #1162).
  const refs = [...page.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((r) => !/^https?:/.test(r) && !/^data:/.test(r));
  if (refs.length === 0) fail("dist/index.html references no local assets at all");
  for (const ref of refs) {
    if (!isHashedAsset(ref)) fail(`dist/index.html references an un-hashed asset: ${ref}`);
    if (!await exists(new URL(ref.replace(/^\.\//, ""), DIST))) {
      fail(`dist/index.html references a missing asset: ${ref}`);
    }
  }

  // The seed's emitted name must be the hash of the seed that was actually
  // built — the half of the bug that bites on every compiler merge.
  const seed = await hashedSeed(new URL("build/vl-compiler.wasm", ROOT));
  if (!seed) {
    console.error("SKIP: compiler seed not built — hashed-seed name check skipped");
  } else {
    if (!await exists(new URL(seed.name, DIST))) {
      fail(`dist/ has no ${seed.name} — the seed's name does not match its content hash`);
    }
    if (seed.name === SEED_FALLBACK) fail("hashedSeed returned the un-hashed fallback name");
    // …and the bundle must FETCH that name, not the old stable one.
    const bundle = refs.find((r) => r.endsWith(".js"));
    const js = await readFile(new URL(bundle!.replace(/^\.\//, ""), DIST), "utf8");
    if (js.length === 0) fail("the built entry bundle is empty");
    if (!js.includes(seed.name)) {
      fail(`the built bundle does not fetch ${seed.name} (it would request a stale seed)`);
    }
  }
  console.error(
    `OK: dist/index.html references ${refs.length} assets, all content-hashed and present` +
      (seed ? `; bundle fetches ${seed.name}` : ""),
  );
};

// Every bundle this run evaluates goes in one temp dir, removed on exit.
const TMP = await mkdtemp(join(tmpdir(), "vl-playground-verify-"));
process.on("exit", () => rmSync(TMP, { recursive: true, force: true }));
let bundles = 0;

const importBundle = async (code: string): Promise<unknown> => {
  const file = join(TMP, `bundle-${bundles++}.mjs`);
  await writeFile(file, code);
  return await import(pathToFileURL(file).href);
};

// The page's `localStorage`, held in memory: the part of the Storage API `projects.ts` uses.
const installMemoryStorage = (): void => {
  const items = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, String(v)),
      removeItem: (k: string) => void items.delete(k),
    },
  });
};

const main = async (): Promise<void> => {
  // `main.ts` imports the git-ignored, build-generated module that
  // pins the seed's hashed name. Regenerate it here so `verify` works on a fresh
  // clone that has never run `playground:build` — otherwise the full-bundle build
  // below would fail on an unresolved import. Uses the real seed's hash when one
  // is on disk, so the assertions downstream check the true name.
  const seedNow = await hashedSeed(new URL("build/vl-compiler.wasm", ROOT));
  await writeSeedModule(seedNow?.name ?? SEED_FALLBACK);
  // The run worker's script, exactly as the page inlines it; the Run checks below
  // execute every module in it, on a worker thread behind a `self` shim.
  const runWorkerJs = await writeRunWorkerModule();
  const execute = workerExecutor(nodeRunWorker(runWorkerJs));

  console.error("bundling DOM-free core (browser settings)…");
  const code = await bundleCore("src/playground.ts");

  // Import the freshly built browser bundle. Write it to a real temp file rather
  // than a data: URL so `import.meta.url` is a file URL: under Node, binaryen's
  // Emscripten glue (lazily imported by `wasmToWat`) takes its node branch
  // (`createRequire(import.meta.url)`), which rejects data: URLs. In a browser
  // that branch is skipped; either way the SAME bundled binaryen renders the WAT.
  const mod = await importBundle(code) as typeof import("./src/playground.ts");
  console.error("bundle evaluated");

  // The Run path compiles on the self-hosted seed (the headless analogue of the
  // page's fetch — build it from the on-disk seed). Absent → skip the run checks.
  const runChecker = loadSeedChecker();
  if (runChecker === undefined) {
    console.error(
      "SKIP: compiler seed not built (./scripts/refresh-compiler.sh) — " +
        "Run-path checks skipped",
    );
  } else {
    // 1. A clean program compiles (seed codegen), runs (the bundled run worker
    // over the host ABI), and logs; WAT is rendered by binaryen (lazily loaded).
    const ok = await mod.runProgram(
      `print(42)\nlet s = 0\nwhile s < 10 { s = s + 1 }\nprint(s)`,
      runChecker,
      { execute, wat: true },
    );
    if (ok.diagnostics.some((d) => d.severity === "error")) {
      fail(`clean program produced errors: ${JSON.stringify(ok.diagnostics)}`);
    }
    if (!ok.compiled) fail("clean program did not compile to wasm");
    if (ok.logs.join(",") !== "42,10") {
      fail(`unexpected log output: ${JSON.stringify(ok.logs)}`);
    }
    if (!ok.wat || !ok.wat.includes("(module")) {
      fail(`WAT was not emitted: ${ok.wat?.slice(0, 80)}`);
    }
    console.error(
      `OK: clean run -> logs ${JSON.stringify(ok.logs)}, WAT emitted`,
    );

    // 1b. The same program under `-O`: the compiler's optimizer on a fresh seed, with the
    // BUNDLED binaryen answering its requests. It must log the same and shrink the module.
    const seedModule = new WebAssembly.Module(readFileSync(SEED) as BufferSource);
    for (const release of [false, true]) {
      const opt = await mod.runProgram(
        `print(42)\nlet s = 0\nwhile s < 10 { s = s + 1 }\nprint(s)`,
        runChecker,
        { execute, optimize: { release, freshSeed: () => new WebAssembly.Instance(seedModule, {}).exports } },
      );
      const flag = release ? "-O3" : "-O";
      if (opt.diagnostics.some((d) => d.severity === "error")) {
        fail(`${flag} run produced errors: ${JSON.stringify(opt.diagnostics)}`);
      }
      if (opt.logs.join(",") !== "42,10") {
        fail(`${flag} run: want logs ["42","10"], got ${JSON.stringify(opt.logs)}`);
      }
      if (!(opt.wasmBytes! < ok.wasmBytes!)) {
        fail(`${flag} run: want a module smaller than ${ok.wasmBytes} bytes, got ${opt.wasmBytes}`);
      }
      console.error(`OK: ${flag} run -> ${opt.wasmBytes} bytes (from ${ok.wasmBytes}), same logs`);
    }

    // 2. A broken program yields an error diagnostic with a real position.
    const bad = await mod.runProgram(`let n: i32 = "nope"`, runChecker, { execute });
    const err = bad.diagnostics.find((d) => d.severity === "error");
    if (!err) fail("broken program produced no error diagnostic");
    if (bad.compiled) fail("broken program should not have compiled");
    console.error(
      `OK: broken run -> error at ${err!.range.start.line + 1}:${
        err!.range.start.character + 1
      } "${err!.message}"`,
    );
  }

  if (runChecker !== undefined) {
    // 2b. A program that never ends is stopped at the budget, keeping what it printed,
    // and the next run gets a fresh worker.
    const stopAt = workerExecutor(nodeRunWorker(runWorkerJs), 300);
    const spin = await mod.runProgram(`print(7)\nwhile true {}`, runChecker, { execute: stopAt });
    if (spin.stoppedAfterMs !== 300 || spin.logs.join(",") !== "7") {
      fail(`while true: want stopped after 300 ms with logs ["7"], got ${spin.stoppedAfterMs} ${JSON.stringify(spin.logs)}`);
    }
    const after = await mod.runProgram(`print(8)`, runChecker, { execute: stopAt });
    if (after.stoppedAfterMs !== undefined || after.logs.join(",") !== "8") {
      fail(`run after a stop: want logs ["8"], got ${JSON.stringify(after.logs)}`);
    }
    console.error("OK: while true -> stopped after 300 ms with its output; the next run is fresh");
  }

  // 3. The browser-side LSP adapter (pure, DOM-free) — bundle + evaluate it the
  // same way, then exercise the providers the page wires onto Monaco. This is the
  // "language server" running client-side: diagnostics, semantic tokens, hover.
  console.error("\nbundling the browser LSP adapter (DOM-free)…");
  const lspCode = await bundleCore("src/lspAdapter.ts");
  const lsp = await importBundle(lspCode) as typeof import("./src/lspAdapter.ts");

  const src = `let x = 41\nlet unused = 1\nprint(x + 1)\n`;

  // Every LSP feature now runs on the wasm checker the page injects via `initLsp`
  // — diagnostics included (seed `check` + `lint`). Headless we build the checker
  // from the on-disk seed; absent, the whole block self-skips.
  const checker = loadSeedChecker();
  if (checker === undefined) {
    console.error(
      "SKIP: compiler seed not built (./scripts/refresh-compiler.sh) — " +
        "LSP feature checks skipped",
    );
  } else {
    lsp.initLsp(checker);

    // Diagnostics: the unused `unused` binding is a lint tagged `unnecessary` (the greyed-out
    // lint the editor surfaces); a `_`-named one gets no finding (diagnostics.md D3.2).
    const diags = await lsp.diagnostics(src);
    const unused = diags.find((d) => d.tags?.includes("unnecessary"));
    if (!unused) {
      fail(`no \`unnecessary\`-tagged lint produced: ${JSON.stringify(diags)}`);
    }
    console.error(`OK: diagnostics -> lint "${unused!.message}" (unnecessary)`);

    // Semantic tokens: a non-empty, well-formed (multiple-of-5) delta stream.
    const tokens = await lsp.semanticTokens(src);
    if (tokens.length === 0 || tokens.length % 5 !== 0) {
      fail(`malformed semantic-token data (len ${tokens.length})`);
    }
    console.error(`OK: semantic tokens -> ${tokens.length / 5} tokens`);

    // Hover: the type of `x` (line 0, on the `x`) is `i32`.
    const hov = await lsp.hover(src, { line: 0, character: 4 });
    if (!hov || !hov.contents.includes("x: i32")) {
      fail(`hover did not resolve x: i32 (got ${JSON.stringify(hov)})`);
    }
    console.error(`OK: hover -> "${hov!.contents}"`);

    // Stretch: inlay hints (inferred `: i32` for the unannotated `x`) and
    // go-to-definition (a use of `x` jumps to its declaration on line 0).
    const hints = await lsp.inlayHints(src, {
      start: { line: 0, character: 0 },
      end: { line: 10, character: 0 },
    });
    if (!hints.some((h) => h.label.includes("i32"))) {
      fail(`no inlay hint with an inferred type: ${JSON.stringify(hints)}`);
    }
    const def = await lsp.definition(src, { line: 2, character: 6 }); // the `x` in print
    if (!def || def.start.line !== 0) {
      fail(`go-to-definition did not jump to the decl: ${JSON.stringify(def)}`);
    }
    console.error(
      `OK: inlay hints -> ${hints.length}, definition -> line ${def!.start.line + 1}`,
    );

    // Completion (D3): scope-aware identifiers at a non-member position, and
    // structural member completion after a `.` receiver — the two halves the Monaco
    // `CompletionItemProvider` (`.`-triggered) wires.
    const idItems = await lsp.completion(src, { line: 2, character: 9 }); // inside print(x + |)
    if (!idItems.some((c) => c.label === "x")) {
      fail(`identifier completion missing in-scope \`x\`: ${JSON.stringify(idItems.map((c) => c.label))}`);
    }
    const memberSrc = `let p = { x: 1, y: 2 }\nprint(p.)\n`;
    const memberItems = await lsp.completion(memberSrc, { line: 1, character: 8 }, ".");
    const memberLabels = memberItems.map((c) => c.label).sort();
    if (memberLabels.join(",") !== "x,y") {
      fail(`member completion after \`p.\` did not list x,y: ${JSON.stringify(memberLabels)}`);
    }
    console.error(
      `OK: completion -> ${idItems.length} identifiers, members after \`.\` -> [${memberLabels.join(", ")}]`,
    );

    // Format (D4): the self-hosted formatter reprints a messily-spaced program.
    const formatted = lsp.format(`let   x=1\nprint( x )\n`);
    if (formatted === undefined || !formatted.includes("let x = 1")) {
      fail(`format did not reprint via the seed: ${JSON.stringify(formatted)}`);
    }
    console.error(`OK: format -> reprinted via the self-hosted formatter`);

    // Quick-fixes (code actions / B17): the unused `x` binding on line 0 offers the
    // `_`-prefix (preferred) + remove-binding fixes; an unused import offers a
    // remove-import fix. Mirrors the editor's "Auto Fix" lightbulb.
    const unusedSrc = `let x = 1\nprint(1)\n`;
    const varFixes = await lsp.codeActions(unusedSrc, {
      start: { line: 0, character: 4 },
      end: { line: 0, character: 4 },
    });
    const preferred = varFixes.find((f) => f.isPreferred);
    if (!preferred || !preferred.title.includes("_")) {
      fail(`unused-variable did not offer the preferred \`_\`-prefix fix: ${JSON.stringify(varFixes)}`);
    }
    if (!varFixes.some((f) => f.title.toLowerCase().includes("remove"))) {
      fail(`unused-variable did not offer a remove-binding fix: ${JSON.stringify(varFixes)}`);
    }
    // `unused-import` is fed explicitly (as an editor marker would carry it) to
    // prove the remove-import dispatch is wired, mirroring `server.ts`.
    const importSrc = `import { add } from "./mathx"\nprint(1)\n`;
    const importRange = {
      start: { line: 0, character: 9 },
      end: { line: 0, character: 12 },
    };
    const importFixes = await lsp.codeActions(importSrc, importRange, [{
      message: "Unused import `add` (remove it)",
      severity: "warning",
      source: "vl",
      code: "unused-import",
      range: importRange,
    }]);
    if (!importFixes.some((f) => f.title.toLowerCase().includes("import"))) {
      fail(`unused-import did not offer a remove-import fix: ${JSON.stringify(importFixes)}`);
    }

    // A never-reassigned `let` offers the `let`→`const` fix (also fed as a marker).
    const constSrc = `let y = 1\nprint(y)\n`;
    const constRange = {
      start: { line: 0, character: 0 },
      end: { line: 0, character: 3 },
    };
    const constFixes = await lsp.codeActions(constSrc, constRange, [{
      message: "`let y` is never reassigned; prefer `const`",
      severity: "info",
      source: "vl",
      code: "prefer-const",
      range: constRange,
    }]);
    if (!constFixes.some((f) => f.title.toLowerCase().includes("const"))) {
      fail(`prefer-const did not offer a let→const fix: ${JSON.stringify(constFixes)}`);
    }
    console.error(
      `OK: quick-fixes -> var [${varFixes.map((f) => f.title).join(", ")}], ` +
        `import [${importFixes.map((f) => f.title).join(", ")}], ` +
        `const [${constFixes.map((f) => f.title).join(", ")}]`,
    );
  }

  // 4. The shareable-link encode/decode round-trip (E4).
  // `share.ts` uses only built-in browser APIs (CompressionStream / btoa / atob)
  // that Node also exposes natively — no bundling needed; import it directly.
  console.error("\nchecking shareable-link round-trip…");
  const share = await import("./src/share.ts");
  const testSrc = `print(42)\nlet x = 1\nprint(x)\n`;
  const hash = await share.encodeSource(testSrc);
  if (!hash.startsWith("#v1:") && !hash.startsWith("#v0:")) {
    fail(`encodeSource produced unexpected prefix: ${hash.slice(0, 20)}`);
  }
  const decoded = await share.decodeHash(hash);
  if (decoded !== testSrc) {
    fail(
      `round-trip mismatch:\n  want: ${JSON.stringify(testSrc)}\n  got:  ${JSON.stringify(decoded)}`,
    );
  }
  // Malformed hash must return null, not throw.
  const bad1 = await share.decodeHash("#v1:!!!not_base64!!!!");
  if (bad1 !== null) fail(`malformed hash decoded to non-null: ${bad1}`);
  const bad2 = await share.decodeHash("");
  if (bad2 !== null) fail(`empty hash decoded to non-null: ${bad2}`);
  console.error(
    `OK: share round-trip -> hash length ${hash.length}, decoded matches source`,
  );

  // 5. Last-session persistence ("remember what we did last"). `projects.ts`
  // touches only `localStorage`, which Node lacks without a backing file, so it
  // gets an in-memory Storage. There is ONE remembered session, not a list.
  console.error("\nchecking last-session persistence…");
  installMemoryStorage();
  const proj = await import("./src/projects.ts");
  // Start clean so prior runs don't skew the assertions.
  proj.clearLastSession();
  if (proj.loadLastSession() !== null) fail("loadLastSession should be null when empty");

  // Round-trip: saving the LIVE (modified) buffers and reloading restores them
  // into the same sample context — a refresh/return keeps your edits.
  proj.saveLastSession({
    sampleIndex: 1,
    files: [{ name: "main.vl", source: "print(1) // my modified edit\n" }],
  });
  const restored = proj.loadLastSession();
  if (!restored) fail("loadLastSession did not restore the saved session");
  if (restored!.sampleIndex !== 1) fail("loadLastSession lost the sample index");
  if (restored!.files[0].source !== "print(1) // my modified edit\n") {
    fail("loadLastSession did not restore the live (modified) buffer");
  }

  // Switching to another sample loads it FRESH and OVERWRITES the last session —
  // the previous edits are gone forever. There is no list: a second save replaces
  // the first.
  proj.saveLastSession({
    sampleIndex: 2,
    files: [{ name: "main.vl", source: "print(2) // a fresh, different sample\n" }],
  });
  const afterSwitch = proj.loadLastSession();
  if (!afterSwitch || afterSwitch.sampleIndex !== 2) {
    fail("switching samples did not overwrite the last session's index");
  }
  if (afterSwitch!.files[0].source !== "print(2) // a fresh, different sample\n") {
    fail("switching samples did not replace the buffers with the fresh sample");
  }
  if (afterSwitch!.files[0].source.includes("my modified edit")) {
    fail("switching samples should discard the previous edits, but they survived");
  }

  // A malformed record decodes to null (defensive), not a throw.
  try {
    localStorage.setItem("vl-last-session", "{not json");
  } catch { /* storage may be unavailable; that's fine */ }
  if (proj.loadLastSession() !== null) fail("malformed session did not decode to null");

  // Clean up so a verify run leaves no residue.
  proj.clearLastSession();
  console.error(
    "OK: last-session -> save/restore round-trip + sample-switch overwrite (edits discarded)",
  );

  // 6. The full page bundle (main.ts + Monaco) builds with the LSP wiring.
  console.error("\nbuilding the full page bundle (Monaco + providers)…");
  await verifyFullBundleBuilds();

  // 7. Cache busting: nothing the browser caches keeps a stable URL.
  console.error("\nchecking cache busting…");
  await verifyCacheBusting();

  console.error(
    "\nALL CHECKS PASSED — binaryen + the client-side LSP run via the bundle.",
  );
};

await main();
