// The messages between the content script (paints, finds positions) and the background (owns the
// compiler seed). Positions are 0-based lines and UTF-16 characters, as in LSP.

import type { VLDiagnostic } from "../../../compiler/diagnostics.ts";
import type { TypeInlayHint } from "../../../lsp/src/typeFeatures.ts";

/**
 * A file at a commit, or a fence (no commit; checked as today's VL against the seed's std).
 * `openPr` marks an open PR's head, which is checked as today's VL: it merges into current master.
 */
export type Ctx =
  | { kind: "file"; owner: string; repo: string; sha: string; path: string; openPr?: boolean }
  | { kind: "snippet"; id: string };

export type Request =
  | { op: "resolve"; owner: string; repo: string; refAndPath: string; hint?: Hint }
  | { op: "pull"; owner: string; repo: string; number: number }
  | { op: "source"; ctx: Ctx }
  | { op: "analyze"; ctx: Ctx; source: string }
  | { op: "hover"; ctx: Ctx; source: string; line: number; character: number }
  | { op: "definition"; ctx: Ctx; source: string; line: number; character: number };

/** The commit and path GitHub's own page data names, when it is for the viewed file. */
export type Hint = { oid: string; path: string };

export type Resolved = { sha: string; path: string } | null;

/** A pull request's head: the repository it lives in (a fork, perhaps) and its commit. */
export type PullHead = { owner: string; repo: string; sha: string; open: boolean } | null;

/** `note` says which compiler checked; `diagnostics` is empty when the commit predates it. */
export type Analysis = {
  diagnostics: VLDiagnostic[];
  inlays: TypeInlayHint[];
  note: string;
  diagnosticsShown: boolean;
};

/** A definition elsewhere (`url`) or in the same snippet (`line`). */
export type Definition = { url: string } | { line: number } | null;
