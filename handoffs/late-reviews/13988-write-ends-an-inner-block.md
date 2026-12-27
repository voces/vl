# Second review of #13988 (C149), 2026-12-24, head 361ec96a merged with master 0ef4414a
Verdict: no wrong output and no value that is read gets dropped. One thing to settle before landing: some programs that run on master are refused, and the PR body doesn't name them (its bar is "no program that runs on master is refused").

1. **Newly refused** ("if record join row"; "box ladder" for tagged records). A write of an `if` whose arms are records of a named type, as the last write of a `match` arm, with a statement after the `match`:
```vl
type R = { v: i32 }
function show(q: R | string): string { return if q is string { q } else { "R\{q.v}" } }
function main(n: i32) {
  function g() {
    match n { 4 => { x = "t" } _ => { x = if n > 5 { { v: 1 } } else { { v: 2 } } } }
    print("p")
  }
  let x: R | string = "s"
  g()
  print(show(x))
}
main(4)
main(7)
```
master: `p t p R1`. head: refused at the `if`. With `let x` above `g`, both run it.
"box ladder": the same shape with `type R = { k: "a", v: i32 } | { k: "b", s: string }`, arms `x = { k: "b", s: "z" }` and `x = if n > 5 { { k: "a", v: 1 } } else { { k: "a", v: 2 } }`.
- Before #13925 these were refused too (checked on its parent, 5c01b04a). #13925 made them run because the write went through a temporary, whose type gave the `if` its row. So nothing that ran before #13925 is lost.
- The cause looks like the one behind an older refusal that stays: `if n > 3 { x = if n > 5 { { v: 9 } } else { { v: 8 } } }  print("w")` with `x: R | string` is refused on all three compilers, while the same with `{ v: i32 }` written out runs on head. A record `if` written straight into the cell has no row for its named type (`ir_build.vl`, "if record join row"). Giving that `if` its type, as `cboxChainTy` does for a chain, may bring back all of them. I haven't tried it.
- If that isn't small: list the form in the PR body and D21139, and let the integrator accept it.

**Runs.** Compared with master, and part of them with #13925's parent:
- 1,944 programs: 36 positions of a write (17 where the value is read, 19 where it isn't), 11 types, the variable above and below. 2 lost, 72 newly run, 0 different. Where both forms run, above and below agree.
- 1,200 random bodies (nested `if`, `match`, loops, chains, valued `if` and `match`): 19 lost, 185 newly run, 0 different. The 11 lost among the first 700 were all refused before #13925.
Generators: tools/late-reviews/write-positions.vl and write-bodies.vl.

## Second look, head 31860df5 (compiler code final at 1fbfaeea), against master f4b5177c

Verdict: OK to merge once CI is green. The "if record join row" loss is gone; "box ladder" stays, named in the PR body and accepted by the integrator.

- The 1,944 position programs: none lost, 94 newly run, none different (the author's count, reproduced).
- The 700 random bodies: 2 lost, both "box ladder"; 195 newly run; none different. The newly run have no answer on master, so each was also run with its `let` lines moved above the function: for 372 programs the PR's output with the variable below equals master's with it above, none differs.
- That run turned up one program where the two compilers differ with the variable above (seed body r220): `x = z = 0xfffffffe` into two `i64 | null` variables. Master prints -2 for `x`; this head prints 4294967294, which is right.
- 8 programs written for the new typing of a written `if` (arms of two different record members, a wider and a narrower record, nested `if`s, in a loop with f64 and i64 fields, nullable inner records, an arm that is a call or the variable itself, a write inside a valued `if`): all right; three of them are refused on master.
