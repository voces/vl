# #13990 (the record plan's facts in one record) as merged, 1bfd308c: OK

Reviewer on Fable 5.2. A refactor of today's compiler (`ir_rec_facts.vl` gathers once what
`ir_rec_value.vl` and `ir_rec_writes.vl` asked the checker's and emitter's tables).

Built the compiler at the commit before (a6358d74) and at the merge, and built all 5,038 single-file
programs of `tests/cases` with both, plain and `-O` (with `VL_WASM_OPT` handing the module back, so the bytes
are the compiler's own): 4,271 programs build, **every one to the same bytes in both modes**; 765 fail the
same way in both. Two known cases stop the compiler in both (D20413, D21114); their messages differ only in
the compiler's size.

Not tested: programs of several files, and `VL_CORE=new` (the change is outside the new core).
