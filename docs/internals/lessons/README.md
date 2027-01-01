# Lessons by area

What earlier work on vl found out the hard way: traps, designs that failed, and the tests that find faults. Read the page of your area before you change it. How the code works is in [`docs/architecture/`](../../architecture/README.md), and what is still open in [`core-open-work.md`](../core-open-work.md).

| Before changing | Read |
| --- | --- |
| anything in `compiler/`: how to test and compare it | [`checking.md`](checking.md) |
| narrowing, tests (`is`, `has`, lengths), facts past writes and loops | [`facts.md`](facts.md) |
| unions, `new` types, `match` on types, containers in unions | [`unions.md`](unions.md) |
| calls, generics, bounds, lambdas, function values, defaults | [`calls.md`](calls.md) |
| empty lists, `null` first values, open parts | [`empty.md`](empty.md) |
| number widths, literals, constants, division, casts | [`numbers.md`](numbers.md) |
| `==`, map keys, `deepEqual`, identity | [`compares.md`](compares.md) |
| hints, warnings, messages, `--fix` | [`findings.md`](findings.md) |
| speed or size of programs and of the compiler, `ir_*.vl`, `opt_*.vl` | [`speed.md`](speed.md) |
| the native backend, its collector, driver and debug data | [`native.md`](native.md) |
| `std/`, `extern`, the host, the command line, wasmtime, CI | [`std-and-host.md`](std-and-host.md) |
| `docs/spec/`, the grammar, known cases | [`spec.md`](spec.md) |

Add a lesson when it would have saved you an hour and no page or test says it. Write it in the present tense, name `file.vl:function`, leave out PR numbers, and delete what no longer holds.
