// The oracle over tests/cases' own pins (scripts/oracle/cases.ts): every single-file `@run` case
// is interpreted and compared with its `@log` or `@trap`. A divergence not in
// scripts/oracle/cases-known/ fails, and so does a filed line that no longer diverges, so a pin
// that disagrees with the language's value semantics cannot hide behind CI's compiled == pin.

import { test } from "node:test";
import { caseVerdicts, checkCases, loadKnown } from "../../scripts/oracle/cases.ts";

test("oracle: tests/cases pins diverge from the oracle only where cases-known/ files it", () => {
  const bad = checkCases(caseVerdicts(), loadKnown());
  if (bad.length) {
    throw new Error(
      `${bad.length} problem(s); want none (run \`node scripts/oracle/oracle.ts cases\`):\n` + bad.slice(0, 40).join("\n"),
    );
  }
});
