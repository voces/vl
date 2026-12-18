;; str-eq, hand-written WasmGC baseline: VL's string representation (struct of UTF-8 byte
;; array, offset, length, cached hash) and VL's comparison (reference shortcut, length check,
;; then the bytes eight at a time with one branch per block, a byte tail). WasmGC arrays have
;; no wide loads, so this is the same comparison VL emits; the strings are built by direct
;; byte writes instead of through slice and concatenation, which the timed loops never touch.
(module
  (type $bytes (array (mut i8)))
  (type $str (struct (field $b (ref $bytes)) (field $off i32) (field $len i32) (field $hash (mut i32))))
  (type $strs (array (mut (ref null $str))))
  (import "imports" "__print_i32__" (func $print_i32 (param i32)))
  (func $mk (param $seed i32) (param $flip i32) (result (ref $str))
    (local $b (ref $bytes)) (local $i i32) (local $k i32)
    (local.set $b (array.new_default $bytes (i32.const 64)))
    (loop $l
      (local.set $k (i32.rem_s (i32.add (i32.mul (local.get $i) (i32.const 7)) (i32.mul (local.get $seed) (i32.const 13))) (i32.const 26)))
      (if (i32.eq (local.get $i) (local.get $flip))
        (then (local.set $k (i32.rem_s (i32.add (local.get $k) (i32.const 1)) (i32.const 26)))))
      (array.set $bytes (local.get $b) (local.get $i) (i32.add (local.get $k) (i32.const 97)))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br_if $l (i32.lt_s (local.get $i) (i32.const 64))))
    (struct.new $str (local.get $b) (i32.const 0) (i32.const 64) (i32.const 0)))
  (func $diff8 (param $a (ref $bytes)) (param $b (ref $bytes)) (param $i i32) (param $d i32) (result i32)
    (local $j i32)
    (local.set $j (i32.add (local.get $i) (local.get $d)))
    (i32.or (i32.or (i32.or (i32.or (i32.or (i32.or (i32.or
      (i32.xor (array.get_u $bytes (local.get $a) (local.get $i)) (array.get_u $bytes (local.get $b) (local.get $j)))
      (i32.xor (array.get_u $bytes (local.get $a) (i32.add (local.get $i) (i32.const 1))) (array.get_u $bytes (local.get $b) (i32.add (local.get $j) (i32.const 1)))))
      (i32.xor (array.get_u $bytes (local.get $a) (i32.add (local.get $i) (i32.const 2))) (array.get_u $bytes (local.get $b) (i32.add (local.get $j) (i32.const 2)))))
      (i32.xor (array.get_u $bytes (local.get $a) (i32.add (local.get $i) (i32.const 3))) (array.get_u $bytes (local.get $b) (i32.add (local.get $j) (i32.const 3)))))
      (i32.xor (array.get_u $bytes (local.get $a) (i32.add (local.get $i) (i32.const 4))) (array.get_u $bytes (local.get $b) (i32.add (local.get $j) (i32.const 4)))))
      (i32.xor (array.get_u $bytes (local.get $a) (i32.add (local.get $i) (i32.const 5))) (array.get_u $bytes (local.get $b) (i32.add (local.get $j) (i32.const 5)))))
      (i32.xor (array.get_u $bytes (local.get $a) (i32.add (local.get $i) (i32.const 6))) (array.get_u $bytes (local.get $b) (i32.add (local.get $j) (i32.const 6)))))
      (i32.xor (array.get_u $bytes (local.get $a) (i32.add (local.get $i) (i32.const 7))) (array.get_u $bytes (local.get $b) (i32.add (local.get $j) (i32.const 7))))))
  (func $eq (param $x (ref $str)) (param $y (ref $str)) (result i32)
    (local $a (ref $bytes)) (local $b (ref $bytes)) (local $i i32) (local $end i32) (local $d i32)
    (if (ref.eq (local.get $x) (local.get $y)) (then (return (i32.const 1))))
    (if (i32.ne (struct.get $str $len (local.get $x)) (struct.get $str $len (local.get $y))) (then (return (i32.const 0))))
    (local.set $a (struct.get $str $b (local.get $x))) (local.set $b (struct.get $str $b (local.get $y)))
    (local.set $i (struct.get $str $off (local.get $x)))
    (local.set $end (i32.add (local.get $i) (struct.get $str $len (local.get $x))))
    (local.set $d (i32.sub (struct.get $str $off (local.get $y)) (local.get $i)))
    (block $tail
      (loop $blk
        (br_if $tail (i32.gt_s (i32.add (local.get $i) (i32.const 8)) (local.get $end)))
        (if (call $diff8 (local.get $a) (local.get $b) (local.get $i) (local.get $d)) (then (return (i32.const 0))))
        (local.set $i (i32.add (local.get $i) (i32.const 8)))
        (br $blk)))
    (loop $t
      (if (i32.lt_s (local.get $i) (local.get $end))
        (then
          (if (i32.ne (array.get_u $bytes (local.get $a) (local.get $i)) (array.get_u $bytes (local.get $b) (i32.add (local.get $i) (local.get $d)))) (then (return (i32.const 0))))
          (local.set $i (i32.add (local.get $i) (i32.const 1)))
          (br $t))))
    (i32.const 1))
  (func $count (param $p (ref $strs)) (param $q (ref $strs)) (result i32)
    (local $i i32) (local $c i32) (local $g i32)
    (loop $l
      (local.set $g (i32.rem_s (local.get $i) (i32.const 8)))
      (local.set $c (i32.add (local.get $c) (call $eq
        (ref.as_non_null (array.get $strs (local.get $p) (local.get $g)))
        (ref.as_non_null (array.get $strs (local.get $q) (local.get $g))))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br_if $l (i32.lt_s (local.get $i) (i32.const 6000000))))
    (local.get $c))
  (func $main
    (local $base (ref $strs)) (local $copy (ref $strs)) (local $first (ref $strs)) (local $last (ref $strs)) (local $j i32)
    (local.set $base (array.new_default $strs (i32.const 8))) (local.set $copy (array.new_default $strs (i32.const 8)))
    (local.set $first (array.new_default $strs (i32.const 8))) (local.set $last (array.new_default $strs (i32.const 8)))
    (loop $l
      (array.set $strs (local.get $base) (local.get $j) (call $mk (local.get $j) (i32.const -1)))
      (array.set $strs (local.get $copy) (local.get $j) (call $mk (local.get $j) (i32.const -1)))
      (array.set $strs (local.get $first) (local.get $j)
        (call $mk (local.get $j) (select (i32.const -1) (i32.const 0) (i32.eqz (i32.rem_s (local.get $j) (i32.const 2))))))
      (array.set $strs (local.get $last) (local.get $j)
        (call $mk (local.get $j) (select (i32.const -1) (i32.const 63) (i32.lt_s (local.get $j) (i32.const 5)))))
      (local.set $j (i32.add (local.get $j) (i32.const 1)))
      (br_if $l (i32.lt_s (local.get $j) (i32.const 8))))
    (call $print_i32 (call $count (local.get $base) (local.get $base)))
    (call $print_i32 (call $count (local.get $base) (local.get $copy)))
    (call $print_i32 (call $count (local.get $base) (local.get $first)))
    (call $print_i32 (call $count (local.get $base) (local.get $last))))
  (start $main))
