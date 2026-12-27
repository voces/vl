# PR 14152 (CORE-4, a callee's store at a written key ends that key alone; lone records in value blocks) at 69b7511e: OK to merge

Second review, Fable 5.2, 2026-12-26. Built at 272a0f1c and at 69b7511e (which adds `reuse.vl:endsText`, two tests and a right.txt line). Programs: tools/late-reviews/14152/.

No fault found on the final head. The one fault of the first head, a kept caller not walked again after a callee's key changed from `"a [#\"b"` to `"a"` and `"b"`, was found by its author's architecture review; my scenario scn/k3 shows it on 272a0f1c (step 2: the cache gives two warnings, a fresh build the refusal) and is equal at all 11 steps on 69b7511e.

## What I tried

- The same element under two spellings, caller's fact against callee's store, both ways round (e01 to e28, f01e to f16e): strings with `\t`, `\n`, `\\`, `\"`, `\u{…}` escapes and non-ASCII letters; list indexes as `0x1`, `0b1`, `0o2`, `-0`, `1_0 - 9`; f64 keys `1.0` against `1`, `1.50`, `1e1`, `15e-1`, `0.0` against `-0.0`, digits past what f64 holds; f32 keys named by their f64 digits; i64 keys in hex and past 32 bits; `0xFFFFFFFF as% i32` against `-1`. All refused. Ten twins whose keys really differ: eight run, two are refused though they could run (a negative key, and `0.1` against `0.1000000000000001`), which errs on the safe side.
- A callee whose store at the caller's key is not its only one or not plain (c01e to c24e): after another keyed store, in a loop, in a short circuit, in a lambda it calls, in its own callee before and after keyed stores, through a local alias, through `[xs]` and `all[0][0]`, as a choice's arm, inside a `match` arm, a swap, `for x, i in xs { xs[i] = null }`, and with `reverse`, `sort`, `fill`, `insert`, `removeAt`, `clear` then `push`, pops then a push after a keyed store. All refused.
- Callers that have no key to match: a variable index or key that equals the callee's at run time, a constant index, `xs[xs.length - 2]`, `r.xs[r.i]`, the callee called through a lambda, through a function parameter, and as one of two functions in a variable (g1e to g9e): refused. g10 (three calls, one through a choice of functions, facts at other keys, a write and a later call) prints 143, right.
- Containers that share: a list reached as `rows[0]` and `rows[1]`, the same list passed twice, a record's list replaced, a row replaced, generic callees over the element and over the key (v3e to v6e): refused. v1 (a list and a map, other keys) prints what today's compiler prints.
- Paths made of key text (h1e to h5e): a key `a"]["b` beside `m["a"]["b"]`, a key `a"].f` beside `m["a"].f`, keys that hold `[#`, `]` and a quote: refused where they must be.
- Lone records in value blocks (v7e to v11e, v9): handed on by the block's last expression, put in a list or pushed before the call: refused; two blocks that keep their record run (66, right).
- The author's 13 probes: 4 run, 9 refused.
- Kept builds, each step cached against fresh with check, run, bytes and `-O` bytes: k1 (only the callee's keys edited, 10 steps), k2 (a callee's callee in a third module, 6 steps), k3 and k4 (key texts with spaces, `[#`, quotes, ` born`, `3:a`, ` ends 1:a`, a newline, the empty key; 21 steps) on the final head: all equal.
- Repo on 272a0f1c, 14,406 flat programs against the build of #14147's branch: 17 refusals reworded by #14150, nothing else.

## Notes, none blocks

- A warning that names a map key doubles its quotes: "this `??` default is never used: `m[""a""]` is never null here", and goes on about "a read past the end of a list" for a map (scn/k3 step 2 on the first head shows it).
- Today's compiler has the spelling fault that this PR avoids: with the callee storing at `"\u{61}"` and the caller testing `m["a"]` it runs and stops with "wasm trap: cast failure" (tools/late-reviews/older-faults-1226/todays-key-spellings/, three programs). The new core refuses all three.
