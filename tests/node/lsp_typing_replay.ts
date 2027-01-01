// The language server while someone types. Each program is typed into one running
// `lsp/src/server.ts` (a broken line, a word half typed, an import that changes under it), and
// at every stop its answers must equal those of a server that has just opened the same text.
// Speaks the protocol over stdio to the bundled server, as an editor does.

import { build, stop } from "esbuild";
import { type ChildProcess, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  CancellationTokenSource,
  createMessageConnection,
  type MessageConnection,
  StreamMessageReader,
  StreamMessageWriter,
} from "vscode-jsonrpc/node.js";
import { COMPILER, ROOT, SEED_SKIP } from "./support/vl.ts";

const dir = mkdtempSync(join(tmpdir(), "vl-typing-"));
const bundle = join(dir, "server.mjs");
const running = new Set<ChildProcess>();

before(async () => {
  await build({
    absWorkingDir: join(ROOT, "lsp"),
    entryPoints: ["src/server.ts"],
    outfile: bundle,
    bundle: true,
    format: "esm",
    platform: "node",
    logLevel: "error",
    banner: { js: "import{createRequire}from'node:module';const require=createRequire(import.meta.url);" },
  });
});
after(async () => {
  for (const p of running) p.kill("SIGKILL");
  await stop();
  rmSync(dir, { recursive: true, force: true });
});

type Published = { uri: string; version?: number; diagnostics: { message: string; code?: string }[] };
const uriOf = (path: string) => pathToFileURL(path).href;

class Editor {
  readonly versions = new Map<string, number>();
  readonly shown = new Map<string, Published>();
  readonly proc: ChildProcess;
  readonly conn: MessageConnection;
  watching = false;

  constructor() {
    this.proc = spawn(process.execPath, [bundle, "--stdio"], { stdio: ["pipe", "pipe", "inherit"] });
    running.add(this.proc);
    this.conn = createMessageConnection(
      new StreamMessageReader(this.proc.stdout!),
      new StreamMessageWriter(this.proc.stdin!),
    );
  }

  static async start(root: string): Promise<Editor> {
    const e = new Editor();
    e.conn.onNotification("textDocument/publishDiagnostics", (p: Published) => void e.shown.set(p.uri, p));
    e.conn.onRequest("client/registerCapability", () => {
      e.watching = true;
      return null;
    });
    e.conn.onRequest("workspace/codeLens/refresh", () => null);
    e.conn.listen();
    await e.conn.sendRequest("initialize", {
      processId: process.pid,
      rootUri: uriOf(root),
      capabilities: { workspace: { didChangeWatchedFiles: { dynamicRegistration: true } } },
      initializationOptions: { compilerWasm: COMPILER },
    });
    await e.conn.sendNotification("initialized", {});
    return e;
  }

  // Opens `path`, or replaces its text when it is open.
  type(path: string, text: string): void {
    const uri = uriOf(path);
    const version = (this.versions.get(path) ?? 0) + 1;
    this.versions.set(path, version);
    void (version === 1
      ? this.conn.sendNotification("textDocument/didOpen", {
        textDocument: { uri, languageId: "vl", version, text },
      })
      : this.conn.sendNotification("textDocument/didChange", {
        textDocument: { uri, version },
        contentChanges: [{ text }],
      }));
  }

  close(path: string): void {
    this.versions.delete(path);
    void this.conn.sendNotification("textDocument/didClose", { textDocument: { uri: uriOf(path) } });
  }

  // What the editor sends when another program writes (2), creates (1) or deletes (3) a file.
  onDisk(path: string, type: 1 | 2 | 3): void {
    ok(this.watching, "the server watches files");
    void this.conn.sendNotification("workspace/didChangeWatchedFiles", { changes: [{ uri: uriOf(path), type }] });
  }

  ask(method: string, path: string, more: object = {}): Promise<unknown> {
    return this.conn.sendRequest(`textDocument/${method}`, { textDocument: { uri: uriOf(path) }, ...more });
  }

  // The diagnostics of `path` once `good` holds of the ones shown for its current version. The
  // unused-export hints are left out: they follow an idle time, not an edit.
  async problems(path: string, good: (d: Published["diagnostics"]) => boolean = () => true) {
    for (let waited = 0;; waited += 10) {
      const p = this.shown.get(uriOf(path));
      const found = p?.diagnostics.filter((d) => d.code !== "unused-export" && d.code !== "redundant-export") ?? [];
      if (p !== undefined && p.version === this.versions.get(path) && good(found)) return found;
      if (waited > 20_000) throw new Error(`${path}: still shows ${JSON.stringify(p)}`);
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  stop(): void {
    this.conn.dispose();
    this.proc.kill("SIGKILL");
    running.delete(this.proc);
  }
}

const positionOf = (text: string, offset: number) => {
  const lines = text.slice(0, offset).split("\n");
  return { line: lines.length - 1, character: lines.at(-1)!.length };
};

// `members` also asks for completion after a `.`, which costs a server its first read of all of std.
const answers = async (e: Editor, path: string, text: string, caret: number, members: boolean) => {
  const words = [...text.matchAll(/[A-Za-z_]\w*/g)].map((m) => m.index);
  const near = words.filter((w) => w < caret).slice(-2);
  const spots = [...near, words[0], words[words.length >> 1]].filter((w) => w !== undefined);
  const dot = members ? /\w\.\w/.exec(text)?.index : undefined;
  const all = { start: { line: 0, character: 0 }, end: { line: 9999, character: 0 } };
  const asked: [string, object?][] = [
    ["semanticTokens/full"],
    ["documentSymbol"],
    ["inlayHint", { range: all }],
    ["signatureHelp", { position: positionOf(text, caret) }],
    ...spots.flatMap((w): [string, object][] => {
      const position = positionOf(text, w);
      return [
        ["hover", { position }],
        ["definition", { position }],
        ["references", { position, context: { includeDeclaration: true } }],
      ];
    }),
    ...(dot === undefined ? [] : [["completion", { position: positionOf(text, dot + 2) }] as [string, object]]),
  ];
  return Promise.all(asked.map(async ([m, more]) => [m, more, await e.ask(m, path, more)]));
};

// The running server against one that opens the same buffers now.
const compare = async (
  live: Editor,
  root: string,
  open: Map<string, string>,
  main: string,
  caret: number,
  members = false,
) => {
  const text = open.get(main)!;
  const fresh = await Editor.start(root);
  try {
    for (const [path, t] of open) fresh.type(path, t);
    const want = await fresh.problems(main);
    await live.problems(main, (d) => JSON.stringify(d) === JSON.stringify(want));
    deepStrictEqual(await answers(live, main, text, caret, members), await answers(fresh, main, text, caret, members));
  } finally {
    fresh.stop();
  }
};

let staged = 0;
const stage = (files: Record<string, string>): string => {
  const root = join(dir, `w${staged++}`);
  mkdirSync(root);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
  return root;
};

// Types the middle line of `text` a word at a time, then a type's new name.
const typeThrough = async (root: string, main: string, members: boolean) => {
  const text = readFileSync(main, "utf8");
  const live = await Editor.start(root);
  const show = (t: string) => live.type(main, t);
  const lines = text.split("\n");
  const code = lines.map((l, i) => (/\w.*\W.*\w/.test(l) && !/^\s*\/\//.test(l) ? i : -1)).filter((i) => i >= 0);
  const at = code[code.length >> 1];
  const before = lines.slice(0, at).map((l) => l + "\n").join("");
  const rest = lines.slice(at + 1).map((l) => "\n" + l).join("");
  const words = lines[at].match(/\s*(\w+|[^\w\s])/g)!;
  for (let n = 0; n <= words.length; n++) {
    const typed = before + words.slice(0, n).join("");
    show(typed + rest);
    if (n === words.length >> 1) {
      await compare(live, root, new Map([[main, typed + rest]]), main, typed.length, members);
    }
  }
  const name = /\btype (\w+)/.exec(text);
  if (name !== null) {
    const end = name.index + name[0].length;
    show(text.slice(0, end - 1) + text.slice(end));
    show(text.slice(0, end) + "Q" + text.slice(end));
  }
  show(text);
  await compare(live, root, new Map([[main, text]]), main, before.length);
  live.stop();
};

const CASES = join(ROOT, "tests/cases");
const PROGRAMS = [
  "closures/capture-narrowed-niche.vl",
  "generics/newtype-brand-through-hole-param.vl",
  "records/maker-delivered-at-one-record-from-several-joins.vl",
  "modules/constant-list-walk-written-by-importer",
  "strings/accum-fn-site.vl",
  "maps/nullable-struct-valued-map-nested-reads.vl",
  "unions/nested-one-list-member-union-positions.vl",
  "match/payload-binding-errors.vl",
  "loops/forin-same-named-loop-vars-union-box.vl",
  "modules/default-params-ufcs",
];
test("typing: answers mid-edit equal a fresh server's", { skip: SEED_SKIP }, async () => {
  const queue = PROGRAMS.map((program, i) => async () => {
    const [folder, entry] = program.endsWith(".vl") ? ["", program] : [program, "entry.vl"];
    const root = join(dir, `w${staged++}`);
    cpSync(join(CASES, folder === "" ? entry : folder), folder === "" ? join(root, "entry.vl") : root, {
      recursive: true,
    });
    await typeThrough(root, join(root, "entry.vl"), i % 4 === 0).catch((err) => {
      throw new Error(`${program}: ${err.message}`);
    });
  });
  await Promise.all([1, 2, 3, 4].map(async () => {
    for (let job = queue.shift(); job !== undefined; job = queue.shift()) await job();
  }));
});

const MAIN = 'import { area, Shape } from "./shape"\nconst s: Shape = { w: 2, h: 3 }\nprint(area(s))\n';
const SHAPE = "export type Shape = { w: i32, h: i32 }\nexport function area(s: Shape): i32 {\n  return s.w * s.h\n}\n";
const OTHER = SHAPE.replace("h: i32", "h: string").replace("): i32", "): string").replace("s.w * s.h", "s.h");

test("typing: an import that changes reaches the file that imports it", { skip: SEED_SKIP }, async () => {
  const root = stage({ "main.vl": MAIN });
  const [main, shape] = [join(root, "main.vl"), join(root, "shape.vl")];
  const e = await Editor.start(root);
  const clean = (d: unknown[]) => d.length === 0;
  const wrong = (d: unknown[]) => d.length > 0;
  e.type(main, MAIN);
  await e.problems(main, wrong);
  writeFileSync(shape, SHAPE);
  e.onDisk(shape, 1);
  await e.problems(main, clean);
  writeFileSync(shape, OTHER);
  e.onDisk(shape, 2);
  await e.problems(main, wrong);
  // The hover reads the new file at once, before any check.
  const position = positionOf(MAIN, MAIN.indexOf("area(s)"));
  ok(JSON.stringify(await e.ask("hover", main, { position })).includes("=> string"));
  // An open buffer wins over the disk, and closing it without saving gives the disk back.
  e.type(shape, SHAPE);
  await e.problems(main, clean);
  await compare(e, root, new Map([[shape, SHAPE], [main, MAIN]]), main, 60);
  e.close(shape);
  await e.problems(main, wrong);
  writeFileSync(shape, SHAPE);
  e.onDisk(shape, 2);
  await e.problems(main, clean);
  unlinkSync(shape);
  e.onDisk(shape, 3);
  await e.problems(main, wrong);
  // A closed file leaves no problems behind.
  e.close(main);
  await e.problems(main, clean);
  e.stop();
});

test("typing: a cancelled request is dropped, and every request is answered", { skip: SEED_SKIP }, async () => {
  const root = stage({ "main.vl": MAIN, "shape.vl": SHAPE });
  const main = join(root, "main.vl");
  const e = await Editor.start(root);
  const seen: string[] = [];
  for (let i = 0; i < 40; i++) {
    e.type(main, `${MAIN}const v${i} = area(s)\n`);
    const cancel = new CancellationTokenSource();
    const position = { line: 2, character: 7 };
    seen.push("");
    void e.conn.sendRequest("textDocument/hover", { textDocument: { uri: uriOf(main) }, position }, cancel.token)
      .then(() => seen[i] = "answered", () => seen[i] = "cancelled");
    if (i < 39) cancel.cancel();
  }
  await e.problems(main);
  while (seen.includes("")) await new Promise((r) => setTimeout(r, 10));
  strictEqual(seen[39], "answered");
  ok(seen.filter((s) => s === "cancelled").length > 20, `${seen}`);
  e.stop();
});

test("typing: a text that overflows the compiler says so, and the next text is checked", { skip: SEED_SKIP }, async () => {
  const root = stage({ "main.vl": MAIN, "shape.vl": SHAPE });
  const main = join(root, "main.vl");
  const e = await Editor.start(root);
  const deep = 5000;
  e.type(main, "{".repeat(deep) + "\n" + "}".repeat(deep) + "\n");
  const said = await e.problems(main);
  ok(said.length === 1 && said[0].message.includes("compiler stopped"), JSON.stringify(said).slice(0, 500));
  e.type(main, MAIN + "print(nope)\n");
  await compare(e, root, new Map([[main, MAIN + "print(nope)\n"]]), main, 60);
  e.stop();
});
