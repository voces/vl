import random, sys
N = int(sys.argv[1]); seed0 = int(sys.argv[2])
H = '''type In = { v: i32 | null, w: i32 | null }
type Box = { v: i32 | null, w: i32 | null, x: i32 | null, inn: In }
function mayNull(c: boolean): i32 | null { return if c { null } else { 4 } }
function setw(q: Box, n: i32 | null) { q.w = n }
const a: Box = { v: 1, w: 2, x: 3, inn: { v: 5, w: 6 } }
const b = a
const o: Box = { v: 7, w: 8, x: 9, inn: a.inn }
let t: i32 | null = 3
let acc = 0
'''
F = ["a.v", "a.w", "a.x", "a.inn.v", "a.inn.w", "o.v", "o.inn.v"]
W = ["b.v", "b.w", "b.x", "b.inn.v", "b.inn.w", "o.v", "o.w", "o.inn.v", "a.v", "t"]
def val(r, d):
    c = r.random()
    if c < .3: return str(r.randint(0, 9))
    if c < .4: return "i%d" % r.randint(0, d) if d >= 0 else "1"
    if c < .7: return r.choice(F + ["t"])
    if c < .8: return "null"
    if c < .88: return "mayNull(acc %% %d == 1)" % r.randint(2, 4)
    if c < .94: return "(%s ?? %d)" % (r.choice(F), r.randint(0, 5))
    return "acc % 7"
def read(r, facts, safe):
    f = r.choice(facts)
    return "acc = acc * 3 + %s" % (("(%s ?? -100)" % f) if safe else f) + "\n"
def stmts(r, d, depth, facts, safe, n):
    out = ""
    for _ in range(n):
        c = r.random(); ind = "  " * (depth + 1)
        if c < .45: out += ind + "%s = %s\n" % (r.choice(W), val(r, d))
        elif c < .62: out += ind + read(r, facts, safe)
        elif c < .70 and depth < 3:
            out += ind + "for i%d in 0 until %d {\n" % (d + 1, r.randint(1, 3)) + stmts(r, d + 1, depth + 1, facts, safe, r.randint(1, 3)) + ind + "}\n"
        elif c < .80 and depth < 3:
            out += ind + "if acc %% %d == %d {\n" % (r.randint(2, 3), r.randint(0, 1)) + stmts(r, d, depth + 1, facts, safe, r.randint(1, 2)) + ind + "}\n"
        elif c < .85: out += ind + "setw(%s, %s)\n" % (r.choice(["b", "o", "a"]), val(r, d))
        elif c < .9 and d >= 0: out += ind + "if acc %% 5 == %d { %s }\n" % (r.randint(0, 4), r.choice(["continue", "break"]))
        elif c < .95: out += ind + "acc += 1\n"
        else: out += ind + "const k%d = %s\n" % (r.randint(0, 99), val(r, d))
    return out
for s in range(seed0, seed0 + N):
    for safe in (False, True):
        r = random.Random(s)
        facts = r.sample(F + ["t"], r.randint(1, 3))
        body = "if " + " && ".join(f + " != null" for f in facts) + " {\n"
        kind = r.random()
        loop = "for i0 in 0 until %d" % r.randint(1, 4) if kind < .7 else "while acc < %d" % r.randint(5, 60)
        inner = stmts(r, 0, 1, facts, safe, r.randint(2, 6))
        if kind >= .7: inner = "    acc += 1\n" + inner.replace("i0", "acc")
        body += "  " + loop + " {\n" + inner + "  }\n"
        body += "".join("  " + read(r, facts, safe) for _ in facts)
        body += "}\nprint(acc)\n"
        open("g%04d%s.vl" % (s, "s" if safe else "f"), "w").write(H + body)
