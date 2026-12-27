# #14187, more of the valid programs it refused (Opus 5.6)
**OK at 0fb95c70.** At de30a9f0 two kinds of program were lost: `a ?? b ?? []` with `string[] | null` and `i32 | null` trapped, and `a ?? b ?? Map()` was refused as not built. The repair (`opens.vl:tell`) tells each open part of a choice by the only container of its form.
On the repair: all hand programs, 700 random `??` chains (none worse than master, 17 more right), 600 random programs of inner functions, 480 rebuilds equal to fresh builds.
Not blocking: with `string[] | null`, `f64[] | null` and `i32 | null` before it, `?? []` becomes `f64[]` now and `string[]` on master; today's compiler refuses it ("the union has more than one list member"). The core picks one silently.
Tools: tools/late-reviews/14187/.
