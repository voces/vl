// CHANGELOG.md AND DECISIONS.md ARE WRITTEN ONLY BY THE FOLD — a PR adds a `changelog.d/` or
// `decisions.d/` file instead.
//
// Concurrent PRs each adding a line to a shared log conflicted on GitHub, whose mergeability check
// ignores the `merge=union` driver, so a conflicted PR got no CI run. Each set's `FOLDED` pins its
// log's byte count and FNV-1a hash as `scripts/changelog-fold.vl` last wrote it; a direct edit
// moves the hash and fails here. Every entry file must also parse as the fold reads it.
// No assertion library, per CLAUDE.md.

import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const ROOT = new URL("../../..", import.meta.url).pathname;

// `oneBullet`: an entry is one `- ` bullet line of at most 300 characters (the fold's MAX_ENTRY).
const SETS = [
  {
    name: "changelog",
    dir: "changelog.d",
    log: "CHANGELOG.md",
    oneBullet: true,
  },
  {
    name: "decisions",
    dir: "decisions.d",
    log: "DECISIONS.md",
    oneBullet: false,
  },
];

const pinOf = (bytes: Uint8Array) => {
  let h = 2166136261;
  for (const x of bytes) h = Math.imul(h ^ x, 16777619) >>> 0;
  return `bytes ${bytes.length} fnv1a32 ${h}`;
};

for (const s of SETS) {
  const set = s.name === "changelog" ? "" : ` -- --set ${s.name}`;
  const repin = s.name === "changelog" ? " -- --repin" : `${set} --repin`;

  test(`${s.log} matches the pin the last fold wrote`, () => {
    const want = readFileSync(`${ROOT}${s.dir}/FOLDED`, "utf8").trim();
    const got = pinOf(readFileSync(`${ROOT}${s.log}`));
    if (want !== got) {
      throw new Error(
        `${s.log} was edited directly: want ${want}, got ${got}. ` +
          `Fix: \`git checkout origin/master -- ${s.log}\`, then put your entry in a new ` +
          `${s.dir}/<slug>.md: its ${s.log} \`## \` section heading, then the text ` +
          `(${s.dir}/README.md). If this is red on master itself, the orchestrator runs ` +
          `\`vl run scripts/changelog-fold.vl${repin}\`.`,
      );
    }
  });

  test(`every ${s.dir} entry names a ${s.log} section and has text under it`, () => {
    const heads = new Set(
      readFileSync(`${ROOT}${s.log}`, "utf8").split("\n").filter((l) =>
        l.startsWith("## ")
      ),
    );
    for (const e of readdirSync(`${ROOT}${s.dir}`, { withFileTypes: true })) {
      if (!e.isFile() || !e.name.endsWith(".md") || e.name === "README.md") {
        continue;
      }
      const lines = readFileSync(`${ROOT}${s.dir}/${e.name}`, "utf8")
        .replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim() !== "");
      if (
        lines.length < 2 || !heads.has(lines[0]) ||
        (s.oneBullet && !lines[1].startsWith("- "))
      ) {
        throw new Error(
          `${s.dir}/${e.name}: want a line naming one ${s.log} \`## \` section heading, then ` +
            `${s.oneBullet ? 'a "- " bullet' : "the text"}; got ${
              JSON.stringify(lines.slice(0, 2))
            }`,
        );
      }
      if (!s.oneBullet) continue;
      const chars = [...lines[1]].length;
      if (lines.length !== 2 || chars > 300) {
        throw new Error(
          `${s.dir}/${e.name}: want one "- " bullet line of at most 300 characters; ` +
            `got ${
              lines.length - 1
            } line(s), the first ${chars} characters. Put the detail in the PR body.`,
        );
      }
    }
  });
}
