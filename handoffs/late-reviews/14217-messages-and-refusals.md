# #14217 messages and refusals, at 01c8b3448a
Opus 5.6, 2026-12-27. **OK to merge.** Second round, built on master 891002ab (batch 40).
- The false advice for lists in lists is gone: 84 programs (advice-and-void.py), each "declare … `readonly …`" carried out by adv.py; all 24 then check without error, and nothing is offered where no view fits.
- `match` over a call without a value: 120 programs, refused where today's refuses.
- 583 rebuild steps with mistakes gained and lost equal fresh builds. 907 repo programs against batch 39: only texts differ.
