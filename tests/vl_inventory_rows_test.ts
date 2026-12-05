// THE ROW DISCIPLINE, ENFORCED — every filed defect row carries a witness the checker can RUN.
//
// `scripts/check-filed-witnesses.vl` exists because a defect inventory goes stale in ONE
// direction: a fixed defect keeps reading as live. It re-runs each row's own program and
// reports which no longer behave as filed. But it had a hole, and the hole was the shape of
// the defects it was written to catch — A REAL CONDITION THAT NO INSTRUMENT REPORTED:
//
//   * a row with no `Repro:` block, or a status line naming no outcome the grader knows,
//     is reported in a FOURTH column as `not graded` — and the script exits 0 anyway.
//   * so `92 graded · 92 as filed · 0 MOVED · 2 not graded` and `... · 0 not graded` are
//     the same exit code, and a summary quoting the first three numbers reads identically.
//   * nothing else in the gate ladder looks at inventories at all, so a PR could add rows
//     with no runnable witness and every gate stayed green. The discipline was enforced by
//     nothing.
//
// This is the enforcement, and it is deliberately the CHEAP half: it asserts the STRUCTURE
// a gradeable row must have and never runs a program, so it costs milliseconds, needs no
// compiler and no grader run, and can therefore sit in `deno task test` where it is seen on
// every PR. The BEHAVIOURAL half — does the witness still do what the row says — stays in
// `check-filed-witnesses.vl --strict`, which is slower (it compiles and runs ~100 programs)
// and is the manual gate CLAUDE.md names.
//
// THE VOCABULARY IS READ OUT OF THE GRADER, NOT RE-SPELLED HERE. Two copies of a list like
// this drift, and the drift is silent in exactly the direction that matters: a status word
// the script accepts and this test does not would red the tree for a correct row, and one
// this accepts and the script does not would let an ungradeable row through — which is the
// hole being closed. One source of truth, parsed.
//
// No assertion library, per CLAUDE.md: every failure below is a `throw new Error` naming
// want and got.

// BOTH INVENTORIES. Inventory #2 was held out until 2026-08-27: until #1966 its rows could
// not be parsed at all — it wrote every program with no `Repro:` lead-in, which is why the
// fallback existed and is now why all 16 of its unlabelled rows carry one — so none of its
// 14 was ever graded, and the first grading reported 9 MOVED + 2 ungradeable, fixed long ago
// and still filed as live. A gate that reds for pre-existing debt in a file the author is
// not editing gets bypassed rather than obeyed, so the debt was closed FIRST — ten rows
// re-graded to CLOSED against their measured behaviour, D3 given the `// PRINTS` line the
// grader needs, D14 given the witness it had never had.
//
// Adding an inventory here is cheap and it is the point: this test is what stops a NEW row
// landing without a runnable witness. An inventory of this shape that is not in this list is
// enforced by nothing.

// ONE FILE PER ROW. The inventories are `docs/internals/inventory/D1042.md` and friends:
// every defect PR appended to one file's tail, so two concurrent PRs conflicted there
// nearly every hour, once splicing two rows into the middle of a third. This reads a
// DIRECTORY of one-row files, and a directory holding none yet falls back to the monolith
// named in its own README — the same rule `scripts/lib/inventory.vl`'s `resolve` applies,
// and read from the same marker line, so the two cannot answer differently while the split
// is in flight. Two directories, not one: the inventories number independently and D1..D14
// exist in both, which is also why the duplicate-id check below is per document.
const DIRS = [
  "docs/internals/inventory",
  "docs/internals/inventory-2",
];
const CHECKER = "scripts/lib/inventory.vl";
const SOURCE_MARK = /^<!--\s*inventory-split:\s*source\s+(\S+)\s*-->\s*$/m;

/** The docs a directory stands for: its `D*.md` rows, or the monolith it came from. */
async function docsOf(dir: string): Promise<string[]> {
  const rows: string[] = [];
  try {
    for await (const e of Deno.readDir(dir)) {
      if (e.isFile && /^D\d.*\.md$/.test(e.name)) rows.push(`${dir}/${e.name}`);
    }
  } catch {
    throw new Error(
      `${dir}: not readable — the inventory directory must exist`,
    );
  }
  if (rows.length > 0) {
    return rows.sort((a, b) =>
      Number(a.match(/D(\d+)/)![1]) - Number(b.match(/D(\d+)/)![1]) ||
      a.localeCompare(b)
    );
  }
  const readme = await Deno.readTextFile(`${dir}/README.md`);
  const m = SOURCE_MARK.exec(readme);
  if (m === null) {
    throw new Error(
      `${dir}: holds no D*.md rows and ${dir}/README.md carries no ` +
        `\`<!-- inventory-split: source ... -->\` line to fall back to`,
    );
  }
  return [m[1]];
}

// `### D12 — title` / `## A1 - title`, the same shape `scripts/lib/inventory.vl`'s `matchSec`
// matches. Analysis sections (`### Root A — …`) are deliberately NOT rows and are not
// matched by either, so this cannot red on a heading that was never a defect.
//
// THE SUFFIX GRAMMAR IS WHATEVER AUTHORS REACHED FOR — `D661A`, `D804b`, `D1009-N` — and
// the grader was widened for the hyphen while this copy was not, so `D1009-N` was a row
// this test could not see: it would have accepted that row with no `Repro:` label at all.
// `ROWHEAD` is the audit the widening cannot replace — count the POPULATION of row-shaped
// headings and fail on any `SEC` misses, so the next id shape nobody anticipated reds
// instead of vanishing. A parser that silently drops what it does not recognise cannot be
// checked by reading its output.
const SEC =
  /^#{2,4}\s+(D\d+(?:-?[A-Za-z][A-Za-z0-9]*)?|[A-Z]\d+)\s+[—-]\s+(.*)$/;
const ROWHEAD = /^#{2,4}\s+D\d/;
// ANY heading, row or not — a row's scope must END at one. `SEC` alone only closes a row at
// the NEXT ROW, so the last row of a doc absorbed everything after it, including the whole
// of `## 3. Shared-root analysis`. Found by sabotage: deleting a row's repro outright left
// it still reporting as gradeable, because an indented block far below stood in for it.
const ANYHEAD = /^#{1,6}\s/;

/**
 * What ENDS a wrapped status line's join: a blank line (a status line is one Markdown
 * paragraph) or the next heading (which closes the section). The grader's
 * `status_join_continues` is this function; the two must agree, or a row one accepts and the
 * other does not lands green here and red there.
 */
function statusJoinContinues(line: string): boolean {
  if (line.trim() === "") return false;
  return !(SEC.test(line) || ANYHEAD.test(line));
}

/** The families a `Family:` line may name, read from `ls.vl` so the two cannot drift. */
function familyList(src: string): string[] {
  const block = src.split("const FAMILIES = [")[1];
  if (block === undefined) {
    throw new Error(
      `${LS}: no \`const FAMILIES = [\` list found; this test reads the families from there`,
    );
  }
  return [...block.split("]")[0].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

/** The declared-status vocabulary, read from the grader so the two cannot drift. */
function vocabulary(src: string): string[] {
  const block = src.split("export const DECLARED_NEEDLE = [")[1];
  if (block === undefined) {
    throw new Error(
      `${CHECKER}: no \`export const DECLARED_NEEDLE = [\` list found — the status vocabulary ` +
        `moved, and this test reads it from there so the two cannot drift. Update the parse.`,
    );
  }
  const phrases = [...block.split("\n]")[0].matchAll(/"([^"]+)"/g)].map((m) =>
    m[1]
  );
  if (phrases.length === 0) {
    throw new Error(
      `${CHECKER}: parsed \`DECLARED_NEEDLE\` but found no phrases in it`,
    );
  }
  return phrases;
}

// THE `Repro:` LABEL IS THE ONLY WAY IN, and that is now a rule about SHAPE rather than a
// guess about content. A row's first indented block used to stand in for a missing label,
// and prose is indented too — a numbered list's continuation lines are five spaces in,
// which is correct Markdown — so "the first indented block after the status line" handed
// D957's grader an English witness, `vl check` called it a parse error, the row's declared
// `check reject` matched, and `--strict` passed on a program nobody wrote. This test once
// carried a "looks like VL" predicate to tell the two apart; labelling the 25 rows that
// relied on the fallback retired the rule that needed it, so the predicate is gone and a
// block with no label is simply not a repro. The grader stays the behavioural half: a
// LABELLED paragraph still parses to nothing, and only running it says so.
const REPRO = /^Repro\b/;
const SCAN = 6; // the grader's `block_at` window, in lines past the lead-in

/** `block_at` mirrored: does the `Repro` lead-in at `at` introduce a non-empty program?
 * A row this calls gradeable must be one the grader reports the same way, and the lead-in
 * may WRAP onto prose before its block (D16 does), so the scan is bounded, not immediate. */
function blockFollows(lines: string[], at: number): boolean {
  let j = at + 1;
  for (
    let n = 0;
    j < lines.length && n < SCAN && !lines[j].startsWith("    ") &&
    !/^#{2,4}\s/.test(lines[j]);
    n++
  ) j++;
  for (
    ;
    j < lines.length && (lines[j].startsWith("    ") || lines[j].trim() === "");
    j++
  ) {
    if (lines[j].trim() !== "") return true;
  }
  return false;
}

// THE ROW'S EXPECTED OUTPUT. A wrong-value row states the correct stdout in a `Want:` block
// beside its `Repro:`, and the grader compares what the program prints: a wrong value exits 0,
// so without it a fixed row and a regressed one both grade `runs`. The grader's `want_block`
// is this: the indented block must follow the label after blank lines ONLY, and a row carries
// at most one — a second answer the grader silently ignored would be a second source of truth.
const WANT = /^Want\b/;

/** `want_block` mirrored: does the `Want` lead-in at `at` have an indented block under it? */
function wantBlockFollows(lines: string[], at: number): boolean {
  let j = at + 1;
  while (j < lines.length && lines[j].trim() === "") j++;
  return j < lines.length && lines[j].startsWith("    ");
}

type Row = {
  id: string;
  title: string;
  line: number;
  status?: string;
  sawReproLabel: boolean;
  hasRepro: boolean;
  wantLabels: number;
  hasWant: boolean;
  wantBeforeRepro: boolean;
  families: string[];
  mechanisms: string[];
};

/** Rows and the two properties that make one gradeable — the grader's own rules. */
function parseRows(text: string): Row[] {
  const lines = text.split("\n");
  const rows: Row[] = [];
  let cur: Row | undefined;
  for (let i = 0; i < lines.length; i++) {
    const m = SEC.exec(lines[i]);
    if (m) {
      if (cur) rows.push(cur);
      cur = {
        id: m[1],
        title: m[2].trim(),
        line: i + 1,
        sawReproLabel: false,
        hasRepro: false,
        wantLabels: 0,
        hasWant: false,
        wantBeforeRepro: false,
        families: [],
        mechanisms: [],
      };
      continue;
    }
    if (ANYHEAD.test(lines[i])) {
      if (cur) rows.push(cur);
      cur = undefined;
      continue;
    }
    if (!cur) continue;
    const ln = lines[i];
    // A status line may WRAP and still be a status line — the grader joins it, so this must
    // too or the two disagree about which rows are gradeable. Bounded by the PARAGRAPH and
    // by the next heading, not by a line count: a six-line cap refused an 8-line status as
    // `status line names no known outcome` and named no cause.
    if (cur.status === undefined && ln.startsWith("**")) {
      if (ln.trimEnd().endsWith("**") && ln.trimEnd().length > 2) {
        cur.status = ln.replaceAll("*", "").trim();
      } else {
        const parts = [ln];
        for (let k = i + 1; k < lines.length; k++) {
          if (!statusJoinContinues(lines[k])) break;
          parts.push(lines[k]);
          if (lines[k].trimEnd().endsWith("**")) {
            cur.status = parts.join(" ").replaceAll("*", "").trim();
            break;
          }
        }
      }
    }
    // THE LABEL IS NOT THE WITNESS. The grader only accepts a `Repro:` lead-in when a
    // non-empty indented block actually follows it within its scan window, so requiring the
    // label alone here would pass a row the grader reports as `no Repro block` — the exact
    // drift this test exists to prevent. Found by sabotage: deleting a row's program while
    // leaving its `Repro (…):` line made this pass and the grader fail.
    if (ln.startsWith("Family:")) cur.families.push(ln.slice(7).trim());
    if (ln.startsWith("Mechanism:")) cur.mechanisms.push(ln.slice(10).trim());
    if (WANT.test(ln)) {
      cur.wantLabels++;
      if (cur.wantLabels === 1) {
        cur.hasWant = wantBlockFollows(lines, i);
        cur.wantBeforeRepro = !cur.hasRepro;
      }
      continue;
    }
    if (!cur.hasRepro && REPRO.test(ln)) {
      cur.sawReproLabel = true;
      cur.hasRepro = blockFollows(lines, i);
    }
  }
  if (cur) rows.push(cur);
  return rows;
}

// A ROW NAMES THE MECHANISM WHOSE INVARIANT IT BREAKS (docs/architecture/README.md §7,
// coordinator ruling 2026-12-04). The line is `Mechanism: <id> (gap: …)`, naming a level-1
// page or a proposal under docs/architecture/; `Mechanism: none → <proposal page>` for a row
// that proposes one; or `Mechanism: n/a (tooling)` for a row about scripts, gates, the LSP or
// the host. Rows filed from MECHANISM_CUTOFF on must carry one; a line on ANY row must name a
// page that exists.
const MECHANISM_CUTOFF = 18500;
const ARCH = "docs/architecture";

async function mechanismIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  for await (const e of Deno.readDir(ARCH)) {
    if (e.isFile && e.name.endsWith(".md") && e.name !== "README.md") ids.add(e.name.slice(0, -3));
    if (e.isDirectory && e.name !== "proposals") {
      try {
        if ((await Deno.stat(`${ARCH}/${e.name}/README.md`)).isFile) ids.add(e.name);
      } catch { /* a folder with no spec page names no mechanism */ }
    }
  }
  for await (const e of Deno.readDir(`${ARCH}/proposals`)) {
    if (e.isFile && e.name.endsWith(".md") && e.name !== "README.md") ids.add(e.name.slice(0, -3));
  }
  return ids;
}

function mechanismFault(r: { id: string; mechanisms: string[] }, ids: Set<string>): string | undefined {
  const num = Number(/^D(\d+)/.exec(r.id)?.[1] ?? "0");
  if (r.mechanisms.length === 0) {
    return num >= MECHANISM_CUTOFF
      ? "no `Mechanism:` line\n      want: `Mechanism: <id> (gap: …)`, `Mechanism: none → docs/architecture/proposals/<name>.md`, or `Mechanism: n/a (tooling)`\n      got:  none, on a row filed from the cutoff on"
      : undefined;
  }
  if (r.mechanisms.length > 1) return `${r.mechanisms.length} \`Mechanism:\` lines\n      want: one, naming the primary mechanism\n      got:  ${r.mechanisms.join(" | ")}`;
  const m = r.mechanisms[0];
  if (/^n\/a \(tooling\)$/.test(m)) return undefined;
  const none = /^none → (docs\/architecture\/proposals\/[A-Za-z0-9-]+\.md)(?:\s|$)/.exec(m);
  if (none) {
    try {
      Deno.statSync(none[1]);
      return undefined;
    } catch {
      return `\`Mechanism:\` proposes a page that does not exist\n      want: an existing ${ARCH}/proposals/<name>.md\n      got:  ${none[1]}`;
    }
  }
  const id = /^([a-z0-9-]+)(?:\s|$)/.exec(m)?.[1];
  if (id && ids.has(id)) return undefined;
  return `\`Mechanism:\` names no mechanism page\n      want: one of [${[...ids].sort().join(", ")}], \`none → <proposal>\` or \`n/a (tooling)\`\n      got:  ${m}`;
}

Deno.test("every filed inventory row carries a witness the checker can run", async () => {
  const phrases = vocabulary(await Deno.readTextFile(CHECKER));
  const families = familyList(await Deno.readTextFile(LS));
  const mechIds = await mechanismIds();
  const bad: string[] = [];
  let total = 0;

  const ids: Array<[string, string, string]> = [];
  for (const dir of DIRS) {
    for (const doc of await docsOf(dir)) {
      // ONE FILE PER ROW MEANS THE FILE NAME IS PART OF THE ROW. Everything that cites a
      // row by id resolves it as `<dir>/D<id>.md`, so a file whose heading disagrees with
      // its stem is a row nothing can find — and it is the failure a rename makes.
      const stem = doc.match(/\/(D\d[^/]*)\.md$/)?.[1];
      const text = await Deno.readTextFile(doc);
      // The POPULATION of row-shaped headings, against what `SEC` actually parsed. A row
      // this cannot see is in no check above — not its status, not its repro, not its id.
      text.split("\n").forEach((ln, n) => {
        if (ROWHEAD.test(ln) && !SEC.test(ln)) {
          bad.push(
            `${doc}:${
              n + 1
            }  — row heading this parser did NOT recognise, so the row is ` +
              `in no check above\n      want: \`SEC\` to match every \`### D…\` heading\n` +
              `      got:  ${
                JSON.stringify(ln.trim().slice(0, 90))
              }. Widen \`SEC\`'s id ` +
              `pattern to admit the suffix (and \`scripts/lib/inventory.vl\`'s), or ` +
              `rename the row.`,
          );
        }
      });
      for (const r of parseRows(text)) {
        total++;
        ids.push([dir, r.id, `${doc}:${r.line}`]);
        if (stem !== undefined && stem !== r.id) {
          bad.push(
            `${doc}:${r.line}  ${r.id} — file name and row id disagree\n` +
              `      want: the heading id to equal the file stem\n` +
              `      got:  heading ${r.id}, file ${stem}.md`,
          );
        }
        const status = (r.status ?? "").toLowerCase();
        if (!phrases.some((p) => status.includes(p))) {
          bad.push(
            `${doc}:${r.line}  ${r.id} — status line names no known outcome\n` +
              `      want: a status containing one of [${
                phrases.join(", ")
              }]\n` +
              `      got:  ${r.status ?? "(no **bold** status line at all)"}`,
          );
        }
        if (
          r.families.length > 1 || r.families.some((f) => !families.includes(f))
        ) {
          bad.push(
            `${doc}:${r.line}  ${r.id} — \`Family:\` names no one known family\n` +
              `      want: one \`Family:\` line naming one of [${
                families.join(", ")
              }]\n` +
              `      got:  ${
                r.families.map((f) => JSON.stringify(f)).join(", ")
              }`,
          );
        }
        const mech = mechanismFault(r, mechIds);
        if (mech) bad.push(`${doc}:${r.line}  ${r.id} — ${mech}`);
        if (r.wantLabels > 1) {
          bad.push(
            `${doc}:${r.line}  ${r.id} — ${r.wantLabels} \`Want:\` blocks\n` +
              `      want: at most one, the whole of the program's correct stdout\n` +
              `      got:  ${r.wantLabels}. The grader refuses to pick one.`,
          );
        }
        if (r.wantLabels > 0 && !r.hasWant) {
          bad.push(
            `${doc}:${r.line}  ${r.id} — a \`Want:\` label with no block under it\n` +
              `      want: the correct stdout, indented four spaces, after blank lines only\n` +
              `      got:  prose or nothing between the label and any indented block`,
          );
        }
        if (r.hasWant && r.wantBeforeRepro) {
          bad.push(
            `${doc}:${r.line}  ${r.id} — \`Want:\` precedes \`Repro:\`\n` +
              `      want: the \`Want:\` block beside and AFTER the program it grades\n` +
              `      got:  a \`Want:\` above the row's \`Repro:\``,
          );
        }
        if (!r.hasRepro) {
          bad.push(
            `${doc}:${r.line}  ${r.id} — no repro block\n` +
              `      want: a \`Repro:\` line with an indented program under it\n` +
              `      got:  ${
                r.sawReproLabel
                  ? "a `Repro:` label with no indented block under it. The label is not " +
                    "the witness — the grader reports the row as `no Repro block`."
                  : "no `Repro:` label. An indented block alone is NOT a witness: that " +
                    "fallback was retired, because prose is indented too and D957 graded " +
                    "on an English paragraph for weeks."
              }`,
          );
        }
      }
    }
  }

  // A DUPLICATE ROW ID IS INVISIBLE TO EVERY OTHER INSTRUMENT, and it reached master on
  // 2026-08-30. Two agents working concurrently each filed a `D626`; both landed, and
  // `check-filed-witnesses.vl --strict` reported `192 graded · 192 as filed · 0 MOVED ·
  // 0 not graded` — because a duplicate id is not an ungradeable row. Both rows graded
  // fine INDIVIDUALLY. What breaks is everything that refers to a row BY ITS NUMBER:
  // a brief, a CHANGELOG entry, a `named/` set, the next agent told to "read D626".
  //
  // PER INVENTORY, not across both: the two number independently and each has its own D1,
  // D2, D3. A global check reds 14 rows that are correct, which is how this check was first
  // written and what running it caught. On the split form the key is the DIRECTORY, not the
  // file — one file per row would otherwise make every id trivially unique and the check
  // vacuous exactly when it starts to matter, since two PRs can now each add a `D626.md`.
  //
  // Cheap and structural, so it belongs here rather than in the grader.
  const seen = new Map<string, string>();
  for (const [doc, id, where] of ids) {
    const prior = seen.get(`${doc}\u0000${id}`);
    if (prior !== undefined) {
      bad.push(
        `${where}  ${id} — DUPLICATE row id, already filed at ${prior}\n` +
          `      want: every \`### <ID>\` unique across both inventories\n` +
          `      got:  ${id} twice. Renumber the later one; do NOT renumber the earlier, ` +
          `other files cite it.`,
      );
    } else {
      seen.set(`${doc}\u0000${id}`, where);
    }
  }

  if (total === 0) {
    throw new Error(
      `parsed 0 rows from ${
        DIRS.join(", ")
      } — the heading shape moved and this test ` +
        `would now pass vacuously. want: > 0 rows, got: 0`,
    );
  }
  if (bad.length > 0) {
    throw new Error(
      `${bad.length} filed row(s) cannot be graded by ${CHECKER}, so they are prose ` +
        `rather than witnesses:\n  ${bad.join("\n  ")}\n\n` +
        `A defect reachable only under a change that was REFUSED is a refutation pin: ` +
        `file the program that must keep RUNNING, with the status ` +
        `\`runs today and must keep running\`.`,
    );
  }
});

// THE LABEL RULE, SEEN TO FIRE — on specimens whose answer is known by construction, the
// same discipline `check-filed-witnesses.vl --self-test` applies to the outcome vocabulary.
// A rule that has never rejected anything is not known to reject anything, and the test
// above cannot show it: every filed row passes, so a rule that accepted everything would
// look identical. The retired fallback is a specimen here, so it stays retired. In process,
// no files planted, no compiler.
const SHAPE_SPECIMENS: Array<[string, boolean, string]> = [
  ["a plain VL witness", true, "Repro:\n\n    print(6 * 7)\n"],
  [
    "prose alone",
    false,
    "  1. **Why.** `i32[]`,\n     `boolean[]` share one kind, and\n",
  ],
  [
    "prose ABOVE a real block",
    true,
    "  1. **Why.** `i32[]`,\n     `boolean[]` share it\n" +
    "\nRepro:\n\n    print(6 * 7)\n",
  ],
  [
    "a `// directive` first line",
    true,
    "Repro:\n\n    // @hint x\n    print(1)\n",
  ],
  // THE RETIRED FALLBACK, pinned: a perfectly good program with no label is not a witness.
  ["an unlabelled program block", false, "\n    print(6 * 7)\n"],
  // ... and the label alone is not one either, which is what makes the rule about the BLOCK.
  [
    "a `Repro:` label with no block",
    false,
    "Repro (prints 42):\n\nand then prose.\n",
  ],
  [
    "a parenthesised lead-in",
    true,
    "Repro (now runs, printing `42`):\n\n    print(6 * 7)\n",
  ],
];

// THE `Want:` RULE, SEEN TO FIRE. (specimen, hasWant predicted, wantLabels predicted).
const WANT_SPECIMENS: Array<[string, boolean, number, string]> = [
  ["one line", true, 1, "Want:\n\n    4\n"],
  ["several lines", true, 1, "Want:\n\n    4\n    x\n"],
  // A block pinned mechanically from a master run is labelled so, and reads as a `Want:`.
  [
    "a pinned-from-master label",
    true,
    1,
    "Want (pinned from master 379a43721359):\n\n    4\n",
  ],
  ["a label with no block", false, 1, "Want:\n\nprose\n"],
  // `Repro`'s lead-in may wrap onto prose; `Want`'s may not, so prose then a block is no block.
  ["prose between label and block", false, 1, "Want:\nprose\n\n    4\n"],
  ["two blocks", true, 2, "Want:\n\n    4\n\nWant:\n\n    5\n"],
  ["no label", false, 0, ""],
];

// A ROW TITLED CLOSED IS SETTLED BY ITS STATUS LINE. The status line is the one field every
// instrument reads (`ls.vl`, the grader, this test), so a `[CLOSED …]` title over a status whose
// first clause says only the outcome lists as open in `ls.vl --status open`: 25 rows did, until
// their status lines took a `closed <date> · ` prefix. The settled words are read out of
// `ls.vl`, so the two cannot drift.
const LS = "scripts/inventory/ls.vl";

/** `ls.vl`'s `SETTLED_WORDS`, parsed. */
function settledWords(src: string): string[] {
  const m = /const SETTLED_WORDS = \[([^\]]*)\]/.exec(src);
  if (m === null) {
    throw new Error(
      `${LS}: no \`const SETTLED_WORDS = [\` list found — update this parse`,
    );
  }
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}

/** Whether a status's first clause (up to ` · `) names a settled word, as `rowSettled` reads. */
function firstClauseSettled(status: string, words: string[]): boolean {
  const low = status.toLowerCase().split(" · ")[0];
  return words.some((w) =>
    new RegExp(`(^|[^a-z0-9_-])${w}($|[^a-z0-9_-])`).test(low)
  );
}

Deno.test("a row titled `[CLOSED …]` has a status line `ls.vl` counts as settled", async () => {
  const words = settledWords(await Deno.readTextFile(LS));
  const bad: string[] = [];
  for (const dir of DIRS) {
    for (const doc of await docsOf(dir)) {
      for (const r of parseRows(await Deno.readTextFile(doc))) {
        if (!r.title.includes("[CLOSED")) continue;
        if (!firstClauseSettled(r.status ?? "", words)) {
          bad.push(
            `${doc}:${r.line}  ${r.id} — titled closed, but \`ls.vl --status open\` lists it\n` +
              `      want: the status line's first clause to say ${
                words.join(" / ")
              } ` +
              `(prefix \`closed <date> · \`)\n` +
              `      got:  ${(r.status ?? "(no status line)").slice(0, 120)}`,
          );
        }
      }
    }
  }
  if (bad.length > 0) {
    throw new Error(
      `${bad.length} closed row(s) list as open:\n${bad.join("\n")}`,
    );
  }
});

/** Whether a status's first clause reads open while a later ` · ` clause starts with a settled word. */
function laterClauseSettles(status: string, words: string[]): boolean {
  if (firstClauseSettled(status, words)) return false;
  return status.toLowerCase().split(" · ").slice(1).some((c) =>
    words.some((w) => new RegExp(`^\\s*\\**\\s*${w}($|[^a-z0-9_-])`).test(c))
  );
}

const LATER_SETTLED_SPECIMENS: Array<[string, boolean, string]> = [
  [
    "now a loud check reject · closed 2026-09-05 · was loud emit reject",
    true,
    "closed in the second clause",
  ],
  [
    "loud check reject · ruled close (owner): build the interval type",
    true,
    "a ruling, second clause",
  ],
  [
    "now a loud check reject · fixed with D2977",
    true,
    "fixed in the second clause",
  ],
  [
    "closed 2026-09-05 · now a loud check reject",
    false,
    "settled first clause",
  ],
  [
    "loud check reject · not closed: the residue is open",
    false,
    "a negated later clause",
  ],
  [
    "open · half closed 2026-10-24 by lane L3",
    false,
    "a part closed, not the row",
  ],
  [
    "loud check reject · the price was closed elsewhere",
    false,
    "the word mid-clause",
  ],
];

Deno.test("a status's first clause carries the row's state, not a later clause", async () => {
  const words = settledWords(await Deno.readTextFile(LS));
  for (const [status, want, why] of LATER_SETTLED_SPECIMENS) {
    const got = laterClauseSettles(status, words);
    if (got !== want) {
      throw new Error(
        `specimen (${why}): want ${want}, got ${got} for ${
          JSON.stringify(status)
        }`,
      );
    }
  }
  const bad: string[] = [];
  for (const dir of DIRS) {
    for (const doc of await docsOf(dir)) {
      for (const r of parseRows(await Deno.readTextFile(doc))) {
        if (!laterClauseSettles(r.status ?? "", words)) continue;
        bad.push(
          `${doc}:${r.line}  ${r.id} — a later clause says ${
            words.join(" / ")
          }, but ` +
            `\`ls.vl\` reads only the first\n` +
            `      want: the first clause to say the row's state (\`closed <date> · \` when it is, ` +
            `what is still open when it is not)\n` +
            `      got:  ${(r.status ?? "").slice(0, 120)}`,
        );
      }
    }
  }
  if (bad.length > 0) {
    throw new Error(
      `${bad.length} row(s) settle in a later clause only:\n${bad.join("\n")}`,
    );
  }
});

// A STATUS THAT RECORDS A MOVED OUTCOME SAYS WHETHER IT CLOSED. `now a loud check reject` and
// `by design` read the same whether the refusal is the one the design owes (the row closed) or
// the price of an open row, and `ls.vl` cannot tell them apart: 31 closed rows listed as open
// until each took a `closed <date> · ` prefix. Such a status settles in its first clause or says
// `open`.
/** Whether a status records a moved outcome or a design verdict and says neither closed nor open. */
function movedUnsaid(status: string, words: string[]): boolean {
  const low = status.toLowerCase().replace(/^[*\s]+/, "");
  if (!low.startsWith("now ") && !/\bby design\b/.test(low)) return false;
  if (firstClauseSettled(low, words)) return false;
  return !/(^|[^a-z0-9_-])open($|[^a-z0-9_-])/.test(low);
}

const MOVED_SPECIMENS: Array<[string, boolean, string]> = [
  [
    "now a loud check reject · filed 2026-09-06",
    true,
    "a move that says nothing",
  ],
  [
    "loud check reject · by design (the getter contract)",
    true,
    "a verdict that says nothing",
  ],
  ["closed 2026-09-06 · now a loud check reject", false, "closed first"],
  [
    "now a loud check reject (fixed) — the program stays illegal",
    false,
    "fixed first clause",
  ],
  ["open · now a loud emit reject · clause 2", false, "open first"],
  [
    "now a loud emit reject · clause 2 · open · silently wrong before",
    false,
    "open later",
  ],
  [
    "loud check reject · clause 2 · filed 2026-10-01",
    false,
    "no move, no verdict",
  ],
];

Deno.test("a status that records a moved outcome says whether the row closed", async () => {
  const words = settledWords(await Deno.readTextFile(LS));
  for (const [status, want, why] of MOVED_SPECIMENS) {
    const got = movedUnsaid(status, words);
    if (got !== want) {
      throw new Error(
        `specimen (${why}): want ${want}, got ${got} for ${
          JSON.stringify(status)
        }`,
      );
    }
  }
  const bad: string[] = [];
  for (const dir of DIRS) {
    for (const doc of await docsOf(dir)) {
      for (const r of parseRows(await Deno.readTextFile(doc))) {
        if (!movedUnsaid(r.status ?? "", words)) continue;
        bad.push(
          `${doc}:${r.line}  ${r.id} — a moved outcome that says neither closed nor open\n` +
            `      want: \`closed <date> · \` when the refusal is the design's, \`open · \` when ` +
            `it is the price of an open row\n` +
            `      got:  ${(r.status ?? "").slice(0, 120)}`,
        );
      }
    }
  }
  if (bad.length > 0) {
    throw new Error(
      `${bad.length} row(s) leave their state unsaid:\n${bad.join("\n")}`,
    );
  }
});

Deno.test("a `Want:` block is an indented block directly under its label", () => {
  const bad: string[] = [];
  for (const [name, want, labels, body] of WANT_SPECIMENS) {
    const text =
      `### D1 — specimen\n**closed**\n\nRepro:\n\n    print(4)\n\n${body}`;
    const rows = parseRows(text);
    if (rows.length !== 1) {
      bad.push(`${name}: want 1 parsed row, got ${rows.length}`);
      continue;
    }
    if (rows[0].hasWant !== want || rows[0].wantLabels !== labels) {
      bad.push(
        `${name}: want hasWant ${want} / ${labels} labels, ` +
          `got ${rows[0].hasWant} / ${rows[0].wantLabels}`,
      );
    }
    if (!rows[0].hasRepro) {
      bad.push(`${name}: the Want: block cost the row its repro`);
    }
  }
  const above = parseRows(
    "### D1 — s\n**closed**\n\nWant:\n\n    4\n\nRepro:\n\n    print(4)\n",
  );
  if (!above[0]?.wantBeforeRepro) {
    bad.push("a Want: above the Repro: was not flagged");
  }
  if (bad.length > 0) {
    throw new Error(`the Want: rule misroutes:\n  ${bad.join("\n  ")}`);
  }
});

Deno.test("only a labelled indented block counts as a repro", () => {
  const bad: string[] = [];
  for (const [name, want, body] of SHAPE_SPECIMENS) {
    const text = `### D1 — specimen\n**closed**\n\n${body}`;
    const rows = parseRows(text);
    if (rows.length !== 1) {
      bad.push(`${name}: want 1 parsed row, got ${rows.length}`);
      continue;
    }
    if (rows[0].hasRepro !== want) {
      bad.push(`${name}: want hasRepro ${want}, got ${rows[0].hasRepro}`);
    }
  }
  if (bad.length > 0) {
    throw new Error(`the repro-shape rule misroutes:\n  ${bad.join("\n  ")}`);
  }
});

// THE STATUS JOIN, SEEN TO FIRE — a wrapped status line is bounded by its PARAGRAPH, not by a
// line count. A six-line cap read an 8-line status as having none, so the row graded
// `status line names no known outcome` in both this test and the grader, and neither said
// that LENGTH was the cause. The specimens pin the lift and the two stops that replace it.
const STATUS_SPECIMENS: Array<[string, boolean, string]> = [
  ["a one-line status", true, "**closed 2026-09-07 — the witness prints `2`**"],
  ["a two-line wrap", true, "**closed 2026-09-07 — the witness\nprints `2`**"],
  // The row this PR exists for: eight lines, which the old cap refused at the sixth.
  [
    "an eight-line wrap",
    true,
    "**closed 2026-09-07 — the witness prints `2` · was a loud emit reject,\n" +
    "`monomorphize: unsupported argument type` · clause 2 · 2 of the 64 cells\n" +
    "of the `pop-union-box-element` matrix (`argument` and `early_return_guard`,\n" +
    "un-annotated) · filed 2026-09-07 against master `8bdd886af` grading\n" +
    "D1881's close; resolved against `1a67d7811` · fixtures\n" +
    "`tests/cases/unions/pop-union-box-generic-pin.vl` and its `-annotated`\n" +
    "twin, both of which run · byte identity over `tests/cases` 0 differing\n" +
    "files, seed +130 bytes**",
  ],
  // The two stops that replace the cap. An opener that never closes must not swallow the
  // prose below it, nor the row below THAT.
  [
    "an opener closed by a blank line",
    false,
    "**closed 2026-09-07 — never closed\n\nprose",
  ],
  [
    "an opener closed by the next heading",
    false,
    "**closed — never closed\n#### Mechanism",
  ],
];

Deno.test("a wrapped status line joins to its paragraph, whatever its length", () => {
  const bad: string[] = [];
  for (const [name, want, head] of STATUS_SPECIMENS) {
    const text = `### D1 — specimen\n${head}\n\nRepro:\n\n    print(6 * 7)\n`;
    const rows = parseRows(text);
    if (rows.length < 1) {
      bad.push(`${name}: want a parsed row, got ${rows.length}`);
      continue;
    }
    const got = rows[0].status !== undefined &&
      rows[0].status.toLowerCase().includes("closed");
    if (got !== want) {
      bad.push(
        `${name}: want a graded status ${want}, got ${got} ` +
          `(status: ${rows[0].status ?? "(none)"})`,
      );
    }
  }
  // The opener that runs into the next heading must leave that row alone as well — the stop
  // exists to bound the join, and a join that ate the row below would still pass the check
  // above while silently deleting a row from every count.
  const two = parseRows(
    "### D1 — first\n**closed — never closed\n### D2 — second\n**closed**\n\n" +
      "Repro:\n\n    print(1)\n",
  );
  if (two.length !== 2) {
    bad.push(
      `an opener running into the next row: want 2 parsed rows, got ${two.length}`,
    );
  }
  if (bad.length > 0) {
    throw new Error(`the status-line join misroutes:\n  ${bad.join("\n  ")}`);
  }
});

// A RESERVED RANGE WHOSE WORK HAS LANDED MUST GO BACK. `reserved/` is what `ls.vl --next`
// skips, so a forgotten reservation silently widens the gap between the highest filed row and
// the next id anyone is handed — the block is invisible to everyone except the tool that
// steps over it. Stale means every id in the range is filed: the work it was taken for is
// done. One file per range means two lanes' overlapping ranges merge without a conflict, so
// the overlap is checked here on the merged tree. Structural, no program run, ~5 ms.
Deno.test("no reserved inventory range is stale, overlapping, or misnamed", async () => {
  const dir = "docs/internals/inventory/reserved";
  const files: string[] = [];
  try {
    for await (const e of Deno.readDir(dir)) {
      if (e.isFile && e.name.endsWith(".md") && e.name !== "README.md") {
        files.push(e.name);
      }
    }
  } catch {
    return; // no reservations directory is a valid state: nothing is reserved.
  }
  // Mirrors ls.vl's parseRes. The holder runs non-greedily to the date because it may contain
  // spaces — a `\S+` holder parses zero lines and every check built on it passes vacuously.
  const RANGE = /^D(\d+)-D(\d+)\s+(.+?)\s+(\d{4}-\d{2}-\d{2})\s*(.*)$/;
  const filed = new Set<number>();
  for (const d of DIRS) {
    for await (const e of Deno.readDir(d)) {
      const m = e.name.match(/^D(\d+)[A-Za-z0-9-]*\.md$/);
      if (m) filed.add(Number(m[1]));
    }
  }
  const bad: string[] = [];
  const stale: string[] = [];
  const ranges: { lo: number; hi: number; name: string }[] = [];
  for (const name of files.sort()) {
    const lines = (await Deno.readTextFile(`${dir}/${name}`)).split("\n")
      .map((l) => l.trim()).filter((l) => l !== "");
    const m = lines.length === 1 ? lines[0].match(RANGE) : null;
    // A line ls.vl cannot parse is a range it does not skip, so the file must be exactly one.
    if (m === null) {
      bad.push(
        `${name}: want exactly one \`D<lo>-D<hi>  <holder>  <date>  <note>\` line`,
      );
      continue;
    }
    const lo = Number(m[1]), hi = Number(m[2]);
    if (name !== `D${lo}-D${hi}.md`) bad.push(`${name}: holds D${lo}-D${hi}`);
    if (lo > hi) bad.push(`${name}: runs backwards`);
    ranges.push({ lo, hi, name });
    let all = true;
    for (let n = lo; n <= hi; n++) if (!filed.has(n)) all = false;
    if (all) {
      stale.push(
        `D${lo}-D${hi} (${m[3]}, ${m[4]}) — every id filed; release it with ` +
          `vl run scripts/inventory/ls.vl -- --release D${lo}-D${hi}`,
      );
    }
  }
  ranges.sort((a, b) => a.lo - b.lo || a.hi - b.hi);
  for (let i = 1; i < ranges.length; i++) {
    const p = ranges[i - 1], q = ranges[i];
    if (q.lo <= p.hi) {
      bad.push(`${q.name} overlaps ${p.name}: release one and re-reserve`);
    }
  }
  if (files.length > 0 && ranges.length === 0) {
    throw new Error(
      `${dir}: ${files.length} files but none parsed — every check is vacuous`,
    );
  }
  if (bad.length > 0) {
    throw new Error(`malformed reservations:\n  ${bad.join("\n  ")}`);
  }
  if (stale.length > 0) {
    throw new Error(`stale reserved ranges:\n  ${stale.join("\n  ")}`);
  }
});

// A running row (closed, or must keep running) states its stdout in a `Want:` block, the only
// output the grader reads on such a row; a `// PRINTS` line there is never graded (D15481). The rows
// that predate this rule are on `scripts/inventory/want-baseline.txt`, which may only shrink, and a
// baselined row is pinned only after its output is checked against its own history.
const WANT_BASELINE = "scripts/inventory/want-baseline.txt";

/** A `const NAME = [ "…", … ]` string list of the grader's library, parsed. */
function stringList(src: string, name: string): string[] {
  const block = src.split(new RegExp(`(?:export )?const ${name} = \\[`))[1];
  if (block === undefined) {
    throw new Error(
      `${CHECKER}: no \`const ${name} = [\` list found — the parse here moved with it`,
    );
  }
  return [...block.split("]")[0].matchAll(/"([^"]*)"/g)].map((m) => m[1]);
}

/** `declaredOutcome` mirrored from the grader's library, over its own lists. */
function declaredOutcomeOf(src: string): (status: string) => string {
  const needles = stringList(src, "DECLARED_NEEDLE");
  const outcomes = stringList(src, "DECLARED_OUTCOME");
  const negations = stringList(src, "NEGATIONS");
  const seps = stringList(src, "CLAUSE_SEPS");
  if (needles.length !== outcomes.length) {
    throw new Error(
      `${CHECKER}: DECLARED_NEEDLE has ${needles.length} phrases, DECLARED_OUTCOME ${outcomes.length}`,
    );
  }
  const within = (status: string): string => {
    const low = status.toLowerCase();
    for (let k = 0; k < needles.length; k++) {
      const pos = low.indexOf(needles[k]);
      if (pos === -1) continue;
      let w = low.slice(0, pos);
      for (const s of seps) {
        const cut = w.lastIndexOf(s);
        if (cut !== -1) w = w.slice(cut + s.length);
      }
      w = ` ${w} `;
      return negations.some((n) => w.includes(n)) ? "" : outcomes[k];
    }
    return "";
  };
  return (status: string) => {
    const fields = status.split("·");
    if (fields.length > 1) {
      const first = within(fields[0]);
      if (first !== "" && first !== "runs") return first;
    }
    return within(status);
  };
}

const FIRST_FIELD_SPECIMENS: Array<[string, string, string]> = [
  [
    "loud emit reject · clause 2 · parked on a step whose reader lets closed values win",
    "emit_reject",
    "a later clause saying `closed` in passing (D18078)",
  ],
  [
    "closed 2026-09-06 · now a loud check reject",
    "check_reject",
    "closed first, then how",
  ],
  [
    "open · loud check reject · clause 2",
    "check_reject",
    "an open first field names nothing",
  ],
  [
    "runs, prints `4` — CLOSED 2026-11-28 by a lane",
    "runs",
    "closed mid-field",
  ],
  ["loud check reject", "check_reject", "one field"],
];

Deno.test("a status's first field, where it names a refusal, is the row's outcome", async () => {
  const declared = declaredOutcomeOf(await Deno.readTextFile(CHECKER));
  for (const [status, want, why] of FIRST_FIELD_SPECIMENS) {
    const got = declared(status);
    if (got !== want) {
      throw new Error(
        `specimen (${why}): want ${want}, got ${got} for ${
          JSON.stringify(status)
        }`,
      );
    }
  }
  const src = await Deno.readTextFile(CHECKER);
  if (!/const first = declaredOutcomeIn\(fields\[0\]\)/.test(src)) {
    throw new Error(
      `${CHECKER}: want declaredOutcome to grade a first field that names a refusal, as this test's mirror does; got no such line`,
    );
  }
});

Deno.test("a running row declares its output in a `Want:` block, or is on the baseline", async () => {
  const declared = declaredOutcomeOf(await Deno.readTextFile(CHECKER));
  const baseline = new Set(
    (await Deno.readTextFile(WANT_BASELINE)).split("\n").map((l) => l.trim())
      .filter((l) => l !== "" && !l.startsWith("#")),
  );
  const bad: string[] = [];
  const seen = new Set<string>();
  for (const dir of DIRS) {
    const tag = dir.split("/").pop();
    for (const doc of await docsOf(dir)) {
      for (const r of parseRows(await Deno.readTextFile(doc))) {
        const key = `${tag}/${r.id}`;
        const running = declared(r.status ?? "") === "runs";
        if (running && !r.hasWant) {
          seen.add(key);
          if (!baseline.has(key)) {
            bad.push(
              `${doc}:${r.line}  ${r.id} — a running row with no \`Want:\` block\n` +
                `      want: the program's correct stdout as a \`Want:\` block under its repro\n` +
                `      got:  none. A \`// PRINTS\` line is not graded on a running row.`,
            );
          }
        }
      }
    }
  }
  for (const key of baseline) {
    if (!seen.has(key)) {
      bad.push(
        `${WANT_BASELINE}: ${key} — on the baseline but no longer a running row without \`Want:\`\n` +
          `      want: the entry removed, so the list only shrinks\n` +
          `      got:  the row now has a \`Want:\` block, is not running, or does not exist`,
      );
    }
  }
  if (bad.length > 0) {
    throw new Error(`${bad.length} row(s):\n\n${bad.join("\n\n")}`);
  }
});
