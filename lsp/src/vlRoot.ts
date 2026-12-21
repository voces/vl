// Where a file's checkout root and module root are. The VL checkout root scopes the
// path-scoped lint rules (`compiler/lint.vl`'s `scaIsCompiler`) and stages `vlRootPush`
// the way the CLI host does (`scripts/vl-host/src/main.rs`'s `is_dev_tree`,
// `lintScopeKeyOf`), so the editor and `vl check` report the same findings. Both roots
// are found by walking up from the file itself, never from an open workspace folder.

import { existsSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";

/** `filePath` relative to `root` with forward slashes, or undefined when it lies outside `root`. */
const relativeTo = (root: string, filePath: string): string | undefined => {
  const rel = relative(root, filePath);
  // On Windows a path on another drive has no relative form: `relative` returns it absolute.
  if (rel.length === 0 || rel.startsWith("..") || isAbsolute(rel)) return undefined;
  return sep === "/" ? rel : rel.split(sep).join("/");
};

/**
 * Whether `dir` is a VL checkout root: `compiler/entry.vl` and `std/fmt.vl` both present,
 * as in the host's `is_dev_tree` (a `std/` alone is a common directory name).
 */
export const isVlCheckoutRoot = (dir: string): boolean =>
  existsSync(join(dir, "compiler", "entry.vl")) &&
  existsSync(join(dir, "std", "fmt.vl"));

/**
 * The nearest ancestor of `filePath` that is a VL checkout root, or undefined. Walked from the
 * file, so a worktree resolves to its own checkout. Memoized per directory, since `lint()`
 * runs per keystroke; `resetVlRootCache` is for tests.
 */
const vlRootCache = new Map<string, string | undefined>();

export const resetVlRootCache = (): void => {
  vlRootCache.clear();
};

export const vlRootFor = (filePath: string): string | undefined => {
  const visited: string[] = [];
  let dir = dirname(filePath);
  for (;;) {
    if (vlRootCache.has(dir)) {
      const found = vlRootCache.get(dir);
      for (const d of visited) vlRootCache.set(d, found);
      return found;
    }
    visited.push(dir);
    if (isVlCheckoutRoot(dir)) {
      for (const d of visited) vlRootCache.set(d, dir);
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      for (const d of visited) vlRootCache.set(d, undefined);
      return undefined;
    }
    dir = parent;
  }
};

/**
 * `filePath` relative to its VL checkout root, as `lint()`'s `path` (prefix-matched by
 * `scaIsCompiler`/`scaIsStd`). `undefined` outside a checkout, where path-scoped rules decline.
 */
export const lintPathFor = (filePath: string): string | undefined => {
  const root = vlRootFor(filePath);
  return root === undefined ? undefined : relativeTo(root, filePath);
};

/**
 * The entries that mark a module's root (modules.md M3.7): a `vl.json` file or a `.git` file
 * or directory. The CLI host holds the same list (`ROOT_SENTINELS`, scripts/vl-host/src/main.rs).
 */
export const ROOT_MARKERS = ["vl.json", ".git"];

/** Whether directory `dir` marks a module's root, by {@link ROOT_MARKERS}. */
const marksRoot = (dir: string): boolean => {
  try {
    if (statSync(join(dir, ROOT_MARKERS[0])).isFile()) return true;
  } catch {
    // no `vl.json` here
  }
  return existsSync(join(dir, ROOT_MARKERS[1]));
};

/**
 * The root a module's stable id and its `root:` imports are keyed under: the nearest ancestor
 * of `filePath`'s directory that {@link marksRoot}, `/`-separated, or "" when none does. The CLI
 * host walks the same markers (`module_root_of`), so `vl build --names` and the editor give a
 * module one id. Memoized per directory.
 */
const projectRootCache = new Map<string, string>();

export const projectRootFor = (filePath: string): string => {
  const visited: string[] = [];
  let dir = dirname(filePath);
  let found = "";
  for (;;) {
    const known = projectRootCache.get(dir);
    if (known !== undefined) {
      found = known;
      break;
    }
    visited.push(dir);
    if (marksRoot(dir)) {
      found = dir.replaceAll("\\", "/");
      break;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  for (const d of visited) projectRootCache.set(d, found);
  return found;
};
