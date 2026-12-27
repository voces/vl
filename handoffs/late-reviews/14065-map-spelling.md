# #14065 (C160: the repo converted to `Map<K, V>`) at 0a183d0d

Base: batch 10 (f43b66dc, master d6226a47). Tools: `tools/late-reviews/14065/`.

**Verdict: OK to merge.** The conversion changes no build, and the one changed compiler line is right.

## The line in `check_program.vl:canonEmitTypeNames`

Its author asked whether the recorded type can be wrong inside a generic declaration, a body checked at several
types, a `Set`, or an alias in the map's value.

- The compiler was built twice from this head, with the line and with it reverted, and both built the 13,813
  converted single-file programs plain and `-O` (27,626 builds). 22,617 are byte-equal, 4,979 fail the same way in
  both, and in 27 programs the line matters: 25 build to other bytes and 2 build only with the line
  (`closures/map-member-union-field-struct-result.vl`,
  `closures/named-map-union-in-a-callbacks-result-record.vl`; without it: "internal: a record's field storage
  changed after its rep was built").
- In all 27 the build with the line is byte-equal to batch 10's build of the old spelling (one of the two has no
  old file; it runs and prints what it should). So the line is what keeps the conversion from changing output,
  and nowhere does it give anything else.
- 21 hand programs at the four places asked about (`m1.vl` to `m21.vl`: `Map<string, { v: T } | null>` in a
  generic called at three types, a body with an untyped parameter checked at several records, `Set<string>`
  inside a map's value, a literal-union alias and a recursive record alias as the value, maps of maps of `T | null`)
  build to the same bytes with and without the line, and print the right answers.

## The conversion as a whole

Batch 10's compiler on the old spelling against this head's compiler on the converted file, 27,626 builds: equal
bytes, or the same failure, in every one. (A build holds its file's name and folder, so the comparison has to give
both files the same name in folders of the same name: `bytes65p.sh`. 266 programs looked different or failing
until that was done.)

## `scripts/self-lint-rules.vl:siMapGlobalOf`

Reads as before for `name: Map<`, and now also takes `name = Map<…>()`. Nothing it found before is lost.

## Note

`m18.vl`: a map whose value is `K2 | null`, `K2` an alias of `"on" | "off"`, written with an `if` of two texts, is
refused by the new core ("expected K2 | null, got string") in both spellings, on batch 10 too. Today's compiler
runs it. Not this PR's.
