;; struct-array-scan, hand-written WasmGC baseline: VL's representation (a list is a struct of
;; backing array, length, capacity; an element is a reference to a four-field i32 struct, so
;; the scan chases one pointer per record), one explicit bounds check (index <u length) per
;; access. Differs from VL's emit only in hoisting the length and backing array into locals,
;; pre-sizing the list, and keeping the three accumulators in locals.
(module
  (type $rec (struct (field $id (mut i32)) (field $a (mut i32)) (field $b (mut i32)) (field $c (mut i32))))
  (type $arr (array (mut (ref null $rec))))
  (type $list (struct (field $arr (mut (ref $arr))) (field $len (mut i32)) (field $cap (mut i32))))
  (import "imports" "__print_i32__" (func $print_i32 (param i32)))
  (import "imports" "__print_i64__" (func $print_i64 (param i64)))
  (func $main
    (local $l (ref $list)) (local $recs (ref $arr)) (local $len i32) (local $rec (ref $rec))
    (local $i i32) (local $pass i32) (local $sumB i64) (local $cnt i64) (local $sumC i64)
    (local.set $recs (array.new_default $arr (i32.const 2000000)))
    (local.set $l (struct.new $list (local.get $recs) (i32.const 2000000) (i32.const 2000000)))
    (local.set $len (struct.get $list $len (local.get $l)))
    (loop $fill
      (array.set $arr (local.get $recs) (local.get $i)
        (struct.new $rec (local.get $i)
          (i32.and (local.get $i) (i32.const 7))
          (i32.and (i32.mul (local.get $i) (i32.const 3)) (i32.const 65535))
          (i32.and (i32.mul (local.get $i) (i32.const 7)) (i32.const 4095))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br_if $fill (i32.lt_s (local.get $i) (i32.const 2000000))))
    (loop $pl
      (local.set $i (i32.const 0))
      (loop $scan
        (if (i32.ge_u (local.get $i) (local.get $len)) (then unreachable))
        (local.set $rec (ref.as_non_null (array.get $arr (local.get $recs) (local.get $i))))
        (local.set $sumB (i64.add (local.get $sumB) (i64.extend_i32_s (struct.get $rec $b (local.get $rec)))))
        (if (i32.eqz (struct.get $rec $a (local.get $rec)))
          (then
            (local.set $cnt (i64.add (local.get $cnt) (i64.const 1)))
            (local.set $sumC (i64.add (local.get $sumC) (i64.extend_i32_s (struct.get $rec $c (local.get $rec)))))))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br_if $scan (i32.lt_s (local.get $i) (i32.const 2000000))))
      (local.set $pass (i32.add (local.get $pass) (i32.const 1)))
      (br_if $pl (i32.lt_s (local.get $pass) (i32.const 100))))
    (call $print_i32 (struct.get $list $len (local.get $l)))
    (call $print_i64 (local.get $sumB))
    (call $print_i64 (local.get $cnt))
    (call $print_i64 (local.get $sumC)))
  (start $main))
