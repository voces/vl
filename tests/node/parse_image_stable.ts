// A module's parse image is a function of the module, not of the graph.
//
// Every module parses into one shared arena, so its node, token and spelling indices start
// wherever the modules before it ended, and a parse cache can replay only an image that does not
// depend on that. lib.vl's relative image (`compiler/parse_image.vl`) must be one text in the four
// graphs of `support/parseGraphs.ts`. The control is its absolute image, the arena as stored: it
// must differ, or the graphs did not move the module.
//
// Needs the tooling compiler, which carries the images: `vl build compiler/entry_tooling.vl -o
// /tmp/t.wasm`, then `VL_TOOLING_COMPILER=/tmp/t.wasm node --test tests/node/parse_image_stable.ts`.
// The gate builds it when a change touches the parse, and the nightly sweep always.
import { readFileSync } from "node:fs";
import process from "node:process";
import { test } from "node:test";
import { FLAG_KEY, type Graph, GRAPHS, LIB_KEY, readStr, sameText, type Seed, stage } from "./support/parseGraphs.ts";
import { exists } from "./support/tree.ts";

const COMPILER = process.env.VL_TOOLING_COMPILER ?? "";
const skip = !(COMPILER && exists(COMPILER)) && "needs the tooling compiler ($VL_TOOLING_COMPILER)";
const instance = () =>
  new WebAssembly.Instance(new WebAssembly.Module(readFileSync(COMPILER)), {}).exports as unknown as Seed;

/** Every module's image by key, after a check of `g`. */
const imagesOf = (exp: Seed, mode: number, g: Graph): Map<string, string> => {
  exp.parseImageArm(mode);
  stage(exp, g);
  exp.checkSrc();
  const out = new Map<string, string>();
  for (let i = 0; i < exp.parseImageCount(); i++) {
    out.set(
      readStr(exp.parseImageKeyLen(i), (j) => exp.parseImageKeyAt(i, j)),
      readStr(exp.parseImageLen(i), (j) => exp.parseImageAt(i, j)),
    );
  }
  exp.parseImageArm(0);
  return out;
};

// One instance for every graph, so all but the first serve lib's tokens from the token cache.
const libImages = (mode: number): string[] => {
  const exp = instance();
  return GRAPHS.map((g) => imagesOf(exp, mode, g).get(LIB_KEY) ?? `no image in graph ${g.name}`);
};

test("parse-image: lib.vl's relative image is one text in every graph", { skip }, () => {
  const imgs = libImages(1);
  if (!imgs[0].includes("\next ") || !imgs[0].includes("\nextg ")) {
    throw new Error(`CONTROL: the image carries no extern rows:\n${imgs[0]}`);
  }
  const outside = imgs[0].split("\n").find((l) => l.includes("!"));
  if (outside) throw new Error(`an index points outside lib.vl's own range: ${outside}`);
  imgs.forEach((img, i) => sameText(`lib.vl's image in graph ${GRAPHS[i].name}`, img, imgs[0]));
});

test("parse-image: the absolute image moves across the same graphs", { skip }, () => {
  const imgs = libImages(2).slice(0, 3);
  if (new Set(imgs).size !== 3) throw new Error("CONTROL: the graphs did not move lib.vl in the arena");
});

test("parse-image: each image carries its own module's parse flags, not the graph's so far", { skip }, () => {
  const imgs = imagesOf(instance(), 1, GRAPHS[3]);
  const keys = [...imgs.keys()];
  if (!imgs.has(FLAG_KEY) || keys.indexOf(FLAG_KEY) > keys.indexOf(LIB_KEY)) {
    throw new Error(`CONTROL: flag.vl must parse ahead of lib.vl; order: ${keys}`);
  }
  // Bits: `break v` 1, labelled block 2, function-type parameter names 4.
  for (const [key, want] of [[FLAG_KEY, "flags 7"], [LIB_KEY, "flags 0"]]) {
    const got = imgs.get(key)?.split("\n").find((l) => l.startsWith("flags "));
    if (got !== want) throw new Error(`${key}'s image: want ${want} / got ${got}`);
  }
});
