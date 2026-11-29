# L2 S3.4d: which set a value holds, per node and instance (lane CENSUS), 2026-11-29

`2026-11-29-l2-check-tag-holder-storage.md` names the route: tag at check, verify each holder's
decided storage after the elaboration, then "never tag s" and a clean re-run. Its verifier, code 80,
has to ask of a node in an instance: which tagged set's value is this? The elaboration does not
keep that answer today. This note designs the fact that will. Design only, nothing built.

## What is lost, measured

Measured with a probe at every let initialiser, `=` write and call argument, on the (c) retry's
witnesses. It printed the set `fnTagSetOfTy` finds in each instance type, past `| null`:

| witness | template instance `k0` | the instance that runs |
| --- | --- | --- |
| loss 1, `const g = m.pop()` in `popped` | value and holder carry tagged set 0 | `k2`: value and holder carry no set |
| loss 3, `a = dbl` in `w1` | value set 0, holder set 2 | `k1`: holder carries no set |

So identity is present where a type is the set's own type index, and gone once an instance
substitutes its binding: the substituted type is a fresh index with no `elabFnSetTy` entry. Code
80 therefore cannot read the set from `elabNodeTys`. A side fact must carry it.

Losses 1 and 3 build modules the IR's verifier passes and wasm validation rejects. The caller
stores a set's id, and the callee's reps, derived from the set-less instance types, expect a
closure. That is loud today only because wasm validates across functions, so no change may let
such a pair through as a `ref.cast` or `any` that validates.

## The fact

`elabNodeSet(ix, k)`: the set whose member value node `ix` holds in instance `k`, or -1. It is
recorded beside the instance type, at the site that stamps the type, and read the way
`elabNodeTy` is read.

- **Store:** a parallel row in `elabNodeTys`'s layout, `[k, set, k, set, …]` by node, so the
  reader walks one more list beside the one it already walks. Only rows with a set are written.
  A node that holds no set costs nothing.
- **Composition with `elabCanon`:** the canonicalizer erases a binding's set identity in the TYPE,
  on purpose, so that instances of an untagged set share one key. The fact keeps the identity
  beside the type and does not change the key. Where `elabCanon` maps a binding name to the set's
  rep, it also records `ekBindSet[k][name] = s`. A node whose type the re-check derives from that
  binding takes `s`. Keys, sharing and canonicalisation are unchanged.

## The write sites

Every place an instance type is substituted and stamped:

1. **The instance re-check's bank** (`elabOneAt`, "Bank the body's types under `k`"): each
   `elabCapTy[ix]` written under `k`. The set is `fnTagSetOfTy` of the captured type where that
   holds. Otherwise it is the set of the binding the captured type was substituted from, through
   `ekBindSet`.
2. **`elabNodeTyFill`:** a parameter a storage entry keys, and a call result filled where the
   re-check left it open. The set of the type it fills with.
3. **`elabCallInstSets`'s two sites**, which already record instance|call → set for calls through
   a parameter. They become the call case of the same fact, so there is one store, not two.
4. **The `elabCanon` erasure**, above: the binding-level record that sites 1 and 2 read through.

A delivery the sites miss reads -1. Code 80 then stays silent there: a weaker backstop, never a
false fire.

## Population and memory

- **The self-compile:** `compiler/entry.vl` has no instances (0 bank rows, 0 instances; the
  compiler's code is annotated). The fact costs nothing there, in fuel or memory.
- **`tests/cases`:** a sample of 3,550 programs (closures, functions, generics).
  - Bank rows: 129,949 in all, at most 1,748 in one program, median 17, p99 256.
  - Rows whose type already carries a set: 14,366 (11%).
  - The fact stores at most one i32 per bank row, so its worst case is the bank's own size, and in
    practice it is about the set-holding share.
  - `elabCallInstSets`: 3,233 entries, at most 65 in one program.

## Then code 80

Code 80 runs in I8-PREP's round hook (`elabRoundFactsTake`), once per round after the elaboration.

- **The predicate:** a delivery whose value holds tagged set `s` (`elabNodeSet(val, k)`) into a
  holder whose decided storage cannot hold `s`'s id, with no conversion the converter's coverage
  admits at that delivery. The coverage reading is `tagCrossTakes`, as COV-UNION's (B) route
  reads it.
- **Folded in:** `elabBuiltFieldTagged` becomes its record-field case.
- **On fire, step 1:** an internal fault naming the set, the holder and the instance.
- **On fire, step 2:** `elabNeverTag(s, 3)` and a clean round.
- **The bar** is as `2026-11-29-l2-check-tag-holder-storage.md` sets it, with the 17 adapter
  programs `elabBuiltFieldTagged`'s first version fired on as controls that must stay silent.

## The bar, for the fact alone

- **Byte delta:** the fact changes no emitted byte, since nothing reads it yet. It is proven by
  `regress.vl`, plus a byte diff of `tests/cases` before and after.
- **Controls:** on the two witnesses' running instances (`k2`, `k1`), `elabNodeSet` names the set
  the template instance names.
- **L2:** within +1%. The self-compile has no instances, so expect 0.
