;; falling-sand, hand-written WasmGC baseline: VL's list representation (struct of backing
;; array, length, capacity) for the u8 grid and the i32 move stamps, one explicit bounds check
;; (index <u length) per distinct index, and the MINSTD state in an i64. Differs from VL's
;; emit in hoisting each list's backing array and length into locals and pre-sizing the lists.
(module
  (type $bytes (array (mut i8)))
  (type $blist (struct (field $a (mut (ref $bytes))) (field $len (mut i32)) (field $cap (mut i32))))
  (type $ints (array (mut i32)))
  (type $ilist (struct (field $a (mut (ref $ints))) (field $len (mut i32)) (field $cap (mut i32))))
  (import "imports" "__print_i32__" (func $print_i32 (param i32)))
  (import "imports" "__print_i64__" (func $print_i64 (param i64)))
  (global $seed (mut i64) (i64.const 2024))
  (func $rand (result i32)
    (global.set $seed (i64.rem_s (i64.mul (global.get $seed) (i64.const 48271)) (i64.const 2147483647)))
    (i32.wrap_i64 (global.get $seed)))
  (func $main
    (local $gl (ref $blist)) (local $ml (ref $ilist)) (local $g (ref $bytes)) (local $m (ref $ints))
    (local $n i32) (local $glen i32) (local $mlen i32)
    (local $i i32) (local $x i32) (local $y i32) (local $k i32) (local $l i32) (local $x0 i32) (local $x1 i32)
    (local $tick i32) (local $d i32) (local $at i32) (local $c i32) (local $below i32) (local $to i32)
    (local $s i32) (local $ltr i32) (local $j i32)
    (local $sand i32) (local $water i32) (local $check i64)
    (local.set $n (i32.const 120000))
    (local.set $gl (struct.new $blist (array.new_default $bytes (local.get $n)) (local.get $n) (local.get $n)))
    (local.set $ml (struct.new $ilist (array.new $ints (i32.const -1) (local.get $n)) (local.get $n) (local.get $n)))
    (local.set $g (struct.get $blist $a (local.get $gl)))
    (local.set $glen (struct.get $blist $len (local.get $gl)))
    (local.set $m (struct.get $ilist $a (local.get $ml)))
    (local.set $mlen (struct.get $ilist $len (local.get $ml)))
    ;; border walls
    (loop $init
      (local.set $x (i32.rem_s (local.get $i) (i32.const 400)))
      (local.set $y (i32.div_s (local.get $i) (i32.const 400)))
      (if (i32.or (i32.or (i32.eqz (local.get $x)) (i32.eq (local.get $x) (i32.const 399)))
                  (i32.or (i32.eqz (local.get $y)) (i32.eq (local.get $y) (i32.const 299))))
        (then
          (if (i32.ge_u (local.get $i) (local.get $glen)) (then unreachable))
          (array.set $bytes (local.get $g) (local.get $i) (i32.const 1))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br_if $init (i32.lt_s (local.get $i) (local.get $n))))
    ;; 40 random ledges
    (loop $ledges
      (local.set $y (i32.add (i32.const 40) (i32.rem_s (call $rand) (i32.const 220))))
      (local.set $x0 (i32.add (i32.const 1) (i32.rem_s (call $rand) (i32.const 340))))
      (local.set $x1 (i32.add (i32.add (local.get $x0) (i32.const 20)) (i32.rem_s (call $rand) (i32.const 30))))
      (local.set $x (local.get $x0))
      (block $done
        (loop $ledge
          (br_if $done (i32.ge_s (local.get $x) (local.get $x1)))
          (local.set $i (i32.add (i32.mul (local.get $y) (i32.const 400)) (local.get $x)))
          (if (i32.ge_u (local.get $i) (local.get $glen)) (then unreachable))
          (array.set $bytes (local.get $g) (local.get $i) (i32.const 1))
          (local.set $x (i32.add (local.get $x) (i32.const 1)))
          (br $ledge)))
      (local.set $l (i32.add (local.get $l) (i32.const 1)))
      (br_if $ledges (i32.lt_s (local.get $l) (i32.const 40))))

    (loop $ticks
      ;; emitters: sand at x 60..79, water at x 320..339, row 1
      (local.set $x (i32.const 60))
      (loop $sandsrc
        (local.set $i (i32.add (i32.const 400) (local.get $x)))
        (if (i32.ge_u (local.get $i) (local.get $glen)) (then unreachable))
        (if (i32.eqz (array.get_u $bytes (local.get $g) (local.get $i)))
          (then (if (i32.eqz (i32.rem_s (call $rand) (i32.const 4)))
            (then (array.set $bytes (local.get $g) (local.get $i) (i32.const 2))))))
        (local.set $x (i32.add (local.get $x) (i32.const 1)))
        (br_if $sandsrc (i32.lt_s (local.get $x) (i32.const 80))))
      (local.set $x (i32.const 320))
      (loop $watersrc
        (local.set $i (i32.add (i32.const 400) (local.get $x)))
        (if (i32.ge_u (local.get $i) (local.get $glen)) (then unreachable))
        (if (i32.eqz (array.get_u $bytes (local.get $g) (local.get $i)))
          (then (if (i32.eqz (i32.rem_s (call $rand) (i32.const 4)))
            (then (array.set $bytes (local.get $g) (local.get $i) (i32.const 3))))))
        (local.set $x (i32.add (local.get $x) (i32.const 1)))
        (br_if $watersrc (i32.lt_s (local.get $x) (i32.const 340))))
      ;; drains at x 100, 200, 300 on row 298
      (local.set $d (i32.const 1))
      (loop $drains
        (local.set $at (i32.add (i32.const 119200) (i32.mul (local.get $d) (i32.const 100))))
        (if (i32.ge_u (local.get $at) (local.get $glen)) (then unreachable))
        (array.set $bytes (local.get $g) (local.get $at) (i32.const 0))
        (if (i32.ge_u (i32.add (local.get $at) (i32.const 1)) (local.get $glen)) (then unreachable))
        (array.set $bytes (local.get $g) (i32.add (local.get $at) (i32.const 1)) (i32.const 0))
        (local.set $d (i32.add (local.get $d) (i32.const 1)))
        (br_if $drains (i32.lt_s (local.get $d) (i32.const 4))))

      (local.set $ltr (i32.eqz (i32.rem_s (local.get $tick) (i32.const 2))))
      (local.set $y (i32.const 298))
      (loop $rows
        (local.set $k (i32.const 1))
        (loop $cols
          (block $next
            (local.set $x (if (result i32) (local.get $ltr) (then (local.get $k)) (else (i32.sub (i32.const 399) (local.get $k)))))
            (local.set $i (i32.add (i32.mul (local.get $y) (i32.const 400)) (local.get $x)))
            (if (i32.ge_u (local.get $i) (local.get $glen)) (then unreachable))
            (local.set $c (array.get_u $bytes (local.get $g) (local.get $i)))
            (br_if $next (i32.lt_s (local.get $c) (i32.const 2)))
            (if (i32.ge_u (local.get $i) (local.get $mlen)) (then unreachable))
            (br_if $next (i32.eq (array.get $ints (local.get $m) (local.get $i)) (local.get $tick)))
            (local.set $below (i32.add (local.get $i) (i32.const 400)))
            (local.set $to (i32.const -1))
            (if (i32.ge_u (local.get $below) (local.get $glen)) (then unreachable))
            (local.set $j (array.get_u $bytes (local.get $g) (local.get $below)))
            (if (i32.or (i32.eqz (local.get $j))
                        (i32.and (i32.eq (local.get $c) (i32.const 2)) (i32.eq (local.get $j) (i32.const 3))))
              (then (local.set $to (local.get $below)))
              (else
                (local.set $s (if (result i32) (i32.eqz (i32.rem_s (call $rand) (i32.const 2)))
                  (then (i32.const -1)) (else (i32.const 1))))
                (local.set $j (i32.add (local.get $below) (local.get $s)))
                (if (i32.ge_u (local.get $j) (local.get $glen)) (then unreachable))
                (if (i32.eqz (array.get_u $bytes (local.get $g) (local.get $j)))
                  (then (local.set $to (local.get $j)))
                  (else
                    (local.set $j (i32.sub (local.get $below) (local.get $s)))
                    (if (i32.ge_u (local.get $j) (local.get $glen)) (then unreachable))
                    (if (i32.eqz (array.get_u $bytes (local.get $g) (local.get $j)))
                      (then (local.set $to (local.get $j)))
                      (else
                        (if (i32.eq (local.get $c) (i32.const 3))
                          (then
                            (local.set $j (i32.add (local.get $i) (local.get $s)))
                            (if (i32.ge_u (local.get $j) (local.get $glen)) (then unreachable))
                            (if (i32.eqz (array.get_u $bytes (local.get $g) (local.get $j)))
                              (then (local.set $to (local.get $j)))
                              (else
                                (local.set $j (i32.sub (local.get $i) (local.get $s)))
                                (if (i32.ge_u (local.get $j) (local.get $glen)) (then unreachable))
                                (if (i32.eqz (array.get_u $bytes (local.get $g) (local.get $j)))
                                  (then (local.set $to (local.get $j))))))))))))))
            (if (i32.ge_s (local.get $to) (i32.const 0))
              (then
                (if (i32.ge_u (local.get $to) (local.get $glen)) (then unreachable))
                (array.set $bytes (local.get $g) (local.get $i) (array.get_u $bytes (local.get $g) (local.get $to)))
                (array.set $bytes (local.get $g) (local.get $to) (local.get $c))
                (if (i32.ge_u (local.get $to) (local.get $mlen)) (then unreachable))
                (array.set $ints (local.get $m) (local.get $to) (local.get $tick)))))
          (local.set $k (i32.add (local.get $k) (i32.const 1)))
          (br_if $cols (i32.lt_s (local.get $k) (i32.const 399))))
        (local.set $y (i32.sub (local.get $y) (i32.const 1)))
        (br_if $rows (i32.ge_s (local.get $y) (i32.const 1))))
      (local.set $tick (i32.add (local.get $tick) (i32.const 1)))
      (br_if $ticks (i32.lt_s (local.get $tick) (i32.const 4000))))

    (local.set $i (i32.const 0))
    (loop $count
      (if (i32.ge_u (local.get $i) (local.get $glen)) (then unreachable))
      (local.set $c (array.get_u $bytes (local.get $g) (local.get $i)))
      (if (i32.eq (local.get $c) (i32.const 2)) (then (local.set $sand (i32.add (local.get $sand) (i32.const 1)))))
      (if (i32.eq (local.get $c) (i32.const 3)) (then (local.set $water (i32.add (local.get $water) (i32.const 1)))))
      (local.set $check (i64.rem_s (i64.add (i64.mul (local.get $check) (i64.const 4)) (i64.extend_i32_u (local.get $c)))
                                   (i64.const 1000000007)))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br_if $count (i32.lt_s (local.get $i) (local.get $n))))
    (call $print_i32 (local.get $sand))
    (call $print_i32 (local.get $water))
    (call $print_i64 (local.get $check)))
  (start $main))
