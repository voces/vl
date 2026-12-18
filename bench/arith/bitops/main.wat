;; bitops, hand-written WasmGC-module baseline (control: no heap data). The same xorshift +
;; rotate loop as the VL source, all state in locals.
(module
  (import "imports" "__print_i32__" (func $print_i32 (param i32)))
  (func $main
    (local $x i32) (local $sum i32) (local $i i32)
    (local.set $x (i32.const 123456789))
    (loop $l
      (local.set $x (i32.xor (local.get $x) (i32.shl (local.get $x) (i32.const 13))))
      (local.set $x (i32.xor (local.get $x) (i32.shr_u (local.get $x) (i32.const 17))))
      (local.set $x (i32.xor (local.get $x) (i32.shl (local.get $x) (i32.const 5))))
      (local.set $x (i32.rotl (local.get $x) (i32.const 7)))
      (local.set $sum (i32.add (local.get $sum)
        (i32.or (i32.and (local.get $x) (i32.const 65535)) (i32.shr_u (local.get $x) (i32.const 24)))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br_if $l (i32.lt_s (local.get $i) (i32.const 200000000))))
    (call $print_i32 (local.get $sum)))
  (start $main))
