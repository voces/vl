# PR 14184: a record's type tested faster on wasmtime (the fork's `translate_ref_test`)

Read at 8340c2f6 by the second reviewer, Fable 5.2, 2026-12-26 18:31Z.

**Verdict: OK to merge**, with one thing I could not check: this session cannot read voces/wasmtime, so the code I
read and built is plans/wasmtime-ref-test/ref-test.patch applied to the fork at ddf77239 (the
checkout cargo already had here), not commit 7b3a0cc0 itself. If that commit is this patch, the verdict holds.

- **The change, read.** The null check is left out only where `val_ty.nullable` is false, the `i31` check only
  where the value's static heap type is `struct`, `array` or a concrete struct or array. Those types come from the
  validator's operand types for every reachable instruction (`func_translator.rs:validate_op_and_get_operand_types`;
  unreachable code is not translated), so a value of such a type is never null and never an `i31`. `eq`, `any`,
  `i31` and `none` keep both checks. The one `continue_block.unwrap()` inside the header test stands under
  `val_ty.heap_type == Any`, where the block always exists. With no early answer there is no join block and the
  header comparison is the result. `ref.cast` and both `br_on_cast` forms go through the same function.
- **Type tests.** The author's check.py (2,529) and gen2.py here (9,652: also `br_on_cast_fail`, `ref.cast` where it
  must pass, a `none` static type, values with payload 0 and -1 in an `i31`, the func hierarchy with three function
  types, values sent out to `externref` and back, the test behind a block and in dead code) pass on today's host
  and on a host built with the patch; a module with one expectation turned traps on both.
- **The repo on the patched host.** All 16,557 programs compiled by the new core (master bfe55d03) and run, both on
  the patched host, so the compiler's own type tests ran on it too: every answer byte for byte as on today's host
  (11,771 run, the others refused with the same words). 384 folders and `_aux` programs: the same.

Not run: the other platforms' builds, timings, and today's core on the patched host (the new core's compile of
every program is the larger test of the two).

Tools: tools/late-reviews/14184/ (gen2.py writes the module as text; wat-to-wasm.rs is a four-line
program on the `wat` crate, since the host runs binary modules only; coreH.sh runs the repo with `HOST=`).
