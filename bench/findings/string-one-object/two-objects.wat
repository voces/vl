(module
 (type $B (array (mut i8)))
 (type $S (struct (field $back (ref $B)) (field $start i32) (field $len i32) (field $hash (mut i32))))
 (import "imports" "__print_i32__" (func $p (param i32)))
 (global $src (mut (ref null $B)) (ref.null $B))
 (global $keep (mut (ref null $S)) (ref.null $S))
 ;; fresh string of n bytes copied from $src
 (func $mk (param $n i32) (result (ref $S))
  (local $b (ref $B))
  (local.set $b (array.new_default $B (local.get $n)))
  (array.copy $B $B (local.get $b) (i32.const 0) (ref.as_non_null (global.get $src)) (i32.const 0) (local.get $n))
  (struct.new $S (local.get $b) (i32.const 0) (local.get $n) (i32.const 0)))
 (func $len (param $s (ref $S)) (result i32) (struct.get $S $len (local.get $s)))
 (func $byte (param $s (ref $S)) (param $i i32) (result i32)
  (array.get_u $B (struct.get $S $back (local.get $s)) (i32.add (struct.get $S $start (local.get $s)) (local.get $i))))
 (func $slice (param $s (ref $S)) (param $a i32) (param $n i32) (result (ref $S))
  (struct.new $S (struct.get $S $back (local.get $s)) (i32.add (struct.get $S $start (local.get $s)) (local.get $a)) (local.get $n) (i32.const 0)))
 (func $hash (param $s (ref $S)) (result i32) (struct.get $S $hash (local.get $s)))
 (func $main
  (local $i i32) (local $acc i32) (local $s (ref null $S)) (local $t (ref null $S)) (local $j i32) (local $big (ref null $S))
  (global.set $src (array.new $B (i32.const 97) (i32.const 128)))
  ;; W1 create 6-byte + len, 10M
  (loop $l1
   (local.set $acc (i32.add (local.get $acc) (call $len (call $mk (i32.const 6)))))
   (br_if $l1 (i32.lt_u (local.tee $i (i32.add (local.get $i) (i32.const 1))) (i32.const 10000000))))
  (call $p (local.get $acc))
  ;; W2 scan 64 bytes of one string, 2M times
  (local.set $big (call $mk (i32.const 64)))
  (local.set $i (i32.const 0)) (local.set $acc (i32.const 0))
  (loop $l2
   (local.set $j (i32.const 0))
   (loop $l2b
    (local.set $acc (i32.add (local.get $acc) (call $byte (ref.as_non_null (local.get $big)) (local.get $j))))
    (br_if $l2b (i32.lt_u (local.tee $j (i32.add (local.get $j) (i32.const 1))) (i32.const 64))))
   (br_if $l2 (i32.lt_u (local.tee $i (i32.add (local.get $i) (i32.const 1))) (i32.const 2000000))))
  (call $p (local.get $acc))
  ;; W3 len of a mixed fresh/slice pair + hash read, 20M
  (local.set $s (call $mk (i32.const 32)))
  (local.set $t (call $slice (ref.as_non_null (local.get $s)) (i32.const 3) (i32.const 9)))
  (local.set $i (i32.const 0)) (local.set $acc (i32.const 0))
  (loop $l3
   (local.set $acc (i32.add (local.get $acc)
     (i32.add (call $len (ref.as_non_null (if (result (ref null $S)) (i32.and (local.get $i) (i32.const 1)) (then (local.get $s)) (else (local.get $t)))))
              (call $hash (ref.as_non_null (local.get $s))))))
   (br_if $l3 (i32.lt_u (local.tee $i (i32.add (local.get $i) (i32.const 1))) (i32.const 20000000))))
  (call $p (local.get $acc)))
 (start $main))
