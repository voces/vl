// Bundles the VS Code extension: `dist/extension.js` (the client, CJS — VS Code `require`s it),
// `dist/server.mjs` (the language server, ESM so binaryen's top-level await is legal), and the
// compiler seed beside them. Run as `npm run lsp:build`; `npm run lsp:dev` rebuilds the server
// on change and skips the seed.
//
// The seed is rung 5 of the LSP's seed ladder (`wasmCheckerNode.ts`): it makes the extension work
// in a workspace that is not this repo. First hit wins: this checkout's `build/vl-compiler.wasm`
// (the bundle is built from this tree, so it carries this tree's compiler), then an installed
// CLI's `vl seed --out`. A missing seed is not an error: CI builds the bundle on a box with no
// seed to prove it compiles, and the extension degrades to the remaining rungs at runtime.
import * as esbuild from "esbuild";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const LSP = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(LSP, "dist");
const SEED = join(DIST, "vl-compiler.wasm");

const client: esbuild.BuildOptions = {
  absWorkingDir: LSP,
  entryPoints: ["src/extension.ts"],
  outdir: "dist",
  bundle: true,
  format: "cjs",
  external: ["vscode"],
  sourcemap: true,
  platform: "node",
  logLevel: "info",
};

const server: esbuild.BuildOptions = {
  absWorkingDir: LSP,
  entryPoints: ["src/server.ts"],
  outfile: "dist/server.mjs",
  bundle: true,
  format: "esm",
  target: "node18",
  external: ["vscode"],
  sourcemap: true,
  platform: "node",
  // The vscode-languageserver deps are CJS; an ESM bundle has no `require` of its own.
  banner: {
    js: "import{createRequire}from'node:module';const require=createRequire(import.meta.url);",
  },
  logLevel: "info",
};

const fromCheckout = (): boolean => {
  try {
    copyFileSync(join(LSP, "../build/vl-compiler.wasm"), SEED);
    return true;
  } catch {
    return false;
  }
};

// A missing `vl` and a build too old to know `seed` both leave a non-zero status.
const fromCli = (): boolean => spawnSync("vl", ["seed", "--out", SEED]).status === 0;

const bundleSeed = (): void => {
  mkdirSync(DIST, { recursive: true });
  if (fromCheckout()) {
    console.log("bundled seed: dist/vl-compiler.wasm (from ../build/vl-compiler.wasm)");
  } else if (fromCli()) {
    console.log("bundled seed: dist/vl-compiler.wasm (from `vl seed`)");
  } else {
    console.log(
      "no seed to bundle — rung 5 will be absent. " +
        "The extension still resolves a seed from vital.compilerWasm, " +
        "$VL_COMPILER_WASM, the workspace build/ dir, or `vl seed`.",
    );
  }
};

if (process.argv.includes("--watch")) {
  const ctx = await esbuild.context(server);
  await ctx.watch();
} else {
  await esbuild.build(client);
  await esbuild.build(server);
  bundleSeed();
}
