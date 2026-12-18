;; fill-sum, hand-written WasmGC baseline: VL's list representation (struct of backing array,
;; length, capacity; i32 elements), one explicit bounds check (index <u length) per access.
;; Differs from VL's emit only in hoisting the length and backing array into locals and
;; pre-sizing the list.
(module
  (type $arr (array (mut i32)))
  (type $list (struct (field $a (mut (ref $arr))) (field $len (mut i32)) (field $cap (mut i32))))
  (import "imports" "__print_i64__" (func $print_i64 (param i64)))
  (func $run (param $n i32) (param $rounds i32) (result i64)
    (local $l (ref $list)) (local $a (ref $arr)) (local $len i32)
    (local $i i32) (local $r i32) (local $s i64) (local $total i64)
    (local.set $a (array.new_default $arr (local.get $n)))
    (local.set $l (struct.new $list (local.get $a) (local.get $n) (local.get $n)))
    (local.set $len (struct.get $list $len (local.get $l)))
    (loop $round
      (local.set $i (i32.const 0))
      (loop $fill
        (if (i32.ge_u (local.get $i) (local.get $len)) (then unreachable))
        (array.set $arr (local.get $a) (local.get $i)
          (i32.and (i32.add (local.get $i) (local.get $r)) (i32.const 65535)))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br_if $fill (i32.lt_s (local.get $i) (local.get $n))))
      (local.set $s (i64.const 0))
      (local.set $i (i32.const 0))
      (loop $sum
        (if (i32.ge_u (local.get $i) (local.get $len)) (then unreachable))
        (local.set $s (i64.add (local.get $s) (i64.extend_i32_s (array.get $arr (local.get $a) (local.get $i)))))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br_if $sum (i32.lt_s (local.get $i) (local.get $n))))
      (local.set $total (i64.add (local.get $total) (local.get $s)))
      (local.set $r (i32.add (local.get $r) (i32.const 1)))
      (br_if $round (i32.lt_s (local.get $r) (local.get $rounds))))
    (local.get $total))
  (func $main (call $print_i64 (call $run (i32.const 2000000) (i32.const 200))))
  (start $main))
