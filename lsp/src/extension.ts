import * as path from "path";
import * as os from "node:os";
import { unlink, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import {
  CancellationToken,
  commands as Commands,
  ExtensionContext,
  Location,
  OutputChannel,
  Position,
  Range,
  RelativePattern,
  StatusBarAlignment,
  StatusBarItem,
  Terminal,
  TestController,
  TestItem,
  TestItemCollection,
  TestMessage,
  TestRun,
  TestRunProfileKind,
  TestRunRequest,
  tests as Tests,
  TextDocument,
  ThemeColor,
  Uri,
  window as Window,
  workspace as Workspace,
  WorkspaceFolder,
} from "vscode";

import {
  LanguageClient,
  LanguageClientOptions,
  TransportKind,
} from "vscode-languageclient/node";

import { STD_SOURCES } from "../../std/embedded.ts";
import { stdUriPathToKey, VL_STD_SCHEME } from "./moduleGraph.ts";
import { type SeedOriginInfo, seedStatusView } from "./typeFeatures.ts";
import {
  type DiscoveredTest,
  DISCOVER_TESTS,
  failureAnchor,
  type FailureLocation,
  parseTestReport,
  planFileRun,
  type RunTarget,
  type TestKind,
} from "./testDiscovery.ts";

let defaultClient: LanguageClient | undefined;
const clients: Map<string, LanguageClient> = new Map();

// Seed indicator (D9.2): one status-bar item per window, set by whichever server last sent
// `vl/seedOrigin` (its seed rung, or null when none loaded).
let seedStatusItem: StatusBarItem | undefined;

const updateSeedStatus = (origin: SeedOriginInfo | null): void => {
  if (seedStatusItem === undefined) {
    seedStatusItem = Window.createStatusBarItem(StatusBarAlignment.Left, 0);
    seedStatusItem.name = "VL: compiler seed";
  }
  const view = seedStatusView(origin);
  seedStatusItem.text = view.text;
  seedStatusItem.tooltip = view.tooltip;
  seedStatusItem.backgroundColor = view.degraded
    ? new ThemeColor("statusBarItem.warningBackground")
    : undefined;
  seedStatusItem.show();
};

let _sortedWorkspaceFolders: string[] | undefined;
const sortedWorkspaceFolders = () => {
  if (_sortedWorkspaceFolders === void 0) {
    _sortedWorkspaceFolders = Workspace.workspaceFolders
      ? Workspace.workspaceFolders.map((folder) => {
        let result = folder.uri.toString();
        if (result.charAt(result.length - 1) !== "/") result = result + "/";
        return result;
      }).sort((a, b) => a.length - b.length)
      : [];
  }
  return _sortedWorkspaceFolders;
};
Workspace.onDidChangeWorkspaceFolders(() =>
  _sortedWorkspaceFolders = undefined
);

const getOuterMostWorkspaceFolder = (folder: WorkspaceFolder) => {
  const sorted = sortedWorkspaceFolders();
  for (const element of sorted) {
    let uri = folder.uri.toString();
    if (uri.charAt(uri.length - 1) !== "/") uri = uri + "/";
    if (uri.startsWith(element)) {
      return Workspace.getWorkspaceFolder(Uri.parse(element))!;
    }
  }
  return folder;
};

const createClient = (
  module: string,
  outputChannel: OutputChannel,
  scheme: "untitled" | "file",
  folder?: WorkspaceFolder,
) => {
  const serverOptions = {
    run: { module, transport: TransportKind.ipc },
    debug: {
      module,
      transport: TransportKind.ipc,
      options: { execArgv: ["--nolazy", "--inspect=6012"] },
    },
  };
  // `vl.compilerWasm` overrides the seed path; it is read at client start, so a change needs a reload.
  const config = Workspace.getConfiguration("vl", folder?.uri);
  const clientOptions: LanguageClientOptions = {
    documentSelector: [{
      scheme,
      language: "vl",
      pattern: scheme === "file" ? `${folder!.uri.fsPath}/**/*` : undefined,
    }],
    diagnosticCollectionName: "vl",
    outputChannel: outputChannel,
    initializationOptions: {
      compilerWasm: config.get<string>("compilerWasm", ""),
    },
  };
  const client = new LanguageClient("VL", serverOptions, clientOptions);
  client.start();
  // The seed-origin status item (D9.2). Registered after `start()` — the v9
  // client queues handler registrations until the connection is live.
  client.onNotification("vl/seedOrigin", updateSeedStatus);
  return client;
};

// The nearest ancestor of `startDir` holding `compiler/entry.vl` (the compiler repo, where `vl`
// defaults its seed to <cwd>/build/), or undefined.
const findProjectRoot = (startDir: string): string | undefined => {
  let dir = startDir;
  for (;;) {
    if (existsSync(path.join(dir, "compiler", "entry.vl"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
};

// How a `.vl` document reaches the native `vl` binary, shared by the Run command and the test controller.
interface VlInvocation {
  /** The binary to spawn: `vl.compilerPath`, else `vl` from the PATH. */
  bin: string;
  /** The setting as written, empty when unset — the wording of an error. */
  configured: string;
  /** Working directory: compiler repo root → workspace folder → file's dir → $HOME. */
  cwd: string;
  /** `vl.compilerWasm`, empty when unset — threads through as `--compiler`. */
  compilerWasm: string;
}

// The cwd comes from the document's real location, before any temp mirroring: a compiler-repo
// ancestor first, then the workspace folder, the file's directory, and $HOME.
const resolveVl = (uri: Uri): VlInvocation => {
  const docDir = uri.scheme === "file" ? path.dirname(uri.fsPath) : undefined;
  const folder = Workspace.getWorkspaceFolder(uri)?.uri.fsPath;
  const cwd = (docDir && findProjectRoot(docDir)) ??
    (folder && findProjectRoot(folder)) ??
    folder ??
    docDir ??
    os.homedir();
  const config = Workspace.getConfiguration("vl", uri);
  const configured = config.get<string>("compilerPath", "").trim();
  const bin = configured
    ? (path.isAbsolute(configured) ? configured : path.join(cwd, configured))
    : "vl";
  return {
    bin,
    configured,
    cwd,
    compilerWasm: config.get<string>("compilerWasm", "").trim(),
  };
};

// Spawn `vl` once to catch a missing or wrong-platform binary; an actionable message, or
// undefined. A non-zero exit (usage) is fine, since only a failed spawn sets `error`.
const probeVl = (vl: VlInvocation): string | undefined => {
  const probe = spawnSync(vl.bin, [], { stdio: "ignore" });
  if (!probe.error) return undefined;
  const where = vl.configured
    ? `the \`vl\` binary at ${vl.bin}`
    : "`vl` on your PATH";
  return `VL: can't run ${where} (${probe.error.message}). Build it for ` +
    "this platform with `cd scripts/vl-host && cargo build --release`, then " +
    "set `vl.compilerPath` to it (or put `vl` on your PATH).";
};

// Runs the active `.vl` file with `vl run` in a reused integrated terminal.
const registerRunCommand = (context: ExtensionContext) => {
  let terminal: Terminal | undefined;
  // A terminal's cwd is fixed at creation, so a different resolved root recreates it.
  let terminalCwd: string | undefined;
  Window.onDidCloseTerminal((closed) => {
    if (closed === terminal) {
      terminal = undefined;
      terminalCwd = undefined;
    }
  });

  const run = async () => {
    const editor = Window.activeTextEditor;
    if (!editor || editor.document.languageId !== "vl") {
      Window.showErrorMessage("VL: open a .vl file to run it.");
      return;
    }
    const doc = editor.document;
    const vl = resolveVl(doc.uri);
    const cwd = vl.cwd;
    if (terminal && terminalCwd !== cwd) {
      terminal.dispose();
      terminal = undefined;
      terminalCwd = undefined;
    }
    // A `*.test.vl` file runs under `vl test`; `vl run` would only execute its registration pass.
    const isTest = !doc.isUntitled && doc.uri.path.endsWith(".test.vl");
    // An untitled or dirty document runs from its text mirrored to a reused temp file (keeping
    // the `.test.vl` suffix); a saved one runs by its real path.
    let file: string;
    if (doc.isUntitled || doc.isDirty) {
      file = path.join(os.tmpdir(), isTest ? "vl-run.test.vl" : "vl-run.vl");
      await writeFile(file, doc.getText());
    } else {
      file = doc.uri.fsPath;
    }
    // A missing or wrong-platform binary gets a clear error instead of a cryptic
    // shell failure leaking into the terminal.
    const unspawnable = probeVl(vl);
    if (unspawnable !== undefined) {
      Window.showErrorMessage(unspawnable);
      return;
    }
    // Thread the configured seed through to `vl run` when set; otherwise `vl`
    // defaults to <cwd>/build/vl-compiler.wasm (the project root).
    const compilerArg = vl.compilerWasm
      ? ` --compiler "${vl.compilerWasm}"`
      : "";
    const binToken = vl.configured ? `"${vl.bin}"` : "vl";
    if (!terminal) {
      terminal = Window.createTerminal({ name: "VL", cwd });
      terminalCwd = cwd;
    }
    terminal.show(true);
    terminal.sendText(`${binToken} ${isTest ? "test" : "run"} "${file}"${compilerArg}`);
  };

  context.subscriptions.push(Commands.registerCommand("vl.runFile", run));
};

// The wire shape of one reference location in a server-sent command argument
// (LSP `Location`, plain JSON — classes don't survive the connection).
type WireLocation = {
  uri: string;
  range: {
    start: { line: number; character: number };
    end: { line: number; character: number };
  };
};

// The code lens click-through (D9.4): the LSP wire delivers plain JSON, so this revives the
// arguments into `Uri`/`Position`/`Location` for `editor.action.showReferences`.
const registerShowReferences = (context: ExtensionContext) => {
  context.subscriptions.push(
    Commands.registerCommand(
      "vl.showReferences",
      (
        uri: string,
        position: { line: number; character: number },
        locations: WireLocation[],
      ) =>
        Commands.executeCommand(
          "editor.action.showReferences",
          Uri.parse(uri),
          new Position(position.line, position.character),
          (locations ?? []).map((l) =>
            new Location(
              Uri.parse(l.uri),
              new Range(
                l.range.start.line,
                l.range.start.character,
                l.range.end.line,
                l.range.end.character,
              ),
            )
          ),
        ),
    ),
  );
};

// Testing API: a `TestController` over `*.test.vl` (gutter run icons, the Test Explorer, and
// results at each test); the logic lives in `testDiscovery.ts`. One child process per clicked
// root (`vl test <file> -t <path>`), with the report mapped back by path. There is only a Run
// profile, since VL has no debug adapter. A `describe` is a scope and takes no state.

/** `<file uri>#<kind>:<ordinal>:<path>` — the ordinal keeps duplicate names distinct. */
const testItemId = (uri: Uri, node: DiscoveredTest, ordinal: number): string =>
  `${uri.toString()}#${node.kind}:${ordinal}:${node.path}`;

/** The `kind`/`path` back out of an id, or undefined for a FILE item. */
const testItemTarget = (id: string): RunTarget | undefined => {
  const hash = id.indexOf("#");
  if (hash < 0) return undefined;
  const rest = id.slice(hash + 1);
  const kindEnd = rest.indexOf(":");
  const ordEnd = rest.indexOf(":", kindEnd + 1);
  if (kindEnd < 0 || ordEnd < 0) return undefined;
  return { kind: rest.slice(0, kindEnd) as TestKind, path: rest.slice(ordEnd + 1) };
};

const isTestFile = (uri: Uri): boolean =>
  uri.scheme === "file" && uri.path.endsWith(".test.vl");

/** The file item an item belongs to (a file item is its own root). */
const fileItemOf = (item: TestItem): TestItem => {
  let cur = item;
  while (cur.parent !== undefined) cur = cur.parent;
  return cur;
};

/** Every `it`/`itSkip` item beneath `item`, in registration order. */
const leafItemsOf = (item: TestItem): TestItem[] => {
  const out: TestItem[] = [];
  const walk = (children: TestItemCollection): void => {
    children.forEach((child) => {
      if (testItemTarget(child.id)?.kind === "describe") walk(child.children);
      else out.push(child);
    });
  };
  walk(item.children);
  return out;
};

const registerTestController = (
  context: ExtensionContext,
  clientFor: (uri: Uri) => LanguageClient,
) => {
  const ctrl = Tests.createTestController("vl", "VL");
  context.subscriptions.push(ctrl);

  const fileItem = (uri: Uri): TestItem => {
    const id = uri.toString();
    const existing = ctrl.items.get(id);
    if (existing !== undefined) return existing;
    const item = ctrl.createTestItem(id, path.basename(uri.fsPath), uri);
    // Children arrive from `resolveHandler` — the tree stays lazy so opening a
    // large workspace does not read every test file up front.
    item.canResolveChildren = true;
    ctrl.items.add(item);
    return item;
  };

  const rebuild = (item: TestItem, uri: Uri, tests: readonly DiscoveredTest[]): void => {
    let ordinal = 0;
    const build = (
      nodes: readonly DiscoveredTest[],
      into: TestItemCollection,
    ): void => {
      const built: TestItem[] = [];
      for (const node of nodes) {
        const child = ctrl.createTestItem(
          testItemId(uri, node, ordinal++),
          node.name,
          uri,
        );
        child.range = new Range(
          node.range.start.line,
          node.range.start.character,
          node.range.end.line,
          node.range.end.character,
        );
        // `itSkip` still appears in the tree (the runner collects and reports
        // it) — labelled, so a green run of a skipped test is not a surprise.
        if (node.kind === "itSkip") child.description = "skip";
        if (node.children.length > 0) build(node.children, child.children);
        built.push(child);
      }
      into.replace(built);
    };
    build(tests, item.children);
  };

  // The buffer wins over the file on disk: an unsaved edit that renames a test
  // must move its gutter icon immediately, not on save.
  const textOf = async (uri: Uri): Promise<string> => {
    const open = Workspace.textDocuments.find(
      (d) => d.uri.toString() === uri.toString(),
    );
    if (open !== undefined) return open.getText();
    return new TextDecoder().decode(await Workspace.fs.readFile(uri));
  };

  const load = async (item: TestItem): Promise<void> => {
    if (item.uri === undefined) return;
    try {
      const text = await textOf(item.uri);
      rebuild(item, item.uri, await clientFor(item.uri).sendRequest(DISCOVER_TESTS, { text }));
    } catch {
      // A file deleted between the watcher event and the read, or a server that stopped: leave the item's
      // children as they are; the delete handler removes it a moment later.
    }
  };

  // A workspace-wide sweep, scoped exactly like the language clients: one pass
  // per workspace folder, `node_modules` excluded.
  const discoverWorkspace = async (): Promise<void> => {
    for (const folder of Workspace.workspaceFolders ?? []) {
      const found = await Workspace.findFiles(
        new RelativePattern(folder, "**/*.test.vl"),
        "**/node_modules/**",
      );
      for (const uri of found) fileItem(uri);
    }
    // Plus any test file open from outside every folder (a loose file), which
    // `findFiles` cannot see.
    for (const doc of Workspace.textDocuments) {
      if (isTestFile(doc.uri)) await load(fileItem(doc.uri));
    }
  };

  ctrl.resolveHandler = async (item) => {
    if (item === undefined) await discoverWorkspace();
    else await load(item);
  };
  ctrl.refreshHandler = async () => {
    await discoverWorkspace();
    const items: TestItem[] = [];
    ctrl.items.forEach((i) => items.push(i));
    for (const i of items) await load(i);
  };

  // Open documents re-scan as they are typed in, debounced: the scan is cheap
  // but rebuilding the item tree resets the Explorer's selection.
  const pending = new Map<string, number>();
  const scheduleRescan = (uri: Uri): void => {
    if (!isTestFile(uri)) return;
    const key = uri.toString();
    const queued = pending.get(key);
    if (queued !== undefined) clearTimeout(queued);
    pending.set(
      key,
      setTimeout(() => {
        pending.delete(key);
        void load(fileItem(uri));
      }, 300) as unknown as number,
    );
  };

  context.subscriptions.push(
    Workspace.onDidOpenTextDocument((doc) => {
      if (isTestFile(doc.uri)) void load(fileItem(doc.uri));
    }),
    Workspace.onDidChangeTextDocument((e) => scheduleRescan(e.document.uri)),
  );
  for (const doc of Workspace.textDocuments) {
    if (isTestFile(doc.uri)) void load(fileItem(doc.uri));
  }

  const watcher = Workspace.createFileSystemWatcher("**/*.test.vl");
  context.subscriptions.push(
    watcher,
    watcher.onDidCreate((uri) => void load(fileItem(uri))),
    watcher.onDidChange((uri) => void load(fileItem(uri))),
    watcher.onDidDelete((uri) => ctrl.items.delete(uri.toString())),
  );

  // Run All or a collapsed file can reach the handler unresolved, so load its children first;
  // only when empty, since a reload would invalidate the requested items.
  const ensureLoaded = async (item: TestItem): Promise<void> => {
    if (item.children.size === 0) await load(item);
  };

  ctrl.createRunProfile(
    "Run",
    TestRunProfileKind.Run,
    (request, token) => runTests(ctrl, ensureLoaded, request, token),
    true,
  );
};

/**
 * One `vl test` child and its report. Rejects only when it cannot spawn. Cancellation kills
 * the child and returns the report so far.
 */
const spawnVlTest = (
  vl: VlInvocation,
  args: string[],
  token: CancellationToken,
): Promise<{ text: string; code: number | null }> =>
  new Promise((resolve, reject) => {
    const child = spawn(vl.bin, args, { cwd: vl.cwd });
    let text = "";
    const cancel = token.onCancellationRequested(() => child.kill());
    child.stdout.on("data", (b: Buffer) => text += b.toString());
    child.stderr.on("data", (b: Buffer) => text += b.toString());
    child.on("error", (e) => {
      cancel.dispose();
      reject(e);
    });
    child.on("close", (code) => {
      cancel.dispose();
      resolve({ text, code });
    });
  });

const runTests = async (
  ctrl: TestController,
  ensureLoaded: (item: TestItem) => Promise<void>,
  request: TestRunRequest,
  token: CancellationToken,
): Promise<void> => {
  const run = ctrl.createTestRun(request);
  // `appendOutput` renders in a terminal: bare "\n" leaves a staircase.
  const say = (s: string) => run.appendOutput(s.replace(/\r?\n/g, "\r\n"));

  const roots: TestItem[] = [];
  if (request.include !== undefined) roots.push(...request.include);
  else ctrl.items.forEach((item) => roots.push(item));
  // `-t` has no negative form, so an excluded test inside a requested scope
  // still EXECUTES; what exclusion controls is what this run reports.
  const excluded = new Set((request.exclude ?? []).map((i) => i.id));

  // One group per file, preserving click order.
  const groups = new Map<string, { file: TestItem; roots: TestItem[] }>();
  for (const item of roots) {
    if (excluded.has(item.id)) continue;
    const file = fileItemOf(item);
    if (file.uri === undefined) continue;
    const key = file.id;
    const group = groups.get(key) ?? { file, roots: [] };
    group.roots.push(item);
    groups.set(key, group);
  }

  try {
    for (const { file, roots: picked } of groups.values()) {
      if (token.isCancellationRequested) break;
      await ensureLoaded(file);
      await runOneFile(run, say, file, picked, token);
    }
  } finally {
    run.end();
  }
};

/** What a failure location resolves against: the cwd the child ran in (see `failureAnchor`). */
interface RunPaths {
  /** The cwd `vl test` ran in. */
  cwd: string;
  /** The path handed to `vl test` — the dirty MIRROR when the buffer is unsaved. */
  target: string;
  /** The document that path stands for: what the mirror must map back to. */
  uri: Uri;
}

/**
 * A reported `expect` location as an editor Location: in the file under test it maps to the
 * test document, otherwise to the helper file that called `expect`.
 */
const anchorLocation = (paths: RunPaths, loc: FailureLocation): Location => {
  // The report's column is in bytes; the file as `vl test` read it (the mirror,
  // for an unsaved buffer, which still exists here) converts it to UTF-16.
  const read = (file: string): string | undefined => {
    try {
      return readFileSync(file, "utf8");
    } catch {
      return undefined;
    }
  };
  const at = failureAnchor(loc, paths.cwd, paths.target, path.resolve, read);
  return new Location(
    at.isTarget ? paths.uri : Uri.file(at.file),
    new Position(at.line, at.col),
  );
};

/**
 * Map the report onto the item tree by scope-qualified path, so results for tests outside the
 * request still land on their items. Ids of items that got a state go into `reported`.
 */
const applyReport = (
  run: TestRun,
  say: (s: string) => void,
  file: TestItem,
  leaves: readonly TestItem[],
  enqueued: readonly TestItem[],
  reported: Set<string>,
  text: string,
  paths: RunPaths,
): void => {
  const parsed = parseTestReport(text);

  // A file-level outcome belongs to no single test: `<compile>` (the module did
  // not typecheck) or `<file top level>` (its registration pass trapped).
  for (const failure of parsed.fileErrors) {
    const message = new TestMessage(`${failure.label}\n${failure.message}`);
    run.errored(file, message);
    for (const item of enqueued) {
      run.errored(item, message);
      reported.add(item.id);
    }
  }

  const byPath = new Map<string, TestItem[]>();
  for (const leaf of leaves) {
    const p = testItemTarget(leaf.id)!.path;
    const bucket = byPath.get(p);
    if (bucket === undefined) byPath.set(p, [leaf]);
    else bucket.push(leaf);
  }

  // Two `it`s can register the same path; the report emits a line for each, in
  // registration order, so pair them off in that order rather than picking one.
  const cursor = new Map<string, number>();
  for (const result of parsed.results) {
    const bucket = byPath.get(result.path);
    if (bucket === undefined) {
      // A name the scan cannot see — built at runtime, or registered from a
      // helper. It ran; say so rather than swallowing the line.
      say(
        `  (${result.outcome}: ${JSON.stringify(result.path)} — no item in ` +
          "the source scan)\n",
      );
      continue;
    }
    const nth = cursor.get(result.path) ?? 0;
    cursor.set(result.path, nth + 1);
    const item = bucket[Math.min(nth, bucket.length - 1)];
    reported.add(item.id);
    // No duration: the runner prints none, and an invented one is a lie the
    // Test Explorer would happily chart.
    if (result.outcome === "passed") run.passed(item);
    else if (result.outcome === "skipped") run.skipped(item);
    else {
      const message = new TestMessage(result.message ?? "test failed");
      // The `expect` site when the runner reported one; otherwise the `it` line,
      // which is the best answer for a `fail(msg)` or a raw trap.
      if (result.location !== undefined) {
        message.location = anchorLocation(paths, result.location);
      } else if (item.uri !== undefined && item.range !== undefined) {
        message.location = new Location(item.uri, item.range);
      }
      run.failed(item, message);
    }
  }
};

const runOneFile = async (
  run: TestRun,
  say: (s: string) => void,
  file: TestItem,
  picked: readonly TestItem[],
  token: CancellationToken,
): Promise<void> => {
  const uri = file.uri!;
  const leaves = leafItemsOf(file);
  const all = leaves.map((i) => testItemTarget(i.id)!.path);

  // A click on the file item itself means the whole file; anything else names a
  // describe or a test.
  const targets: RunTarget[] = [];
  for (const item of picked) {
    if (item === file) {
      targets.length = 0;
      break;
    }
    const target = testItemTarget(item.id);
    if (target !== undefined) targets.push(target);
  }
  const specs = planFileRun(all, targets);

  // Which items each spec is answerable for, and every item this run touches.
  const wanted = new Set<string>();
  for (const spec of specs) for (const p of spec.targetPaths) wanted.add(p);
  const enqueued = leaves.filter((i) => wanted.has(testItemTarget(i.id)!.path));
  for (const item of enqueued) run.enqueued(item);
  const reported = new Set<string>();

  const vl = resolveVl(uri);
  const unspawnable = probeVl(vl);
  if (unspawnable !== undefined) {
    // A configuration error is a RUN error, never a silent no-op.
    const message = new TestMessage(unspawnable);
    for (const item of enqueued) run.errored(item, message);
    say(unspawnable + "\n");
    Window.showErrorMessage(unspawnable);
    return;
  }

  // An unsaved buffer runs from a dotfile mirror beside the original, so relative imports
  // resolve; it is removed when the run ends.
  const doc = Workspace.textDocuments.find(
    (d) => d.uri.toString() === uri.toString(),
  );
  let target = uri.fsPath;
  let mirror: string | undefined;
  if (doc !== undefined && doc.isDirty) {
    mirror = path.join(
      path.dirname(uri.fsPath),
      "." + path.basename(uri.fsPath, ".vl") + ".vl-dirty.vl",
    );
    try {
      await writeFile(mirror, doc.getText());
      target = mirror;
    } catch (e) {
      const why = `VL: could not mirror the unsaved buffer to ${mirror} ` +
        `(${e instanceof Error ? e.message : String(e)}). Save the file and ` +
        "run again.";
      const message = new TestMessage(why);
      for (const item of enqueued) run.errored(item, message);
      say(why + "\n");
      return;
    }
  }

  try {
    for (const spec of specs) {
      if (token.isCancellationRequested) break;
      const args = ["test", target];
      if (spec.filter !== undefined) args.push("-t", spec.filter);
      if (vl.compilerWasm) args.push("--compiler", vl.compilerWasm);
      say(`$ ${vl.bin} ${args.map((a) => JSON.stringify(a)).join(" ")}\n`);
      if (spec.extraPaths.length > 0) {
        // `-t` is a substring filter, so a name contained in another name runs
        // both. Say so, and report both — never drop the extra results.
        say(
          `  note: \`-t\` matches by substring, so this also runs: ` +
            spec.extraPaths.join(", ") + "\n",
        );
      }

      let outcome;
      try {
        outcome = await spawnVlTest(vl, args, token);
      } catch (e) {
        const why = `VL: \`vl test\` failed to start (${
          e instanceof Error ? e.message : String(e)
        }).`;
        const message = new TestMessage(why);
        for (const item of enqueued) run.errored(item, message);
        say(why + "\n");
        return;
      }
      // The child's whole output reaches the run VERBATIM, before any parsing —
      // so nothing the report says can be lost to a classification miss.
      say(outcome.text);
      const before = reported.size;
      applyReport(run, say, file, leaves, enqueued, reported, outcome.text, {
        cwd: vl.cwd,
        target,
        uri,
      });
      if (outcome.code !== 0 && reported.size === before) {
        say(
          `  note: \`vl test\` exited ${outcome.code} without a report this ` +
            "run could read.\n",
        );
      }
    }
  } finally {
    if (mirror !== undefined) await unlink(mirror).catch(() => {});
  }

  // Items the report never mentioned: skipped on cancel, otherwise registrations the scan saw
  // but the runner did not make (conditional, or inside a helper).
  for (const item of enqueued) {
    if (reported.has(item.id)) continue;
    if (token.isCancellationRequested) run.skipped(item);
    else {
      run.errored(
        item,
        new TestMessage(
          "`vl test` reported no result for this test. The scan found its " +
            "registration in the source, but the runner — which discovers by " +
            "instantiating the module — did not register it.",
        ),
      );
    }
  }
};

export const activate = (context: ExtensionContext) => {
  const module = context.asAbsolutePath(path.join("dist", "server.mjs"));
  const outputChannel: OutputChannel = Window.createOutputChannel("vl");

  // The language client serving `uri`, started on first use: one per outermost workspace folder,
  // and a default one for untitled files and files outside every folder.
  const clientFor = (uri: Uri): LanguageClient => {
    const inside = uri.scheme === "file" ? Workspace.getWorkspaceFolder(uri) : undefined;
    if (inside === undefined) {
      defaultClient ??= createClient(module, outputChannel, "untitled");
      return defaultClient;
    }
    const folder = getOuterMostWorkspaceFolder(inside);
    const key = folder.uri.toString();
    const client = clients.get(key) ?? createClient(module, outputChannel, "file", folder);
    clients.set(key, client);
    return client;
  };

  registerRunCommand(context);
  registerShowReferences(context);
  registerTestController(context, clientFor);

  // Serve `vl-std:/NAME.vl` from the embedded std map, read-only, for locations in `std:`
  // modules (`crossFileUriOf`). The `.vl` suffix gives the tab `vl` highlighting.
  context.subscriptions.push(
    Workspace.registerTextDocumentContentProvider(VL_STD_SCHEME, {
      provideTextDocumentContent: (uri: Uri): string =>
        STD_SOURCES[stdUriPathToKey(uri.path)] ??
          `// ${uri.path.slice(1)} is not an embedded std module in this build.`,
    }),
  );

  const didOpenTextDocument = ({ languageId, uri }: TextDocument) => {
    if (languageId === "vl" && (uri.scheme === "file" || uri.scheme === "untitled")) clientFor(uri);
  };

  Workspace.onDidOpenTextDocument(didOpenTextDocument);
  Workspace.textDocuments.forEach(didOpenTextDocument);
  Workspace.onDidChangeWorkspaceFolders((event) => {
    for (const folder of event.removed) {
      const client = clients.get(folder.uri.toString());
      if (client) {
        clients.delete(folder.uri.toString());
        client.stop();
      }
    }
  });
};

export const deactivate = async () => {
  seedStatusItem?.dispose();
  seedStatusItem = undefined;
  const promises: Thenable<void>[] = [];
  if (defaultClient) promises.push(defaultClient.stop());
  for (const client of clients.values()) promises.push(client.stop());
  await Promise.all(promises);
  return;
};
