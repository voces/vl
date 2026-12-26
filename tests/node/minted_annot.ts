// A REWRITE-MINTED ANNOTATION IS READ AT THE INSTANCE'S BINDINGS.
//
// `() => x` and `(): U | null => x` handed to `len<T>(f: () => T | null)` at `U = null` both
// print `0`, so no `@log` fixture can tell them apart. What differs is the binding of `T`: before
// the fix the un-annotated face bound `T = null` and the annotated one `T = i32`, which is two
// `len` instances for one program. This suite counts them in the name section. A control that
// MUST build two instances (`U = null` and `U = string`) keeps a counter that stopped seeing
// instances from passing.
import { test } from "node:test";
import { assertSeed, seedExports } from "./support/sharedInstance.ts";
import { functionNames } from "./support/vl.ts";

// The `len` instances of `src`. A copy made for a closure (`compiler/ir_clo_copy.vl`) keeps its
// instance's name, so a name counts once.
const lenInstances = (src: string): string[] => {
  const e = seedExports("old");
  e.modReset();
  e.setEmitNames(1);
  e.srcReset();
  for (const ch of src) e.srcPush(ch.codePointAt(0)!);
  const rc = e.compileSrc();
  if (rc !== 0) throw new Error(`compile rc ${rc}, want 0`);
  const bytes = new Uint8Array(e.rbyteLen());
  for (let i = 0; i < bytes.length; i++) bytes[i] = e.rbyteAt(i);
  return [...new Set(functionNames(bytes).filter((n) => /^len(\$\d+)?$/.test(n)))];
};

const LEN = `function len<T>(f: () => T | null) {
  const t = f()
  return if t == null { 0 } else { 1 }
}
function outer<U>(x: U) { print(len(() => x)) }
function outerAnn<U>(x: U) { print(len((): U | null => x)) }
`;

test("minted annotation: both faces at U = null bind one len instance", { skip: !assertSeed() }, () => {
    const got = lenInstances(LEN + "outer(null)\nouterAnn(null)\n");
    if (got.length !== 1) {
      throw new Error(`want 1 len instance, got ${got.length}: ${got.join(", ")}`);
    }
  });

test("minted annotation: control, U = null and U = string are two len instances", { skip: !assertSeed() }, () => {
    const got = lenInstances(LEN + "outer(null)\nouter(\"s\")\n");
    if (got.length !== 2) {
      throw new Error(`want 2 len instances, got ${got.length}: ${got.join(", ")}`);
    }
  });
