// The corpus's `// @directive` contract, as the independent oracle's generator
// (`scripts/oracle/cases.ts`) reads it: what each `tests/cases/**` file declares.
// The corpus oracle (`scripts/lib/corpus-oracle.vl`) parses the same lines in VL and
// documents what each directive asserts; this file only parses them.

export type Directives = {
  mode: "check" | "run";
  errors: string[];
  errorsAt: { line: number; col: number; text: string }[];
  /** `@emit-error TEXT`: the FULL compile must fail at the EMIT stage (rc 3)
   * with a diagnostic containing TEXT — pins the emitter's fail-loudly rejects
   * (a shape the checker accepts but the emitter has no rep for), which the
   * checker-tier `@error` cannot express. */
  emitErrors: string[];
  warnings: string[];
  infos: string[];
  hints: string[];
  logs: string[];
  trap: string[];
  noInstantiate: string[];
  unknown: string[];
  skip: string | null;
};

export const parseDirectives = (src: string): Directives => {
  const d: Directives = {
    mode: "check",
    errors: [],
    errorsAt: [],
    emitErrors: [],
    warnings: [],
    infos: [],
    hints: [],
    logs: [],
    trap: [],
    noInstantiate: [],
    unknown: [],
    skip: null,
  };
  for (const raw of src.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith("//")) continue;
    const m = line.slice(2).trim().match(/^@(\S+)\s*(.*)$/);
    if (!m) continue;
    const [, key, rest] = m;
    switch (key) {
      case "run":
        d.mode = "run";
        break;
      case "check":
        d.mode = "check";
        break;
      case "error":
        d.errors.push(rest);
        break;
      case "emit-error":
        d.emitErrors.push(rest);
        break;
      case "warning":
        d.warnings.push(rest);
        break;
      case "info":
        d.infos.push(rest);
        break;
      case "hint":
        d.hints.push(rest);
        break;
      case "error-at": {
        const at = rest.match(/^(\d+):(\d+)\s+(\S.*)$/);
        if (!at) {
          throw new Error(
            `malformed @error-at: expected \`<line>:<col> <text>\` (both 0-based), ` +
              `got \`@error-at ${rest}\``,
          );
        }
        d.errorsAt.push({
          line: Number(at[1]),
          col: Number(at[2]),
          text: at[3],
        });
        break;
      }
      case "log":
        d.logs.push(rest);
        break;
      case "trap":
        d.mode = "run";
        d.trap.push(rest);
        break;
      case "no-instantiate":
        d.mode = "run";
        d.noInstantiate.push(rest);
        break;
      case "skip":
        d.skip = rest || "no reason given";
        break;
      default:
        d.unknown.push(key);
        break;
    }
  }
  return d;
};
