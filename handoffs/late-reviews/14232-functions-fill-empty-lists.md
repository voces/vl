# #14232 at b42decbd89: OK (Opus 5.6)
All three findings below were at 40aad39f23 and are repaired. 500 random stores: 282 right, 218 refused, none wrong or endless. 288 rebuild steps equal fresh builds.
The 658 programs of #14227 answer as before, and the repository run loses nothing.

Base: batch 45, 18161d2eee. Everything named here is in tools/late-reviews/14232/.
1. hang/m.vl never ends; the base takes 0.2 s. About 20 of 250 random stores (gen.py) do the same, most of them refused by the base.
2. x/k12.vl prints 1 on the base and is refused now ("a variable that holds one of several functions"); x/k1.vl, k3.vl and k5.vl too.
3. 22 of 163 rebuild steps (ser.py) differ from a fresh build. pairs/11_4 is the smallest; series-0 step 1 and 3 differ in what the program says.
Held: no wrong answer in 250 random stores against JavaScript twins, or in the hand programs in x/.
What to do with a new head: build it, run hang/, x/k*.vl, gen.py 0 to 250 with j.sh, and ser.py 0 to 16 with 14149/fourth/lane.sh.
