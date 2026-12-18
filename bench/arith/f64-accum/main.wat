;; f64-accum, hand-written WasmGC-module baseline (control: no heap data). The same loop as
;; the VL source, all state in locals.
(module
  (import "imports" "__print_f64__" (func $print_f64 (param f64)))
  (func $main
    (local $s f64) (local $x f64) (local $i i32)
    (local.set $x (f64.const 0.5))
    (loop $l
      (local.set $x (f64.mul (f64.mul (local.get $x) (f64.const 3.9)) (f64.sub (f64.const 1) (local.get $x))))
      (local.set $s (f64.add (local.get $s) (local.get $x)))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br_if $l (i32.lt_s (local.get $i) (i32.const 300000000))))
    (call $print_f64 (local.get $s)))
  (start $main))
