;; struct-soa, hand-written WasmGC baseline: VL's list representation (struct of backing array,
;; length, capacity; i32 elements), four parallel lists, one explicit bounds check (index <u
;; length) per access. Differs from VL's emit only in hoisting lengths and backing arrays into
;; locals and pre-sizing the lists.
(module
  (type $arr (array (mut i32)))
  (type $list (struct (field $a (mut (ref $arr))) (field $len (mut i32)) (field $cap (mut i32))))
  (import "imports" "__print_i64__" (func $print_i64 (param i64)))
  (func $mk (param $n i32) (result (ref $list))
    (struct.new $list (array.new_default $arr (local.get $n)) (local.get $n) (local.get $n)))
  (func $k (param $n i32) (param $r i32) (param $xs (ref $arr)) (param $zs (ref $arr)) (param $s i64) (param $i i32) (result i64 i32 i32)
    (block $out (loop $sum
      (br_if $out (i32.le_s (local.get $n) (local.get $i)))
      (local.set $s (i64.add (local.get $s) (i64.extend_i32_s
        (i32.add (i32.xor (array.get $arr (local.get $xs) (local.get $i)) (local.get $r))
                 (array.get $arr (local.get $zs) (local.get $i))))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $sum)))
    (local.get $s) (local.get $i) (i32.const 2))
  (func $run (param $n i32) (param $rounds i32) (result i64)
    (local $xl (ref $list)) (local $yl (ref $list)) (local $zl (ref $list)) (local $wl (ref $list))
    (local $xs (ref $arr)) (local $ys (ref $arr)) (local $zs (ref $arr)) (local $ws (ref $arr))
    (local $xlen i32) (local $zlen i32)
    (local $i i32) (local $r i32) (local $s i64) (local $total i64)
    (local.set $xl (call $mk (local.get $n))) (local.set $yl (call $mk (local.get $n)))
    (local.set $zl (call $mk (local.get $n))) (local.set $wl (call $mk (local.get $n)))
    (local.set $xs (struct.get $list $a (local.get $xl))) (local.set $ys (struct.get $list $a (local.get $yl)))
    (local.set $zs (struct.get $list $a (local.get $zl))) (local.set $ws (struct.get $list $a (local.get $wl)))
    (local.set $xlen (struct.get $list $len (local.get $xl)))
    (local.set $zlen (struct.get $list $len (local.get $zl)))
    (loop $fill
      (array.set $arr (local.get $xs) (local.get $i) (i32.and (local.get $i) (i32.const 1023)))
      (array.set $arr (local.get $ys) (local.get $i) (i32.and (i32.mul (local.get $i) (i32.const 3)) (i32.const 1023)))
      (array.set $arr (local.get $zs) (local.get $i) (i32.and (i32.mul (local.get $i) (i32.const 7)) (i32.const 1023)))
      (array.set $arr (local.get $ws) (local.get $i) (i32.and (i32.mul (local.get $i) (i32.const 11)) (i32.const 1023)))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br_if $fill (i32.lt_s (local.get $i) (local.get $n))))
    (loop $round
      (local.set $s (i64.const 0))
      (local.set $i (i32.const 0))
      (call $k (local.get $n) (local.get $r) (local.get $xs) (local.get $zs) (i64.const 0) (i32.const 0))
      (drop) (drop) (local.set $s)
      (local.set $total (i64.add (local.get $total) (local.get $s)))
      (local.set $r (i32.add (local.get $r) (i32.const 1)))
      (br_if $round (i32.lt_s (local.get $r) (local.get $rounds))))
    (local.get $total))
  (func $main (call $print_i64 (call $run (i32.const 1000000) (i32.const 500))))
  (start $main))
