// A module's parse image is a function of the module, not of the graph.
//
// Every module parses into one shared arena, so its node, token and spelling indices start
// wherever the modules before it ended, and a parse cache can replay only an image that does not
// depend on that. lib.vl's image (`compiler/parse_image.vl`), what the parse bank would keep of it, must
// be the same in the four graphs of `support/parseGraphs.ts`. The controls are where it began in the
// arena, which must differ, and an edited lib.vl, whose image must too.
//
// Needs the tooling compiler, which carries the images: `vl build compiler/entry_tooling.vl -o
// /tmp/t.wasm`, then `VL_TOOLING_COMPILER=/tmp/t.wasm node --test tests/node/parse_image_stable.ts`.
// The gate builds it when a change touches the parse, and the nightly sweep always.
import { readFileSync } from "node:fs";
import process from "node:process";
import { test } from "node:test";
import { FLAG_KEY, type Graph, GRAPHS, LIB_KEY, readStr, type Seed, stage } from "./support/parseGraphs.ts";
import { exists } from "./support/tree.ts";

const COMPILER = process.env.VL_TOOLING_COMPILER ?? "";
const skip = !(COMPILER && exists(COMPILER)) && "needs the tooling compiler ($VL_TOOLING_COMPILER)";
type Image = { diff: number; flags: number; externs: number; start: number[] };

/** Every module's image by key after a check of each of `gs`, in one instance: all but the first
 * serve lib.vl's tokens from the token cache. */
const imagesOf = (gs: Graph[]): Map<string, Image>[] => {
  const exp = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(COMPILER)), {}).exports as unknown as Seed;
  // The images are of the parse that today's core runs.
  exp.setCoreNew(0);
  exp.parseImageArm(1);
  return gs.map((g) => {
    stage(exp, g);
    exp.checkSrc();
    return new Map(
      Array.from({ length: exp.parseImageCount() }, (_, i) => [
        readStr(exp.parseImageKeyLen(i), (j) => exp.parseImageKeyAt(i, j)),
        {
          diff: exp.parseImageDiff(i),
          flags: exp.parseImageFlags(i),
          externs: exp.parseImageExterns(i),
          start: [0, 1].map((k) => exp.parseImageStart(i, k)),
        },
      ]),
    );
  });
};
const libOf = (m: Map<string, Image>): Image => {
  const im = m.get(LIB_KEY);
  if (!im) throw new Error("no image of lib.vl");
  return im;
};

test("parse-image: lib.vl's image is the same in every graph", { skip }, () => {
  const imgs = imagesOf(GRAPHS).map(libOf);
  if (imgs[0].externs === 0) throw new Error("CONTROL: the image carries no extern rows");
  // -2 is an index that points outside lib.vl's own range; `parseImageDiff` lists the others.
  imgs.forEach((im, i) => {
    if (im.diff !== -1) throw new Error(`lib.vl's image in graph ${GRAPHS[i].name} differs: ${im.diff}`);
  });
});

test("parse-image: lib.vl moves in the arena across the same graphs", { skip }, () => {
  const at = imagesOf(GRAPHS.slice(0, 3)).map((m) => libOf(m).start);
  for (const k of [0, 1]) {
    if (new Set(at.map((s) => s[k])).size !== 3) throw new Error("CONTROL: the graphs did not move lib.vl");
  }
});

test("parse-image: an edited lib.vl has another image", { skip }, () => {
  const edited = { ...GRAPHS[0], dep: (k: string) => GRAPHS[0].dep(k)?.replace("k: n }", "k: 1 }") };
  const { diff } = libOf(imagesOf([GRAPHS[0], edited])[1]);
  if (diff === -1) throw new Error("the edit left the image as it was");
});

test("parse-image: each image carries its own module's parse flags, not the graph's so far", { skip }, () => {
  const imgs = imagesOf([GRAPHS[3]])[0];
  const keys = [...imgs.keys()];
  if (!imgs.has(FLAG_KEY) || keys.indexOf(FLAG_KEY) > keys.indexOf(LIB_KEY)) {
    throw new Error(`CONTROL: flag.vl must parse ahead of lib.vl; order: ${keys}`);
  }
  // Bits: `break v` 1, labelled block 2, function-type parameter names 4.
  for (const [key, want] of [[FLAG_KEY, 7], [LIB_KEY, 0]] as const) {
    const got = imgs.get(key)?.flags;
    if (got !== want) throw new Error(`${key}'s flags: want ${want} / got ${got}`);
  }
});
