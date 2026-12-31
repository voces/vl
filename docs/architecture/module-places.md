# The source lines of a module (`module-places`)

[Architecture](README.md) › `module-places`

**Status:** built, `compiler/addr2line.vl:srcPlacesOf`.

**Invariant.** Which source place a byte of a module comes from is one function of the module and the text of
its source map. Every report of a trap and `vl addr2line` ask it, and a map marked for other code gives no place.

## Prevents by construction

A report that names a line of other code: a map left beside a module that was built again or rewritten, or
two readers that prefer different records of one module.

## How it works

A module's places stand in one of three records. `srcPlacesOf` takes the first that there is:

1. a source map in a file: the one that the module's `sourceMappingURL` names, then `<module>.map`
   (`compiler/addr2line.vl:srcMapFiles`);
2. the section `vl-map`, the source map that a run with `-O` appends to its module, last, so no code moves;
3. the section `vl-src`, the rows that the emitter writes beside the names.

`compiler/src_rows.vl:srcMapMarked` puts `x_vl` into each map that `vl` writes: a digest of the module's code
section, and `moved` where binaryen rewrote the code. Sections beside the code may change without ending the match.
A map without the mark is another tool's, and is taken as it is, its code as moved.

Where the code moved, a function's code may have been inlined into another's, so a trap's report names no
function, and says that merged checks show one of their lines.

## Interface

- **Producers:** `compiler/driver.vl` writes `vl-src`; `compiler/cli_build.vl:bAfterOpt` marks a map, and writes it to
  a file or into `vl-map`.
- **Readers:** `compiler/addr2line.vl:a2lResume`, and `compiler/trap_report.vl` for `vl run`, `vl test` and the
  JavaScript engines. A host only reads the files that they name.

## How it is checked

- `tests/vl-opt/index_trap_reason.test.vl` and `tests/vl-opt/test_build_flags.test.vl` hold the lines under `-O` and beside a map, also of a
  map that is of another build.
- `tests/vl/addr2line.test.vl` holds the order of the records and the answers for damaged maps.

## Gaps

- `vl-src` has no mark, so a module with names that another tool rewrote, and that has no map, may answer with a
  wrong line. It ends when the emitter marks the section.
- `tools/vl/native.vl:whyEnded` reads the places of a stopped test back from the report its program wrote. It ends
  when that program hands them over as data (`compiler/native/lines.vl`).
