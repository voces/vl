// The corpus oracle (ROADMAP "Kill the TS host"): the `tests/cases/**` files,
// each carrying its `// @directive` expectations, adjudicated by the SELF-HOSTED
// compiler seed (`build/vl-compiler.wasm`). This is the SOLE behavioral corpus
// oracle; the directives are the spec. Every VERDICT and diagnostic comes from the
// native `vl check --batch --json`, one batch per shard (`@emit-error` cases under
// `--codegen`), with positions read through `lspStart`. The seed runs under Deno
// only to compile a run-mode case the check accepted, and for the editor's inlay
// hints; the emitted module RUNS on the native host (`vl run <module>.wasm`),
// through `tests/support/nativeRun.ts` (deno-deprecation.md J1).
//
// Seed loading follows `lsp/src/wasmChecker.ts`: `WebAssembly.Module`/
// `Instance` over the seed with an EMPTY import object, then the driver
// exports from `compiler/driver.vl` — `srcReset`/`srcPush` (one
// call per code point), `checkSrc` (parse + typecheck) / `compileSrc` (+ emit;
// rc 0|1|2|3 = ok|parse|type|emit), `rbyteLen`/`rbyteAt` for the emitted
// bytes, `diagCount`/`diagMsgLen`/`diagMsgAt`/`diagLine`/`diagCol` for
// structured diagnostics, and the module-table protocol (`modReset`/
// `modKeyPush`/`modSrcPush`/`modCommit`/`modPending*`) for multi-file cases.
// The module table persists across compiles by design, so EVERY case starts
// with `modReset()`.
//
// Directive semantics (the corpus's `// @directive` contract), with the wasm
// tier's documented deltas:
//   - @warning/@info/@hint are adjudicated on SINGLE-FILE cases that carry no
//     error-tier directive, against every finding below error that `vl check`
//     reports: the lint pass and the checker's type-informed findings alike.
//     Strict per severity in both directions. An error-tier or multi-file case
//     skips the lint tier — see the gate at the call site for why.
//   - @error-at is `<line>:<col> <text>`, and all three are asserted. LINE and COL
//     are both 0-BASED — the LSP's convention, which `lspStart` (checkBatch.ts)
//     converts `vl check --json`'s 1-based pair to (docs/internals/cli-design.md). The column was parsed and
//     ignored while two checkers disagreed about anchors; the TS compiler is retired,
//     so the span is the spec like everything else here. A malformed directive is an
//     ERROR, not a silent drop: `@error-at <line>` alone asserted nothing for eight
//     files, five of which had drifted a line off.
//   - @emit-error asserts the FULL compile (`compileSrc`) fails at the EMIT
//     stage (rc 3) with a message containing TEXT — the emitter's fail-loudly
//     rejects (shapes the checker accepts but the emitter has no rep for),
//     which the checker-tier @error cannot pin. Exclusive with @run/@trap and
//     with @error/@error-at (a checker reject never reaches emit).
//   - @no-instantiate asserts the emitted module FAILS TO INSTANTIATE (the engine
//     refuses it — a load failure, not a runtime trap). This is the MISCOMPILE
//     tier: a well-typed program the checker is right to accept and the emitter
//     lowers wrong, which `@trap` explicitly rejects. An optional TEXT matches
//     the engine's message. (`vl check --codegen` DOES see this class now — it
//     validates its bytes and reports `invalid-module`; the two gates agree by
//     construction, asserted in tests/vl_check_codegen_test.ts. This comment used
//     to say `--codegen` could not see it, which was true when it was written.)
//     See tests/cases/soundness/README.vl, `xfail-miscompile-*`.
//   - @trap asserts a runtime trap (`nativeRun`'s `trap` outcome) and
//     matches MESSAGE substrings only, against the reason `nativeRun` maps from
//     wasmtime's trap message. `line:col` trap substrings are skipped:
//     they assert the source-map-located message, and the wasm pipeline does
//     not produce a source map.
//   - Strictness is per-severity over what the wasm tier CAN see: every wasm
//     diagnostic must be matched by an @error/@error-at directive, and every
//     @error/@error-at must match a diagnostic.
//   - Message matching folds case and quote style (`x` vs 'x') — wording
//     parity is not pinned across the two compilers, only verdicts (the
//     REJECT-parity policy). A directive whose text still matches only the TS
//     compiler's message lands in EXPECTED_DIVERGENCES (caseDirectives.ts).
//
// The seed is built by `bash scripts/refresh-compiler.sh`. Absent (fresh
// clone, or the `ci` job, which has no seed) every test here self-ignores —
// the `ci-native` job runs the shards explicitly after refreshing the seed.
//
// SHARDED. `registerCorpusOracle(k, n)` registers every n-th case, and the
// `tests/cases_wasm_<k>_test.ts` files are the n callers — one FILE per shard
// because `deno test --parallel` gives one worker per file, and this corpus
// was 44 s of the ci-native job on one core. The adjudication below is
// untouched by the split: a case is graded by the same code in the same order
// against its own fresh `modReset`/`srcReset`, and the shards partition the
// case list so every case is graded exactly once.
//
// Run with:  deno test -A --parallel tests/cases_wasm_*_test.ts

import {
  type Directives,
  EXPECTED_DIVERGENCES,
  parseDirectives,
} from "./caseDirectives.ts";
import { checkBatch, type CheckRecord, type Diag, lspStart } from "./checkBatch.ts";
import { filePath } from "./filePath.ts";
import { nativeRun } from "./nativeRun.ts";
// The module-arming gate — the SHARED TS copy. `compiler/moduleGate.ts` is a LEAF
// (it imports nothing and carries no runtime), so this oracle keeps its "no
// dependency on the TS front end" property while stopping being a second hand-
// maintained spelling of the predicate. Four implementations exist across three
// languages; that file's header names them and `tests/module_gate_agreement_test.ts`
// is the guard that keeps them agreeing.
import { needsModules } from "../../compiler/moduleGate.ts";
import { isStdKey } from "../../lsp/src/editorText.ts";
import { HOLDOUTS, holdoutVerdict } from "./holdouts.ts";
import { isDisplayableType } from "../../lsp/src/typeFeatures.ts";
import { engineRefusal, invalidClaimedModule, invalidHeadline, softRefusals } from "../../lsp/src/claimFallback.ts";

const CASES_DIR = new URL("../cases/", import.meta.url);
const STD_DIR = new URL("../../std/", import.meta.url);
const SEED = filePath(new URL("../../build/vl-compiler.wasm", import.meta.url));

const seedExists = (() => {
  try {
    Deno.statSync(SEED);
    return true;
  } catch {
    return false;
  }
})();

type Exports = Record<string, (...args: number[]) => number>;

/** One wasm call per code point — fine at corpus scale. */
const pushString = (push: (cp: number) => number, text: string) => {
  for (const ch of text) push(ch.codePointAt(0)!);
};

/**
 * STAGE 2c: the element is a UTF-8 BYTE, not a code point. `String.fromCodePoint` over
 * bytes renders every multi-byte character as its bytes read as Latin-1 (`—` becomes
 * `â\u0080\u0094`), which is the same double-decode the Rust host had to stop doing —
 * this is the sixth copy of that loop and the last one. Lossy by design (§Validity).
 */
const readString = (len: number, at: (j: number) => number): string => {
  const bytes = new Uint8Array(len);
  for (let j = 0; j < len; j++) bytes[j] = at(j);
  return new TextDecoder().decode(bytes);
};

const exports: Exports | undefined = seedExists
  ? (() => {
    const bytes = Deno.readFileSync(SEED);
    const module = new WebAssembly.Module(bytes);
    return new WebAssembly.Instance(module, {})
      .exports as unknown as Exports;
  })()
  : undefined;

type Case =
  | { kind: "single"; url: URL }
  | { kind: "module"; dir: URL; entry: URL };

const hasEntry = (dir: URL): boolean => {
  try {
    return Deno.statSync(new URL("entry.vl", dir)).isFile;
  } catch {
    return false;
  }
};

// A directory holding an `entry.vl` is ONE multi-file case (never descended
// into); other directories are walked file-per-test.
const walk = function* (dir: URL): Generator<Case> {
  if (hasEntry(dir)) {
    yield { kind: "module", dir, entry: new URL("entry.vl", dir) };
    return;
  }
  for (const entry of Deno.readDirSync(dir)) {
    const child = new URL(entry.name + (entry.isDirectory ? "/" : ""), dir);
    if (entry.isDirectory) yield* walk(child);
    else if (entry.name.endsWith(".vl")) yield { kind: "single", url: child };
  }
};

/**
 * Read a module source for the fetch loop. Keys are absolute filesystem paths,
 * except `std:NAME` which maps to `<repo>/std/NAME.vl` (slash segments are
 * subdirectories) — the same mapping the Rust host and the LSP reader apply.
 * `undefined` = unreadable (the COMPILER emits the cannot-resolve diagnostic).
 */
const readModuleSrc = (key: string): string | undefined => {
  try {
    return Deno.readTextFileSync(
      isStdKey(key) ? new URL(`${key.slice("std:".length)}.vl`, STD_DIR) : key,
    );
  } catch {
    return undefined;
  }
};

/** An error-tier diagnostic. LINE and COL are 0-based, the directives' convention. */
type WasmDiag = {
  message: string;
  line: number;
  col: number;
  /** `parse`, `import`, `type` or `emit`, as `vl check --json` names the stage. */
  stage: string;
};

/** The seed's own diagnostics, read only off a run-mode compile that the native check
 * accepted and the emit then refused; `diagLine` is 1-based, `diagCol` 0-based. */
const readDiags = (exp: Exports): WasmDiag[] => {
  const out: WasmDiag[] = [];
  const count = exp.diagCount();
  for (let i = 0; i < count; i++) {
    out.push({
      message: readString(exp.diagMsgLen(i), (j) => exp.diagMsgAt(i, j)),
      line: exp.diagLine(i) - 1,
      col: exp.diagCol(i),
      stage: "emit",
    });
  }
  return out;
};

/** The error tier of a native record. */
const nativeErrors = (rec: CheckRecord): WasmDiag[] =>
  rec.diagnostics.filter((d) => d.severity === "error").map((d) => ({
    message: d.message,
    ...lspStart(d),
    stage: d.stage ?? "",
  }));

/** The compile's rc as `compileSrc` numbers it (0 ok, 1 parse, 2 type, 3 emit) for a set of
 * native errors. */
const rcOf = (errs: WasmDiag[]): number =>
  errs.length === 0
    ? 0
    : errs.some((e) => e.stage === "parse")
    ? 1
    : errs.every((e) => e.stage === "emit")
    ? 3
    : 2;

/** The lint tier of a native record: every finding below error, the parse-only lint and the
 * checker's type-informed findings alike, as `vl check` reports them. */
const nativeLints = (rec: CheckRecord): LintDiag[] =>
  rec.diagnostics.filter((d: Diag) => d.severity !== "error").map((d) => ({
    sev: d.severity,
    ...lspStart(d),
    msg: d.message,
    code: d.code,
  }));

/** Stage a case on the shared instance: a fresh module table (with the pending-import fetch
 * loop when imports are in play) and the entry source. */
const stageCase = (
  exp: Exports,
  entryKey: string,
  src: string,
  isModule: boolean,
): void => {
  exp.modReset();
  if (isModule || needsModules(src)) {
    const commit = (key: string, source: string | undefined) => {
      pushString(exp.modKeyPush, key);
      if (source !== undefined) pushString(exp.modSrcPush, source);
      exp.modCommit(source !== undefined ? 1 : 0);
    };
    commit(entryKey, src);
    for (;;) {
      const n = exp.modPendingCount();
      if (n === 0) break;
      // Snapshot the pending keys FIRST — committing mutates the set.
      const keys: string[] = [];
      for (let i = 0; i < n; i++) {
        keys.push(
          readString(exp.modPendingLen(i), (j) => exp.modPendingAt(i, j)),
        );
      }
      for (const key of keys) commit(key, readModuleSrc(key));
    }
  }
  exp.srcReset();
  pushString(exp.srcPush, src);
};

/**
 * THE EDITOR'S HINTS ON CORRECT CODE, for a case the checker accepted: how many inlay hints
 * the entry module offers, and the types among them the editor would drop as undisplayable
 * (`isDisplayableType`). A drop means a type producer rendered an absence token (`<error>`,
 * `<?>`) for a type the program determines. Read off a symbol check of a fresh staging, as the
 * editor reads it; run after the case's own tiers, because a symbol check changes what the
 * lint pass reports on the same staging.
 */
const hintsOfCase = (
  exp: Exports,
  entryKey: string,
  src: string,
  isModule: boolean,
): { hints: number; undisplayable: string[] } => {
  const undisplayable: string[] = [];
  if (typeof exp.inlayScan !== "function") return { hints: 0, undisplayable };
  stageCase(exp, entryKey, src, isModule);
  const rc = exp.checkSrcSym();
  // A clean check never asks `assignable` about a negative type (no record, a pending result):
  // each such question was answered `false` on a guess the checker should not have made.
  const neg = rc === 0 && exp.asgNegCount ? exp.asgNegCount() : 0;
  if (neg > 0) {
    throw new Error(`${entryKey}: want 0 negative-type assignable questions on a clean check, got ${neg}`);
  }
  let hints = 0;
  const count = exp.inlayScan();
  for (let i = 0; i < count; i++) {
    if (exp.inlayModuleAt(i) !== 0) continue;
    const len = exp.inlayTypeLen(i);
    if (len <= 0) continue;
    hints++;
    const type = readString(len, (j) => exp.inlayTypeCharAt(i, j));
    if (!isDisplayableType(type)) undisplayable.push(type);
  }
  return { hints, undisplayable };
};

/**
 * Drive one case through the seed: reset the module table, feed the module
 * fetch loop when imports are in play, push the entry source, and run
 * `checkSrc`, or `compileSrc` for a run-mode case (emit included).
 * Returns the rc, the structured diagnostics, and (rc 0 under compile) the
 * emitted bytes.
 */
/** The module the last clean compile wrote. */
const moduleBytes = (exp: Exports): Uint8Array => {
  const n = exp.rbyteLen();
  const bytes = new Uint8Array(n);
  for (let i = 0; i < n; i++) bytes[i] = exp.rbyteAt(i);
  return bytes;
};

const driveCase = (
  exp: Exports,
  entryKey: string,
  src: string,
  emit: boolean,
  isModule: boolean,
): { rc: number; diags: WasmDiag[]; bytes?: Uint8Array } => {
  stageCase(exp, entryKey, src, isModule);
  const rc = emit ? exp.compileSrc() : exp.checkSrc();
  // A claim that recorded a refusal beside a module the compile wrote is the compiler's bug.
  const soft = emit && rc === 0 ? softRefusals(exp) : [];
  if (soft.length > 0) {
    const [name, msg] = soft[0];
    throw new Error(
      `${entryKey}: inside \`${name}\`: ${msg}\nan IR claim refused, yet the compile wrote a module`,
    );
  }
  // A claimed module the engine refuses is the compiler's bug.
  const claimed = emit && rc === 0 ? moduleBytes(exp) : undefined;
  if (claimed !== undefined && invalidClaimedModule(exp, claimed)) {
    throw new Error(`${invalidHeadline(exp, engineRefusal(claimed), entryKey).headline}\ninvalid module`);
  }
  // rc 0 means no diagnostics (the Rust host reads them only on failure) —
  // and the instance is shared across cases, so don't trust `diagCount` on a
  // success: a stale emit failure could still be sitting in its store.
  const diags = rc === 0 ? [] : readDiags(exp);
  // A clean compile never asks `assignable` about a negative type (no record, a pending result):
  // each such question was answered `false` on a guess the checker should not have made.
  const neg = rc === 0 && exp.asgNegCount ? exp.asgNegCount() : 0;
  if (neg > 0) {
    throw new Error(
      `${entryKey}: want 0 negative-type assignable questions on a clean compile, got ${neg}`,
    );
  }
  const bytes = emit && rc === 0 ? moduleBytes(exp) : undefined;
  if (emit && rc === 3) {
    // The emit-failure store resets only at `emitProgram`'s start, so a failed
    // emit would leak its message into every later case's diagnostics on this
    // shared instance; a minimal clean compile flushes it.
    exp.modReset();
    exp.srcReset();
    pushString(exp.srcPush, "print(1)\n");
    exp.compileSrc();
  }
  return { rc, diags, bytes };
};

const fmtDiags = (diags: WasmDiag[]): string =>
  JSON.stringify(diags.map((d) => `${d.line}:${d.col} ${d.message}`));

/** Substring matching with case and quote style (backtick vs apostrophe)
 * folded — wording parity is not pinned across the two compilers. A refusal's
 * `note: the IR declined …` line is context, not the refusal: no expectation
 * matches it. */
const fold = (s: string): string =>
  s.split("\n")
    .filter((l) => !l.trimStart().startsWith("note: the IR declined"))
    .join("\n").toLowerCase().replace(/`/g, "'");
const matches = (message: string, want: string): boolean =>
  fold(message).includes(fold(want));

/** A `line:col` trap substring asserts the source-map-located message; the
 * wasm pipeline has no source map, so only message-text substrings apply. */
const isTrapPosition = (want: string): boolean => /^:?\d+:\d+/.test(want);

const assertCase = async (
  d: Directives,
  r: { rc: number; diags: WasmDiag[]; bytes?: Uint8Array },
): Promise<void> => {
  if (d.unknown.length) {
    throw new Error(
      `unrecognized directive(s): ${d.unknown.map((k) => `@${k}`).join(", ")}`,
    );
  }

  // @emit-error: the compile must fail at the EMIT stage (rc 3) with each
  // declared message. Exclusive with the run tier (an emit failure has no
  // bytes to run) and with checker-tier @error (the compile never reaches
  // emit when the checker rejects — pin one stage per case).
  if (d.emitErrors.length) {
    if (d.mode === "run") {
      throw new Error("@emit-error cannot be combined with @run/@trap");
    }
    if (d.errors.length || d.errorsAt.length) {
      throw new Error(
        "@emit-error cannot be combined with @error/@error-at — a checker " +
          "reject never reaches the emit stage",
      );
    }
    if (r.rc === 0) {
      throw new Error(
        "@emit-error expected an emit-stage failure, but the compile succeeded",
      );
    }
    if (r.rc !== 3) {
      throw new Error(
        `@emit-error expected an EMIT-stage failure (rc 3), but the compile ` +
          `failed earlier (rc ${r.rc} = ${r.rc === 1 ? "parse" : "type"}): ${
            fmtDiags(r.diags)
          }`,
      );
    }
    for (const want of d.emitErrors) {
      if (!r.diags.some((di) => matches(di.message, want))) {
        throw new Error(
          `expected an emit error containing "${want}", got: ${
            fmtDiags(r.diags)
          }`,
        );
      }
    }
    const extraEmit = r.diags.filter((di) =>
      !d.emitErrors.some((w) => matches(di.message, w))
    );
    if (extraEmit.length) {
      throw new Error(
        `unexpected emit error(s) (declare with @emit-error if intended): ${
          fmtDiags(extraEmit)
        }`,
      );
    }
    return;
  }

  for (const want of d.errors) {
    if (!r.diags.some((di) => matches(di.message, want))) {
      throw new Error(
        `expected an error containing "${want}", got: ${fmtDiags(r.diags)}`,
      );
    }
  }
  for (const want of d.errorsAt) {
    // Both directive numbers are 0-based, as every diagnostic here is (`lspStart`). The
    // COLUMN is asserted — see the header.
    const onLine = r.diags.filter((di) =>
      di.line === want.line && matches(di.message, want.text)
    );
    if (onLine.length === 0) {
      throw new Error(
        `expected an error on line ${want.line} containing "${want.text}", ` +
          `got: ${fmtDiags(r.diags)}`,
      );
    }
    if (!onLine.some((di) => di.col === want.col)) {
      throw new Error(
        `@error-at ${want.line}:${want.col} — the message is on that line but at ` +
          `column ${
            onLine.map((di) => di.col).join("/")
          }. Both numbers are 0-based; ` +
          `fix the directive or the span, not the base: ${fmtDiags(onLine)}`,
      );
    }
  }

  // Strict by default: every wasm diagnostic must be declared by an
  // error-tier directive (the wasm compiler emits only errors).
  const extra = r.diags.filter((di) =>
    !d.errors.some((w) => matches(di.message, w)) &&
    !d.errorsAt.some((w) => matches(di.message, w.text))
  );
  if (extra.length) {
    throw new Error(
      `unexpected error(s) (declare with @error if intended): ${
        fmtDiags(extra)
      }`,
    );
  }

  if (d.mode === "run") {
    if (r.bytes === undefined) {
      throw new Error(
        `@run but compileSrc rc=${r.rc}; diagnostics: ${fmtDiags(r.diags)}`,
      );
    }
    if (d.noInstantiate.length) {
      // The MISCOMPILE tier. A well-typed program the checker is right to accept, whose
      // emitted module the engine refuses to instantiate. `@trap` cannot pin this: it asserts a
      // trap from a module that DID load, and rejects the load failure this
      // produces. See tests/cases/soundness/README.vl, `xfail-miscompile-*`.
      const ni = await nativeRun(r.bytes);
      if (ni.kind === "ran") {
        throw new Error(
          "@no-instantiate expected the module to fail instantiation, but it ran",
        );
      }
      if (ni.kind === "trap") {
        throw new Error(
          "@no-instantiate expected an instantiation failure, but the module " +
            `loaded and trapped at runtime: ${ni.message} ` +
            "(use @trap for a runtime trap)",
        );
      }
      for (const want of d.noInstantiate) {
        if (!want) continue;
        if (!matches(ni.message, want)) {
          throw new Error(
            `@no-instantiate message mismatch\n  expected to contain: ${
              JSON.stringify(want)
            }\n  actual:              ${JSON.stringify(ni.message)}`,
          );
        }
      }
      return;
    }
    if (d.trap.length) {
      const thrown = await nativeRun(r.bytes);
      if (thrown.kind !== "trap") {
        throw new Error(
          `@trap expected a runtime trap, but the program ` +
            (thrown.kind === "refused"
              ? `failed without trapping: ${thrown.message}`
              : `ran without trapping`),
        );
      }
      for (const want of d.trap) {
        if (isTrapPosition(want)) continue;
        if (!matches(thrown.message, want)) {
          throw new Error(
            `@trap message mismatch\n  expected to contain: ${
              JSON.stringify(want)
            }\n  actual:              ${JSON.stringify(thrown.message)}`,
          );
        }
      }
    } else {
      const ran = await nativeRun(r.bytes);
      if (ran.kind !== "ran") {
        throw new Error(
          `@run expected the program to run, but it ${
            ran.kind === "trap" ? "trapped" : "failed"
          }: ${ran.message}`,
        );
      }
      const { logs } = ran;
      if (JSON.stringify(logs) !== JSON.stringify(d.logs)) {
        throw new Error(
          `log mismatch\n  expected: ${JSON.stringify(d.logs)}\n` +
            `  actual:   ${JSON.stringify(logs)}`,
        );
      }
    }
  }
};

// ── Lint tier (every finding below error in the native record) ─────────────────
type LintDiag = {
  sev: string;
  line: number;
  col: number;
  msg: string;
  code?: string;
};

// Two codes are graded one way only: `unused-container` and `unused-field` are asserted
// where a case declares them, and otherwise ignored. The corpus builds records and lists
// it never reads on purpose (a field is a witness's shape, a list its rep), so holding
// every case to them would declare one in most files and test nothing. Every other code
// is held both ways. The repo-policy rules (the comment rubric, the kind-ladder
// and sentinel-index rules, …) grade only the VL tree's own `compiler/`/`std/`, and a
// case is linted with no path staged, so they decline by themselves
// (docs/internals/lint-rule-scope.md); a case that saw one would be that scoping broken.

/**
 * Adjudicate the lint directives (@warning/@info/@hint) against the lint diags,
 * per severity, strict-by-default (every declared directive matches a diag, and
 * every diag is declared). Message matching folds case/quote style like the
 * error tier.
 */
const DECLARED_ONLY = new Set(["unused-container", "unused-field"]);

const assertLint = (d: Directives, lints: LintDiag[]): void => {
  const declared = [...d.warnings, ...d.infos, ...d.hints];
  const graded = lints.filter((l) =>
    !DECLARED_ONLY.has(l.code ?? "") ||
    declared.some((w) => matches(l.msg, w))
  );
  const bySev = (s: string): string[] =>
    graded.filter((l) => l.sev === s).map((l) => l.msg);
  const wants: [string[], string, string][] = [
    [d.warnings, "warning", "@warning"],
    [d.infos, "info", "@info"],
    [d.hints, "hint", "@hint"],
    [[], "error", "@error"],
  ];
  for (const [decls, sev, directive] of wants) {
    const actual = bySev(sev);
    for (const want of decls) {
      if (!actual.some((m) => matches(m, want))) {
        throw new Error(
          `expected a ${sev} (${directive}) containing "${want}", got: ${
            JSON.stringify(actual)
          }`,
        );
      }
    }
    const extra = actual.filter((m) => !decls.some((w) => matches(m, w)));
    if (extra.length) {
      throw new Error(
        `unexpected ${sev}(s) (declare with ${directive} if intended): ${
          JSON.stringify(extra)
        }`,
      );
    }
  }
};

const cases: Case[] = [...walk(CASES_DIR)];
const caseName = (c: Case): string =>
  (c.kind === "single" ? c.url.href : c.dir.href).slice(CASES_DIR.href.length);
cases.sort((a, b) => caseName(a).localeCompare(caseName(b)));

/**
 * Register shard `shard` of `shards` (0-based) — a CONTIGUOUS equal-count block
 * of the sorted case list, which keeps every case's PREDECESSOR on the shared
 * instance, all but the `shards - 1` block-first ones.
 *
 * That is load-bearing, not tidiness. Cases run on one instance by design (it is
 * what makes this oracle able to see a state leak at all — D986, D1003), and a
 * `index % shards` round-robin, which balances better, reordered
 * `unions/paren-narrowed-receiver-read.vl` behind
 * `unions/nullable-variant-positions.vl` and turned it red with
 * `emitProgram: object literal is missing a union-variant field`. Both pass alone
 * and in the corpus order; the leak is real and predates the split.
 *
 * Only the owned cases are READ: the walk is a directory listing, so a shard pays
 * 1/n of the corpus read rather than all of it. The stale-entry tripwire needs the
 * WHOLE case list, so shard 0 alone registers it — that keeps the total test COUNT
 * independent of `shards`.
 */
export const registerCorpusOracle = (shard: number, shards: number): void => {
  if (!Number.isInteger(shards) || shards < 1) {
    throw new Error(`registerCorpusOracle: shards must be >= 1, got ${shards}`);
  }
  if (!Number.isInteger(shard) || shard < 0 || shard >= shards) {
    throw new Error(
      `registerCorpusOracle: shard must be in [0, ${shards}), got ${shard}`,
    );
  }
  let hintsSeen = 0, casesRun = 0;
  const lo = Math.floor((shard * cases.length) / shards);
  const hi = Math.floor(((shard + 1) * cases.length) / shards);
  // The shard's check verdicts, one native batch for the whole shard, run by its first test:
  // `@emit-error` cases under `--codegen` (they pin the emit stage), the rest without.
  const checkPaths: string[] = [], codegenPaths: string[] = [];
  let verdicts: Promise<Map<string, CheckRecord>> | undefined;
  const nativeRecord = async (path: string): Promise<CheckRecord> => {
    verdicts ??= (async () => {
      const m = new Map<string, CheckRecord>();
      const plain = await checkBatch(checkPaths, { args: ["--severity", "hint", "--skip-imports"] });
      plain.forEach((r, k) => m.set(checkPaths[k], r));
      const codegen = await checkBatch(codegenPaths, { args: ["--codegen", "--severity", "hint"] });
      codegen.forEach((r, k) => m.set(codegenPaths[k], r));
      return m;
    })();
    const rec = (await verdicts).get(path);
    if (rec === undefined) throw new Error(`no native check record for ${path}`);
    return rec;
  };
  for (let i = lo; i < hi; i++) {
    const c = cases[i];
    const name = caseName(c);
    const srcUrl = c.kind === "single" ? c.url : c.entry;
    const src = Deno.readTextFileSync(srcUrl);
    const d = parseDirectives(src);

    const skip = !seedExists
      ? "no seed — bash scripts/refresh-compiler.sh"
      : d.skip !== null
      ? d.skip
      : EXPECTED_DIVERGENCES[name];
    const entryKey = filePath(c.kind === "single" ? c.url : c.entry).replaceAll("\\", "/");
    const graded = (skip === undefined || skip === null) && !HOLDOUTS.has(`tests/cases/${name}`);
    if (graded) (d.emitErrors.length > 0 ? codegenPaths : checkPaths).push(entryKey);

    Deno.test({
      name,
      ignore: skip !== undefined && skip !== null,
      fn: async () => {
        const holdout = `tests/cases/${name}`;
        if (HOLDOUTS.has(holdout)) {
          // A holdout is graded by its refusal alone: no directive, lint or hint tier.
          const h = driveCase(exports!, entryKey, src, true, c.kind === "module");
          const why = holdoutVerdict(holdout, h.rc === 3, h.diags.map((x) => x.message).join("\n"));
          if (why !== "") throw new Error(why);
          casesRun++;
          return;
        }
        // The verdict and every diagnostic come from the native `vl check`. A run-mode case the
        // check accepts is compiled on the seed for the module `nativeRun` executes.
        const rec = await nativeRecord(entryKey);
        const errs = nativeErrors(rec);
        let r: { rc: number; diags: WasmDiag[]; bytes?: Uint8Array } = { rc: rcOf(errs), diags: errs };
        if (d.mode === "run" && errs.length === 0) {
          r = driveCase(exports!, entryKey, src, true, c.kind === "module");
        }
        await assertCase(d, r);
        // The lint tier (.vl lint pass) — adjudicated on SINGLE-FILE cases that
        // type-check cleanly (no `@error`/`@error-at`). Lint is a quality pass over
        // WELL-FORMED code; on an erroring program the native lint over-reports
        // (e.g. "unused variable" on a redeclared/ill-typed binding) relative to the
        // TS host, which doesn't lint a failed compile — so error cases skip the
        // lint tier here (module-graph lint is a later slice too).
        if (
          c.kind === "single" && d.errors.length === 0 &&
          d.errorsAt.length === 0 && d.emitErrors.length === 0
        ) {
          assertLint(d, nativeLints(rec));
        }
        casesRun++;
        // A program the checker accepted: rc 0, or an emit refusal past a clean check.
        if (r.rc === 0 || r.rc === 3) {
          const h = hintsOfCase(exports!, entryKey, src, c.kind === "module");
          hintsSeen += h.hints;
          if (h.undisplayable.length) {
            throw new Error(
              `the editor would drop ${h.undisplayable.length} inlay hint(s) from a program the ` +
                `checker accepts: ${
                  JSON.stringify(h.undisplayable)
                }. A type producer rendered an ` +
                "absence token for a type this program determines (lsp/src/typeFeatures.ts, isDisplayableType).",
            );
          }
        }
      },
    });
  }

  // The hint check above passes vacuously if the seed stops producing candidates; this shard's
  // accepted cases offer hundreds of them.
  Deno.test({
    name: `corpus oracle shard ${shard}: the inlay-hint check saw hints`,
    ignore: !seedExists,
    fn: () => {
      if (casesRun > 0 && hintsSeen === 0) {
        throw new Error(
          `${casesRun} cases ran and offered no inlay hint — the hint check is vacuous`,
        );
      }
    },
  });

  if (shard !== 0) return;
  // Stale-entry tripwire: every expected-divergence key must still name a
  // discovered case, so a renamed/deleted corpus file surfaces here instead of
  // silently skipping nothing.
  const seen = new Set(cases.map(caseName));
  Deno.test("EXPECTED_DIVERGENCES entries name existing cases", () => {
    const stale = Object.keys(EXPECTED_DIVERGENCES).filter((k) => !seen.has(k));
    if (stale.length) {
      throw new Error(
        `stale EXPECTED_DIVERGENCES entries: ${stale.join(", ")}`,
      );
    }
  });
};
