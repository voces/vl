// The oracle over tests/cases' own pins (scripts/oracle/cases.ts): every single-file `@run` case
// is interpreted and compared with its `@log` or `@trap`. A divergence not in
// scripts/oracle/cases-known.txt fails, and so does a filed line that no longer diverges, so a pin
// that disagrees with the language's value semantics cannot hide behind CI's compiled == pin.

import { caseVerdicts, checkCases, loadKnown } from "../scripts/oracle/cases.ts";

Deno.test("oracle: tests/cases pins diverge from the oracle only where cases-known.txt files it", () => {
  const bad = checkCases(caseVerdicts(), loadKnown());
  if (bad.length) {
    throw new Error(
      `${bad.length} problem(s); want none (run \`deno run -A scripts/oracle/oracle.ts cases\`):\n` + bad.slice(0, 40).join("\n"),
    );
  }
});
